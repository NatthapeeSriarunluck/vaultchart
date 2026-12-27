"""The answers of the portfolio routes: Books (portfolio.py) turned into the figures of the contract (contract.py).

A Desk holds one refresh of the data: ledger, prices, portfolio names, models. Each Book and each answer is worked out
once for a Desk and kept, so a second request is served from memory. No network here: __main__.py fills the Desk.
"""
from collections import defaultdict
from copy import copy
from dataclasses import dataclass, field
from datetime import date, timedelta
from functools import lru_cache
from threading import RLock

from . import insights, measures
from .classify import classify
from .measures import HALF_YEAR, METHODS, PERIODS, WINDOW, YEAR, Falls, Span
from .portfolio import Market, kind_of, replay, tracks_cash, underlying
from .portfolios import TOTAL, cash_homes

EPS = 1e-7
SPY = "SPY"
INDEXES = {"SPY": "S&P 500 (SPY)", "QQQ": "Nasdaq 100 (QQQ)"}
METRICS = ("value", "cost", "gain", "loss")
GROUPINGS = ("sector", "industry", "country", "kind", "currency", "broker")
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
OLD_PRICE = 4                   # days after which a price is called old
LEVEL = 0.0005                  # a gap smaller than this part of the most that the same money was worth in the index is no gap

PORTFOLIO_CASH = ("DEPOSIT", "WITHDRAW", "INTEREST", "FEE")       # the cash rows a portfolio counts in its return with cash
NO_MONEY = "No percentage: nothing was at work in this period, or more was taken out than was put to work."
NO_RATE = "No single rate fits these deposits and withdrawals."
SIX_MONTHS = f"Needs a period of at least {HALF_YEAR} days."
LONG_HISTORY = f"Needs at least {HALF_YEAR} days of history."
ONE_YEAR = "Needs at least a year of history."
NO_FALL = "There was no fall in this period."
NOT_BACK = "Not yet back at the high it fell from."
NOTHING_HELD = "Nothing was held in this period."
FEW_DAYS = "Too few days with money invested, or none of them with a loss."


def long_day(d):
    return f"{d.day} {MONTHS[d.month - 1]} {d.year}"


# ---------- figures ----------
def fig(value, withheld="There is nothing to work this out from.", **notes):
    """A Figure. `withheld` is the reason shown when there is no value. Such a figure still says which period and method it is for."""
    if value is None:
        return {"value": None, "withheld": withheld} | {k: notes[k] for k in ("period", "method") if k in notes}
    return {"value": value, **notes}


def missing(reason):
    return {"value": None, "missing": reason}


def share(part, whole):
    return part / whole if whole > EPS else None


def change(amount, whole, withheld="Nothing was spent on it."):
    """An amount, and the same as a fraction of `whole`."""
    return {"amount": fig(amount), "pct": fig(share(amount, whole), withheld)}


def whole(pair):
    """A Change since the first purchase, its percentage named as the simple return it is."""
    return {**pair, "pct": pair["pct"] | {"period": "ALL", "method": "simple"}}


def less(a, b, **notes):
    """Figure a minus Figure b. Without either, the reason is that of the one that is not there."""
    lost = a if a["value"] is None else b if b["value"] is None else None
    if lost:
        return {k: v for k, v in lost.items() if k in ("value", "withheld", "missing")}
    return {"value": a["value"] - b["value"], **notes}


# ---------- one refresh of the data ----------
@dataclass
class Desk:
    trades: list
    hist: dict                                      # ticker -> prices, as Market takes them; THB=X is the exchange rate
    today: str
    placed: dict                                    # ticker -> portfolio
    order: list                                     # the portfolios, in the order they are shown
    names: dict = field(default_factory=dict)       # ticker, and the company code behind it -> name
    fair: dict = field(default_factory=dict)        # company code -> {"fair", "price"}, dollars a share
    fair_as_of: str | None = None
    earnings: list = field(default_factory=list)
    unpriced: dict = field(default_factory=dict)    # ticker -> why it has no price
    unused: list = field(default_factory=list)      # rows of the Sheet that were left out: {"row", "cells", "why"}
    # Two Desks are equal when their figures would be, so what follows is left out of the comparison.
    sheet: dict = field(default_factory=dict, compare=False)
    health: dict = field(default_factory=dict, compare=False)      # what loading found, for /api/health; its "memos" is the Source of memos.py
    kept: dict = field(default_factory=dict, compare=False)
    busy: object = field(default_factory=RLock, compare=False, repr=False)       # requests that arrive together wait for one replay

    def keep(self, key, work):
        with self.busy:
            if key not in self.kept:
                self.kept[key] = work()
            return self.kept[key]

    def market(self, base):
        first = min(t["date"] for t in self.trades)
        last = max(self.today, max(t["date"] for t in self.trades))
        return self.keep(("market", base), lambda: Market(self.hist, self.hist["THB=X"]["closes"], base, first, last))

    def view(self, base, basis, name=TOTAL):
        def work():
            trades = self.trades if name == TOTAL else [t for t in self.trades if self.placed.get(t["ticker"]) == name]
            book = replay(trades, self.market(base), basis)
            if not book:
                raise LookupError(f"There are no trades in {name}.")
            return View(book, name, self.with_cash(book, trades, name, base, basis))
        # What is kept does not know its Desk; only the copy a request gets does. Kept with it, the two would hold on to each other,
        # and every Desk that a new reading replaced would stay in memory until Python next looks for such circles.
        view = copy(self.keep(("view", base, basis, name), work))
        view.desk = self
        return view

    def with_cash(self, book, trades, name, base, basis):
        """The Track of a Book's holdings and cash together, of which only the time-weighted return is used, or None where cash is not tracked.

        The Total's Book has it. A portfolio's Book holds no cash, so its trades are replayed once more with the cash rows of its
        brokers: deposits, withdrawals, interest and fees. Balance rows stay with the Total: they speak for a whole broker."""
        if name == TOTAL:
            return measures.Track([], [], book.cash_level, lost=book.cash_lost) if book.cash is not None else None
        if not tracks_cash(self.trades):
            return None
        homes = self.keep("cash homes", lambda: cash_homes(self.trades, self.placed))
        mine = [t for t in self.trades if t["action"] in PORTFOLIO_CASH and homes.get(t.get("broker", ""), homes[""]) == name]
        whole = replay(trades + mine, self.market(base), basis, cash=True)
        before = book.offset - whole.offset             # a deposit can come before the first purchase
        gone = whole.cash_lost[before - 1] if before else 0
        return measures.Track([], [], whole.cash_level[before:], whole.cash_level[before - 1] if before else 1.0, lost=[n - gone for n in whole.cash_lost[before:]])

    def answer(self, route, view, *extra):
        """An answer, worked out on the first request."""
        make = {"/api/portfolio": portfolio_answer, "/api/lots": lots_answer, "/api/trades": trades_answer, "/api/grid": grid_answer, "/api/series": series_answer}[route]
        return self.keep((route, view.book.base, view.book.basis, view.name, *extra), lambda: make(view, *extra))


