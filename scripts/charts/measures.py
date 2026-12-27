"""Periods, returns, falls and risk: the one definition of each (docs/vaultchart/spec.md 9.1).

Pure functions over daily lists. A list has one entry for every calendar day, so a distance between two places in it is
a number of days. The details (which days count, what happens in a short history) are written down in
tests/charts/fixtures/expected.md, sections 3 to 5.
"""
from bisect import bisect_right
from calendar import monthrange
from datetime import date, timedelta

PERIODS = ("1W", "1M", "3M", "6M", "YTD", "1Y", "ALL")
METHODS = ("simple", "money", "time")
MONTHS_BACK = {"1M": 1, "3M": 3, "6M": 6, "1Y": 12}
YEAR = 365              # days; also how many daily returns make a year, as the lists have one for every calendar day
HALF_YEAR = 181         # yearly risk figures on less than this mean nothing; six calendar months are never shorter
WINDOW = 30             # days behind each point of a rolling chart
EPS = 1e-9


# ---------- periods ----------
class Span:
    """A stretch of days: from the close at `start` (-1: from nothing, before the first day) to the close at `end`."""

    def __init__(self, id, start, end, days=None):
        self.id, self.start, self.end = id, start, end
        self.days = end - max(start, 0) if days is None else days      # a stretch from nothing starts on the first day

    def inside(self):
        return range(self.start + 1, self.end + 1)


def start_date(period, last):
    """The date whose close a period ending on `last` starts from. "ALL" has none: it starts from nothing."""
    day = date.fromisoformat(last)
    if period == "1D":
        return (day - timedelta(days=1)).isoformat()
    if period == "1W":
        return (day - timedelta(days=7)).isoformat()
    if period == "YTD":
        return f"{day.year - 1}-12-31"
    months = day.year * 12 + day.month - 1 - MONTHS_BACK[period]
    year, month = months // 12, months % 12 + 1
    return date(year, month, min(day.day, monthrange(year, month)[1])).isoformat()


def span(period, dates):
    """The Span of a period over `dates`, or None when it starts before the first of them."""
    end = len(dates) - 1
    if period == "ALL":
        return Span(period, -1, end)
    back = (date.fromisoformat(dates[-1]) - date.fromisoformat(start_date(period, dates[-1]))).days
    return Span(period, end - back, end) if end >= back else None


def quarter(day):
    return f"{day[:4]}-Q{(int(day[5:7]) + 2) // 3}"


BUCKETS = {"M": lambda day: day[:7], "Q": quarter, "Y": lambda day: day[:4]}


def buckets(dates, size):
    """One Span for each calendar month, quarter or year, oldest first. Each starts at the close of the last day before it."""
    name, out = BUCKETS[size], []
    for i, day in enumerate(dates):
        if out and out[-1].id == name(day):
            out[-1] = Span(name(day), out[-1].start, i)
        else:
            out.append(Span(name(day), i - 1, i))
    return out


# ---------- returns ----------
def yearly(rate, days):
    """A rate for `days` days as a rate for one year; None under a year. Everything lost stays everything lost."""
    return None if rate is None or days < YEAR else max(1 + rate, 0.0) ** (YEAR / days) - 1


def simple(start, end, added):
    return (end - start - added) / (start + added) if start + added > EPS else None


MOST_RATE = 1e6                                 # a money-weighted return above this many times the money is not looked for


def rounded(x, *amounts):
    """x, or 0 when it is only what rounding left of these amounts."""
    return 0.0 if abs(x) <= 1e-12 * sum(map(abs, amounts)) else x


