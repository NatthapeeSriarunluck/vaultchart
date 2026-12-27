"""The ledger, replayed day by day. Pure: no network, no files.

`replay()` turns trades and prices into a Book: what was held, what it was worth and what money moved, for every day.
The figures the app shows are worked out from Books in answers.py, with the definitions in measures.py.

Method, in short:
  * Cost: average cost per ticker by default, or first-in-first-out (basis="fifo"), where a sale uses up the oldest
    purchases first. A buy's fee is added to cost; a sell's fee is taken off proceeds, so realized and unrealized gains
    are both net of fees. Both methods give the same total gain over time.
  * Display currency: every buy and sell is converted at that day's USD/THB rate, so gains include currency moves.
  * There need not be a cash ledger. Without one a buy counts as money coming in and a sell as money going out. A
    portfolio's own Book is always like that: the cash shown belongs to the Total only.
  * Time-weighted return chains daily returns with the money flows removed (it measures the account, not the timing).
    Two levels are kept: one of the holdings alone, and, when cash is tracked, one of the whole account, cash
    included, where a deposit counts from the start of its day. The app shows the second as the time-weighted return
    when there is one, as brokers and other trackers do, and the first beside it. A portfolio gets its own from a
    second replay with the cash rows of its brokers (answers.py), with no Balance rows.
    Trades carry no time of day, so each day assumes existing holdings finish their move before new money arrives.
  * Trades made before a stock split are restated in post-split shares, to match split-adjusted prices.
  * Dividends: a Dividend row in the ledger is real income and counts in gains and returns. What a holding should have
    paid, from public per-share amounts (gross), is an estimate and kept out of them.
  * Cash: if the ledger has Deposit rows, cash is tracked. Deposits and withdrawals become the money flows,
    buys and sales just move money between cash and holdings, and the value includes the cash.
    Cash is kept per currency. The ledger need not list every deposit: when a day's trades leave a currency
    short, the shortfall counts as money deposited that day, so cash never goes below zero.
    Withdrawals cannot be guessed that way, so sale proceeds would sit as cash for ever. Balance rows fix that:
    each gives the cash really held at one broker in one currency on a day. That day the tracked cash in that
    currency is set to the total over all brokers, taking each broker's most recent Balance row (a broker that
    never had one counts as holding none), and the gap is booked as a withdrawal or deposit made that day.
    So one broker can be checked daily (Webull, read from its API) and another now and then by hand; the
    hand-typed figure is assumed to still hold until its next row. Transfers before the first row stay undated.
"""
import bisect
import re
from collections import defaultdict
from datetime import date, timedelta

from .measures import rounded

EPS = 1e-7
CASH_GAP = 0.005                # a smaller gap between the tracked cash and a Balance row is rounding, not a transfer
ALL_LOST = 1e-12 - 1            # a day's return of this or less is everything lost: the difference is rounding


class Filled:
    """Lookup by ISO date that falls back to the most recent earlier value."""

    def __init__(self, mapping):
        self.keys = sorted(mapping)
        self.vals = [mapping[k] for k in self.keys]

    def at(self, day):
        i = bisect.bisect_right(self.keys, day) - 1
        return self.vals[i] if i >= 0 else None

    def day_of(self, day):
        """The date the value returned by at(day) actually belongs to."""
        i = bisect.bisect_right(self.keys, day) - 1
        return self.keys[i] if i >= 0 else None


def underlying(ticker):
    """AMZN80.BK (a Thai depositary receipt) -> AMZN, so exposure can be grouped by company."""
    return re.sub(r"\d+\.BK$", "", ticker).replace(".BKFUND", "")