class View:
    """A Book with what several answers need from it, each worked out once. Desk.view() adds the Desk it is of, as `desk`."""

    def __init__(self, book, name, whole=None):
        self.book, self.name = book, name
        self.me = measures.Track(book.value, book.flow, book.level, busy=book.busy, lost=book.lost, whole=whole)
        self.end = len(book.dates) - 1
        self.all = Span("ALL", -1, self.end)
        self.spans = {p: measures.span(p, book.dates) for p in PERIODS}
        self.open = [h for h in book.holdings.values() if h.open]
        self.closed = [h for h in book.holdings.values() if not h.open and h.first]
        self._tracks = {}

    def about(self):
        b = self.book
        return {"base": b.base, "basis": b.basis, "portfolio": self.name, "as_of": b.last, "first_trade": b.dates[0]}

    def short(self):
        return f"The first entry was on {long_day(date.fromisoformat(self.book.dates[0]))}, after this period starts."

    def index(self, ticker):
        """The same money in an index fund, or None when its prices do not reach back far enough."""
        if ticker not in self._tracks:
            self._tracks[ticker] = measures.same_money(self.book.flow, self.book.prices(ticker))
        return self._tracks[ticker]

    def no_price(self, ticker):
        return missing(f"No price for {ticker}." if ticker not in self.book.market.closes else f"The prices of {ticker} start after your first entry.")

    def name_of(self, ticker):
        return self.desk.names.get(ticker, "")

    # ----- returns -----
    def rate(self, who, s, method, a_year=True):
        """The return of "me" or of an index over a Span. A money-weighted one is yearly once the Span is a year long, unless a_year is off."""
        track = self.me if who == "me" else self.index(who)
        if who != "me" and method == "time":
            price = self.book.prices(who)
            track = measures.Track(price, [], price, price[0] or 0.0)
            if not price[self.end] or not (price[s.start] if s.start >= 0 else price[0]):
                return self.no_price(who)
        if track is None:
            return self.no_price(who)
        r = track.rate(s, method)
        if method == "money" and a_year and s.days >= YEAR:
            r = measures.yearly(r, s.days)
        return fig(r, NO_RATE if method == "money" and track.simple(s) is not None else NO_MONEY)

    def returns(self, who, s, period, a_year=True):
        return {m: self.rate(who, s, m, a_year) | {"period": period, "method": m} for m in METHODS}

    def withheld_returns(self, reason, period):
        return {m: fig(None, reason, period=period, method=m) for m in METHODS}


def gaps(mine, theirs):
    return {m: less(mine[m], theirs[m], **{k: mine[m][k] for k in ("period", "method") if k in mine[m]}) for m in METHODS}


# ---------- /api/portfolio ----------
def portfolio_answer(v, indexes=tuple(INDEXES)):
    b, desk = v.book, v.desk
    indexes = tuple(dict.fromkeys((SPY, *indexes)))             # the S&P 500 is always there: the risk figures are measured against it
    rows, totals = holding_rows(v)
    closed = [closed_row(v, h) for h in v.closed]
    income = income_part(v)
    companies = defaultdict(float)
    for h in v.open + v.closed:
        companies[h.ticker if h.ticker.endswith(".BKFUND") else underlying(h.ticker)] += h.total
    mine = {underlying(h.ticker) for h in v.open}
    return {
        **v.about(), "finding": finding(v), "prices": price_count(rows), "usdthb": b.market.fx.at(b.last), "sheet": desk.sheet, "portfolios": lines(desk, b.base, b.basis), "cash_row": cash_line(desk.view(b.base, b.basis)),
        "indexes": [{"id": t, "name": index_name(desk, t)} for t in indexes],
        "unpriced": [{"ticker": h.ticker, "reason": desk.unpriced.get(h.ticker, "No price was found for it.")} for h in v.open if b.price(h.ticker, b.last)[1]],
        "summary": summary(v), "cash": cash_line(v), "methods": methods(v),
        "yearly": {who: {m: a_year(v, who, m) for m in METHODS} for who in ("me", *indexes)},
        "same_money": {t: same_money(v, t) for t in indexes},
        "periods": [period_row(v, p, indexes) for p in PERIODS],
        "falls": falls(v), "recent": recent(v),
        "holdings": rows, "totals": totals, "closed": closed, "closed_stats": closed_stats(closed),
        "allocation": allocation(v, rows), "concentration": concentration(v), "correlation": correlation(v), "income": income,
        "companies": [{"id": k, "name": underlying(k), "gain": fig(g)} for k, g in sorted(companies.items(), key=lambda kv: -kv[1])],
        "earnings": [e for e in desk.earnings if e["symbol"] in mine], "fair": fair_part(v, rows),
    }


def written(day):
    """A date as a reader writes it: 3 Mar 2021."""
    d = date.fromisoformat(day)
    return f"{d.day} {MONTHS[d.month - 1]} {d.year}"


def finding(v):
    """The sentence Home leads with: the whole history against the same money in the S&P 500 (spec 7.9)."""
    same = same_money(v, SPY)
    ahead = same["ahead"]
    if ahead["value"] is None:
        return [{"text": f"The S&P 500 comparison is not available: {ahead.get('missing') or ahead.get('withheld')}"}]
    since = written(v.book.dates[0])
    start, end = f"Since {since} you are " if v.name == TOTAL else f"Since {since}, {v.name} is ", " the same money in the S&P 500."
    if abs(ahead["value"]) < LEVEL * max(v.index(SPY).value) or abs(ahead["value"]) < EPS:       # the most, as a sale can have emptied it since
        return [{"text": f"{start}level with{end}"}]
    return [{"text": start}, {"id": "ahead", "figure": ahead}, {"text": f" {'ahead of' if ahead['value'] > 0 else 'behind'}{end}"}]


def price_count(rows):
    """How many holdings have a price of today's session or close to it, an old one, or none."""
    none = sum(r["price_date"] is None for r in rows)
    old = sum(r["price_old"] for r in rows) - none
    return {"current": len(rows) - old - none, "old": old, "none": none}