def money_rate(start, end, flows, guess=0.0):
    """The rate r for the whole stretch that makes start x (1+r) + each flow x (1+r)^share equal to `end`.

    flows: [(share of the stretch still to come, money put in)], oldest first. When several rates solve it, the one nearest
    zero. None when none does, or only one above MOST_RATE. `guess` only makes it quicker: the answer is the same without it."""
    terms = [(1.0, start)] + [(share, amount) for share, amount in flows if amount]
    if not any(abs(amount) > EPS for _, amount in terms):            # nothing, or what rounding left of it
        return None
    dust = 1e-12 * max(abs(amount) for _, amount in terms)
    if abs(end) <= dust:
        end = 0.0
    if not end and all(amount >= 0 for _, amount in terms):
        return -1.0                                              # money only ever went in, and nothing is left

    def off(x):
        return sum(amount * x ** share for share, amount in terms) - end

    # Newton's method, starting from a good guess, is quick. Its answer counts only when it is the single one there is:
    # no money was taken out, or at that rate the balance never went below zero on the way.
    x = 1 + guess if guess > -1 else 1.0
    for _ in range(30):
        slope = sum(amount * share * x ** (share - 1) for share, amount in terms if share)
        if not slope:
            break
        step = off(x) / slope
        if not 0 < x - step < 1e9:
            break
        x -= step
        if abs(step) < 1e-14 * max(1.0, x):
            balance, at = 0.0, 1.0
            for share, amount in terms:
                balance, at = balance * x ** (at - share) + amount, share
                if balance < -EPS * (1 + abs(amount)):
                    break
            else:
                if x - 1 <= MOST_RATE:
                    return x - 1
            break
    # Otherwise walk away from zero in both directions until the balance changes sign.
    size, step, up, down = 0.0, 0.002, off(1.0), off(1.0)
    if abs(up) <= dust:
        return 0.0
    by_share = {0.0: -end}
    for share, amount in terms:
        by_share[share] = by_share.get(share, 0.0) + amount
    edge = next((total for _, total in sorted(by_share.items()) if abs(total) > dust), 0.0)     # the sign off(x) has just above x = 0
    while size < MOST_RATE:
        nearer, size = size, min(size + step, MOST_RATE)
        step = min(step * 1.02, 0.05 * (1 + size))
        found = []
        for sign, before in ((1, up), (-1, down)):
            if sign < 0 and nearer >= 1:                         # a loss goes no further than everything
                continue
            at, end_of_step = 1 + sign * nearer, max(1 + sign * size, 1e-12)     # not 0, which solves every stretch that ends with nothing
            while at != end_of_step:
                # Close to a total loss two rates can lie next to each other, so there the steps shrink with what is left.
                far = max(end_of_step, 0.9 * at) if at < 0.1 else end_of_step
                now = off(far)
                if before * now <= 0:
                    lo, hi = at, far
                    for _ in range(100):
                        mid = (lo + hi) / 2
                        if before * off(mid) <= 0:
                            hi = mid
                        else:
                            lo = mid
                    found.append((lo + hi) / 2 - 1)
                    break
                at, before = far, now
            else:
                if end_of_step == 1e-12 and before * edge < 0:   # what solves it is smaller still: everything was lost, to twelve digits
                    found.append(-1.0)
            if sign > 0:
                up = before
            else:
                down = before
        if found:
            return min(found, key=abs)
    return None


class Track:
    """A value day by day, with the money put in and taken out: a portfolio, or the same money in an index.

    level: the daily index behind the time-weighted return (for an index fund, its price); its value before the first day is `origin`.
    busy: for a portfolio, whether anything was held or bought on each day.
    lost: for a portfolio, on how many days so far everything was lost. The level leaves those days out.
    whole: for a portfolio whose cash is counted, the Track of holdings and cash together. The time-weighted return is then
           read from its level; `level` stays the index of the holdings alone, which the falls use."""

    def __init__(self, value, flow, level, origin=1.0, busy=None, lost=None, whole=None):
        self.value, self.flow, self.level, self.origin, self.busy, self.lost, self.whole = value, flow, level, origin, busy, lost, whole
        self.moves = [i for i, f in enumerate(flow) if f]
        self.moved = [flow[i] for i in self.moves]

    def at(self, i):
        return self.value[i] if i >= 0 else 0.0

    def within(self, s):
        """Where the moves of a Span are in `moves`. Looked up, not searched for: a chart asks it for every day."""
        return slice(bisect_right(self.moves, s.start), bisect_right(self.moves, s.end))

    def added(self, s):
        return sum(self.moved[self.within(s)])

    def gain(self, s):
        return self.at(s.end) - self.at(s.start) - self.added(s)

    def simple(self, s):
        return simple(self.at(s.start), self.at(s.end), self.added(s))

    def money(self, s, guess=0.0):
        """For the stretch itself, never yearly."""
        share = (lambda i: (s.end - i) / s.days) if s.days else (lambda i: 1.0)
        return money_rate(self.at(s.start), self.at(s.end), [(share(i), self.flow[i]) for i in self.moves[self.within(s)]], guess)

    def time(self, s):
        """With the cash that waited beside the holdings, where it is counted."""
        alone = self.holdings(s)
        return alone if not self.whole or alone is None else self.whole.holdings(s)

    def holdings(self, s):
        """The time-weighted return of the holdings alone."""
        if self.busy and not any(self.busy[i] for i in s.inside()):
            return None                             # nothing was at work, which is not a return of zero
        if self.lost and self.lost[s.end] > (self.lost[s.start] if s.start >= 0 else 0):
            return -1.0
        before = self.level[s.start] if s.start >= 0 else self.origin
        return self.level[s.end] / before - 1 if before else None

    def rate(self, s, method):
        return getattr(self, method)(s)

    def falls(self, s):
        """The Falls of a portfolio's investments, money in and out left aside; None where there is no time-weighted return."""
        if self.holdings(s) is None:
            return None
        gone, start = (self.lost[s.start], self.level[s.start]) if s.start >= 0 else (0, self.origin)
        return Falls([0.0 if lost > gone else level for level, lost in zip(self.level, self.lost)], s, start)


