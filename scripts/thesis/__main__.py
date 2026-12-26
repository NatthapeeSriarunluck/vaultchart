"""Usage (from the repo root):
  scripts/py -m scripts.thesis          BUY, HOLD, REVIEW, SELL or EXIT-BY for every holding
  scripts/py -m scripts.thesis NFLX     one thesis with its five questions and breakers

Edit scripts/thesis/theses.json: append each reported figure to a breaker's readings with its source.
An event breaker (op "event") takes true or false readings; remove its "draft" flag once the owner accepts it.
Reads status only. It places no trades.
"""
import sys

from . import buy_models, fired, load, prices, questions, verdict
from ..valuation.__main__ import live_price


def main():
    data, models = load(), buy_models()

    def live(t):
        got = prices(t, models, live_price)
        if got.status == "failed":
            print(f"{t}: no price ({got.why[:40]})", file=sys.stderr)
        return got.price, got.buy

    if len(sys.argv) > 1:
        t = sys.argv[1].upper()
        s = data["stocks"][t]
        p, b = live(t)
        act, why = verdict(s, data, p, b)
        print(f"{t}: {act}. {why}\n\n{s['thesis'] or 'No thesis.'}\n")
        if b:
            print(f"Price {p:.2f}, buy price {b:.0f}")
        for k, ok in questions(s, p, b).items():
            print(f"  {'yes' if ok else 'NO ':3} {k}")
        for x in s["breakers"]:
            f, last = fired(x), x["readings"][-1] if x["readings"] else None
            state = "DRAFT" if x.get("draft") else "FIRED" if f else "ok" if f is False else "no data" if not last else "watch"
            if x["op"] == "event":
                now = f"{'yes' if last['value'] else 'no'} ({last['period']})" if last else "not checked"
                print(f"  {x['type']:4} {state:8} {x['measure']}; happened: {now}; next {x['next_check']}")
                continue
            now = f"{last['value']} ({last['period']})" if last else "no reading"
            print(f"  {x['type']:4} {state:8} {x['measure']} {x['op']} {x['value']} for {x['periods']}; now {now}; next {x['next_check']}")
        return
    order = {"SELL": 0, "EXIT-BY": 1, "REVIEW": 2, "BUY": 3, "HOLD": 4}
    rows = []
    for t, s in data["stocks"].items():
        p, b = live(t)
        rows.append((t, s, p, b, *verdict(s, data, p, b)))
    for t, s, p, b, act, why in sorted(rows, key=lambda r: (order[r[4]], -r[1]["weight"])):
        blank = sum(not x["readings"] for x in s["breakers"])
        print(f"{act:8} {t:12} {s['weight']:5.1f}%  {p or 0:8.2f} buy {b or 0:6.0f}  {why}" + (f"  [{blank} breakers unread]" if blank else ""))


if __name__ == "__main__":
    main()