def index_name(desk, ticker):
    return INDEXES.get(ticker) or (f"{desk.names[ticker]} ({ticker})" if desk.names.get(ticker) else ticker)


def lines(desk, base, basis):
    """One line for the Total and for each portfolio."""
    def work():
        total, out = desk.view(base, basis).book.value[-1], []
        for name in (TOTAL, *desk.order):
            v = desk.view(base, basis, name)
            out.append({"id": name, "holdings": len(v.open), "value": fig(v.book.value[-1]), "share": fig(share(v.book.value[-1], total)),
                        "today": day_change(v)[0], "unrealized": unrealized(v), "total": total_change(v)})
        return out
    return desk.keep(("lines", base, basis), work)


def total_change(v):
    return {"amount": fig(v.me.gain(v.all)), "pct": v.rate("me", v.all, "simple") | {"period": "ALL", "method": "simple"}}


def unrealized(v):
    return whole(change(sum(h.unrealized for h in v.open), sum(h.cost for h in v.open), "Nothing was spent on them." if v.open else "Nothing is held now."))


def moves(v, h):
    """What a holding's latest session did, and the one before, on the shares held now."""
    now, before = v.book.session(h.ticker)
    then, earlier = v.book.session(h.ticker, 1)
    return h.shares * (now - before), h.shares * (then - earlier), now / before - 1 if before > EPS else None


def day_change(v):
    """(today, yesterday): the holdings' own sessions added up, not calendar days."""
    today, yesterday = (sum(x) for x in zip((0.0, 0.0), *((a, b) for a, b, _ in (moves(v, h) for h in v.open))))
    value = v.book.value[-1]
    return change(today, value - today, NO_MONEY), change(yesterday, value - today - yesterday, NO_MONEY)


def price_part(v, h):
    """The part of a holding's unrealized gain that came from its price; the exchange rate did the rest."""
    b = v.book
    price, _ = b.price(h.ticker, b.last)
    own = price * b.market.rate(b.base, h.currency, b.last)
    return (h.shares * own - h.cost_own) * b.market.rate(h.currency, b.base, b.last)


def summary(v):
    b = v.book
    today, yesterday = day_change(v)
    from_prices = sum(price_part(v, h) for h in v.open)
    gain = sum(h.unrealized for h in v.open)
    trade_fees = sum(h.fees for h in b.holdings.values())
    year = v.spans["1Y"]
    return {
        "value": fig(b.value[-1]), "cost": fig(sum(h.cost for h in v.open)), "net_invested": fig(b.invested[-1]), "today": today, "yesterday": yesterday,
        "unrealized": unrealized(v), "from_prices": fig(from_prices), "from_currency": fig(gain - from_prices),
        "realized": fig(b.realized), "income": fig(b.income),
        "unrecorded_dividends": fig(sum(h.dividends for h in b.holdings.values() if h.income <= EPS), estimate=True),
        "trade_fees": fig(trade_fees), "account_fees": fig(b.account_fees), "fees": fig(trade_fees + b.account_fees),
        "cash_currency_gain": fig(b.cash_gain) if b.cash is not None else None, "total": total_change(v),
        "highest": fig(max(b.value)), "highest_1y": fig(max(b.value[max(year.start, 0) if year else 0:])),
    }


def cash_line(v):
    b = v.book
    if b.cash is None:
        return None
    amount, cost = b.cash_day[-1], b.cash_day[-1] + sum(h.cost for h in v.open)
    weight, cost_share = share(amount, b.value[-1]), share(amount, cost)
    return {"value": fig(amount), "share": fig(weight), "cost_share": fig(cost_share), "drift": less(fig(weight), fig(cost_share)), "currencies": " + ".join(sorted(b.cash)) or b.base}


def since_start(value, method, reason):
    return fig(value, reason, period="ALL", method=method)


def a_year(v, who, method):
    """A return since the first trade, for one year."""
    if v.all.days < YEAR:
        return since_start(None, method, ONE_YEAR)
    r = v.rate(who, v.all, method, a_year=False)
    return r | {"period": "ALL", "method": method} if r["value"] is None else since_start(measures.yearly(r["value"], v.all.days), method, NO_RATE)


def methods(v):
    whole = v.returns("me", v.all, "ALL", a_year=False)
    return {"simple": whole["simple"], "time": whole["time"], "money_whole": whole["money"], "money_year": a_year(v, "me", "money"),
            "time_holdings": since_start(v.me.holdings(v.all), "time", NO_MONEY) if v.me.whole else None, "index_year": a_year(v, SPY, "time")}


def same_money(v, ticker):
    """The same deposits and withdrawals, made in an index fund."""
    track = v.index(ticker)
    if ticker not in v.book.market.closes:
        none = v.no_price(ticker)
        pair = {"amount": none, "pct": none}
        return {"value": none, "ahead": none, "total": pair, "today": pair, "yesterday": pair, "session": none}
    (now, before), (then, earlier) = v.book.session(ticker), v.book.session(ticker, 1)
    today, yesterday = now / before - 1, then / earlier - 1
    if track is None:
        none = v.no_price(ticker)
        return {"value": none, "ahead": none, "total": {"amount": none, "pct": none}, "today": {"amount": none, "pct": fig(today)},
                "yesterday": {"amount": none, "pct": fig(yesterday)}, "session": fig(today)}
    value = track.value[-1]
    opened = value / (1 + today)
    # Gain against gain, not value against value: once a sale brought in more than the index position was worth, that position is empty and
    # the rest was not taken from it. In every other case both come to the same.
    return {"value": fig(value), "ahead": fig(v.me.gain(v.all) - track.gain(v.all)),
            "total": {"amount": fig(track.gain(v.all)), "pct": v.rate(ticker, v.all, "simple") | {"period": "ALL", "method": "simple"}},
            "today": {"amount": fig(value - opened), "pct": fig(today)}, "yesterday": {"amount": fig(opened - opened / (1 + yesterday)), "pct": fig(yesterday)},
            "session": fig(today)}


def period_row(v, period, indexes):
    b, s = v.book, v.spans[period]
    if s is None:
        start, short = measures.start_date(period, b.last), v.short()
        none = v.withheld_returns(short, period)
        return {"id": period, "start": start, "days": (date.fromisoformat(b.last) - date.fromisoformat(start)).days, "gain": fig(None, short), "returns": none, "finding": period_finding(v, period, none, none),
                "index": {t: {"gain": fig(None, short), "returns": none, "gap": none} for t in indexes}, "risk": no_risk(short)}
    mine, index = v.returns("me", s, period), {}
    for t in indexes:
        track, theirs = v.index(t), v.returns(t, s, period)
        index[t] = {"gain": fig(track.gain(s), period=period) if track else v.no_price(t), "returns": theirs, "gap": gaps(mine, theirs)}
    return {"id": period, "start": b.dates[max(s.start, 0)], "days": s.days, "gain": fig(v.me.gain(s), period=period), "returns": mine, "finding": period_finding(v, period, mine, index[SPY]["returns"]), "index": index, "risk": risk(v, s)}