def invest(units, amount, price):
    """(units of an index fund after `amount` goes in, or comes out below zero, at `price`; what really moved).
    Taking out more than the position is worth empties it, and the rest is not taken."""
    worth = units * price
    return (0.0, -worth) if amount <= -worth else (units + amount / price, amount)


def same_money(flow, price):
    """The same money in an index fund, day by day. None when the fund has no price on a day money moved."""
    units, value, moved = 0.0, [], []
    for amount, p in zip(flow, price):
        if amount:
            if not p:
                return None
            units, amount = invest(units, amount, p)
        value.append(units * p if p else 0.0)
        moved.append(amount)
    return Track(value, moved, price, price[0] or 0.0)


def same_money_now(flows, price):
    """(value, total gain) at the end of `price` of the same money in an index fund, for a few moves {day: amount}. None as above."""
    units = put_in = 0.0
    for i in sorted(flows):
        if not price[i]:
            return None
        units, amount = invest(units, flows[i], price[i])
        put_in += amount
    return units * price[-1], units * price[-1] - put_in


# ---------- falls ----------
class Falls:
    """How far a price, or the index behind the time-weighted return, stands below its highest so far, day by day over a Span.
    `start` is its value at the close the Span starts from, so a loss on the first day is a fall too."""

    def __init__(self, level, s, start):
        high, high_at, run = start, max(s.start, 0), 0
        self.each, self.deepest, self.longest = [], 0.0, 0
        self.low_at = self.from_at = high_at
        self.over_at = None                                     # the first day the deepest fall was over
        for i in s.inside():
            if level[i] > high * (1 + 1e-12):
                high, high_at = level[i], i
            fall = rounded(level[i] / high - 1, 1) if high > 0 else 0.0
            self.each.append(fall)
            if fall < self.deepest - 1e-13:
                self.deepest, self.low_at, self.from_at, self.over_at = fall, i, high_at, None
            elif self.over_at is None and self.deepest < 0 and fall >= -EPS:
                self.over_at = i
            run = run + 1 if fall < -EPS else 0
            self.longest = max(self.longest, run)

    @property
    def now(self):
        return self.each[-1] if self.each else 0.0


# ---------- risk ----------
def mean(xs):
    return sum(xs) / len(xs)


def spread(returns):
    """Volatility, Sharpe and Sortino of daily returns, each for a year, no risk-free rate taken off."""
    out = {"volatility": None, "sharpe": None, "sortino": None}
    if len(returns) < 2:
        return out
    middle = mean(returns)
    out["volatility"] = (sum((r - middle) ** 2 for r in returns) / (len(returns) - 1) * YEAR) ** 0.5
    down = (mean([min(r, 0.0) ** 2 for r in returns]) * YEAR) ** 0.5
    out["sharpe"] = middle * YEAR / out["volatility"] if out["volatility"] > EPS else None
    out["sortino"] = middle * YEAR / down if down > EPS else None
    return out


def against(returns, index):
    """Beta, yearly alpha and the correlation of daily returns with an index's returns on the same days."""
    if len(returns) < 4:
        return {"beta": None, "alpha": None, "correlation": None}
    mine, theirs = mean(returns), mean(index)
    varies, moves = sum((y - theirs) ** 2 for y in index), sum((x - mine) ** 2 for x in returns)
    together = sum((x - mine) * (y - theirs) for x, y in zip(returns, index))
    beta = together / varies if varies > 0 else None
    return {"beta": beta, "alpha": None if beta is None else (mine - beta * theirs) * YEAR,
            "correlation": together / (varies * moves) ** 0.5 if varies > 0 and moves > EPS ** 2 else None}


def daily(price):
    """Each day's return of a price list; None where there is none."""
    return [None] + [b / a - 1 if a and b else None for a, b in zip(price, price[1:])]


def calmar(rate, days, deepest):
    """A yearly return over the deepest fall. Six months are enough to state it, as for the other risk figures."""
    if rate is None or deepest >= 0 or days < HALF_YEAR:
        return None
    return (max(1 + rate, 0.0) ** (YEAR / days) - 1) / -deepest
