"""The two calculators of the Plan page. Arithmetic on numbers the owner types; neither suggests what those should be."""
from collections import defaultdict
from decimal import ROUND_HALF_UP, Decimal

from . import measures
from .answers import EPS, fig, share, underlying

MOST_YEARS, MOST_GROWTH = 50, 1000              # larger inputs are cut to these, so the sums stay finite
CASH, ROUNDING = "Cash", 0.0005                 # the cash's name among the targets; how far off 100% their sum may be
PARTS, CENT = ("value", "paid", "growth"), 0.005


def rebalance(v, targets, new_money=0.0, buy_only=False):
    """What to buy or sell to bring each company to a target share of the whole: the holdings, the cash and the new money.

    targets: {company: percent}, and under CASH the share of the Total to keep in cash. What has a typed target keeps it. The rest share
    whatever is left, in proportion to what they are worth now, so the targets add up to 100% unless the typed ones alone go over it."""
    b, companies = v.book, defaultdict(list)
    for h in v.open:
        companies[underlying(h.ticker)].append(h)
    now = {name: sum(h.worths[-1] for h in held) for name, held in sorted(companies.items(), key=lambda kv: -sum(h.worths[-1] for h in kv[1]))}
    if b.cash is not None:
        now[CASH] = max(0.0, b.cash_day[-1])
    whole, typed = sum(now.values()) + new_money, {name: targets[name] / 100 for name in now if name in targets}
    typed_sum, others = sum(typed.values()), sum(value for name, value in now.items() if name not in typed)
    left = max(0.0, 1 - typed_sum)
    target = {name: typed[name] if name in typed else value * left / others if others > EPS else 0.0 for name, value in now.items()}
    added = sum(target.values())
    complete = abs(added - 1) <= ROUNDING
    trade = {name: target[name] * whole - now[name] for name in now if name != CASH}
    if buy_only:                                # what is there to spend goes to the companies that are short, by how short they are
        need, spare = sum(t for t in trade.values() if t > 0), max(0.0, new_money + now.get(CASH, 0.0) - target.get(CASH, 0.0) * whole)
        trade = {name: t * min(1.0, spare / need) if t > 0 else 0.0 for name, t in trade.items()}
    result = lambda amount: fig(amount if complete else None, f"The targets add up to {hundredths(added * 100):g}%, not 100%.")
    buy, sell = sum(t for t in trade.values() if t > 0), sum(t for t in trade.values() if t < 0)
    about = lambda name: {"value": fig(now[name]), "now": fig(share(now[name], whole)), "target": fig(target[name]), "typed": name in typed}
    cash_share = target[CASH] if CASH in typed else share(now.get(CASH, 0.0), sum(now.values())) or 0.0
    return {**v.about(), "whole": fig(whole), "new_money": fig(new_money),
            "rows": [{"id": name, **about(name), "gap": fig(target[name] - (share(now[name], whole) or 0.0)), "trade": result(trade[name]),
                      "listings": listings(companies[name], now[name], trade[name], result)} for name in trade],
            "cash": {**about(CASH), "after": result(now[CASH] + new_money - buy - sell)} if CASH in now else None,
            "targets": fig(added), "complete": complete, "buy": result(buy), "sell": result(sell), "net": result(buy + sell),
            "scaled": parts_of(typed, 100.0), "equal": parts_of(dict.fromkeys(trade, 1.0), 100.0 * (1 - cash_share))}


def listings(held, value, trade, result):
    """The trade in a company, shared among the securities through which it is held as they are worth now, so that no more is sold of one than there is."""
    out = []
    for h in held:
        part = trade * h.worths[-1] / value if value > EPS else 0.0
        shares = part * h.shares / h.worths[-1] if h.worths[-1] > EPS else None
        out.append({"ticker": h.ticker, "trade": result(part), "shares": result(shares) if shares is not None else fig(None, "It has no price.")})
    return out


def hundredths(x):
    return float(Decimal(x).quantize(Decimal("0.01"), ROUND_HALF_UP))


def parts_of(sizes, total):
    """{name: percent}: `total` percent shared out by size, in hundredths that add up to exactly that. {} when there is nothing to share it by."""
    whole = sum(sizes.values())
    if whole <= EPS:
        return {}
    exact = {name: size / whole * total * 100 for name, size in sizes.items()}
    out = {name: int(x + 1e-9) for name, x in exact.items()}
    short = round(total * 100) - sum(out.values())                          # those cut the most get one hundredth more
    for name in sorted(exact, key=lambda n: out[n] - exact[n])[:short]:
        out[name] += 1
    return {name: n / 100 for name, n in out.items()}


def goal(v, monthly, rate, years):
    """The value after `years` if `monthly` goes in at each month's end and everything grows by `rate` percent a year."""
    b = v.book
    rate, years = min(rate, MOST_GROWTH), min(years, MOST_YEARS)
    point = lambda month, value, paid: {"month": month, "value": fig(value), "paid": fig(paid), "growth": fig(value - paid)}
    grow, past, value, paid = (1 + rate / 100) ** (1 / 12), [], 0.0, 0.0
    for s in measures.buckets(b.dates, "M"):
        planned = point(s.id, value * grow + monthly, paid + monthly)       # from where the month before really ended
        value, paid = b.value[s.end], b.invested[s.end]
        month, over = point(s.id, value, paid), s.end < len(b.dates) - 1
        past.append({**month, "plan": {k: planned[k] for k in PARTS}, "met": {k: month[k]["value"] >= planned[k]["value"] - CENT for k in PARTS} if over else None})
    future = []
    first = int(b.last[:4]) * 12 + int(b.last[5:7])                         # the month after this one, counted from year zero
    for m in range(first, first + max(1, int(years * 12 + 0.5))):
        value, paid = value * grow + monthly, paid + monthly
        future.append(point(f"{m // 12}-{m % 12 + 1:02d}", value, paid))
    return {**v.about(), "monthly": monthly, "rate": rate, "years": years, "value": fig(b.value[-1]), "goal": fig(value, estimate=True),
            "progress": fig(b.value[-1] / value if value > 0 else 0.0, estimate=True), "past": past, "future": future}
