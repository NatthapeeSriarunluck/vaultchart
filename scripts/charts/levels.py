"""Entry levels: up to three prices below today's price to plan buys around, marked on the chart.

Every level below the price is collected from four sources:
- demand zones on weekly bars and on daily bars (zones.py)
- the 200-day, 50-week and 200-week averages
- the valuation model's prices, passed in by the caller (fair value, and the prices that return 12% and 15% a year)
Levels within 3% of each other count as one level with several reasons. The three nearest that sit at least
5% apart are kept; anything more than 55% below the price is ignored.

This is arithmetic on price history and on the repo's own valuation model, not a recommendation.
"""
from .zones import zones

AVERAGES = ((200, "200-day average", "daily"), (50, "50-week average", "weekly"), (200, "200-week average", "weekly"))


def candidates(price, daily, weekly, model=()):
    """[(level, reason)] for every level under the price. daily and weekly are bars as dicts with h, l and c."""
    found = [(lv, why) for lv, why in model if lv and lv < price]
    for name, bars in (("weekly", weekly[-520:]), ("daily", daily[-1260:])):
        demand, _ = zones([b["h"] for b in bars], [b["l"] for b in bars], [b["c"] for b in bars])
        found += [(z["top"], f"{name} demand zone") for z in demand if z["top"] < price]
    for n, why, which in AVERAGES:
        bars = daily if which == "daily" else weekly
        if len(bars) >= n:
            avg = sum(b["c"] for b in bars[-n:]) / n
            if avg < price:
                found.append((avg, why))
    return found


def pick(price, found, count=3, merge=0.03, apart=0.05, floor=0.45):
    """The `count` nearest levels at least `apart` from each other, as {price, reasons}; close levels are merged."""
    groups = []
    for lv, why in sorted(found, reverse=True):
        if lv >= price or lv < price * floor:
            continue
        if groups and groups[-1]["price"] / lv - 1 <= merge:
            if why not in groups[-1]["reasons"]:
                groups[-1]["reasons"].append(why)
        else:
            groups.append({"price": lv, "reasons": [why]})
    out = []
    for g in groups:
        if not out or out[-1]["price"] / g["price"] - 1 >= apart:
            out.append(g)
        if len(out) == count:
            break
    return out