def order_trades(rows):
    """Keep the ledger's own order within each day. The one exception: if that order would sell a holding
    before the same-day buy that supplied the shares, that holding's buys go first."""
    by_day = defaultdict(list)
    for t in rows:
        by_day[t["date"]].append(t)
    held, out = defaultdict(float), []
    for day in sorted(by_day):
        group, running, short = by_day[day], {}, set()
        clocks = defaultdict(list)                  # a holding whose trades that day all carry a time is put in time order
        for t in group:
            clocks[t["ticker"]].append(t.get("time") or "")
        timed = {k for k, v in clocks.items() if len(v) > 1 and all(v)}
        slots = {k: iter(sorted((t for t in group if t["ticker"] == k), key=lambda t: t["time"])) for k in timed}
        group = [next(slots[t["ticker"]]) if t["ticker"] in timed else t for t in group]
        for t in group:                             # judged on the order that will be used, not on that of the rows
            k = t["ticker"]
            running[k] = running.get(k, held[k]) + (t["qty"] if t["action"] == "BUY" else -t["qty"] if t["action"] == "SELL" else 0)
            if running[k] < -1e-6:
                short.add(k)
        for t in sorted(group, key=lambda t: t["ticker"] in short and t["action"] == "SELL"):   # stable
            held[t["ticker"]] = max(0.0, held[t["ticker"]] + (t["qty"] if t["action"] == "BUY" else -t["qty"] if t["action"] == "SELL" else 0))
            out.append(t)
    return out


def kind_of(ticker, info):
    """Asset type for the allocation view."""
    if ticker.endswith(".BKFUND"):
        return "Thai mutual funds"
    if re.search(r"\d+\.BK$", ticker):
        return "Thai DRs on US stocks"
    if re.search(r"-(USD|THB|EUR)$", ticker):
        return "Crypto"
    return {"ETF": "ETFs", "MUTUALFUND": "Funds"}.get((info or {}).get("kind", ""), "US stocks")


def restated(trades, hist):
    """Trades in the shares and prices of today: one made before a split is multiplied through it."""
    out = []
    for t in trades:
        t = dict(t, typed_qty=t["qty"], typed_price=t["price"])
        for split_day, ratio in (hist.get(t["ticker"]) or {}).get("splits", []):
            if t["date"] < split_day:
                t["qty"] *= ratio
                t["price"] /= ratio
        out.append(t)
    return out


def in_order(trades, hist):
    return order_trades(sorted(restated(trades, hist), key=lambda t: t["date"]))      # sorted() is stable: ledger order within a day


def open_shares(trades, hist):
    """{ticker: shares held now}, splits applied. A sale of shares never bought does not count against a later purchase."""
    held = defaultdict(float)
    for t in in_order(trades, hist):
        if t["action"] in ("BUY", "SELL"):
            held[t["ticker"]] = max(0.0, held[t["ticker"]] + (t["qty"] if t["action"] == "BUY" else -t["qty"]))
    return dict(held)


class Market:
    """Prices and exchange rates in one display currency, laid out by day so that several Books can share them.

    hist: {ticker: {"currency", "closes": {date: close}, "splits": [(date, ratio)], "divs": [(date, amount)]} or None}
    usdthb: {date: THB per USD}"""

    def __init__(self, hist, usdthb, base, first, last):
        self.hist, self.base, self.fx, self.unknown = hist, base, Filled(usdthb), set()
        start, end = date.fromisoformat(first), date.fromisoformat(last)
        self.days = [(start + timedelta(days=i)).isoformat() for i in range((end - start).days + 1)]
        self.at = {day: i for i, day in enumerate(self.days)}
        self.closes = {k: Filled(h["closes"]) for k, h in hist.items() if h and h.get("closes")}
        self._rates, self._prices = {}, {}

    def rate(self, src, dst, day):
        if src == dst:
            return 1.0
        if {src, dst} != {"USD", "THB"} or not self.fx.vals:
            self.unknown.add(src if src not in ("USD", "THB") else dst)
            return 1.0
        r = self.fx.at(day) or self.fx.vals[0]
        return r if src == "USD" else 1 / r

    def rates(self, currency):
        """Into the display currency, for every day."""
        if currency not in self._rates:
            self._rates[currency] = [self.rate(currency, self.base, day) for day in self.days]
        return self._rates[currency]

    def prices(self, ticker):
        """In the display currency, for every day; None before the first known price, and everywhere for an unknown ticker."""
        if ticker not in self._prices:
            closes, rates = self.closes.get(ticker), self.rates(self.hist[ticker]["currency"]) if ticker in self.closes else []
            self._prices[ticker] = [None if (c := closes.at(day)) is None else c * r for day, r in zip(self.days, rates)] if closes else [None] * len(self.days)
        return self._prices[ticker]