SPOKEN = {"1W": "the last week", "1M": "the last month", "3M": "the last three months", "6M": "the last six months", "YTD": "this year so far", "1Y": "the last year"}


def period_finding(v, period, mine, index):
    """The sentence the Returns page leads with, for each way of measuring (spec 7.9)."""
    over, who = f"Since {written(v.book.dates[0])}" if period == "ALL" else "This year so far" if period == "YTD" else f"Over {SPOKEN[period]}", "you" if v.name == TOTAL else v.name

    def said(m):
        if v.spans[period] is None:
            return [{"text": f"Not enough history for {SPOKEN[period]}."}]
        if mine[m]["value"] is None:
            return [{"text": f"{over} there is no return to show. {mine[m].get('withheld') or mine[m]['missing']}"}]
        same = "" if m == "time" else " with the same money"             # a time-weighted return knows no amounts
        theirs = [{"text": f", the S&P 500{same} "}, {"id": "index", "figure": index[m]}, {"text": "."}] if index[m]["value"] is not None else [{"text": ". The S&P 500 beside it is not available."}]
        return [{"text": f"{over}: {who} "}, {"id": "you", "figure": mine[m]}, *theirs]
    return {m: said(m) for m in METHODS}


def no_risk(reason):
    none = fig(None, reason)
    parts = {**{k: none for k in ("volatility", "sharpe", "sortino", "calmar")}, **no_fall(none), "days": {"best": {"day": "", "pct": none}, "worst": {"day": "", "pct": none}, "up": none}}
    return {**parts, "beta": none, "alpha": none, "correlation": none, "index": parts}


def risk(v, s):
    b, price = v.book, v.book.prices(SPY)
    moved = [i for i in s.inside() if b.steps[i] is not None]                       # the days that began with money invested
    index_daily = v.desk.keep(("daily", b.base, b.offset, SPY), lambda: measures.daily(price))
    both = [i for i in moved if index_daily[i] is not None]
    fell, index_fell = v.me.falls(s), falls_of_price(price, s)
    mine = measures.spread([b.steps[i] for i in moved])
    mine["calmar"] = measures.calmar(v.me.time(s), s.days, fell.deepest) if fell else None
    theirs = measures.spread([index_daily[i] for i in both])
    whole_index = v.rate(SPY, s, "time")                                            # without it, what the index lacks is its prices
    theirs["calmar"] = measures.calmar(whole_index["value"], s.days, index_fell.deepest)
    line = measures.against([b.steps[i] for i in both], [index_daily[i] for i in both])
    known = whole_index["value"] is not None
    long = s.days >= HALF_YEAR
    of_index = lambda figure: whole_index if figure["value"] is None and whole_index["value"] is None else figure
    why = lambda k, falls: SIX_MONTHS if not long else NO_FALL if k == "calmar" and falls and falls.deepest >= 0 else FEW_DAYS
    held = lambda figures, falls: {k: fig(figures[k] if long else None, why(k, falls), period=s.id) for k in ("volatility", "sharpe", "sortino", "calmar")}
    few = lambda k: of_index(fig(line[k], "Needs a few days with money invested.", period=s.id))
    return {**held(mine, fell), **the_fall(fell, b.dates, s.id), "days": days([(b.steps[i], b.dates[i]) for i in moved], s.id),
            "beta": few("beta"), "correlation": few("correlation"), "alpha": of_index(fig(line["alpha"], FEW_DAYS, period=s.id)) if long else fig(None, SIX_MONTHS, period=s.id),
            "index": {**{k: of_index(f) if long else f for k, f in held(theirs, index_fell).items()}, **(the_fall(index_fell, b.dates, s.id) if known else no_fall(whole_index)),
                      "days": days([(index_daily[i], b.dates[i]) for i in both], s.id)}}


def no_fall(none):
    """The figures of a fall where there is nothing to measure one on. `none`: the figure that says why."""
    return {k: none for k in ("fall", "fall_now", "longest_fall", "fall_days", "recovery")} | {"fall_from": "", "fall_day": ""}


def the_fall(fell, dates, period):
    """The deepest fall of a period: how deep, from which day to which, and how long until it was over."""
    if fell is None:
        return no_fall(fig(None, NOTHING_HELD, period=period))
    day = lambda i: dates[i] if fell.deepest < 0 else ""
    back = None if fell.over_at is None else fell.over_at - fell.low_at
    return {**{k: fig(x, period=period) for k, x in (("fall", fell.deepest), ("fall_now", fell.now), ("longest_fall", fell.longest), ("fall_days", fell.low_at - fell.from_at))},
            "recovery": fig(back, NOT_BACK if fell.deepest < 0 else NO_FALL, period=period), "fall_from": day(fell.from_at), "fall_day": day(fell.low_at)}


def falls_of_price(price, s):
    filled = [p or 0.0 for p in price]
    return Falls(filled, s, filled[max(s.start, 0)])


def falls(v):
    fell = v.me.falls(v.all)
    if fell is None:
        none = fig(None, NOTHING_HELD)
        return {"investments_now": none, "investments": none, "investments_days": none, "investments_from": "", "investments_to": ""}
    day = lambda i: v.book.dates[i] if fell.deepest < 0 else ""
    return {"investments_now": fig(fell.now), "investments": fig(fell.deepest), "investments_days": fig(fell.low_at - fell.from_at),
            "investments_from": day(fell.from_at), "investments_to": day(fell.low_at)}


def days(steps, period):
    """The best and the worst of a period's daily returns, [(return, day)], and how often a day that moved ended up."""
    moved = [r for r, _ in steps if abs(r) > 1e-12]
    pick = lambda best: {"day": best[1], "pct": fig(best[0], period=period)} if best else {"day": "", "pct": fig(None, "Needs a day that began with money invested.", period=period)}
    return {"best": pick(max(steps, key=lambda x: x[0], default=None)), "worst": pick(min(steps, key=lambda x: x[0], default=None)),
            "up": fig(sum(1 for r in moved if r > 0) / len(moved) if moved else None, "No day has moved yet.", period=period)}


