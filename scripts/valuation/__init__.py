"""Scenario valuation of the stock holdings.

Every stock has three scenarios (bear, base, bull). Money is in $B, shares in B.

Path methods: each segment's base grows along a yearly growth list; year-5 earnings =
sum(segment revenue x margin) x (1 - tax); value per share in year 5 =
(earnings x exit multiple + net cash) / year-5 shares; discounted to today at r.

Mid-cycle method (cyclicals): mid-cycle earnings x multiple, discounted from the year the
cycle normalizes, plus cash on hand and cash built in the boom, per share.

Fair value is the probability-weighted present value. explorer.html repeats this
arithmetic in JavaScript so the page can recalculate as you type.
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load(path=None):
    return json.loads(Path(path or HERE / "assumptions.json").read_text(encoding="utf-8"))


def scenario(stock, sc, horizon, r=None, mult_k=1.0):
    r = stock["r"] if r is None else r
    if stock["method"] == "midcycle":
        e = sc["revenue"] * sc["margin"]
        pv = (e * sc["multiple"] * mult_k / (1 + r) ** stock["years_to_midcycle"]
              + (stock["net_cash_now"] + sc["peak_cash"]) / (1 + r) ** stock["cash_years"]) / stock["shares"]
        return {"revenue": [sc["revenue"]], "earnings": e, "v5": None, "pv": pv}
    paths = []
    for seg in sc["segments"]:
        rev = [seg["base"]]
        for g in seg["growth"][:horizon]:
            rev.append(rev[-1] * (1 + g))
        paths.append(rev)
    e5 = sum(p[-1] * seg["margin"] for p, seg in zip(paths, sc["segments"])) * (1 - sc.get("tax", 0))
    sh5 = stock["shares"] * (1 + stock["share_growth"]) ** horizon
    v5 = (e5 * sc["multiple"] * mult_k + sc["net_cash"]) / sh5
    return {"revenue": [sum(x) for x in zip(*paths)], "earnings": e5, "shares5": sh5, "v5": v5,
            "pv": v5 / (1 + r) ** horizon}


def value(stock, horizon=5, hurdle=0.15, r=None, mult_k=1.0):
    rows = [scenario(stock, sc, horizon, r, mult_k) for sc in stock["scenarios"]]
    probs = [sc["prob"] for sc in stock["scenarios"]]
    out = {"rows": rows, "fair": sum(p * x["pv"] for p, x in zip(probs, rows)),
           "hurdle_price": None, "implied_return": None, "multiple_needed": None}
    if stock["method"] != "midcycle":
        ev5 = sum(p * x["v5"] for p, x in zip(probs, rows))
        base, rr = rows[1], stock["r"] if r is None else r
        out["hurdle_price"] = ev5 / (1 + hurdle) ** horizon
        out["implied_return"] = (ev5 / stock["price"]) ** (1 / horizon) - 1 if ev5 > 0 else None
        # exit multiple the base case needs for today's price to be fair
        out["multiple_needed"] = ((stock["price"] * (1 + rr) ** horizon * base["shares5"]
                                   - stock["scenarios"][1]["net_cash"]) / base["earnings"])
    return out


def growth_check(stock, base_year, horizon=5):
    """Our growth beside a base rate: recent growth moved halfway to 5%. None where it does not apply.

    In the 2026-12-01 backtest (wiki/synthesis/2026-12-01-valuation-autoresearch.md) that rule cut revenue forecast
    error 20% on unseen years. It is a check on forecasts, never an input to fair value. Only revenue was tested, so
    only revenue histories qualify. History is the three years ending at the base year the forecast starts from.
    """
    h, then = stock["history"], base_year - 3
    if stock["method"] == "midcycle" or h["label"] != "Revenue" or then not in h["years"]:
        return None
    old = h["values"][h["years"].index(then)]
    if old <= 0:
        return None
    span = 2.75 if "12 months to Sep" in stock.get("now_label", "") else 3  # calendar 2023 to a September year-end is 2.75 years
    past = (sum(g["base"] for g in stock["scenarios"][1]["segments"]) / old) ** (1 / span) - 1
    ours = 0.0
    for sc in stock["scenarios"]:
        rev = scenario(stock, sc, horizon)["revenue"]
        ours += sc["prob"] * ((rev[-1] / rev[0]) ** (1 / horizon) - 1)
    rate = 0.5 * min(max(past, -0.10), 0.60) + 0.025  # same limits as the backtest
    reason = stock.get("growth_reason", "").strip()
    return {"history": past, "ours": ours, "base_rate": rate, "above": ours > rate, "reason": reason,
            "needs_reason": ours > rate and not reason}