class Holding:
    """One ticker, followed through the replay. Names ending in _own are in the holding's own currency, the rest in the display currency."""

    def __init__(self, t, start):
        self.ticker, self.currency, self.first, self.last, self.start = t["ticker"], t["currency"], None, t["date"], start
        self.shares = self.cost_own = self.cost = 0.0
        self.most = 0.0                                 # the most shares held since it was last empty: rounding is as large as that allows
        self.realized = self.sold_cost = self.fees = 0.0
        self.dividends = self.income = 0.0              # what it should have paid (an estimate), and what the ledger recorded
        self.spent = 0.0                                # everything ever paid for it, fees included
        self.queue = []                                 # purchases still held, oldest first: [shares, own cost, cost]
        self.brokers = defaultdict(float)
        self.paid = (t.get("price", 0.0), t["currency"])         # the latest trade price, the fallback when there is no market price
        self.flows = defaultdict(float)                 # day -> money put in, less money taken out
        self.gains, self.worths, self.spents = [], [], []       # at each day's close, from `start` on

    @property
    def open(self):
        return self.shares > 0                      # a sale that leaves next to nothing sets it to zero

    @property
    def kept_at(self):
        """{broker: shares}, without one that has only what rounding left there."""
        return {name: n for name, n in self.brokers.items() if n > 1e-12 * self.most}

    @property
    def unrealized(self):
        return (self.worths[-1] if self.worths else 0.0) - self.cost

    @property
    def total(self):
        return self.unrealized + self.realized + self.income

    def close(self, day):
        """(total gain so far, value, everything spent so far) at the close of a day of the Book; zeros before the first purchase."""
        i = day - self.start
        return (self.gains[i], self.worths[i], self.spents[i]) if i >= 0 else (0.0, 0.0, 0.0)


class Lot:
    """One purchase, judged on its own: sales use up the oldest purchases first, whatever the cost basis."""

    def __init__(self, t, i, cost, cost_own):
        self.ticker, self.currency, self.date, self.day = t["ticker"], t["currency"], t["date"], i
        self.price, self.shares, self.left, self.cost, self.cost_own = t["price"], t["qty"], t["qty"], cost, cost_own
        self.proceeds, self.closed, self.flows = 0.0, None, defaultdict(float, {i: cost})


class Book:
    """The result of a replay. Lists have one entry for each day in `dates`."""

    def __init__(self, market, basis, dates, offset):
        self.market, self.basis, self.base, self.dates, self.offset = market, basis, market.base, dates, offset
        self.value, self.held, self.flow, self.invested = [], [], [], []      # held: the holdings alone; flow: money put in that day
        self.level, self.steps = [], []                 # the time-weighted index (1 before the first day), and each day's return
        self.lost = []                                  # on how many days so far everything was lost; the index leaves them out, or it could not go on
        self.busy = []                                  # whether anything was held or bought that day
        self.cash_level, self.cash_lost = [], []        # the same two with idle cash
        self.cash, self.cash_day = None, []             # {currency: amount} now, and its worth on each day; None and [] without a cash ledger
        self.cash_gain = 0.0                            # what exchange rates did to the cash
        self.income = self.account_fees = 0.0
        self.holdings, self.lots, self.trades, self.sales = {}, [], [], []    # sales: [(date, realized gain)]
        self.unmatched = defaultdict(float)

    @property
    def last(self):
        return self.dates[-1]

    @property
    def realized(self):
        return sum(h.realized for h in self.holdings.values())

    def prices(self, ticker):
        return self.market.prices(ticker)[self.offset:]

    def price(self, ticker, day):
        """(price in the display currency on an ISO date, whether it is only the last trade's price)."""
        c = self.market.closes[ticker].at(day) if ticker in self.market.closes else None
        if c is not None:
            return c * self.market.rate(self.market.hist[ticker]["currency"], self.base, day), False
        price, currency = self.holdings[ticker].paid
        return price * self.market.rate(currency, self.base, day), True

    def session(self, ticker, back=0):
        """(price now, price before) over a holding's own latest day of prices; back=1 is the day before that.

        Each market keeps its own day: a US share's begins with pre-market and runs until the next one, so during the
        Bangkok day it still shows the last US session instead of reading zero. The two are equal when there is no earlier price.
        shortcut: shares traded inside the session are measured from the earlier close, not from their trade price."""
        closes, now = self.market.closes.get(ticker), self.last
        for _ in range(back + 1):
            opened = closes.day_of(now) if closes else None
            before = (date.fromisoformat(opened) - timedelta(days=1)).isoformat() if opened else None
            if before is None or closes.at(before) is None:
                price = self.price(ticker, now)[0]
                return price, price
            now, end = before, now
        return self.price(ticker, end)[0], self.price(ticker, before)[0]


