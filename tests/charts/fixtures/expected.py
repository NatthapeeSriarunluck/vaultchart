"""The correct value of every money and return figure for the main fixture, worked out from its files by the
rules in expected.md. It is what the app's maths is judged against.

Run from anywhere in the repo (it rewrites main/expected.json, the same bytes every time):

    scripts/py tests/charts/fixtures/expected.py

For another folder and last day, which test_expected.py does with small invented ones:

    runpy.run_path(".../expected.py", init_globals={"FOLDER": folder, "LAST": day})["answers"]()

A folder with a memo file (theses.json), or one asked for with "VIEWS": True, also gets the figures of the holding view and
of Reviews, F323 to F332.

It must share no code with the app: do not import, copy or follow anything in scripts/charts. The only
exceptions are `classify` (sector and country labels) and the fair value model, which are not under test.
When a result here and in the app differ, expected.md decides which is wrong.
"""
import calendar
import csv
import heapq
import json
import math
import re
import sys
import zlib
from bisect import bisect_right
from collections import Counter, defaultdict
from datetime import date, timedelta
from fractions import Fraction
from functools import lru_cache
from itertools import groupby
from pathlib import Path

HERE = Path(__file__).resolve().parent
MAIN = Path(globals().get("FOLDER", HERE / "main"))
sys.path.insert(0, str(HERE.parents[2]))
from scripts.charts.classify import classify  # noqa: E402
from scripts.valuation import value as valuation  # noqa: E402

T = globals().get("LAST", date(2026, 5, 20))
VIEWS = globals().get("VIEWS", (MAIN / "theses.json").exists())      # whether to work out the holding view and Reviews too
DAY = timedelta(days=1)
CURRENCIES, BASES = ("THB", "USD"), ("average", "fifo")
PERIODS = ("1W", "1M", "3M", "6M", "YTD", "1Y", "ALL")
METHODS = ("simple", "time", "money")
BENCHES = ("SPY", "QQQ")
FUND = "DEMOEQ.BKFUND"
KEY_ORDER = ("row", "view", "period", "method", "bench", "part")
BROKERS = ("Dime", "Webull", "Wealthx", "Bitkub", "Krungsri", "Ktam", "Lh", "Settrade", "Innovestx")
ACTIONS = ("Buy", "Sell", "Dividend", "Interest", "Fee", "Deposit", "Withdraw", "Balance")
TOO_MANY = Fraction(1, 10**6)                             # shares a sale may be over what is held, as rounding
REST, REST_PART = Fraction(1, 10**7), Fraction(1, 10**12)  # shares left that are nothing: a number, plus a part of the most held
TOP_RATE = 1_000_000


# ---------------------------------------------------------------- 1. inputs