def recent(v):
    """The last seven days, weeks and months, oldest first, time-weighted."""
    dates, end = v.book.dates, v.end
    pct = lambda start, stop: fig(v.me.time(Span("", start, stop)), NO_MONEY)
    day = [{"id": dates[i], "label": WEEKDAYS[date.fromisoformat(dates[i]).weekday()], "title": dates[i], "pct": pct(i - 1, i)} for i in range(max(0, end - 6), end + 1)]
    week = [{"id": dates[i], "label": f"{int(dates[i][8:])} {MONTHS[int(dates[i][5:7]) - 1]}", "title": f"Week to {dates[i]}", "pct": pct(max(i - 7, -1), i)}
            for i in range(end - 42, end + 1, 7) if i >= 0]
    month = [{"id": s.id, "label": MONTHS[int(s.id[5:]) - 1], "title": s.id + (" (to date)" if s.end == end else ""), "pct": pct(s.start, s.end)}
             for s in measures.buckets(dates, "M")[-7:]]
    return {"day": day, "week": week, "month": month}


# ----- holdings -----
def holding_rows(v):
    b, desk = v.book, v.desk
    value, cash = b.value[-1], b.cash_day[-1] if b.cash is not None else 0.0
    cost_all, year_ago = sum(h.cost for h in v.open) + cash, (date.fromisoformat(b.last) - timedelta(days=YEAR)).isoformat()
    rows = []
    for h in sorted(v.open, key=lambda h: h.ticker):
        price, stale = b.price(h.ticker, b.last)
        own = price * b.market.rate(b.base, h.currency, b.last)
        closes, code, kind = b.market.closes.get(h.ticker), underlying(h.ticker), kind_of(h.ticker, desk.hist.get(h.ticker))
        year = [c for d, c in zip(closes.keys, closes.vals) if year_ago <= d <= b.last] if closes else []
        price_date = None if stale else closes.day_of(b.last)
        worth, (today, _, today_pct), from_prices = h.worths[-1], moves(v, h), price_part(v, h)
        no_year, model = missing("No prices of the last year were found."), desk.fair.get(code)
        gap = fair_gap(model)
        weight, cost_share = share(worth, value), share(h.cost, cost_all)
        rows.append({
            "ticker": h.ticker, "name": desk.names.get(h.ticker, ""), "portfolio": desk.placed.get(h.ticker, ""), "currency": h.currency,
            "brokers": sorted(h.kept_at), "kind": kind, **classify(h.ticker, code, kind), "first": h.first,
            "price_date": price_date, "session": (desk.hist.get(h.ticker) or {}).get("session"), "price_old": price_date is None or (date.fromisoformat(b.last) - date.fromisoformat(price_date)).days > OLD_PRICE,
            "shares": fig(h.shares), "avg_cost": fig(h.cost_own / h.shares), "price": fig(own, **({"as_of": price_date} if price_date and price_date != b.last else {})),
            "low_52w": fig(min(year)) if year else no_year, "high_52w": fig(max(year)) if year else no_year, "from_high": fig(own / max(year) - 1 if max(year) else None, "Its price was 0 all year.") if year else no_year,
            "value": fig(worth), "weight": fig(weight), "cost": fig(h.cost), "cost_share": fig(cost_share), "drift": less(fig(weight), fig(cost_share)),
            "today": {"amount": fig(today), "pct": fig(today_pct)}, "unrealized": whole(change(h.unrealized, h.cost)),
            "from_prices": fig(from_prices), "from_currency": fig(h.unrealized - from_prices),
            "realized": fig(h.realized), "income": fig(h.income), "dividends": dividends(desk, h), "total": whole(change(h.total, h.spent)),
            "periods": {p: holding_period(v, h, p) for p in ("1D", *PERIODS)},
            "share_price": gap if gap["value"] is None else fig(model["price"]), "fair_price": fig(model["fair"], estimate=True) if model else gap,
            "fair_gap": gap, "fair_value": gap if gap["value"] is None else fig(worth * (1 + gap["value"]), estimate=True),
            "index": against_index(v, h.flows, h.total, h.spent)})
    add = lambda get: sum(get(r)["value"] or 0.0 for r in rows)               # only dividends can be missing
    today = add(lambda r: r["today"]["amount"])
    totals = {k: fig(add(lambda r, k=k: r[k]), **({"estimate": True} if k == "dividends" else {})) for k in ("value", "cost", "realized", "income", "dividends")}
    totals |= {"weight": fig(share(totals["value"]["value"], value), "Nothing here is worth anything."), "today": day_change(v)[0], "unrealized": unrealized(v),
               "periods": {p: fig(add(lambda r, p=p: r["periods"][p]["amount"]), period=p) for p in ("1D", *PERIODS)}}
    spent, no_index = sum(h.spent for h in v.open), next((r["index"]["ahead"]["amount"] for r in rows if r["index"]["ahead"]["amount"]["value"] is None), None)
    nothing = "Nothing was spent on them." if rows else "Nothing is held now."
    totals |= {"total": whole(change(add(lambda r: r["total"]["amount"]), spent, nothing)),
               "ahead": {"amount": no_index, "pct": no_index} if no_index else change(add(lambda r: r["index"]["ahead"]["amount"]), spent, nothing)}
    all_value, all_cost = fig(share(value, value), "Nothing here is worth anything."), fig(share(cost_all, cost_all), nothing)
    return rows, totals | {"with_cash": {"value": fig(value), "weight": all_value, "cost": fig(cost_all), "cost_share": all_cost, "drift": less(all_value, all_cost)}}


def fair_gap(model):
    """How far a company's fair value is from its share price. `model`: its entry in Desk.fair, if it has one."""
    if not model:
        return missing("There is no valuation model for it.")
    return fig(model["fair"] / model["price"] - 1, estimate=True) if model["price"] else missing("The share price could not be read.")


def dividends(desk, h):
    """What a holding should have paid, from public records."""
    return fig(h.dividends, estimate=True) if desk.hist.get(h.ticker) else missing("Its dividends could not be read.")


def holding_period(v, h, period):
    """A holding's total gain over a period, and that over the money at work: its value at the start plus purchases since.
    A period that starts before the first purchase starts from nothing."""
    dates = v.book.dates
    if period == "ALL":
        i = -1
    else:
        closes = v.book.market.closes.get(h.ticker)
        last = closes.day_of(dates[-1]) if closes and period == "1D" else None         # one day back from its own latest session
        i = v.end - (date.fromisoformat(dates[-1]) - date.fromisoformat(measures.start_date(period, last or dates[-1]))).days
    gain, worth, spent = h.close(i) if i >= 0 else (0.0, 0.0, 0.0)
    return {"amount": fig(h.total - gain, period=period), "pct": fig(share(h.total - gain, worth + h.spent - spent), NO_MONEY, period=period, method="simple")}