def tracks_cash(trades):
    return any(t["action"] in ("DEPOSIT", "BALANCE") for t in trades)


def replay(trades, market, basis="average", cash=None):
    """The Book of `trades` up to the market's last day, or None when there are none.

    trades: [{date, ticker, action, qty, price, fee, currency, broker}], and `amount` for the cash rows.
    cash: whether to track cash. Left out, it is tracked when the rows hold a Deposit or a Balance."""
    rows = in_order(trades, market.hist)
    if not rows:
        return None
    first = next((t["date"] for t in rows if t["action"] != "SELL"), rows[0]["date"])      # a sale of something never bought starts nothing
    offset = market.at[first]
    book = Book(market, basis, market.days[offset:], offset)
    by_day, paid_by_day = defaultdict(list), defaultdict(list)
    for t in rows:
        if t["date"] < first:
            book.unmatched[t["ticker"]] += t["qty"]
            book.trades.append({**t, "amount": None, "realized": None})
        else:
            by_day[t["date"]].append(t)
    for ticker, h in market.hist.items():
        for day, amount in (h or {}).get("divs", []):
            paid_by_day[day].append((ticker, amount))
    holdings, queues = book.holdings, defaultdict(list)                 # queues: ticker -> its lots, oldest first
    bought_ever = {t["ticker"] for t in rows if t["action"] == "BUY"}
    tracked = tracks_cash(rows) if cash is None else cash
    cash, stated = defaultdict(float), {}                               # stated: (broker, currency) -> that broker's latest Balance row
    level, cash_level, lost, cash_lost = 1.0, 1.0, 0, 0
    value_before = held_before = 0.0

    for i, day in enumerate(book.dates):
        n = i + offset                              # the same day in the market's lists
        rate = lambda currency: market.rates(currency)[n]
        flow = into = 0.0                           # flow: deposits less withdrawals; into: money into the holdings less money out
        account = 0.0                               # account fees less interest: no part of what the holdings returned
        bought, checked = [], set()                 # today's purchases; currencies with a Balance row today
        old, again = {}, []                         # ticker -> shares left of those held yesterday; today's purchases sold again today
        if i:
            book.cash_gain += sum(amount * (rate(c) - market.rates(c)[n - 1]) for c, amount in cash.items())
        for ticker, amount in paid_by_day.get(day, ()):
            if ticker in holdings and holdings[ticker].open:
                holdings[ticker].dividends += holdings[ticker].shares * amount * rate(market.hist[ticker]["currency"])
        for t in by_day.get(day, ()):
            action, currency, r = t["action"], t["currency"], rate(t["currency"])
            if action not in ("BUY", "SELL"):
                amount = t.get("amount", 0.0)
                if action == "BALANCE":
                    stated[(t.get("broker", ""), currency)] = amount
                    checked.add(currency)
                    continue
                if action in ("DEPOSIT", "WITHDRAW"):
                    signed = amount if action == "DEPOSIT" else -amount
                    cash[currency] += signed
                    flow += signed * r
                elif action in ("DIVIDEND", "INTEREST"):
                    book.income += amount * r
                    if t["ticker"] in bought_ever:  # also when it is dated before the first purchase the ledger has
                        holdings.setdefault(t["ticker"], Holding(t, i)).income += amount * r
                        holdings[t["ticker"]].flows[i] -= amount * r
                    if action == "DIVIDEND":
                        into -= amount * r          # paid out of the holdings, like a small withdrawal
                    else:
                        account -= amount * r
                    if tracked:
                        cash[currency] += amount
                elif action == "FEE":
                    book.account_fees += amount * r
                    account += amount * r           # extra money put in to cover it
                    if tracked:
                        cash[currency] -= amount
                book.trades.append({**t, "amount": amount * r, "realized": None})
                continue
            h = holdings.setdefault(t["ticker"], Holding(t, i))
            shares, fee = t["qty"], t["fee"]
            old.setdefault(t["ticker"], h.shares)
            if action == "BUY":
                if h.first is None:
                    h.first, h.currency = day, currency
                h.paid, h.last = (t["price"], currency), day
                own = shares * t["price"] + fee
                h.shares, h.cost_own, h.cost, h.spent = h.shares + shares, h.cost_own + own, h.cost + own * r, h.spent + own * r
                h.most = max(h.most, h.shares)
                h.brokers[t["broker"]] += shares
                h.queue.append([shares, own, own * r])
                h.flows[i] += own * r
                lot = Lot(t, i, own * r, own)
                book.lots.append(lot)
                queues[t["ticker"]].append(lot)
                into += own * r
                bought.append((h, shares, own * r))
                amount, gain = own * r, None
                if tracked:
                    cash[currency] -= own
            else:
                sold = min(shares, max(h.shares, 0.0))
                if shares - sold > 1e-6:
                    book.unmatched[t["ticker"]] += shares - sold
                if sold <= 0:
                    book.trades.append({**t, "amount": None, "realized": None})
                    continue
                h.paid, h.last = (t["price"], currency), day
                fee *= sold / shares
                own = sold * t["price"] - fee
                amount = own * r
                fresh_sold = sold - min(sold, old[t["ticker"]])                 # yesterday's shares are sold first
                old[t["ticker"]] -= sold - fresh_sold
                if fresh_sold > 0:
                    again.append((h, fresh_sold, amount * fresh_sold / sold))
                # What would be left is too little to be a holding, so its cost goes with this sale. The second part is for rounding.
                last = h.shares - sold <= EPS + 1e-12 * h.most
                cost_own, cost = (h.cost_own, h.cost) if last else use_up(h, sold) if basis == "fifo" else (h.cost_own * sold / h.shares, h.cost * sold / h.shares)
                gain, left = amount - cost, sold
                for lot in queues[t["ticker"]]:
                    part = min(lot.left, left)
                    if part > 0:                    # however small: a ten-millionth of a Bitcoin is worth a few satang
                        lot.left, left = lot.left - part, left - part
                        lot.proceeds += amount * part / sold
                        lot.flows[i] -= amount * part / sold
                    if lot.closed is None and (last or lot.left <= 1e-12 * lot.shares):
                        lot.left, lot.closed = 0.0, day
                h.realized, h.sold_cost = h.realized + gain, h.sold_cost + cost
                h.shares, h.cost_own, h.cost = h.shares - sold, h.cost_own - cost_own, h.cost - cost
                h.brokers[t["broker"]] = max(0.0, h.brokers[t["broker"]] - sold)
                h.flows[i] -= amount
                if last:
                    h.shares = h.cost_own = h.cost = h.most = 0.0
                    h.queue.clear()
                    h.brokers.clear()
                book.sales.append((day, gain))
                into -= amount
                if tracked:
                    cash[currency] += own
            h.fees += fee * r
            book.trades.append({**t, "amount": amount, "realized": gain, "charged": fee * r})

        def price(h):
            known = market.prices(h.ticker)[n]
            return h.paid[0] * rate(h.paid[1]) if known is None else known

        held = 0.0
        for h in holdings.values():
            worth = h.shares * price(h) if h.open else 0.0
            held += worth
            h.gains.append(worth - h.cost + h.realized + h.income)
            h.worths.append(worth)
            h.spents.append(h.spent)
        value = held
        if tracked:
            for c in cash:
                if cash[c] < 0:                     # bought with money the ledger never saw arrive: a deposit made today
                    flow -= cash[c] * rate(c)
                    cash[c] = 0.0
            for c in sorted(checked):               # true up to the broker statements; the gap is a transfer nobody logged
                real = sum(amount for (_, currency), amount in stated.items() if currency == c)
                gap = real - cash[c]
                if abs(gap) > CASH_GAP:
                    flow += gap * rate(c)
                    book.trades.append({"date": day, "ticker": "", "action": "DEPOSIT" if gap > 0 else "WITHDRAW", "typed_qty": 0.0, "typed_price": 0.0, "fee": 0.0,
                                        "currency": c, "broker": "", "amount": abs(gap) * rate(c), "realized": None, "inferred": True})
                else:
                    book.cash_gain += gap * rate(c)
                cash[c] = real
            book.cash_day.append(sum(amount * rate(c) for c, amount in cash.items()))
            value += book.cash_day[-1]
        else:
            flow = into + account                   # no cash ledger: trades are the money flows
        # The level of the holdings alone, cash left out. It is what the falls and the daily figures are measured on.
        # Daily return in two legs, so a large buy neither dilutes nor inflates the day:
        #   leg A: what was already held moves from yesterday's close to today's close (or to its sale price);
        #   leg B: what was bought today moves from its purchase cost to today's close, or to its sale price if it was sold again.
        gained, spent = held - held_before - into, sum(cost for _, _, cost in bought)
        if spent <= EPS:                            # free shares are a gain on what was held, not a purchase
            bought, again = [], []
        fresh = sum(shares * price(h) - cost for h, shares, cost in bought) + sum(proceeds - shares * price(h) for h, shares, proceeds in again)
        working = held - fresh + sum(proceeds for *_, proceeds in again)        # what leg B starts from: the older shares, and the cost of the new
        if held_before <= EPS:
            step = gained / spent if spent > EPS else 0.0
        elif working <= EPS:
            step = gained / held_before
        else:
            older = rounded(gained - fresh, held, held_before, into)        # what rounding leaves of a large purchase is no move of a crumb held before it
            step = (1 + older / held_before) * (1 + fresh / working) - 1
        if step <= ALL_LOST:                        # or less than that: a commission can cost more than what was held
            step, lost = -1.0, lost + 1
        else:
            level *= 1 + step
        if tracked:                                 # the whole account, cash included: deposits count from the start of the day
            start = value_before + max(flow, 0.0)
            whole = (value - value_before - flow) / start if start > EPS else 0.0
            if whole <= ALL_LOST:
                cash_lost += 1
            else:
                cash_level *= 1 + whole
            book.cash_level.append(cash_level)
            book.cash_lost.append(cash_lost)
        book.steps.append(step if held_before > EPS else None)          # a day that began with nothing held has no return of its own
        book.busy.append(held_before > EPS or spent > EPS)
        book.level.append(level)
        book.lost.append(lost)
        book.value.append(value)
        book.held.append(held)
        book.flow.append(flow if abs(flow) > EPS else 0.0)
        book.invested.append((book.invested[-1] if i else 0.0) + flow)
        value_before, held_before = value, held
    book.cash = {c: amount for c, amount in cash.items() if amount > EPS} if tracked else None
    return book


def use_up(h, shares):
    """(own cost, cost) of the oldest `shares` still held, taken out of the holding's queue."""
    cost_own = cost = 0.0
    while shares > 0 and h.queue:
        lot = h.queue[0]
        part = min(1.0, shares / lot[0])
        cost_own, cost, shares = cost_own + lot[1] * part, cost + lot[2] * part, shares - lot[0] * part
        if part >= 1.0 - 1e-12:
            h.queue.pop(0)
        else:
            lot[:] = [x * (1 - part) for x in lot]
            break                                   # a purchase that is not used up covers the whole sale
    return cost_own, cost