def read_json(name):
    """A file the folder does not have is empty."""
    path = MAIN / name
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def read_csv(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def number(text):
    """Exact, so that the limits on shares hold to the last digit and what adds up to nothing is zero."""
    return Fraction(text.replace(",", "")) if text and text.strip() else None


def clock(row):
    """(hours, minutes, seconds) from `Time`, or else from `Note`; None without either."""
    for text in (row.get("Time"), row.get("Note")):
        found = re.search(r"\b(\d{1,2}):(\d\d)(?::(\d\d))?\b", text or "")
        if found:
            return tuple(int(x or 0) for x in found.groups()) if int(found[1]) < 24 else None
    return None


def real_day(text):
    """Is it a day of the calendar, written like 2026-05-18?"""
    if not re.fullmatch(r"\d{4}-\d\d-\d\d", text):
        return False
    y, m, d = map(int, text.split("-"))
    return y > 0 and 1 <= m <= 12 and 1 <= d <= calendar.monthrange(y, m)[1]


def rounded_off(x, *amounts):
    """x, or zero when it is only what rounding left of these amounts."""
    return 0.0 if abs(x) <= 1e-12 * sum(abs(a) for a in amounts) else x


SYMBOLS = read_json("symbols.json")
if (MAIN / "prices" / f"{FUND}.csv").exists():
    SYMBOLS[FUND] = {"currency": "THB", "market": "fund"}
BARS = {}
for name in SYMBOLS:
    BARS[name] = sorted((date.fromisoformat(r["date"]), float(r["close"]), float(r["high"]))
                        for r in read_csv(MAIN / "prices" / f"{name}.csv") if date.fromisoformat(r["date"]) <= T)
BAR_DATES = {name: [b[0] for b in bars] for name, bars in BARS.items()}


def last_bar(ticker, d):
    """The newest bar on or before d."""
    i = bisect_right(BAR_DATES[ticker], d) - 1
    if i < 0:
        raise ValueError(f"no price for {ticker} on {d}")
    return BARS[ticker][i]


@lru_cache(maxsize=None)
def price(ticker, d):
    """Own currency. Before the US opens on T, T has a price of its own."""
    if d == T and SYMBOLS[ticker]["market"] == "us" and SYMBOLS[ticker].get("pre") is not None:
        return float(SYMBOLS[ticker]["pre"])
    return last_bar(ticker, d)[1]


def newest_price_day(ticker):
    return T if SYMBOLS[ticker]["market"] == "us" else last_bar(ticker, T)[0]


def fx(d):
    return price("THB=X", d)


def convert(amount, from_ccy, to_ccy, d):
    if from_ccy == to_ccy:
        return amount
    return amount * fx(d) if to_ccy == "THB" else amount / fx(d)


def price_in(ticker, ccy, d):
    return convert(price(ticker, d), SYMBOLS[ticker]["currency"], ccy, d)


def company(ticker):
    dr = re.fullmatch(r"([A-Z]+?)\d+\.BK", ticker)
    return dr.group(1) if dr else ticker


def load_ledger():
    """The rows that count, in the order they are taken. After a buy or a sale, `left` is what is held."""
    rows = []
    for r in read_csv(MAIN / "ledger.csv"):
        if not real_day(r["Date"]):
            continue
        rows.append({"date": date.fromisoformat(r["Date"]), "ticker": r["Ticker"].strip(), "action": r["Action"],
                     "shares": number(r["Shares"]), "price": number(r["Price"]), "comm": number(r["Commission"]) or Fraction(0),
                     "ccy": r["Currency"], "broker": r["Broker"], "note": r["Note"], "time": clock(r)})
    for day, cash in read_json("webull_cash.json").items():
        for ccy, amount in cash.items():
            rows.append(balance_row(date.fromisoformat(day), ccy, amount))
    today = read_json("webull.json").get("cash")
    if today is not None:
        rows += [balance_row(T, ccy, amount) for ccy, amount in {"THB": 0, **today}.items()]
    rows = [restate(r) for r in rows if r["date"] <= T and r["action"] in ACTIONS
            and (r["action"] not in ("Buy", "Sell") or r["shares"])]
    rows.sort(key=lambda r: r["date"])  # stable: file order within a day

    kept, held, most = [], defaultdict(Fraction), defaultdict(Fraction)  # most: since the holding was last empty
    for _, day in groupby(rows, key=lambda r: r["date"]):
        by_ticker = defaultdict(list)
        for r in day:
            by_ticker[r["ticker"]].append(r)
        for ticker, group in by_ticker.items():
            for r in in_order(group, held[ticker], most[ticker]):
                if r["action"] == "Buy":
                    held[ticker] += r["shares"]
                    most[ticker] = max(most[ticker], held[ticker])
                elif r["action"] == "Sell":
                    sold = min(r["shares"], held[ticker])
                    if not sold:
                        continue  # a sale while nothing is held is ignored completely
                    r["comm"] *= sold / r["shares"]
                    r["shares"] = sold
                    held[ticker] = left_after(held[ticker], sold, most[ticker])
                    if not held[ticker]:
                        most[ticker] = Fraction(0)
                r["left"] = held[ticker]
                kept.append(r)
    return kept


def in_order(rows, held, most):
    """One ticker's rows of one day. `held` and `most` are from the day before."""
    if len(rows) > 1 and all(r["time"] for r in rows):
        rows = sorted(rows, key=lambda r: r["time"])
    for r in rows:
        if r["action"] == "Buy":
            held += r["shares"]
            most = max(most, held)
        elif r["action"] == "Sell":
            if r["shares"] - held > TOO_MANY:
                return sorted(rows, key=lambda r: r["action"] == "Sell")
            held = left_after(held, min(r["shares"], held), most)
            most = most if held else held
    return rows


def left_after(held, sold, most):
    left = held - sold
    return Fraction(0) if left <= REST + most * REST_PART else left


def balance_row(d, ccy, amount):
    return {"date": d, "ticker": "", "action": "Balance", "shares": None, "price": Fraction(str(amount)),
            "comm": Fraction(0), "ccy": ccy, "broker": "Webull", "note": "", "time": None}


def restate(r):
    """Buys and sales dated before a split, restated; the typed numbers are kept for F237 to F239."""
    r["typed_shares"], r["typed_price"], r["typed_comm"] = r["shares"], r["price"], r["comm"]
    if r["action"] in ("Buy", "Sell"):
        for when, new, old in SYMBOLS.get(r["ticker"], {}).get("splits", []):
            if r["date"] < date.fromisoformat(when):
                times = Fraction(str(new)) / Fraction(str(old))
                r["shares"], r["price"] = r["shares"] * times, r["price"] / times
    return r


def amount_of(r, exact=False):
    """Cost, proceeds or amount, in the row's own currency. Exact for the cash, which must come to zero when it is all gone."""
    a, shares, price, comm = r["action"], r["shares"], r["price"], r["comm"]
    if not exact:
        shares, price, comm = shares and float(shares), float(price), float(comm)
    if a == "Buy":
        return shares * price + comm
    if a == "Sell":
        return shares * price - comm
    if a in ("Dividend", "Interest"):
        return (price if shares is None else shares * price) - comm
    return price


LEDGER = load_ledger()
TRADES = [r for r in LEDGER if r["action"] in ("Buy", "Sell")]
FIRST = LEDGER[0]["date"] if LEDGER else T  # the first row that counts: where Total starts
DAYS = [FIRST + i * DAY for i in range((T - FIRST).days + 1)]
NDAY = len(DAYS)
INDEX_OF = {d: i for i, d in enumerate(DAYS)}
PORTFOLIO_OF = {r["Ticker"]: r["Portfolio"] for r in read_csv(MAIN / "portfolios.csv") if r["Portfolio"]}
PORTFOLIO_OF.setdefault("BTC-USD", "Bitcoin")
TICKERS = sorted({r["ticker"] for r in TRADES})
PORTFOLIOS = ("Total", *sorted({PORTFOLIO_OF[t] for t in TICKERS if t in PORTFOLIO_OF})) if LEDGER else ()  # those with a row


def tickers_of(portfolio):
    return [t for t in TICKERS if portfolio in ("Total", PORTFOLIO_OF.get(t))]


def rows_of(portfolio):
    """The ledger rows that belong to a context. Cash, interest and fee rows belong to the Total only."""
    if portfolio == "Total":
        return [r for r in LEDGER if r["action"] != "Balance"]
    names = set(tickers_of(portfolio))
    return [r for r in LEDGER if r["ticker"] in names and r["action"] in ("Buy", "Sell", "Dividend")]


def traded(shares, r):
    """Shares held after a buy or a sale."""
    return shares + float(r["shares"]) if r["action"] == "Buy" else float(r["left"])


def shares_at(ticker, d):
    """Shares held at d's close."""
    n = 0.0
    for r in TRADES:
        if r["ticker"] == ticker and r["date"] <= d:
            n = traded(n, r)
    return n


# ---------------------------------------------------------------- 2. cash and money in

KNOWN_BROKERS = ("dime", "webull", "wealthx", "bitkub", "krungsri", "ktam", "lh", "settrade", "innovestx")
CASH_COUNTED = any(r["action"] in ("Deposit", "Balance") for r in LEDGER)  # whether the ledger keeps cash at all


def cash_broker(r):
    """The broker a row names, in small letters, or None: the Broker column, else the first word of the note."""
    name = (r["broker"] or (r["note"] or "").split(" ")[0]).strip(" ;,").lower()
    return name if name in KNOWN_BROKERS else None


def cash_home():
    """Section 4, with cash: {broker: the portfolio its cash rows count in}, and under None the one for rows that name no such broker."""
    bought = defaultdict(lambda: defaultdict(int))
    for r in LEDGER:
        if r["action"] == "Buy" and r["ticker"] in PORTFOLIO_OF:
            bought[cash_broker(r)][PORTFOLIO_OF[r["ticker"]]] += 1
            bought["all"][PORTFOLIO_OF[r["ticker"]]] += 1
    most = lambda count: min(count, key=lambda name: (-count[name], name))
    return {b: most(count) for b, count in bought.items() if b}, most(bought["all"]) if bought["all"] else None


def cash_rows_of(portfolio):
    """The rows that move a context's cash. A portfolio has its own trades and the cash rows of its brokers, and no balance checks."""
    if portfolio == "Total":
        return LEDGER
    homes, other = cash_home()
    names = set(tickers_of(portfolio))
    return [r for r in LEDGER if (r["ticker"] in names and r["action"] in ("Buy", "Sell", "Dividend"))
            or (r["action"] in ("Deposit", "Withdraw", "Interest", "Fee") and homes.get(cash_broker(r), other) == portfolio)]


def run_cash(portfolio="Total"):
    """Cash at the end of each day, the money in or out, and the gaps found by balance checks."""
    by_day = defaultdict(list)
    for r in cash_rows_of(portfolio):
        by_day[r["date"]].append(r)
    cash = {"THB": Fraction(0), "USD": Fraction(0)}
    newest_balance = {}  # (broker, currency) -> amount
    cash_by_day, flows, gaps, roundings = {}, [], [], []
    for d in DAYS:
        checked = set()
        for r in by_day[d]:
            a, ccy = r["action"], r["ccy"]
            if a == "Balance":
                newest_balance[r["broker"], ccy] = r["price"]
                checked.add(ccy)
            elif a in ("Deposit", "Sell", "Dividend", "Interest"):
                cash[ccy] += amount_of(r, exact=True)
            else:  # Withdraw, Buy, Fee
                cash[ccy] -= amount_of(r, exact=True)
            if a in ("Deposit", "Withdraw"):
                flows.append((d, ccy, r["price"] if a == "Deposit" else -r["price"]))
        for ccy in sorted(cash):
            if cash[ccy] < 0:
                flows.append((d, ccy, -cash[ccy]))
                cash[ccy] = Fraction(0)
        for ccy in sorted(checked):
            true = sum(v for (_, c), v in newest_balance.items() if c == ccy)
            gap = true - cash[ccy]
            cash[ccy] = true
            if abs(gap) > 0.005:
                flows.append((d, ccy, gap))
                gaps.append({"date": d, "ccy": ccy, "amount": gap})
            else:
                roundings.append((d, ccy, gap))  # too small to be money in or out: part of F066
        cash_by_day[d] = dict(cash)
    return cash_by_day, flows, gaps, roundings


CASH, TOTAL_FLOWS, GAPS, ROUNDINGS = run_cash()


def cash_value(ccy, d):
    return sum(convert(CASH[d][c], c, ccy, d) for c in ("THB", "USD"))


def cash_currency_gain(ccy, year=None):
    """F066: cash held the day before times the change in its rate, day by day, plus the roundings balance checks left. `year`: on its days only."""
    gain = math.fsum(convert(amount, c, ccy, d) for d, c, amount in ROUNDINGS if year in (None, d.year))
    for before, d in zip(DAYS, DAYS[1:]):
        for c in ("THB", "USD") if year in (None, d.year) else ():
            gain += CASH[before][c] * (convert(1.0, c, ccy, d) - convert(1.0, c, ccy, before))
    return gain


# ---------------------------------------------------------------- daily series

class Series:
    """Day by day, for one currency and one portfolio. No cost basis is involved."""

    def __init__(self, ccy, portfolio):
        self.ccy, self.total = ccy, portfolio == "Total"
        rows = defaultdict(list)
        for r in rows_of(portfolio):
            rows[r["date"]].append(r)
        names = tickers_of(portfolio)
        self.first = 0 if self.total else INDEX_OF[min(rows)]
        self.H, self.V, self.F, self.chain, self.idle, self.held_before = [], [], [], [], [], []
        own_cash, own_flows = (CASH, TOTAL_FLOWS) if self.total else run_cash(portfolio)[:2] if CASH_COUNTED else ({}, [])
        own = defaultdict(float)
        for d, c, amount in own_flows:
            own[d] += 0.0   # every day with money in or out, in the order of the days
        own_net = defaultdict(Fraction)
        for d, c, amount in own_flows:
            own_net[d, c] += amount
        for (d, c), amount in own_net.items():
            own[d] += convert(amount, c, ccy, d)
        prev_w = 0.0
        shares, exact = dict.fromkeys(names, 0.0), dict.fromkeys(names, Fraction(0))
        net = defaultdict(Fraction)
        for d, c, amount in TOTAL_FLOWS:
            net[d, c] += amount
        flows = defaultdict(float)
        for (d, c), amount in net.items():
            flows[d] += convert(amount, c, ccy, d)
        prev_h = prev_v = 0.0
        for d in DAYS:
            bought = proceeds = income = worth = resold = 0.0
            since_yesterday = dict(exact)
            for r in rows[d]:
                a = r["action"]
                if a not in ("Buy", "Sell", "Dividend"):   # interest and fees are the account's, not the holdings'
                    continue
                t, money = r["ticker"], convert(amount_of(r), r["ccy"], ccy, d)
                if a in ("Buy", "Sell"):
                    shares[t], exact[t] = traded(shares[t], r), r["left"]
                if a == "Buy":
                    bought += money
                    worth += float(r["shares"]) * price_in(t, ccy, d)
                elif a == "Sell":
                    proceeds += money
                    older = min(r["shares"], since_yesterday[t])
                    since_yesterday[t] = min(since_yesterday[t] - older, r["left"])
                    todays = float((r["shares"] - older) / r["shares"])  # the part bought today too: worth its sale price
                    worth += todays * (money - float(r["shares"]) * price_in(t, ccy, d))
                    resold += todays * money
                else:
                    income += money
            h = sum(n * price_in(t, ccy, d) for t, n in shares.items() if n)
            v = h + (cash_value(ccy, d) if self.total else 0.0)
            f = flows[d] if self.total else rounded_off(bought - proceeds - income, bought, proceeds, income)
            self.H.append(h)
            self.V.append(v)
            self.F.append(f)
            self.held_before.append(prev_h > 0)
            self.chain.append(daily_return(h, prev_h, bought, proceeds, income, worth - bought, resold))
            w = h + sum(convert(own_cash[d][c], c, ccy, d) for c in ("THB", "USD")) if own_cash else h
            base = prev_w + max(own[d], 0.0)
            self.idle.append((w - prev_w - own[d]) / base if base else 0.0)
            prev_h, prev_v, prev_w = h, v, w
        # what the time-weighted return is read from: with cash where the ledger keeps cash, else the holdings alone
        self.timed = (self.chain, self.idle) if CASH_COUNTED else self.chain


def daily_return(h, prev_h, bought, proceeds, income, g, resold=0.0):
    """Section 4, the daily chain. None on a day with nothing held before and nothing bought for money."""
    p = h - prev_h - (bought - proceeds - income)
    if not bought:
        g = resold = 0.0  # free shares are not a purchase
    w = h - g + resold    # zero only when nothing was bought and nothing is left
    if not prev_h:
        r = p / bought if bought else None
    elif not w:
        r = p / prev_h
    else:
        r = (1 + rounded_off(p - g, h, prev_h, bought, proceeds) / prev_h) * (1 + g / w) - 1
    return None if r is None else max(rounded_off(r, 1.0), -1.0)


@lru_cache(maxsize=None)
def series(ccy, portfolio):
    return Series(ccy, portfolio)


# ---------------------------------------------------------------- 3 and 4. periods and returns

def shift_months(d, months):
    y, m = divmod(d.year * 12 + d.month - 1 + months, 12)
    return date(y, m + 1, min(d.day, calendar.monthrange(y, m + 1)[1]))


def period_start(period):
    if period == "1W":
        return T - timedelta(days=7)
    if period == "YTD":
        return date(T.year - 1, 12, 31)
    return shift_months(T, -{"1M": 1, "3M": 3, "6M": 6, "1Y": 12}[period])


class Span:
    """A stretch of days: start value from the close of `start`, days first..end. start=None is from zero."""

    def __init__(self, s, start, end=T):
        self.end = INDEX_OF[end]
        if start is None or start < DAYS[s.first]:
            self.start, self.first = s.first, s.first
            self.from_zero = True
        else:
            self.start, self.first = INDEX_OF[start], INDEX_OF[start] + 1
            self.from_zero = False
        self.D = self.end - self.start
        self.days = range(self.first, self.end + 1)


def span(s, period):
    """The period's span, or None when the period starts before the context's first day."""
    if period == "ALL":
        return Span(s, None)
    start = period_start(period)
    return None if start < DAYS[s.first] else Span(s, start)


def chain_return(returns, days):
    if isinstance(returns, tuple):  # (the holdings' chain, the chain with cash): the second, where the first has a return at all
        holdings, with_cash = returns
        if chain_return(holdings, days) is None:
            return None
        level = 1.0
        for i in days:
            level *= 1 + with_cash[i]
        return level - 1
    level, any_day = 1.0, False
    for i in days:
        if returns[i] is not None:
            level, any_day = level * (1 + returns[i]), True
    return level - 1 if any_day else None


def simple_return(v0, v1, flows):
    f = sum(flows)
    paid_in = rounded_off(v0 + f, v0, *flows)
    return (v1 - v0 - f) / paid_in if paid_in > 0 else None


def solve_rate(v0, flows, v1):
    """r in v0(1+r) + sum f(1+r)^e = v1, above -1 and up to TOP_RATE; the solution nearest zero. flows = [(e, f)].

    With x = ln(1+r) every term is an amount times exp(e x). Stretches of x are looked at from r = 0 outwards. One
    that cannot hold a solution is dropped, one on which the sum only rises or only falls holds at most one, any
    other is halved."""
    if not v0 and not any(f for _, f in flows):
        return None
    if not v1 and v0 >= 0 and all(f >= 0 for _, f in flows):
        return -1.0  # money only went in and nothing is left
    amounts = defaultdict(list)
    for e, c in ((1.0, v0), (0.0, -v1), *flows):
        amounts[e].append(c)
    terms = [(e, c) for e, c in ((e, rounded_off(math.fsum(cs), *cs)) for e, cs in sorted(amounts.items())) if c]
    if not terms:
        return 0.0  # every rate solves it
    lowest = terms[0][0]
    terms = [(e - lowest, c) for e, c in terms]  # divided by (1+r)^lowest, which is never zero

    def crosses(a, b, weigh):
        """Can the sum of the weighed terms be zero between a and b? Terms above zero only grow with x, others only fall."""
        low = math.fsum(weigh(e) * c * math.exp(e * (a if c > 0 else b)) for e, c in terms)
        high = math.fsum(weigh(e) * c * math.exp(e * (b if c > 0 else a)) for e, c in terms)
        return low <= 0 <= high

    def gap(x):
        if lowest:  # the sum as it stands may be too small to have a sign
            return math.fsum(c * math.exp(e * x) for e, c in terms)
        return v0 * math.exp(x) + sum(f * math.exp(e * x) for e, f in flows) - v1

    def stretch(a, b):
        return (0.0 if a <= 0 <= b else min(abs(math.expm1(a)), abs(math.expm1(b))), a, b)

    queue = [stretch(-1e8, 0.0), stretch(0.0, math.log(TOP_RATE + 1) + 1e-12)]
    heapq.heapify(queue)
    while queue:
        _, a, b = heapq.heappop(queue)
        if a == b:
            return math.expm1(a)  # a solution, and nothing nearer zero is left to look at
        if not crosses(a, b, lambda e: 1):
            continue
        if not crosses(a, b, lambda e: e):
            at_a, at_b = (rounded_off(gap(x), v0, v1, *(f for _, f in flows)) for x in (a, b))
            if at_a * at_b > 0:
                continue
            rising = at_b > at_a
            while a < (mid := (a + b) / 2) < b:
                a, b = (a, mid) if (gap(mid) >= 0) == rising else (mid, b)
            heapq.heappush(queue, stretch(mid, mid))
        elif b - a < 1e-9:  # it only touches zero here
            heapq.heappush(queue, stretch(a, a))
        else:
            mid = (a + b) / 2
            heapq.heappush(queue, stretch(a, mid))
            heapq.heappush(queue, stretch(mid, b))
    return None


def yearly_rate(r, days):
    return (1 + r) ** (365 / days) - 1 if r is not None and days >= 365 else None


def money_return(sp, v0, v1, flow, yearly=True):
    D = sp.D
    flows = [((sp.end - i) / D if D else 1.0, flow[i]) for i in sp.days if flow[i]]
    r = solve_rate(v0, flows, v1)
    return yearly_rate(r, D) if yearly and D >= 365 else r


def returns(sp, value, flow, method, chain=None, yearly=True):
    """V0, V1 and the money in come from `value` and `flow`; `chain` is for method=time."""
    v0 = 0.0 if sp.from_zero else value[sp.start]
    v1 = value[sp.end]
    if method == "simple":
        return simple_return(v0, v1, [flow[i] for i in sp.days])
    if method == "money":
        return money_return(sp, v0, v1, flow, yearly)
    return chain_return(chain, sp.days)


def gain_over(sp, value, flow):
    v0 = 0.0 if sp.from_zero else value[sp.start]
    return value[sp.end] - v0 - sum(flow[i] for i in sp.days)


# ---------------------------------------------------------------- the same money in an index

def index_position(prices, flow):
    """Value and own money in and out, day by day. Money out never takes more than the position is worth."""
    units, value, own = 0.0, [], []
    for i in range(NDAY):
        f, worth = flow[i], units * prices[i]
        if f < 0 and rounded_off(worth + f, worth) <= 0:
            f, units = -worth, 0.0
        else:
            units += f / prices[i]
        value.append(units * prices[i])
        own.append(f)
    return value, own


@lru_cache(maxsize=None)
def index_prices(ccy, ticker):
    return [price_in(ticker, ccy, d) for d in DAYS]


@lru_cache(maxsize=None)
def index_of(ccy, portfolio, bench):
    return index_position(index_prices(ccy, bench), series(ccy, portfolio).F)


def index_return(ccy, portfolio, bench, sp, method, yearly=True):
    if method == "time":
        p = index_prices(ccy, bench)
        return p[sp.end] / p[sp.start] - 1
    value, own = index_of(ccy, portfolio, bench)
    return returns(sp, value, own, method, yearly=yearly)


def index_gain_for(ccy, money):
    """`money` = {day index: put in (+) or taken out (-)} into SPY. Returns (total gain, value at T)."""
    flow = [money.get(i, 0.0) for i in range(NDAY)]
    value, own = index_position(index_prices(ccy, "SPY"), flow)
    return value[-1] - sum(own), value[-1]


def session_moves(ccy, ticker):
    """(latest start, latest end) and (previous start, previous end) prices of one share, in ccy."""
    newest = newest_price_day(ticker)
    before = newest - DAY
    previous_day = last_bar(ticker, before)[0]  # the day that price belongs to
    end = price_in(ticker, ccy, T)
    mid = price_in(ticker, ccy, before)
    start = price_in(ticker, ccy, previous_day - DAY)
    return (mid, end), (start, mid)


# ---------------------------------------------------------------- 5. falls and risk

def below_high(level, sp, start):
    """How far `level` stands below its high: [(day index, fall, index of the day the high was set)].
    `start` is what it was at the close the span starts from, the first high."""
    high, high_at, out = start, sp.start, []
    for i in sp.days:
        if level[i] > high * (1 + 1e-12):
            high, high_at = level[i], i
        out.append((i, level[i] / high - 1, high_at))
    return out


def investment_falls(chain, sp):
    """The fall: the time-weighted index against its high. None when nothing was held or bought in the span."""
    if chain_return(chain, sp.days) is None:
        return None
    level, levels = 1.0, {}
    for i in sp.days:
        level *= 1 + (chain[i] or 0.0)
        levels[i] = level
    return below_high(levels, sp, 1.0)


def lowest(falls):
    """The day of the deepest fall, the first one of equals."""
    bottom = min(fall for _, fall, _ in falls)
    return next(x for x in falls if x[1] <= bottom + 1e-13)


def back_up(falls):
    """The first day after the deepest fall on which it is over; None when there was none, or it is not over."""
    low_day, deepest, _ = lowest(falls)
    return next((i for i, fall, _ in falls if i > low_day and fall >= -1e-9), None) if deepest < -1e-12 else None


def longest_fall(falls):
    best = run = 0
    for _, fall, _ in falls:
        run = run + 1 if fall < -1e-9 else 0
        best = max(best, run)
    return best


def mean(xs):
    return math.fsum(xs) / len(xs)


def covariance(a, b):
    ma, mb = mean(a), mean(b)
    return math.fsum((x - ma) * (y - mb) for x, y in zip(a, b)) / (len(a) - 1)


def risk(rets, spy, yearly_return, deepest):
    """Section 5. `rets` and `spy` are the same days."""
    out = dict.fromkeys(("volatility", "sharpe", "sortino", "calmar", "beta", "alpha", "correlation"))
    if yearly_return is not None and deepest is not None and deepest < -1e-12:
        out["calmar"] = yearly_return / -deepest
    if len(rets) < 2:
        return out
    m = mean(rets)
    down = math.sqrt(mean([min(x, 0.0) ** 2 for x in rets]) * 365)
    out["sortino"] = m * 365 / down if down else None
    vol = math.sqrt(covariance(rets, rets) * 365)
    out["volatility"] = vol
    out["sharpe"] = m * 365 / vol if vol > 1e-12 else None
    spy_var = covariance(spy, spy)
    if len(rets) >= 4 and spy_var > 1e-24:
        out["beta"] = covariance(rets, spy) / spy_var
        out["alpha"] = (m - out["beta"] * mean(spy)) * 365
        out["correlation"] = covariance(rets, spy) / math.sqrt(covariance(rets, rets) * spy_var) if vol > 1e-12 else None
    return out


def spy_returns(ccy):
    p = index_prices(ccy, "SPY")
    return [0.0] + [p[i] / p[i - 1] - 1 for i in range(1, NDAY)]


# ---------------------------------------------------------------- holdings, cost and lots

def holdings(ccy, basis, portfolio):
    """Per ticker: shares, cost (own and context currency), realized, dividends, sales, lots."""
    out = {}
    for t in tickers_of(portfolio):
        h = {"shares": 0.0, "cost": 0.0, "own": 0.0, "realized": 0.0, "dividends": 0.0, "paid": False, "spent": 0.0,
             "sold_cost": 0.0, "lots": [], "sales": [], "first": None, "last_sale": None}
        for r in LEDGER:
            if r["ticker"] != t or r["action"] not in ("Buy", "Sell", "Dividend"):
                continue
            d, a = r["date"], r["action"]
            own = amount_of(r)
            money = convert(own, r["ccy"], ccy, d)
            if a == "Dividend":
                h["dividends"] += money
                h["paid"] = True
            elif a == "Buy":
                h["first"] = h["first"] or d
                h["shares"] = traded(h["shares"], r)
                h["cost"] += money
                h["own"] += own
                h["spent"] += money
                h["lots"].append({"date": d, "price": r["price"], "bought": r["shares"], "left": r["shares"],
                                  "cost": money, "own": own, "proceeds": 0.0, "takes": [], "emptied": None})
            else:
                removed = sell(h, basis, r, money)
                gain = rounded_off(money - removed, money, removed)
                h["realized"] += gain
                h["sold_cost"] += removed
                h["last_sale"] = d
                h["sales"].append((r, gain))
        out[t] = h
    return out


def sell(h, basis, r, proceeds):
    """Removes cost under the basis and uses up the oldest lots. Returns the cost removed (context currency).
    A sale that leaves nothing removes the whole cost and closes every lot, a rest too small to count included."""
    fifo_cost = fifo_own = 0.0
    remaining = r["shares"]
    for lot in h["lots"]:
        take = min(lot["left"], remaining)
        if take:
            part, share = float(take / lot["bought"]), float(take / r["shares"])
            fifo_cost += lot["cost"] * part
            fifo_own += lot["own"] * part
            lot["left"] -= take
            lot["proceeds"] += proceeds * share
            lot["takes"].append((r["date"], proceeds * share))
            remaining -= take
        if lot["emptied"] is None and not (lot["left"] and r["left"]):
            lot["left"], lot["emptied"] = Fraction(0), r["date"]
    if not r["left"]:
        cost, own = h["cost"], h["own"]
    elif basis == "average":
        fraction = float(r["shares"]) / h["shares"]
        cost, own = h["cost"] * fraction, h["own"] * fraction
    else:
        cost, own = fifo_cost, fifo_own
    h["shares"] = traded(h["shares"], r)
    h["cost"] = rounded_off(h["cost"] - cost, h["cost"])
    h["own"] = rounded_off(h["own"] - own, h["own"])
    return cost


def estimated_dividends(ccy, ticker):
    """F089."""
    total = 0.0
    for when, amount in SYMBOLS[ticker].get("dividends", []):
        d = date.fromisoformat(when)
        if d <= T:
            total += convert(shares_at(ticker, d - DAY) * amount, SYMBOLS[ticker]["currency"], ccy, d)
    return total


def last_year_dividends(ticker):
    """[(date, amount a share)] dated after T - 365 days up to T."""
    pairs = [(date.fromisoformat(d), a) for d, a in SYMBOLS[ticker].get("dividends", [])]
    return [(d, a) for d, a in pairs if T - timedelta(days=365) < d <= T]


def holding_total(ccy, ticker, d):
    """(total gain at d's close, value at d)."""
    gain = 0.0
    for r in LEDGER:
        if r["ticker"] == ticker and r["date"] <= d and r["action"] in ("Buy", "Sell", "Dividend"):
            gain += (-1 if r["action"] == "Buy" else 1) * convert(amount_of(r), r["ccy"], ccy, r["date"])
    held = shares_at(ticker, d)
    value = held * price_in(ticker, ccy, d) if held else 0.0
    return gain + value, value


def holding_period(ccy, ticker, period):
    """F017, F018."""
    if period == "1D":
        start = newest_price_day(ticker) - DAY
    elif period == "ALL":
        start = FIRST - DAY
    else:
        start = period_start(period)
    gain0, value0 = holding_total(ccy, ticker, start)
    gain1, _ = holding_total(ccy, ticker, T)
    bought = sum(convert(amount_of(r), r["ccy"], ccy, r["date"])
                 for r in TRADES if r["ticker"] == ticker and r["action"] == "Buy" and r["date"] > start)
    gain = gain1 - gain0
    return gain, ratio(gain, value0 + bought)


def holding_money(ccy, ticker):
    """{day index: money put into a holding, less what was taken out of it}."""
    money = defaultdict(float)
    for r in LEDGER:
        if r["ticker"] == ticker and r["action"] in ("Buy", "Sell", "Dividend"):
            sign = 1 if r["action"] == "Buy" else -1
            money[INDEX_OF[r["date"]]] += sign * convert(amount_of(r), r["ccy"], ccy, r["date"])
    return money


def holding_index(ccy, ticker):
    """N01: (total gain of the index position, its value)."""
    return index_gain_for(ccy, holding_money(ccy, ticker))


def kind_of(ticker):
    if ticker.endswith(".BKFUND"):
        return "Thai mutual funds"
    if re.search(r"\d\.BK$", ticker):
        return "Thai DRs on US stocks"
    if ticker.endswith("-USD"):
        return "Crypto"
    return "ETFs" if SYMBOLS[ticker].get("kind") == "ETF" else "US stocks"


MODELS = read_json("assumptions.json")


def fair_value(code):
    return valuation(MODELS["stocks"][code], MODELS["horizon"], MODELS["hurdle"])["fair"]


# ---------------------------------------------------------------- 6. the figures

def key(**parts):
    return " ".join(f"{k}={parts[k]}" for k in KEY_ORDER if parts.get(k) is not None)


class Figures(dict):
    def put(self, fid, v, **parts):
        slot = self.setdefault(fid, {})
        k = key(**parts)
        if k in slot:
            raise ValueError(f"{fid} {k} written twice")
        slot[k] = v

    def same(self, fids, v, **parts):
        for fid in fids.split():
            self.put(fid, v, **parts)


def ratio(a, b):
    """None when there is nothing to divide, or to divide by."""
    return a / b if a is not None and b else None


def context(ccy, basis, portfolio):
    out = Figures()
    hold = holdings(ccy, basis, portfolio)
    single_figures(out, ccy, portfolio, hold)
    period_figures(out, ccy, portfolio)
    calendar_figures(out, ccy, portfolio, hold)
    holding_figures(out, ccy, portfolio, hold)
    lot_figures(out, ccy, portfolio, hold)
    transaction_figures(out, ccy, portfolio, hold)
    if portfolio == "Total" and VIEWS:
        view_figures(out, ccy, hold)
        review_figures(out, ccy, hold)
    if portfolio == "Total":
        year_figures(out, ccy)
    if (ccy, basis, portfolio) == ("THB", "average", "Total"):
        chart_figures(out, ccy, portfolio)
    return out


def open_and_closed(hold):
    opened = [t for t, h in hold.items() if h["shares"] > 0]
    return opened, [t for t in hold if t not in opened]


def values_now(ccy, hold):
    return {t: h["shares"] * price_in(t, ccy, T) for t, h in hold.items() if h["shares"] > 0}


def projected(ccy, hold):
    """Projected income a year, per open holding."""
    return {t: convert(h["shares"] * sum(a for _, a in last_year_dividends(t)), SYMBOLS[t]["currency"], ccy, T)
            for t, h in hold.items() if h["shares"] > 0}


def totals(ccy, portfolio, hold):
    """The figures the identity F067 = F059 + F062 + F063 - fee rows + F066 needs."""
    s = series(ccy, portfolio)
    values = values_now(ccy, hold)
    fees = sum(convert(amount_of(r), r["ccy"], ccy, r["date"]) for r in rows_of(portfolio) if r["action"] == "Fee")
    return {
        "value": s.V[-1], "invested": math.fsum(s.F), "gain": s.V[-1] - math.fsum(s.F),
        "cost": sum(hold[t]["cost"] for t in values),
        "unrealized": sum(values[t] - hold[t]["cost"] for t in values),
        "realized": sum(h["realized"] for h in hold.values()),
        "income": sum(convert(amount_of(r), r["ccy"], ccy, r["date"])
                      for r in rows_of(portfolio) if r["action"] in ("Dividend", "Interest")),
        "fees": fees,
        "cash": cash_value(ccy, T) if portfolio == "Total" else 0.0,
        "cash_fx": cash_currency_gain(ccy) if portfolio == "Total" else 0.0,
    }


def single_figures(out, ccy, portfolio, hold):
    s = series(ccy, portfolio)
    total = portfolio == "Total"
    opened, closed = open_and_closed(hold)
    values = values_now(ccy, hold)
    t = totals(ccy, portfolio, hold)
    value, cost = t["value"], t["cost"]
    all_ = span(s, "ALL")

    out.same("F005 F123 F218", value)
    out.put("F317", ratio(value, series(ccy, "Total").V[-1]))
    out.put("F318", len(opened))

    moves = {n: session_moves(ccy, n) for n in opened}
    today = sum(hold[n]["shares"] * (moves[n][0][1] - moves[n][0][0]) for n in opened)
    before = sum(hold[n]["shares"] * (moves[n][1][1] - moves[n][1][0]) for n in opened)
    today_pct = ratio(today, value - today)
    out.put("F006", today, part="amount")
    out.put("F006", today_pct, part="pct")
    out.put("F002", today_pct)
    out.put("F008", before, part="amount")
    out.put("F008", ratio(before, value - today - before), part="pct")

    out.put("F003", t["unrealized"], part="amount")
    out.put("F003", ratio(t["unrealized"], cost), part="pct")
    out.same("F059 F081", t["unrealized"])
    out.put("F082", ratio(t["unrealized"], cost))
    simple_all = returns(all_, s.V, s.F, "simple")
    for fid in ("F004", "F009"):
        out.put(fid, t["gain"], part="amount")
        out.put(fid, simple_all, part="pct")
    out.put("F067", t["gain"])

    spy_value, spy_own = index_of(ccy, portfolio, "SPY")
    out.put("F010", t["gain"] - (spy_value[-1] - math.fsum(spy_own)))
    falls = investment_falls(s.chain, all_)
    out.same("F011 F047 F194", falls and falls[-1][1])
    out.put("F039", spy_value[-1])
    spy_today, spy_before = session_moves(ccy, "SPY")
    move, move_before = spy_today[1] / spy_today[0] - 1, spy_before[1] / spy_before[0] - 1
    w = spy_value[-1] / (1 + move)
    out.put("F040", spy_value[-1] - w, part="today")
    out.put("F040", w - w / (1 + move_before), part="yesterday")
    out.put("F041", spy_value[-1] - math.fsum(spy_own), part="amount")
    out.put("F041", returns(all_, spy_value, spy_own, "simple"), part="pct")
    out.same("F042 F058", t["invested"])
    out.put("F007", move)
    for bench in BENCHES:
        m, m_before = session_moves(ccy, bench)
        worth, own = index_of(ccy, portfolio, bench)
        up, up_before = m[1] / m[0] - 1, m_before[1] / m_before[0] - 1
        start = worth[-1] / (1 + up)
        out.put("F040", worth[-1] - start, bench=bench, part="today")
        out.put("F040", start - start / (1 + up_before), bench=bench, part="yesterday")
        out.put("F041", worth[-1] - math.fsum(own), bench=bench, part="amount")
        out.put("F041", returns(all_, worth, own, "simple"), bench=bench, part="pct")
        out.put("F043", m[1] / m[0] - 1, bench=bench)
        out.put("F044", index_return(ccy, portfolio, bench, all_, "time"), bench=bench)

    out.put("F045", max(s.V[s.first:]))
    out.put("F046", max(s.V[max(s.first, INDEX_OF.get(period_start("1Y"), 0)):]))
    low_day, deepest, high_day = lowest(falls) if falls else (None, None, None)
    fell = deepest is not None and deepest < -1e-12
    out.same("F050 F192", deepest)
    out.put("F049", None if falls is None else low_day - high_day)
    out.put("F193", DAYS[high_day].isoformat() if fell else None, part="from")
    out.put("F193", DAYS[low_day].isoformat() if fell else None, part="to")

    income_year = sum(projected(ccy, hold).values())
    out.put("F051", ratio(income_year, value))
    out.put("F134", ratio(income_year, cost))
    out.put("F054", returns(all_, s.V, s.F, "time", s.timed))
    if CASH_COUNTED:
        out.put("F055", chain_return(s.chain, all_.days))
    whole = money_return(all_, 0.0, s.V[-1], s.F, yearly=False)
    out.put("F056", yearly_rate(whole, all_.D), part="year")
    out.put("F056", whole, part="whole")
    out.put("F057", yearly_rate(index_return(ccy, portfolio, "SPY", all_, "time"), all_.D))

    from_price = sum(convert(hold[n]["shares"] * price(n, T) - hold[n]["own"], SYMBOLS[n]["currency"], ccy, T)
                     for n in opened)
    out.put("F060", from_price)
    out.put("F061", t["unrealized"] - from_price)
    out.put("F062", t["realized"])
    out.put("F063", t["income"])
    out.put("F064", sum(estimated_dividends(ccy, n) for n in hold if not hold[n]["paid"]))
    out.put("F065", sum(convert(r["comm"], r["ccy"], ccy, r["date"]) for r in rows_of(portfolio) if r["action"] in ("Buy", "Sell")), part="trade")
    if total:
        out.put("F065", t["fees"], part="account")
    if total:
        out.put("F066", t["cash_fx"])
        out.put("F125", t["cash"])
        out.put("F126", ratio(t["cash"], value))

    by_company = defaultdict(float)
    for n in opened:
        by_company[company(n)] += values[n]
    holdings_value = sum(by_company.values())
    shares = sorted((v / holdings_value for v in by_company.values() if v), reverse=True)
    out.put("F127", ratio(1, sum(x * x for x in shares)))
    for fid, largest in (("F128", 1), ("F129", 3), ("F130", 5)):
        out.put(fid, sum(shares[:largest]) if shares else None)

    out.same("F132 F143", income_year)
    out.same("F135 F144", income_year / 12)
    out.put("F136", income_year / 365)

    daily_figures(out, [s.chain[i] for i in all_.days if s.held_before[i]])

    lots = [(n, lot) for n, h in hold.items() for lot in h["lots"]]
    results = [lot_result(ccy, n, lot) for n, lot in lots]
    out.put("F202", len(results))
    out.put("F203", ratio(sum(r["gain"] > 0 for r in results), len(results)))
    judged = [r["vs_pct"] for r in results if r["vs_pct"] is not None]
    out.put("F204", ratio(sum(x > 0 for x in judged), len(judged)))
    out.put("F205", sum(r["gain"] for r in results))

    done = [rounded_off(hold[n]["realized"], hold[n]["spent"]) for n in closed]
    wins, losses = [x for x in done if x > 0], [x for x in done if x < 0]
    out.put("F105", ratio(len(wins), len(done)))
    out.put("F106", ratio(sum(wins), len(wins)))
    out.put("F107", ratio(sum(losses), len(losses)))
    out.put("F108", ratio(sum(wins), -sum(losses)))
    out.put("F109", max(wins) if wins else None)
    out.put("F110", min(losses) if losses else None)
    sold_cost = sum(hold[n]["sold_cost"] for n in closed)
    out.put("F112", sum(done))
    out.put("F113", ratio(sum(done), sold_cost))
    out.put("F114", sold_cost)

    out.put("F078", sum(values.values()))
    out.put("F079", ratio(sum(values.values()), value))
    out.put("F080", today, part="amount")
    out.put("F083", sum(hold[n]["realized"] for n in opened))
    table_totals(out, ccy, hold, values, today, today_pct, value, t["cash"])
    for period in PERIODS + ("1D",):
        out.put("F019", sum(holding_period(ccy, n, period)[0] for n in opened), period=period)


RISK_IDS = {"sharpe": "F177 F186", "sortino": "F178 F187", "calmar": "F179 F191", "volatility": "F180 F185",
            "beta": "F181 F189", "alpha": "F182 F190", "correlation": "F340"}
AGAINST_SPY = ("beta", "alpha", "correlation")


def fall_figures(out, falls, **parts):
    """The deepest fall of a period and its days, for the investments or for the index. `falls` is None where there is none to measure."""
    low_day, deepest, high_day = lowest(falls) if falls else (None, None, None)
    fell, back = bool(falls) and deepest < -1e-12, back_up(falls) if falls else None
    out.same("F174 F188" if "bench" not in parts else "F174", deepest, **parts)
    out.put("F175", falls and falls[-1][1], **parts)
    out.put("F176", falls and longest_fall(falls), **parts)
    out.put("F049", None if falls is None else low_day - high_day, **parts)
    out.put("F338", None if back is None else back - low_day, **parts)
    for part, day in (("from", high_day), ("to", low_day)):
        out.put("F193", DAYS[day].isoformat() if fell else None, part=part, **parts)


def daily_figures(out, rets, **parts):
    """The best and the worst day, and how often a day that moved ended up."""
    moved = [x for x in rets if abs(x) > 1e-12]
    out.put("F196", max(rets, default=None), **parts)
    out.put("F197", min(rets, default=None), **parts)
    out.put("F199", ratio(sum(x > 0 for x in moved), len(moved)), **parts)


def period_figures(out, ccy, portfolio):
    s = series(ccy, portfolio)
    spy = spy_returns(ccy)
    spy_p = index_prices(ccy, "SPY")
    spy_value, spy_own = index_of(ccy, portfolio, "SPY")
    for period in PERIODS:
        sp = span(s, period)
        gain = gain_over(sp, s.V, s.F) if sp else None
        out.same("F069 F166", gain, period=period)
        out.put("F071", gain_over(sp, spy_value, spy_own) if sp else None, period=period)

        for method in METHODS:
            mine = returns(sp, s.V, s.F, method, s.timed) if sp else None
            out.put("F154", mine, period=period, method=method)
            for bench in BENCHES:
                theirs = index_return(ccy, portfolio, bench, sp, method) if sp else None
                out.put("F154", theirs, period=period, method=method, bench=bench)
        out.put("F070", out["F154"][key(period=period, method="simple")], period=period)
        out.put("F072", out["F154"][key(period=period, method="simple", bench="SPY")], period=period)
        timed = out["F154"][key(period=period, method="time")]
        out.same("F165 F184", timed, period=period)
        for bench in BENCHES:
            theirs = out["F154"][key(period=period, method="time", bench=bench)]
            out.put("F167", theirs, period=period, bench=bench)
            out.put("F168", None if timed is None else timed - theirs, period=period, bench=bench)
            for method in METHODS:
                a, b = (out["F154"][key(period=period, method=method, bench=x)] for x in (None, bench))
                out.put("F168", None if a is None or b is None else a - b, period=period, method=method, bench=bench)

        mine, theirs = dict.fromkeys(RISK_IDS), dict.fromkeys(RISK_IDS)
        falls = spy_falls = None
        days = []
        if sp:
            falls, spy_falls = investment_falls(s.chain, sp), below_high(spy_p, sp, spy_p[sp.start])
            deepest = min(f for _, f, _ in falls) if falls else None
            days = [i for i in sp.days if s.held_before[i]]
            spy_rets = [spy[i] for i in days]
            yearly = spy_yearly = None
            if sp.D >= 181:
                yearly = None if timed is None else (1 + timed) ** (365 / sp.D) - 1
                spy_yearly = (spy_p[sp.end] / spy_p[sp.start]) ** (365 / sp.D) - 1
            spy_deepest = min(f for _, f, _ in spy_falls)
            mine = risk([s.chain[i] for i in days], spy_rets, yearly, deepest)
            theirs = risk(spy_rets, spy_rets, spy_yearly, spy_deepest)
            if sp.D < 181:
                for name in ("volatility", "sharpe", "sortino", "calmar", "alpha"):
                    mine[name] = theirs[name] = None
        fall_figures(out, falls, period=period)
        fall_figures(out, spy_falls, period=period, bench="SPY")
        daily_figures(out, [s.chain[i] for i in days], period=period)
        daily_figures(out, [spy[i] for i in days], period=period, bench="SPY")
        for name, ids in RISK_IDS.items():
            out.same(ids, mine[name], period=period)
            if name not in AGAINST_SPY:
                out.same(ids, theirs[name], period=period, bench="SPY")

    all_ = span(s, "ALL")
    for method in METHODS:
        for bench in (None,) + BENCHES:
            r = out["F154"][key(period="ALL", method=method, bench=bench)]
            if method != "money" or all_.D < 365:  # from 365 days on, money is already a yearly rate
                r = yearly_rate(r, all_.D)
            out.put("F155", r, method=method, bench=bench)
    for bench in BENCHES:
        values, own = index_of(ccy, portfolio, bench)
        out.put("F162", values[-1], bench=bench)
        out.put("F163", s.V[-1] - math.fsum(s.F) - (values[-1] - math.fsum(own)), bench=bench)


def month_of(d):
    return f"{d.year}-{d.month:02d}"


def quarter_of(d):
    return f"{d.year}-Q{(d.month - 1) // 3 + 1}"


def year_of(d):
    return str(d.year)


def calendar_span(s, days):
    """From the close of the last day before the first of `days` (the first one from zero) to the last."""
    start = days[0] - DAY
    return Span(s, start if start >= DAYS[s.first] else None, days[-1])


def buckets(s, name_of):
    out = defaultdict(list)
    for d in DAYS[s.first:]:
        out[name_of(d)].append(d)
    return out


def calendar_figures(out, ccy, portfolio, hold):
    s = series(ccy, portfolio)
    spy_value, spy_own = index_of(ccy, portfolio, "SPY")
    for name_of in (month_of, quarter_of, year_of):
        for row, days in buckets(s, name_of).items():
            sp = calendar_span(s, days)
            for method in METHODS:
                mine = returns(sp, s.V, s.F, method, s.timed, yearly=False)
                theirs = index_return(ccy, portfolio, "SPY", sp, method, yearly=False)
                out.put("F158", mine, row=row, method=method)
                out.put("F159", theirs, row=row, method=method)
                both = mine is not None and theirs is not None
                out.put("F160", mine - theirs if both else None, row=row, method=method)
                if method == "time" and name_of is not quarter_of:
                    out.put("F172" if name_of is month_of else "F173", mine, row=row)

    for fid, name_of in (("F170", month_of), ("F171", year_of)):
        sold = defaultdict(float)
        for h in hold.values():
            for r, gain in h["sales"]:
                sold[name_of(r["date"])] += gain
        for row, gain in sorted(sold.items()):
            out.put(fid, gain, row=row)

    # F073: recent days, weeks and months
    today = INDEX_OF[T]
    for k in range(7):
        d = T - k * DAY
        if today - k >= s.first:
            out.put("F073", chain_return(s.timed, [today - k]), row=d.isoformat(), view="day")
        end = T - timedelta(days=7 * k)
        days = [i for i in range(today - 7 * k - 6, today - 7 * k + 1) if i >= s.first]
        if days:
            out.put("F073", chain_return(s.timed, days), row=end.isoformat(), view="week")
        row = month_of(shift_months(T.replace(day=1), -k))
        days = [INDEX_OF[d] for d in buckets(s, month_of).get(row, [])]
        if days:
            out.put("F073", chain_return(s.timed, days), row=row, view="month")


def holding_figures(out, ccy, portfolio, hold):
    s = series(ccy, portfolio)
    total = portfolio == "Total"
    opened, closed = open_and_closed(hold)
    values = values_now(ccy, hold)
    value = s.V[-1]
    cash = cash_value(ccy, T) if total else 0.0
    cost_sum = sum(hold[n]["cost"] for n in opened) + cash
    income = projected(ccy, hold)
    income_year = sum(income.values())

    if total:
        out.put("F028", cash, row="Cash")
        weight, cost_weight = ratio(cash, value), ratio(cash, cost_sum)
        out.put("F021", weight, row="Cash")
        out.put("F032", cash, row="Cash")
        out.put("F030", cost_weight, row="Cash")
        out.put("F031", None if None in (weight, cost_weight) else weight - cost_weight, row="Cash")

    for n in opened:
        h, v = hold[n], values[n]
        own_price = price(n, T)
        unrealized = v - h["cost"]
        (start, end), _ = session_moves(ccy, n)
        move, move_pct = h["shares"] * (end - start), end / start - 1
        for fid in ("F028", "F078", "F094", "F250"):
            out.put(fid, v, row=n)
        out.same("F021 F079", v / value, row=n)
        out.same("F022 F077", own_price, row=n)
        out.same("F023 F076 F249", h["own"] / h["shares"], row=n)
        out.same("F029 F075", h["shares"], row=n)
        out.put("F026", move, row=n)
        out.put("F080", move, row=n, part="amount")
        out.put("F024", move_pct, row=n)
        out.put("F080", move_pct, row=n, part="pct")
        out.same("F027 F081", unrealized, row=n)
        out.same("F086 F251", unrealized, row=n, part="amount")
        out.same("F025 F082", ratio(unrealized, h["cost"]), row=n)
        out.same("F086 F251", ratio(unrealized, h["cost"]), row=n, part="pct")
        from_price = convert(h["shares"] * own_price - h["own"], SYMBOLS[n]["currency"], ccy, T)
        out.put("F252", from_price, row=n, part="price")
        out.put("F252", unrealized - from_price, row=n, part="currency")
        out.same("F032 F085", h["cost"], row=n)
        cost_weight = ratio(h["cost"], cost_sum)
        out.put("F030", cost_weight, row=n)
        out.put("F031", None if cost_weight is None else v / value - cost_weight, row=n)
        out.same("F033 F087 F083", h["realized"], row=n)
        estimate = estimated_dividends(ccy, n)
        out.put("F034", h["dividends"], row=n, part="recorded")
        out.put("F034", estimate, row=n, part="estimate")
        out.put("F089", estimate, row=n)
        gain = unrealized + h["realized"] + h["dividends"]
        out.same("F035 F084", gain, row=n)
        out.put("F036", ratio(gain, h["spent"]), row=n)
        for period in PERIODS + ("1D",):
            amount, pct = holding_period(ccy, n, period)
            out.put("F017", amount, row=n, period=period)
            out.put("F018", pct, row=n, period=period)

        since = T - timedelta(days=365)
        closes = [c for d, c, _ in BARS[n] if d >= since] + [own_price]
        out.put("F037", min(closes), row=n, part="low")
        out.put("F037", max(closes), row=n, part="high")
        out.put("F038", own_price / max(closes) - 1, row=n)

        code = company(n)
        if code in MODELS.get("stocks", {}):
            close, fair = last_bar(code, T)[1], fair_value(code)
            out.put("F091", close, row=n)
            out.put("F092", fair, row=n)
            out.put("F093", fair / close - 1, row=n)
            out.put("F095", v * fair / close, row=n)

        paid = last_year_dividends(n)
        if paid:
            out.put("F147", sum(a for _, a in paid), row=n)
            out.put("F150", income[n], row=n)
            out.put("F151", income[n] / v, row=n)
            out.put("F152", ratio(income[n], h["cost"]), row=n)
            out.put("F137", ratio(income[n], income_year), row=n)

    for n in closed:
        h = hold[n]
        out.put("F112", h["realized"], row=n)
        out.put("F113", ratio(h["realized"], h["sold_cost"]), row=n)
        out.put("F114", h["sold_cost"], row=n)
        out.put("F117", (h["last_sale"] - h["first"]).days, row=n)
        out.put("F034", h["dividends"], row=n, part="recorded")
        out.put("F084", h["realized"] + h["dividends"], row=n)

    by_company = defaultdict(float)
    for n, h in hold.items():
        out.put("F253", h["realized"], row=n)
        out.put("F254", estimated_dividends(ccy, n), row=n)
        gain = values.get(n, 0.0) - h["cost"] + h["realized"] + h["dividends"]
        by_company[company(n)] += gain
        index_gain, index_value = holding_index(ccy, n)
        out.put("N01", gain, row=n, part="gain")
        out.put("N01", index_gain, row=n, part="index")
        out.put("N01", gain - index_gain, row=n, part="gap")
        out.put("N01", index_value, row=n, part="value")
        out.put("F332", gain - index_gain, row=n, part="amount")
        out.put("F332", ratio(gain - index_gain, h["spent"]), row=n, part="pct")
    for code, gain in sorted(by_company.items()):
        out.put("F169", gain, row=code)

    income_figures(out, ccy, portfolio, hold)
    allocation_figures(out, ccy, portfolio, hold, values, cash)
    look_figures(out, values)


def income_figures(out, ccy, portfolio, hold):
    """F139 to F142."""
    months = [month_of(shift_months(T.replace(day=1), k)) for k in range(12)]
    by_month = dict.fromkeys(months, 0.0)
    due_rows = defaultdict(float)
    for n, h in hold.items():
        if h["shares"] <= 0:
            continue
        cells = defaultdict(float)
        for d, a in last_year_dividends(n):
            due = shift_months(d, 12)
            amount = convert(h["shares"] * a, SYMBOLS[n]["currency"], ccy, T)
            column = month_of(due) if month_of(due) in by_month else months[0]
            cells[column] += amount
            by_month[column] += amount
            for name_of in (month_of, quarter_of, year_of):
                due_rows[name_of(due)] += amount
        for column, amount in sorted(cells.items()):
            out.put("F141", amount, row=n, view=column)
    for column, amount in by_month.items():
        out.put("F142", amount, view=column)
    for row, amount in sorted(due_rows.items()):
        out.put("F140", amount, row=row)
    received = defaultdict(float)
    for r in rows_of(portfolio):
        if r["action"] == "Dividend":
            for name_of in (month_of, quarter_of, year_of):
                received[name_of(r["date"])] += convert(amount_of(r), r["ccy"], ccy, r["date"])
    for row, amount in sorted(received.items()):
        out.put("F139", amount, row=row)


def table_totals(out, ccy, hold, values, today, today_pct, value, cash):
    """The last line of the holdings table: every holding, and the cash where there is any."""
    spent, cost = sum(hold[n]["spent"] for n in values), sum(hold[n]["cost"] for n in values)
    unrealized = sum(values.values()) - cost
    out.put("F028", sum(values.values()) + cash)
    weight, cost_weight = ratio(sum(values.values()) + cash, value), ratio(cost + cash, cost + cash)
    out.put("F021", weight)
    out.put("F032", cost + cash)
    out.put("F030", cost_weight)
    out.put("F031", None if None in (weight, cost_weight) else weight - cost_weight)
    out.put("F026", today)
    out.put("F024", today_pct)
    out.put("F027", unrealized)
    out.put("F025", ratio(unrealized, cost))
    out.put("F033", sum(hold[n]["realized"] for n in values))
    out.put("F034", sum(hold[n]["dividends"] for n in values), part="recorded")
    out.put("F034", sum(estimated_dividends(ccy, n) for n in values), part="estimate")
    gains = {n: v - hold[n]["cost"] + hold[n]["realized"] + hold[n]["dividends"] for n, v in values.items()}
    out.put("F035", sum(gains.values()))
    out.put("F036", ratio(sum(gains.values()), spent))
    gap = sum(gain - holding_index(ccy, n)[0] for n, gain in gains.items())
    out.put("F332", gap, part="amount")
    out.put("F332", ratio(gap, spent), part="pct")
    modelled = [n for n in values if company(n) in MODELS.get("stocks", {})]
    worth = sum(values[n] for n in modelled)
    fair = sum(values[n] * fair_value(company(n)) / last_bar(company(n), T)[1] for n in modelled) if modelled else None
    out.put("F094", worth)
    out.put("F095", fair)
    out.put("F093", None if not worth else fair / worth - 1)
    out.put("F341", ratio(worth, value))


def broker_of(row):
    """Its name when it is one of BROKERS: from the row's Broker, or for a row without one the first word of its Note."""
    words = row["broker"] or (row["note"].split(" ") or [""])[0]
    return next((name for name in BROKERS if name.lower() == words.strip(" ;,").lower()), "Not recorded")


def shares_by_broker(ticker):
    """{broker: the part of a holding that is there}. What a broker sells comes out of what it has; more than that comes out of nowhere else."""
    there = defaultdict(float)
    for r in TRADES:
        if r["ticker"] == ticker:
            sign = 1 if r["action"] == "Buy" else -1
            name = broker_of(r)
            there[name] = max(0.0, there[name] + sign * float(r["shares"]))
            if not r["left"]:
                there.clear()
    whole = sum(there.values())
    return {name: n / whole for name, n in there.items() if n > 1e-9 * whole}


def allocation_figures(out, ccy, portfolio, hold, values, cash):
    """F118, F121, F122, and F335 to F337."""
    items = []  # (row, groups by grouping, amounts by metric)
    for n, v in values.items():
        gain = rounded_off(v - hold[n]["cost"], v, hold[n]["cost"])
        kind = kind_of(n)
        groups = {k: {name: 1.0} for k, name in {**classify(n, company(n), kind), "kind": kind, "currency": SYMBOLS[n]["currency"]}.items()}
        groups["broker"] = shares_by_broker(n)
        items.append((n, groups, {"value": v, "cost": hold[n]["cost"], "gain": gain, "loss": -gain}))
    if cash > 0:
        groups = {k: {"Cash": 1.0} for k in ("sector", "industry", "country", "kind", "broker")}
        groups["currency"] = {" + ".join(c for c in ("THB", "USD") if CASH[T][c]): 1.0}
        items.append(("Cash", groups, {"value": cash, "cost": cash, "gain": 0.0, "loss": 0.0}))
    for metric in ("value", "cost", "gain", "loss"):
        rows = [(row, groups, amounts[metric]) for row, groups, amounts in items if amounts[metric] > 0]
        whole = sum(a for _, _, a in rows)
        for row, _, a in rows:
            out.put("F118", a / whole, row=row, part=metric)
            out.put("F335", a, row=row, part=metric)
        for view in ("sector", "industry", "country", "kind", "currency", "broker"):
            grouped = defaultdict(float)
            for row, groups, a in rows:
                for group, part in groups[view].items():
                    grouped[group] += a * part
                    out.put("F336", a * part, row=f"{group}|{row}", view=view, part=metric)
                    out.put("F337", a * part / whole, row=f"{group}|{row}", view=view, part=metric)
            for group, a in sorted(grouped.items()):
                out.put("F121", a, row=group, view=view, part=metric)
                out.put("F122", a / whole, row=group, view=view, part=metric)


def inside_of(fund):
    """{company: part of the fund} from the invented lists, in fractions; None for a fund without a list."""
    if not (MAIN / "lists").exists():
        return None
    page = (MAIN / "lists/world.html").read_text(encoding="utf-8")
    held = json.loads(page[page.index("["):page.rindex("]") + 1])
    world = defaultdict(Fraction)
    for x in held:
        if x["as_of_date"] == max(y["as_of_date"] for y in held) and x["security_ticker"] != "Cash&Other":
            world[{"GOOGL": "GOOG", "BRK.B": "BRK-B"}.get(x["security_ticker"], x["security_ticker"])] += Fraction(x["weight_pct"]) / 100
    if fund == "VT":
        return world
    if fund != FUND:
        return None
    raw = (MAIN / "lists/demoeq.pdf").read_bytes()
    words = re.findall(r"Td \((.*)\) Tj", zlib.decompress(raw[raw.index(b"stream\n") + 7:raw.index(b"\nendstream")]).decode())
    own = {name: Fraction(weight) / 100 for name, weight in zip(words[1::2], words[2::2])}
    parts = {c: p * own["Demo World Fund \\(A\\)"] for c, p in world.items()}
    parts["NVDA"] += own["NVIDIA Corporation"]                 # the list gives names only: this one is NVDA in the other list
    return parts | {"Demo Robots Ltd": own["Demo Robots Ltd"]}


def look_figures(out, values):
    """F391 to F396: each fund replaced by what it holds."""
    whole, direct, through, unnamed = sum(values.values()), defaultdict(float), defaultdict(float), 0.0
    for n, v in values.items():
        parts = inside_of(n)
        if parts is None:
            direct[company(n)] += v
            continue
        named = float(sum(parts.values()))
        out.put("F391", v, row=n)
        out.put("F392", named, row=n)
        unnamed += v * (1 - named)
        for c, p in parts.items():
            through[c] += v * float(p)
    order = sorted({*direct, *through}, key=lambda c: (-(direct[c] + through[c]), c))
    listed = [c for i, c in enumerate(order) if i < 20 or direct[c] > 0]
    lines = [(c, direct[c], through[c]) for c in listed]
    rest = [c for c in order if c not in listed]
    if rest:
        lines.append(("Others", 0.0, sum(through[c] for c in rest)))
    if unnamed:
        lines.append(("Not named", 0.0, unnamed))
    for row, own, inside in lines:
        out.put("F393", own, row=row)
        out.put("F394", inside, row=row)
        out.put("F395", own + inside, row=row)
        out.put("F396", (own + inside) / whole, row=row)


def lot_result(ccy, ticker, lot):
    """One purchase: its gain, and that against the same money in the index."""
    left_value = float(lot["left"]) * price_in(ticker, ccy, T)
    gain = rounded_off(lot["proceeds"] + left_value - lot["cost"], lot["proceeds"], left_value, lot["cost"])
    money = defaultdict(float)
    money[INDEX_OF[lot["date"]]] += lot["cost"]
    for d, proceeds in lot["takes"]:
        money[INDEX_OF[d]] -= proceeds
    index_gain, _ = index_gain_for(ccy, money)
    vs = rounded_off(gain - index_gain, lot["proceeds"], left_value, lot["cost"])
    return {"gain": gain, "vs": vs, "vs_pct": ratio(vs, lot["cost"])}


def lot_figures(out, ccy, portfolio, hold):
    for n, h in hold.items():
        on_day = Counter(lot["date"] for lot in h["lots"])
        for lot in h["lots"]:
            if on_day[lot["date"]] > 1:
                continue  # one key cannot name two purchases
            row = f"{n}|{lot['date']}"
            r = lot_result(ccy, n, lot)
            out.put("F208", lot["price"], row=row)
            out.put("F209", lot["left"], row=row, part="left")
            out.put("F209", lot["bought"], row=row, part="bought")
            out.put("F210", lot["cost"], row=row)
            out.put("F211", r["gain"], row=row)
            out.put("F212", ratio(r["gain"], lot["cost"]), row=row)
            out.put("F213", r["vs"], row=row, part="amount")
            out.put("F213", r["vs_pct"], row=row, part="pct")
            out.put("F214", ((lot["emptied"] or T) - lot["date"]).days, row=row)
            if lot["left"] > 0:
                a_share = lot["own"] / float(lot["bought"])
                out.put("F258", lot["left"], row=row)
                out.put("F259", a_share, row=row)
                out.put("F260", price(n, T) / a_share - 1 if a_share else None, row=row)
                out.put("F261", (T - lot["date"]).days, row=row)


def transaction_figures(out, ccy, portfolio, hold):
    realized = {id(r): gain for h in hold.values() for r, gain in h["sales"]}
    rows = rows_of(portfolio)
    if portfolio == "Total":
        rows = rows + [{**g, "ticker": "", "action": "DEPOSIT" if g["amount"] > 0 else "WITHDRAW",
                        "price": abs(g["amount"]), "gap": True} for g in GAPS]
    names = [f"{r['date']}|{r['ticker']}|{r['action'].upper()}|{r['ccy']}" for r in rows]
    times = Counter(names)
    for row, r in zip(names, rows):
        if times[row] > 1:
            continue  # one key cannot name two rows
        a = r["action"]
        if a in ("Buy", "Sell"):
            out.put("F237", r["typed_shares"], row=row)
            out.put("F238", r["typed_price"], row=row)
        if a in ("Buy", "Sell", "Dividend", "Interest"):
            out.put("F239", r["typed_comm"], row=row)
        amount = r["price"] if r.get("gap") else amount_of(r)
        out.put("F240", convert(amount, r["ccy"], ccy, r["date"]), row=row)
        if a == "Sell":
            out.put("F241", realized[id(r)], row=row)


# ----- the holding view and Reviews

def days_of(ticker):
    """The first day of a holding, every day it was bought or sold, and T."""
    return sorted({T, *(r["date"] for r in TRADES if r["ticker"] == ticker)})


def day_by_day(ccy, ticker):
    """F324 and F325 on every day since the first purchase: {day: (total gain, that of the same money in SPY, price)}."""
    money = holding_money(ccy, ticker)
    value, own = index_position(index_prices(ccy, "SPY"), [money.get(i, 0.0) for i in range(NDAY)])
    out, put_in = {}, 0.0
    for i, d in enumerate(DAYS):
        put_in += own[i]
        if d >= days_of(ticker)[0]:
            out[d] = (holding_total(ccy, ticker, d)[0], value[i] - put_in, price(ticker, d))
    return out


def view_figures(out, ccy, hold):
    """F323 and F324, for everything ever held."""
    for n, h in hold.items():
        out.put("F323", sum(convert(r["comm"], r["ccy"], ccy, r["date"]) for r in TRADES if r["ticker"] == n), row=n)
        days = day_by_day(ccy, n)
        for d in days_of(n):
            out.put("F324", days[d][0], row=f"{n}|{d}")
            out.put("F324", days[d][1], row=f"{n}|{d}", bench="SPY")


def last_review():
    """The day the newest review in the journal was made, or a week before T."""
    made = [date.fromisoformat(e["date"]) for e in read_json("journal.json") or () if e["type"] == "review"]
    return max((d for d in made if d <= T), default=T - timedelta(days=7))


def cases(memos, tickers):
    """{ticker held: (its row in F330, what it rests on in F328)}."""
    named = {t: code for code, memo in memos.items() for t in re.findall(r"[A-Z][A-Z0-9.-]*", memo.get("held_as") or "")}
    out = {}
    for n in tickers:
        code = named.get(n) or company(n)
        memo = memos.get(code)
        if memo:
            rests_on = "no_memo" if not memo["thesis"] else {"Shown": "shown", "Contradicted": "contradicted"}.get(memo["power"], "unproven")
        elif kind_of(n) in ("US stocks", "Thai DRs on US stocks"):
            rests_on = "no_memo"
        else:
            code, rests_on = n, "unneeded"
        out[n] = (code, rests_on)
    return out


def review_figures(out, ccy, hold):
    """F326, and F327, F328 and F330 when there is a memo file."""
    s = series(ccy, "Total")
    sp = Span(s, last_review())
    added = math.fsum(s.F[i] for i in sp.days)
    change = s.V[-1] - (0.0 if sp.from_zero else s.V[sp.start])
    out.put("F326", change, part="change")
    out.put("F326", added, part="added")
    out.put("F326", change - added, part="gain")

    file = read_json("theses.json")
    if not file:
        return
    values, total = values_now(ccy, hold), s.V[-1]
    fund = file["index_default"]["held_as"].split()
    out.put("F327", ratio(sum(v for n, v in values.items() if n in fund), total))
    of_memo, resting = defaultdict(float), defaultdict(float)
    for n, (row, rests_on) in cases(file["stocks"], values).items():
        of_memo[row] += values[n]
        resting[rests_on] += values[n]
    if cash_value(ccy, T) > 0:
        resting["cash"] = cash_value(ccy, T)
    for row, v in sorted(of_memo.items()):
        out.put("F330", ratio(v, total), row=row)
    for row, v in sorted(resting.items()):
        out.put("F328", ratio(v, total), row=row)


# ----- the Year in review

def own_gain(ccy, ticker, sp, year):
    """A holding's gain in a year, dividends left out: (from its price, from its currency). What was held when the year began was bought at that day's close;
    a sale takes its share of the average cost. The price's part is the gain in the holding's own currency, at the rate of the day of the sale or of the last day."""
    home, shares = SYMBOLS[ticker]["currency"], 0.0
    own = money = by_price = whole = 0.0
    if not sp.from_zero:
        start = DAYS[sp.start]
        shares = shares_at(ticker, start)
        own, money = (shares * price_in(ticker, c, start) if shares else 0.0 for c in (home, ccy))
    for r in TRADES:
        if r["ticker"] != ticker or r["date"].year != year:
            continue
        d, a = r["date"], convert(amount_of(r), r["ccy"], home, r["date"])
        if r["action"] == "Buy":
            own, money = own + a, money + convert(a, home, ccy, d)
        else:
            part = 1.0 if not r["left"] else float(r["shares"]) / shares
            by_price += convert(a - own * part, home, ccy, d)
            whole += convert(a, home, ccy, d) - money * part
            own, money = own * (1 - part), money * (1 - part)
        shares = traded(shares, r)
    if shares:
        by_price += convert(shares * price_in(ticker, home, DAYS[sp.end]) - own, home, ccy, DAYS[sp.end])
        whole += shares * price_in(ticker, ccy, DAYS[sp.end]) - money
    return by_price, whole - by_price


def journal_of(year):
    """(breakers fired, acted on, days in between, purchases without a memo) of a year; None when the journal had not begun."""
    log = sorted(read_json("journal.json") or (), key=lambda e: e["date"])
    if not log or log[0]["date"][:4] > str(year):
        return None
    began, fired, acted, waits = date.fromisoformat(log[0]["date"]), 0, 0, []
    acts, used = [e for e in log if e["type"] == "acted"], []
    for e in log:
        if e["type"] != "breaker_fired":
            continue
        answer = next((a for a in acts if a["ticker"] == e["ticker"] and a["date"] >= e["date"] and len({a.get("breaker"), e.get("breaker")} - {None, ""}) < 2), None)
        used.append(id(answer))
        if e["date"][:4] == str(year):
            fired, acted = fired + 1, acted + bool(answer)
            waits += [(date.fromisoformat(answer["date"]) - date.fromisoformat(e["date"])).days] if answer else []
    alone = sum(a["date"][:4] == str(year) for a in acts if id(a) not in used)          # acted on without an entry that says when it fired
    memos = [(company(e["ticker"]), date.fromisoformat(e["date"])) for e in log if e["type"].startswith("memo_")]
    bare = [r for r in TRADES if r["action"] == "Buy" and r["date"].year == year and r["date"] >= began and kind_of(r["ticker"]) in ("US stocks", "Thai DRs on US stocks")
            and not any(c == company(r["ticker"]) and timedelta(0) <= r["date"] - d <= timedelta(days=90) for c, d in memos)]
    return fired + alone, acted + alone, ratio(sum(waits), len(waits)), len(bare)


def year_figures(out, ccy):
    """F370 to F390: each calendar year of the Total."""
    s = series(ccy, "Total")
    for row, days in buckets(s, year_of).items():
        year, sp = int(row), calendar_span(s, days)
        inside = [r for r in rows_of("Total") if r["date"].year == year]
        amounts = lambda *actions: math.fsum(convert(amount_of(r), r["ccy"], ccy, r["date"]) for r in inside if r["action"] in actions)
        before = 0.0 if sp.from_zero else s.V[sp.start]
        added = math.fsum(s.F[i] for i in sp.days)
        out.put("F370", s.V[sp.end], row=row)
        gained = simple_return(before, s.V[sp.end], [added])
        if gained is None or abs(gained) >= 0.0005:
            out.put("F371", gained, row=row)                        # anything less is said to be neither up nor down
        money = [0.0 if i < sp.start else s.F[i] for i in range(NDAY)]
        if not sp.from_zero:
            money[sp.start] = before                                # all that was there is bought at that day's close
        same, own = index_position(index_prices(ccy, "SPY"), money)
        out.put("F372", same[sp.end], row=row)
        ahead = (s.V[sp.end] - before - added) - (same[sp.end] - math.fsum(own[:sp.end + 1]))
        if abs(ahead) >= 0.0005 * max(same[sp.start:sp.end + 1]):
            out.put("F373", ahead, row=row)                         # anything less is said to be level
        parts = [own_gain(ccy, n, sp, year) for n in TICKERS]
        out.put("F374", added, row=row)
        out.put("F375", math.fsum(p for p, _ in parts), row=row)
        out.put("F376", math.fsum(c for _, c in parts) + cash_currency_gain(ccy, year), row=row)
        out.put("F377", amounts("Dividend", "Interest"), row=row)
        out.put("F378", -amounts("Fee"), row=row)
        out.put("F389", before, row=row)

        falls = investment_falls(s.chain, sp)
        low, deepest, high = lowest(falls) if falls else (0, 0.0, 0)
        if deepest < 0:
            out.put("F379", deepest, row=row)
            for part, action in (("bought", "Buy"), ("sold", "Sell")):
                out.put("F380", sum(r["action"] == action and DAYS[high] < r["date"] <= DAYS[low] for r in inside), row=row, part=part)

        gains, weights = {}, {}
        for n in TICKERS:
            (g0, v0), (g1, v1) = (0.0, 0.0) if sp.from_zero else holding_total(ccy, n, DAYS[sp.start]), holding_total(ccy, n, DAYS[sp.end])
            if v0 or any(r["ticker"] == n for r in inside):
                gains[n] = g1 - g0
            if v0 or v1:
                weights[n] = (v0, v1)
        weights["Cash"] = tuple(0.0 if i is None else cash_value(ccy, DAYS[i]) for i in (None if sp.from_zero else sp.start, sp.end))
        won = sorted((g for g in gains.values() if g > 0.005), reverse=True)
        out.put("F381", ratio(sum(won[:3]), sum(won)), row=row)
        out.put("F382", min((g for g in gains.values() if g < -0.005), default=None), row=row)
        for n, g in gains.items():
            out.put("F387", g, row=f"{row}|{n}")
        for n, (v0, v1) in weights.items():
            out.put("F388", None if sp.from_zero else ratio(v0, before), row=f"{row}|{n}", part="start")
            out.put("F388", ratio(v1, s.V[sp.end]), row=f"{row}|{n}", part="end")

        bought = {r["ticker"] for r in inside if r["action"] == "Buy"}
        there = {n for n, (v0, _) in weights.items() if v0} - {"Cash"}
        left = {n for n, (_, v1) in weights.items() if v1} - {"Cash"}
        for part, n in (("opened", len(bought - there)), ("closed", len((bought | there) - left)), ("trades", sum(r["action"] in ("Buy", "Sell") for r in inside))):
            out.put("F383", n, row=row, part=part)
        out.put("F384", math.fsum(convert(r["comm"], r["ccy"], ccy, r["date"]) for r in inside if r["action"] in ("Buy", "Sell")) + amounts("Fee"), row=row)
        kept = journal_of(year)
        if kept:
            for part, n in zip(("fired", "acted", "no_memo"), (kept[0], kept[1], kept[3])):
                out.put("F385", n, row=row, part=part)
            out.put("F385", kept[2], row=row, part="delay")

        ends = [i for i in sp.days if i == sp.end or (DAYS[i] + DAY).month != DAYS[i].month]
        for i in dict.fromkeys((sp.start, *ends)):
            level = chain_return(s.timed, range(sp.first, i + 1)) if i in sp.days else 0.0         # nothing yet while nothing was ever held in it
            for part, v in (("value", s.V[i]), ("index", same[i]), ("investments", level)):
                out.put("F390", v, row=f"{row}|{DAYS[i]}", part=part)


def chart_dates(start):
    """The start date, each month's last day inside the period, and T."""
    ends = [d for d in DAYS if start < d < T and (d + DAY).month != d.month]
    return [start] + ends + ([T] if start < T else [])


def chart_figures(out, ccy, portfolio):
    s = series(ccy, portfolio)
    spy_value, spy_own = index_of(ccy, portfolio, "SPY")
    all_ = span(s, "ALL")
    falls = {i: f for i, f, _ in investment_falls(s.chain, all_) or ()}
    spy = spy_returns(ccy)
    spy_p = index_prices(ccy, "SPY")

    for d in chart_dates(DAYS[s.first]):
        i, row = INDEX_OF[d], d.isoformat()
        out.put("F012", s.V[i], row=row, part="value")
        out.put("F012", math.fsum(s.F[:i + 1]), row=row, part="invested")
        out.put("F012", spy_value[i], row=row, part="index")
        out.put("F015", cash_value(ccy, d), row=row)
        out.put("F016", falls.get(i), row=row)
        out.put("F201", spy_p[i], row=row, part="price")
        out.put("F201", spy_p[i] / max(spy_p[s.first:i + 1]) - 1, row=row, part="fall")
        for n in TICKERS:
            out.put("F201", price_in(n, ccy, d), row=row, view=n, part="price")
            out.put("F201", price_in(n, ccy, d) / max(price_in(n, ccy, x) for x in DAYS[s.first:i + 1]) - 1, row=row, view=n, part="fall")
        if all_.D >= 181 and i - s.first >= 30:
            rets = [s.chain[j] for j in range(i - 29, i + 1) if s.held_before[j]]
            spy_rets = [spy[j] for j in range(i - 29, i + 1) if s.held_before[j]]
            rolled = risk(rets, spy_rets, None, 0.0)
            for name in ("volatility", "sharpe", "sortino", "beta", "alpha"):
                out.put("F183", rolled[name], row=row, part=name)

    for period in PERIODS:
        whole = span(s, period)
        if not whole:
            continue
        for d in chart_dates(DAYS[whole.start]):
            sp = Span(s, None if whole.from_zero else DAYS[whole.start], d)
            row, at_start = d.isoformat(), not whole.from_zero and d == DAYS[whole.start]

            def put(fid, v, **parts):
                out.put(fid, 0.0 if at_start else v, row=row, period=period, **parts)

            put("F013", returns(sp, s.V, s.F, "simple"))
            put("F013", returns(sp, spy_value, spy_own, "simple"), bench="SPY")
            put("F014", gain_over(sp, s.V, s.F))
            for method in METHODS:
                put("F161", returns(sp, s.V, s.F, method, s.timed, yearly=False), method=method)
                for bench in BENCHES:
                    put("F161", index_return(ccy, portfolio, bench, sp, method, yearly=False),
                        method=method, bench=bench)


def price_figures():
    """The `any` block."""
    out = Figures()
    for n in sorted(SYMBOLS):
        if n == "THB=X":
            continue
        bars = BARS[n]
        last, before = bars[-1][1], bars[-2][1]
        newest = bars[-1][0]
        for period, start in (("1W", newest - timedelta(days=7)), *((p, shift_months(newest, -m)) for p, m in (("1M", 1), ("3M", 3), ("6M", 6), ("1Y", 12)))):
            closes = [c for d, c, _ in bars if d <= start]
            out.put("F262", last / closes[-1] - 1 if closes else None, row=n, period=period)
        out.put("F264", last, row=n)
        out.put("F272", before, row=n)
        out.put("F270", last - before, row=n)
        out.same("F265 F271 F313", last / before - 1, row=n)
        out.put("F262", last / before - 1, row=n, period="1D")
        out.put("F280", last / bars[-30:][0][1] - 1, row=n)
        if n != FUND:
            high = max(h for d, _, h in bars if d > bars[-1][0] - timedelta(days=365))
            out.put("F286", min(last / high - 1, 0.0), row=n)
    for n, h in holdings("THB", "average", "Total").items():
        if h["shares"] > 0:
            out.put("F314", BARS[n][-1][1] / (h["own"] / h["shares"]) - 1 if h["own"] else None, row=n)
        if VIEWS:
            for d in days_of(n):
                out.put("F325", price(n, d), row=f"{n}|{d}")
    return out


# ---------------------------------------------------------------- checks and output

def check_worked_example():
    value = {0: 1000.0, 11: 2200.0, 365: 2420.0}
    simple = simple_return(0, value[365], [1000, 1100])
    timed = (110 / 100) * (121 / 110) - 1
    money = solve_rate(0.0, [(365 / 365, 1000.0), (354 / 365, 1100.0)], value[365])
    # the same days through the daily chain: buy at 100, buy more at 110, price 121 at the end
    first = daily_return(1000, 0, 1000, 0, 0, 0)
    second = daily_return(2200, 1000, 1100, 0, 0, 0)
    third = daily_return(2420, 2200, 0, 0, 0, 0)
    chained = (1 + first) * (1 + second) * (1 + third) - 1
    assert [round(100 * x, 2) for x in (simple, timed, money, chained)] == [15.24, 21.0, 15.5, 21.0]
    # 1,000 held and unchanged; 10,000 bought and sold again the same day for 11,000: 1,000 made on 11,000
    assert abs(daily_return(1000, 1000, 10000, 11000, 0, 1000, 11000) - 1 / 11) < 1e-12


def check(contexts):
    for name, figures in contexts.items():
        ccy, basis, portfolio = name.split("|")
        hold = holdings(ccy, basis, portfolio)
        t = totals(ccy, portfolio, hold)
        parts = t["unrealized"] + t["realized"] + t["income"] - t["fees"] + t["cash_fx"]
        assert abs(t["gain"] - parts) < 1e-6, f"identity {name}: {t['gain']} != {parts}"
        other = contexts[f"{ccy}|{'fifo' if basis == 'average' else 'average'}|{portfolio}"]
        assert abs(figures["F067"][""] - other["F067"][""]) < 1e-6
        income = figures["F143"][""]
        assert abs(sum(figures["F142"].values()) - income) < 1e-6, f"F142 {name}"
        assert abs(figures["F028"][""] - figures["F005"][""]) < 1e-6, f"F028 {name}"         # the table's last line is all there is
        for k, amount in figures.get("F335", {}).items():
            row, metric = k.removeprefix("row=").split(" part=")
            for view in ("sector", "industry", "country", "kind", "currency", "broker"):          # each grouping holds all of a holding, once
                parts = [v for x, v in figures["F336"].items() if f"|{row} view={view} part={metric}" in x]
                assert abs(sum(parts) - amount) < 1e-6, f"F336 {name} {row} {view} {metric}"
        if "F323" in figures:
            assert abs(sum(figures["F323"].values()) - figures["F065"]["part=trade"]) < 1e-6, f"F323 {name}"
            for n in hold:                          # on the last day the two lines are as far apart as the gap says
                gain, index = (figures["F324"][key(row=f"{n}|{T}", bench=b)] for b in (None, "SPY"))
                assert abs(gain - index - figures["F332"][key(row=n, part="amount")]) < 1e-6, f"F324 {name} {n}"
        if "F370" in figures:                       # the years add up to the whole history
            of = lambda fid: sum(v for v in figures[fid].values() if v)
            for fid, whole in (("F374", figures["F042"][""]), ("F377", figures["F063"][""]), ("F378", -figures["F065"]["part=account"])):
                assert abs(of(fid) - whole) < 1e-6, f"{fid} {name}: {of(fid)} != {whole}"
            assert abs(sum(of(fid) for fid in ("F374", "F375", "F376", "F377", "F378")) - figures["F005"][""]) < 1e-6, f"years {name}"
            for n in hold:
                gain = sum(v for k, v in figures["F387"].items() if k.endswith(f"|{n}"))
                assert abs(gain - holding_total(ccy, n, T)[0]) < 1e-6, f"F387 {name} {n}"
            for k, start in figures["F389"].items():
                parts = start + sum(figures[fid][k] for fid in ("F374", "F375", "F376", "F377", "F378"))
                assert abs(parts - figures["F370"][k]) < 1e-6, f"F370 {name} {k}: {parts}"
        for fid in ("F328", "F330"):
            if fid in figures:                      # all of the Total rests on something; what is not a memo's is cash
                whole = sum(figures[fid].values()) + (figures["F126"][""] if fid == "F330" else 0.0)
                assert abs(whole - 1) < 1e-9, f"{fid} {name}: {whole}"
    for ccy in CURRENCIES:
        for basis in BASES:
            if not contexts or any(t not in PORTFOLIO_OF for t in TICKERS):
                continue  # a ticker that portfolios.csv does not name is in the Total only
            parts = sum(contexts[f"{ccy}|{basis}|{p}"]["F005"][""] for p in PORTFOLIOS[1:])
            whole = contexts[f"{ccy}|{basis}|Total"]
            assert abs(parts - (whole["F005"][""] - whole["F125"][""])) < 1e-6, f"portfolios {ccy} {basis}"


def clean(v):
    """12 significant digits; float noise around zero is zero."""
    if v is None or isinstance(v, (str, int)):
        return v
    v = float(v)
    if abs(v) < 1e-12:
        return 0.0
    return float(f"{v:.12g}")


def block(figures, indent):
    lines = []
    for fid in sorted(figures):
        line = {k: clean(figures[fid][k]) for k in sorted(figures[fid])}
        lines.append(f"{indent}{json.dumps(fid)}: {json.dumps(line, ensure_ascii=False, allow_nan=False)}")
    return ",\n".join(lines)


def answers():
    """The text of expected.json."""
    check_worked_example()
    contexts = {f"{c}|{b}|{p}": context(c, b, p) for c in CURRENCIES for b in BASES for p in PORTFOLIOS}
    check(contexts)
    body = ",\n".join(f'  {json.dumps(n)}: {{\n{block(contexts[n], "   ")}\n  }}' for n in sorted(contexts))
    text = (f'{{"as_of": "{T}",\n "contexts": {{\n{body}\n }},\n'
            f' "any": {{\n{block(price_figures(), "  ")}\n }}\n}}\n')
    json.loads(text)
    return text


if __name__ == "__main__":
    (MAIN / "expected.json").write_text(answers(), encoding="utf-8", newline="\n")
    print(f"wrote {MAIN / 'expected.json'}")
