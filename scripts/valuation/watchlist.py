"""Quality watchlist: the price at which each stock would meet the playbook's return and asymmetry tests.

Usage (from the repo root): scripts/py -m scripts.valuation.watchlist

Target = the price at which the BASE case returns 15% a year over five years, counting cash kept or paid out where `kept` is set
Side check (2:1) = the price at which (bull - price) / (price - bear) is 2, using the scenarios' present values.
The playbook asks for both, so `buy` is the lower of the two.
Inputs: watchlist.json (drafts), plus the holdings' models in assumptions.json. A target says only that the
price test would pass. The Power statement, score and contract in wiki/playbook.md still come first.
"""
import json

from . import HERE, load, scenario


def targets(stock, horizon=5, hurdle=0.15):
    rows = []
    for sc in stock["scenarios"]:
        seg = sc["segments"][0]
        rev, earned = seg["base"], 0.0
        for g in seg["growth"][:horizon]:
            rev *= 1 + g
            earned += rev * seg["margin"] * (1 - sc.get("tax", 0))
        kept = stock.get("kept", 0) * earned
        rows.append(scenario({**stock, "share_growth": sc.get("share_growth", stock.get("share_growth"))},
                             {**sc, "net_cash": sc.get("net_cash", 0) + kept}, horizon))
    bear, base, bull = rows
    by_return = base["v5"] / (1 + hurdle) ** horizon
    by_asymmetry = (bull["pv"] + 2 * bear["pv"]) / 3
    return {"by_return": by_return, "by_asymmetry": by_asymmetry, "target": by_return, "buy": min(by_return, by_asymmetry),
            "bear": bear["pv"], "base": base["pv"], "bull": bull["pv"], "v5": base["v5"], "earnings5": base["earnings"]}


def power_multiple(stock, price, years=3):
    """Seessel's price test: today's price over base-case earnings three years out, at the mature margin. He vetoes above 20.

    A cross-check only. Our mature margin stands in for his harvest margin; do not also raise it for growth spending,
    because fast growers here already carry exit multiples above 20 (wiki/synthesis/2026-12-01-seessel-earnings-power.md).
    """
    b = stock["scenarios"][1]
    e = 0.0
    for s in b["segments"]:
        r = s["base"]
        for g in s["growth"][:years]:
            r *= 1 + g
        e += r * s["margin"] * (1 - b.get("tax", 0))
    shares = stock["shares"] * (1 + b.get("share_growth", stock.get("share_growth", 0))) ** years
    return price * shares / e


def main():
    from .__main__ import live_price
    data, held = load(HERE / "watchlist.json"), load()
    stocks = {**data["stocks"], **{t: {**held["stocks"][t], "gate": "held", "sector": s}
                                   for t, s in data["from_holdings"].items()}}
    rows = []
    for t, s in stocks.items():
        v = targets(s, held["horizon"], held["hurdle"])
        p = live_price(t)
        rows.append((v["target"] / p - 1, t, s, v, p, (v["v5"] / p) ** (1 / held["horizon"]) - 1))
    print(f"{'':5} {'price':>8} {'target':>8} {'gap':>6} {'base/yr':>8} {'bear':>6} {'base':>6} {'bull':>6} {'2:1':>7} {'buy':>7} {'EPx':>5}  gate   sector")
    for gap, t, s, v, p, r in sorted(rows, key=lambda x: -x[0]):
        print(f"{t:5} {p:8.2f} {v['target']:8.0f} {min(gap, 0):+6.0%} {r:8.1%} {v['bear']:6.0f} {v['base']:6.0f} {v['bull']:6.0f}"
              f" {v['by_asymmetry']:7.0f} {v['buy']:7.0f} {power_multiple(s, p):5.1f}  {s['gate']:6} {s['sector']}")


if __name__ == "__main__":
    main()