def against_index(v, flows, gain, spent):
    """The same money in the S&P 500: what it is worth now, its gain, and how far `gain` is ahead of that."""
    result = measures.same_money_now(flows, v.book.prices(SPY)) if SPY in v.book.market.closes else None
    if result is None:
        none = v.no_price(SPY)
        return {"value": none, "gain": none, "ahead": {"amount": none, "pct": none}}
    return {"value": fig(result[0]), "gain": fig(result[1]), "ahead": change(measures.rounded(gain - result[1], gain, result[1], spent), spent)}


def closed_row(v, h):
    desk = v.desk
    return {"ticker": h.ticker, "name": desk.names.get(h.ticker, ""), "portfolio": desk.placed.get(h.ticker, ""), "currency": h.currency, "first": h.first, "last": h.last,
            "days": fig((date.fromisoformat(h.last) - date.fromisoformat(h.first)).days), "realized": whole(change(h.realized, h.sold_cost)), "cost": fig(h.sold_cost),
            "income": fig(h.income), "dividends": dividends(desk, h), "total": fig(h.total), "index": against_index(v, h.flows, h.total, h.spent)}


def closed_stats(rows):
    gains = [(measures.rounded(r["realized"]["amount"]["value"], r["cost"]["value"]), r["ticker"]) for r in rows]
    wins, losses = [g for g in gains if g[0] > 0], [g for g in gains if g[0] < 0]
    won, lost = sum(g for g, _ in wins), sum(g for g, _ in losses)
    cost = sum(r["cost"]["value"] for r in rows)
    named = lambda g: {"name": g[1], "value": fig(g[0])} if g else None
    return {"count": len(rows), "winners": len(wins), "losers": len(losses), "win_rate": fig(len(wins) / len(rows) if rows else None, "Nothing has been fully sold yet."),
            "average_win": fig(won / len(wins) if wins else None, "No closed holding made a gain."), "average_loss": fig(lost / len(losses) if losses else None, "No closed holding made a loss."),
            "won_per_lost": fig(won / -lost if losses else None, "No closed holding made a loss."), "biggest_win": named(max(wins, default=None)), "biggest_loss": named(min(losses, default=None)),
            "realized": whole(change(won + lost, cost, "Nothing was spent on them." if rows else "Nothing has been fully sold yet.")), "cost": fig(cost)}


# ----- allocation -----
def allocation(v, rows):
    parts = [{"id": r["ticker"], "value": r["value"]["value"], "cost": r["cost"]["value"], "gain": max(r["unrealized"]["amount"]["value"], 0.0),
              "loss": max(-r["unrealized"]["amount"]["value"], 0.0), **{g: r[g] for g in GROUPINGS if g != "broker"}, "brokers": brokers(v.book.holdings[r["ticker"]])} for r in rows]
    b = v.book
    if b.cash is not None and b.cash_day[-1] > EPS:
        amount = b.cash_day[-1]
        parts.append({"id": "Cash", "value": amount, "cost": amount, "gain": 0.0, "loss": 0.0, **{g: "Cash" for g in GROUPINGS}, "currency": " + ".join(sorted(b.cash)), "brokers": {"Cash": 1.0}})
    slices = lambda amounts, more=lambda name: {}: [{"id": name, "amount": fig(a), "share": fig(a / sum(amounts.values())), **more(name)}
                                                    for name, a in sorted(amounts.items(), key=lambda kv: -kv[1]) if a > EPS]
    groups = {}
    for grouping in GROUPINGS:
        groups[grouping] = {}
        for metric in METRICS:
            sums, inside = defaultdict(float), defaultdict(list)
            for p in sorted(parts, key=lambda p: -p[metric]):
                if p[metric] > EPS:
                    for name, part in (p["brokers"] if grouping == "broker" else {p[grouping] or "Not classified": 1.0}).items():
                        sums[name] += p[metric] * part
                        inside[name].append((p["id"], p[metric] * part))
            all_of_it = sum(sums.values())
            groups[grouping][metric] = slices(sums, lambda name: {"parts": [{"id": id, "amount": fig(a), "share": fig(a / all_of_it)} for id, a in sorted(inside[name], key=lambda x: -x[1])]})
    return {"holdings": {m: slices({p["id"]: p[m] for p in parts}) for m in METRICS}, "groups": groups}


def brokers(h):
    """The share of a holding kept at each broker."""
    held = h.kept_at
    return {name: n / sum(held.values()) for name, n in held.items()} or {"Not recorded": 1.0}


def concentration(v):
    """Holdings only, counted by company: cash is not a bet."""
    values = defaultdict(float)
    for h in v.open:
        values[underlying(h.ticker)] += h.worths[-1]
    c = insights.concentration(values)
    return c and {"names": c["holdings"], "largest": c["largest"], **{k: fig(c[k]) for k in ("effective", "top1", "top3", "top5")}}


def correlation(v):
    # only holdings with most of a year of prices, so one short history does not shrink the shared window
    closes = lambda h: (v.desk.hist.get(h.ticker) or {}).get("closes") or {}
    biggest = sorted((h for h in sorted(v.open, key=lambda h: h.ticker) if sum(map(bool, closes(h).values())) >= 200), key=lambda h: -h.worths[-1])[:10]
    prices = {}
    for h in biggest:
        prices.setdefault(underlying(h.ticker), closes(h))      # a company held as a share and as a receipt: the larger of the two
    return insights.correlation(prices)


def fair_part(v, rows):
    covered = [r for r in rows if r["fair_value"]["value"] is not None]
    worth, fair = sum(r["value"]["value"] for r in covered), sum(r["fair_value"]["value"] for r in covered)
    none = "None of these holdings has a valuation model."
    return {"as_of": v.desk.fair_as_of, "covered": fig(worth), "value": fig(fair if covered else None, none, estimate=True),
            "gap": fig(fair / worth - 1 if worth > EPS else None, none, estimate=True), "coverage": fig(share(worth, v.book.value[-1]), NO_MONEY)}


