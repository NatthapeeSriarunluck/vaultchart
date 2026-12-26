"""Usage (from the repo root):
  scripts/py -m scripts.valuation                 summary of every stock
  scripts/py -m scripts.valuation MELI            one stock: forecasts, scenarios, sensitivity
  scripts/py -m scripts.valuation --live          use current Yahoo prices instead of the saved ones
  scripts/py -m scripts.valuation --html out.html write the interactive explorer page
"""
import argparse
import json
import urllib.request

from . import HERE, growth_check, load, value


def live_price(ticker):
    req = urllib.request.Request(f"https://query2.finance.yahoo.com/v8/finance/chart/{ticker}?range=1d&interval=1d",
                                 headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.load(resp)["chart"]["result"][0]["meta"]["regularMarketPrice"]


def summary(data):
    print(f"Prices as of {data['as_of']}. Fair value = probability-weighted, USD per share.\n")
    print(f"{'':5} {'price':>8} {'bear':>7} {'base':>7} {'bull':>7} {'fair':>7} {'px/fair':>8} {'for 15%':>8} {'return':>7}  method")
    rows = [(t, s, value(s, data["horizon"], data["hurdle"])) for t, s in data["stocks"].items()]
    for t, s, v in sorted(rows, key=lambda x: x[1]["price"] / x[2]["fair"]):
        b, m, u = (x["pv"] for x in v["rows"])
        hp = f"{v['hurdle_price']:8.0f}" if v["hurdle_price"] else f"{'-':>8}"
        ret = f"{v['implied_return']:7.1%}" if v["implied_return"] is not None else f"{'-':>7}"
        print(f"{t:5} {s['price']:8.2f} {b:7.0f} {m:7.0f} {u:7.0f} {v['fair']:7.0f} {s['price'] / v['fair'] - 1:+8.0%} {hp} {ret}"
              f"  {data['methods'][s['method']]['name']}")


def growth_table(data):
    print(f"\nGrowth check, % a year: last 3 years to {data['base_year']}, our 5-year forecast, history moved halfway to 5%."
          " Does not change fair value.")
    missing = []
    for t, s in sorted(data["stocks"].items()):
        g = growth_check(s, data["base_year"], data["horizon"])
        if not g:
            print(f"{t:5} not checked (history is not revenue, or the model is mid-cycle)")
            continue
        flag = "REASON NEEDED" if g["needs_reason"] else f"reason: {g['reason']}" if g["above"] else "not above base rate"
        print(f"{t:5} {g['history']:7.1%} {g['ours']:7.1%} {g['base_rate']:7.1%}  {flag}")
        missing += [t] if g["needs_reason"] else []
    if missing:
        print(f"Write growth_reason in assumptions.json for: {', '.join(missing)}")


def detail(data, t):
    s, H = data["stocks"][t], data["horizon"]
    m, v = data["methods"][s["method"]], value(s, H, data["hurdle"])
    print(f"{t}  {s['name']}  price ${s['price']:.2f}  discount rate {s['r']:.1%}")
    print(f"Method: {m['name']} ({m['stage']})\n  {m['idea']}\n  Formula: {m['formula']}\n  Misleads when: {m['misleads']}\n")
    h = s["history"]
    print(f"History, {h['label']} ($B): " + "  ".join(f"{y}: {x:g}" for y, x in zip(h["years"], h["values"])))
    for sc, row in zip(s["scenarios"], v["rows"]):
        print(f"\n{sc['name']} ({sc['prob']:.0%}): {sc['story']}")
        if s["method"] == "midcycle":
            print(f"  mid-cycle revenue {sc['revenue']:g} x margin {sc['margin']:.0%} = earnings {row['earnings']:.1f}"
                  f" x {sc['multiple']:g}, plus {s['net_cash_now'] + sc['peak_cash']:g} cash")
        else:
            for seg in sc["segments"]:
                print(f"  {seg['name']}: growth " + " ".join(f"{g:.0%}" for g in seg["growth"]) + f", margin {seg['margin'] * 100:g}%")
            print("  total by year: " + "  ".join(f"{data['base_year'] + i}: {x:.1f}" for i, x in enumerate(row["revenue"])))
            print(f"  {data['base_year'] + H} earnings {row['earnings']:.1f} x {sc['multiple']:g} + net cash {sc['net_cash']:g}"
                  f" over {row['shares5']:.3f}B shares = ${row['v5']:.0f} per share in {data['base_year'] + H}")
        print(f"  value per share today: ${row['pv']:.0f}")
    print(f"\nFair value ${v['fair']:.0f}; price is {s['price'] / v['fair'] - 1:+.0%} versus fair value.")
    if v["hurdle_price"]:
        print(f"Price for {data['hurdle']:.0%} a year: ${v['hurdle_price']:.0f}. Return implied by today's price: {v['implied_return']:.1%} a year."
              f" Base case needs an exit multiple of {v['multiple_needed']:.0f} to justify today's price.")
    print("\nFair value by discount rate (rows) and exit multiple change (columns):")
    ks = (0.8, 0.9, 1.0, 1.1, 1.2)
    print(f"{'':>7}" + "".join(f"{k - 1:+8.0%}" for k in ks))
    for dr in (-0.02, -0.01, 0, 0.01, 0.02):
        print(f"{s['r'] + dr:7.1%}" + "".join(f"{value(s, H, data['hurdle'], s['r'] + dr, k)['fair']:8.0f}" for k in ks))
    g = growth_check(s, data["base_year"], H)
    if g:
        print(f"\nGrowth check: {g['history']:.1%} a year over the last 3 years, our forecast {g['ours']:.1%}, history moved"
              f" halfway to 5% {g['base_rate']:.1%}. "
              + ("REASON NEEDED: write growth_reason in assumptions.json." if g["needs_reason"]
                 else f"Reason: {g['reason']}" if g["above"] else "Ours is not higher."))
    print("\nAssumptions:\n" + "\n".join(f"  - {n}" for n in s["notes"]))


def write_html(data, path, fragment):
    page = (HERE / "explorer.html").read_text(encoding="utf-8").replace("/*DATA*/null", json.dumps(data))
    if not fragment:  # a file you can open directly; the fragment form is for publishing as an Artifact
        page = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n' + page
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(page)
    print(f"wrote {path}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("ticker", nargs="?")
    ap.add_argument("--assumptions")
    ap.add_argument("--live", action="store_true")
    ap.add_argument("--html")
    ap.add_argument("--fragment", action="store_true")
    a = ap.parse_args()
    data = load(a.assumptions)
    if a.live:
        for t, s in data["stocks"].items():
            s["price"] = live_price(t)
        data["as_of"] = "live"
    if a.html:
        write_html(data, a.html, a.fragment)
    elif a.ticker:
        detail(data, a.ticker.upper())
    else:
        summary(data)
        growth_table(data)


if __name__ == "__main__":
    main()