# ----- income -----
def income_part(v):
    """Recorded dividends, and what to expect if each holding keeps paying what it paid over the last twelve months (before tax)."""
    b, desk = v.book, v.desk
    payers = insights.payers({h.ticker: h.shares for h in v.open}, desk.hist, b.last, lambda ccy: b.market.rate(ccy, b.base, b.last))
    annual, value, cost = sum(p["annual"] for p in payers), b.value[-1], sum(h.cost for h in v.open)
    months = insights.next_months(b.last)
    paying = sum(b.holdings[p["ticker"]].worths[-1] for p in payers)
    guess = lambda x, why=NO_MONEY: fig(x, why, estimate=True)
    rows, calendar = [], []
    for p in payers:
        h, by_month = b.holdings[p["ticker"]], defaultdict(float)
        for day, amount in p["due"]:
            by_month[day[:7] if day[:7] in months else months[0]] += amount          # one due in this month next year goes in the first column
            calendar.append({"date": day, "ticker": h.ticker, "amount": guess(amount)})
        rows.append({"ticker": h.ticker, "name": desk.names.get(h.ticker, ""), "currency": p["currency"], "payments": len(p["due"]), "last_paid": p["last_paid"],
                     "per_share": fig(p["per_share"]), "annual": guess(p["annual"]), "share": guess(share(p["annual"], annual)), "value": fig(h.worths[-1]),
                     "value_share": fig(share(h.worths[-1], paying)), "yield_on_value": guess(share(p["annual"], h.worths[-1])), "yield_on_cost": guess(share(p["annual"], h.cost)),
                     "months": {m: guess(by_month[m]) for m in months if m in by_month}})
    received = [(t["date"], t["amount"]) for t in b.trades if t["action"] == "DIVIDEND"]
    due = [(p["date"], p["amount"]["value"]) for p in calendar]
    bars = {}
    for size, name in measures.BUCKETS.items():
        got, coming = defaultdict(float), defaultdict(float)
        for into, payments in ((got, received), (coming, due)):
            for day, amount in payments:
                into[name(day)] += amount
        bars[size] = [{"id": k, "received": fig(got[k]) if k in got else None, "projected": guess(coming[k]) if k in coming else None} for k in sorted({*got, *coming})]
    return {"annual": guess(annual), "monthly": guess(annual / 12), "daily": guess(annual / YEAR), "yield_on_value": guess(share(annual, value)), "yield_on_cost": guess(share(annual, cost)),
            "rows": rows, "months": [{"name": m, "value": guess(sum(r["months"][m]["value"] for r in rows if m in r["months"]))} for m in months],
            "calendar": sorted(calendar, key=lambda p: (p["date"], p["ticker"])), "bars": bars}


# ---------- /api/lots ----------
def lots_answer(v):
    b, seen, rows, held = v.book, defaultdict(int), [], []
    for lot in b.lots:
        h = b.holdings[lot.ticker]
        key = f"{lot.ticker}|{lot.date}"
        seen[key] += 1
        id = key if seen[key] == 1 else f"{key}#{seen[key]}"
        price, _ = b.price(lot.ticker, b.last)
        gain = measures.rounded(lot.proceeds + lot.left * price - lot.cost, lot.proceeds, lot.left * price, lot.cost)
        until = lot.closed or b.last
        age = fig((date.fromisoformat(until) - date.fromisoformat(lot.date)).days)
        rows.append({"id": id, "ticker": lot.ticker, "name": v.name_of(lot.ticker), "currency": lot.currency, "open": lot.date, "closed": lot.closed, "held": age,
                     "price": fig(lot.price), "bought": fig(lot.shares), "left": fig(lot.left), "cost": fig(lot.cost), "total": change(gain, lot.cost),
                     "index": against_index(v, lot.flows, gain, lot.cost)["ahead"]})
        if lot.left > 0 and h.open:
            cost = lot.cost_own / lot.shares
            own = price * b.market.rate(b.base, h.currency, b.last)
            held.append({"id": id, "ticker": lot.ticker, "open": lot.date, "shares": fig(lot.left), "cost": fig(cost), "gain": fig(own / cost - 1 if cost > EPS else None), "held": age})
    wins = [r for r in rows if r["total"]["amount"]["value"] > 0]
    judged = [r for r in rows if r["index"]["pct"]["value"] is not None]
    beat = [r for r in judged if r["index"]["pct"]["value"] > 0]
    unjudged = "There are no purchases yet." if not rows else "No prices for the S&P 500 fund." if any(r["cost"]["value"] > EPS for r in rows) else "Nothing was spent on them."
    stats = {"count": len(rows), "closed": sum(1 for r in rows if r["closed"]), "winners": len(wins), "losers": sum(1 for r in rows if r["total"]["amount"]["value"] < 0), "beat": len(beat), "judged": len(judged),
             "win_rate": fig(len(wins) / len(rows) if rows else None), "beat_rate": fig(len(beat) / len(judged) if judged else None, unjudged),
             "total": fig(sum(r["total"]["amount"]["value"] for r in rows))}
    return {**v.about(), "stats": stats, "lots": sorted(rows, key=lambda r: r["open"], reverse=True), "held": held}


# ---------- /api/trades ----------
BALANCE_CHECK = "a check of the cash at one broker. Where the app's own cash differs, it books a deposit or a withdrawal."


def trades_answer(v):
    seen, rows = defaultdict(int), []
    for t in v.book.trades:
        key, traded = f"{t['date']}|{t['ticker']}|{t['action']}|{t['currency']}", t["action"] in ("BUY", "SELL")
        seen[key] += 1
        rows.append({"id": key if seen[key] == 1 else f"{key}#{seen[key]}", "date": t["date"], "ticker": t["ticker"], "action": t["action"], "currency": t["currency"],
                     "broker": t.get("broker", ""), "shares": fig(t["typed_qty"]) if traded else None, "price": fig(t["typed_price"]) if traded else None,
                     "fee": fig(t["fee"]) if traded or t["action"] in ("DIVIDEND", "INTEREST") else None,
                     "amount": fig(t["amount"], "Not counted: these shares were sold with no purchase on record."),
                     "realized": fig(t["realized"]) if t["realized"] is not None else None, "inferred": t.get("inferred", False), "sheet": t.get("sheet")})
    checks = [{**t["sheet"], "why": BALANCE_CHECK, "check": True} for t in v.desk.trades if t["action"] == "BALANCE" and t.get("sheet")]
    others = sorted([*checks, *({**u, "check": False} for u in v.desk.unused)], key=lambda o: (o["cells"].get("Date", ""), o["row"]), reverse=True) if v.name == TOTAL else []
    return {**v.about(), "rows": rows[::-1], "others": others}


# ---------- /api/grid ----------
def grid_answer(v, indexes=tuple(INDEXES)):
    b, indexes = v.book, tuple(dict.fromkeys((SPY, *indexes)))

    def rows(size):
        sold, out = defaultdict(float), []
        for day, gain in b.sales:
            sold[measures.BUCKETS[size](day)] += gain
        for s in measures.buckets(b.dates, size):
            returns = {who: {m: v.rate(who, s, m, a_year=False) for m in METHODS} for who in ("me", *indexes)}
            out.append({"id": s.id, "start": b.dates[max(s.start, 0)], "end": b.dates[s.end], "returns": returns["me"], "index": {t: returns[t] for t in indexes},
                        "gap": {t: gaps(returns["me"], returns[t]) for t in indexes}, "realized": fig(sold[s.id]) if s.id in sold else None})
        return out
    return {**v.about(), "indexes": [{"id": t, "name": index_name(v.desk, t)} for t in indexes], "months": rows("M"), "quarters": rows("Q"), "years": rows("Y")}


# ---------- /api/series ----------
def series_answer(v, kind, period, method, indexes=(SPY,), ticker=""):
    """One chart, ready to draw: from the period's start date (the first trade's day for "ALL") to today.
    The rolling figures and the index's fall look back over the whole history, whatever the period, and are then cut to it.
    `ticker`: the two charts of a price show this holding's, and its trades, in place of the index's."""
    b, s = v.book, v.spans[period]
    out = {**v.about(), "kind": kind, "period": period, "method": method if kind == "return" else None, "dates": [], "lines": [], "marks": []}
    if s is None:
        return {**out, "withheld": v.short()}
    first, rolling = max(s.start, 0), kind in ("volatility", "sharpe", "sortino", "beta", "alpha")
    if rolling and v.all.days < HALF_YEAR:
        return {**out, "withheld": LONG_HISTORY}
    if kind == "cash" and b.cash is None:
        return {**out, "withheld": "This portfolio holds no cash."}
    if kind == "investments_fall" and v.me.falls(s) is None:
        return {**out, "withheld": NOTHING_HELD}
    if ticker and ticker not in b.market.closes:
        return {**out, "withheld": "No price history was found for it."}
    first = max(first, WINDOW) if rolling else first
    line = lambda id, name, values: {"id": id, "name": name, "values": values[first:]}
    funds = [(ticker, v.name_of(ticker) or ticker)] if ticker else [(t, index_name(v.desk, t)) for t in indexes]
    if kind == "value":
        out["lines"] = [line("me", "Value", b.value), line("invested", "Net invested", b.invested),
                        *(line(t, f"Same money in the {name}", track.value) for t, name in funds if (track := v.index(t)))]
    elif kind == "return":
        out["lines"] = [{"id": who, "name": name, "values": run(v, who, s, method, first)} for who, name in (("me", v.name), *funds)]
    elif kind == "gain":
        out["lines"] = [{"id": "me", "name": "Total gain", "values": [v.me.gain(Span(period, s.start, i)) for i in range(first, v.end + 1)]}]
    elif kind == "cash":
        out["lines"] = [line("cash", "Cash", b.cash_day)]
    elif kind == "investments_fall":
        out["lines"] = [{"id": "me", "name": "Fall in the investments", "values": [0.0] * (s.start >= 0) + v.me.falls(s).each}]      # no fall yet on the start date
    elif rolling:
        out["lines"] = [line("me", kind.capitalize(), rolling_figure(v, kind))]
    else:
        for t, name in funds:
            price = b.prices(t)
            out["lines"].append(line(t, name, price if kind == "index" else [f if p else None for f, p in zip(falls_of_price(price, v.all).each, price)]))
        out["marks"] = [{"date": t["date"], "action": t["action"]} for t in b.trades if t["action"] in ("BUY", "SELL") and t["amount"] is not None and t["date"] >= b.dates[first] and ticker in ("", t["ticker"])]
    return {**out, "dates": b.dates[first:]}


@lru_cache(maxsize=32)
def last_rates(base, portfolio, who):
    """The place of one line of the money-weighted chart of the whole history: what it was last worked out from, and its rates.
    It outlives the Desk. The key only finds the place: whether a rate still holds is told from the amounts themselves."""
    return {"line": ((), (), ())}


def money_run(track, price, place):
    """The money-weighted return from nothing to each day. A day's rate follows from the values and the money moves up to that day, and nothing else.
    So the days before the first one that differs from last time keep theirs, and after a refresh that is all but the newest."""
    worth = [x if p else None for x, p in zip(track.value, price)] if price else track.value         # None: no price yet, so no rate
    was_worth, was_flow, rates = place["line"]
    same = next((i for i, (now, then) in enumerate(zip(zip(worth, track.flow), zip(was_worth, was_flow))) if now != then), min(len(worth), len(rates)))
    out = list(rates[:same])
    last = next((r for r in reversed(out) if r is not None), 0.0)
    for i in range(same, len(worth)):
        rate = track.money(Span("ALL", -1, i), last) if worth[i] is not None else None
        last = rate if rate is not None else last
        out.append(rate)
    place["line"] = worth, track.flow, tuple(out)            # all three at once: another request may be reading it
    return out


def run(v, who, s, method, first):
    """The return since the start of a Span, for each day from `first` on. The start date itself is zero."""
    price = v.book.prices(who) if who != "me" else None
    track = v.me if who == "me" else measures.Track(price, [], price, price[0] or 0.0) if method == "time" else v.index(who)
    if method == "money" and s.start < 0 and track is not None:
        return money_run(track, price, last_rates(v.book.base, v.name, who))
    out, last = [], 0.0
    for i in range(first, v.end + 1):
        part = Span(s.id, s.start, i)
        if i == s.start:
            out.append(0.0)
        elif track is None or (price and not price[i]):
            out.append(None)
        elif method == "money":
            rate = track.money(part, last)
            last = rate if rate is not None else last
            out.append(rate)
        else:
            out.append(track.rate(part, method))
    return out


def rolling_figure(v, kind):
    """A risk figure over the 30 days ending on each day; None for the first 30."""
    b, index, out = v.book, measures.daily(v.book.prices(SPY)), []
    for i in range(v.end + 1):
        inside = [k for k in range(i - WINDOW + 1, i + 1) if b.steps[k] is not None] if i >= WINDOW else []
        if kind in ("beta", "alpha"):
            both = [k for k in inside if index[k] is not None]
            out.append(measures.against([b.steps[k] for k in both], [index[k] for k in both])[kind])
        else:
            out.append(measures.spread([b.steps[k] for k in inside])[kind])
    return out
