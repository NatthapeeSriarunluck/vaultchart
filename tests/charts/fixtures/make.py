"""Writes the invented price files in main/prices. Run it only to add a symbol or change a path:

  scripts/py tests/charts/fixtures/make.py

Every price here is made up. Each symbol walks between the anchor prices below with small random steps from a fixed
seed, so the files come out the same on every machine. After a change, update the expected values too (see README.md).
"""
import math
import random
from datetime import date, timedelta
from pathlib import Path

OUT = Path(__file__).parent / "main" / "prices"
CLOSED = {"2024-12-25", "2025-01-01", "2025-07-04", "2025-11-27", "2025-12-25", "2026-01-01", "2026-04-03"}     # no US trading
US_END, NOW = "2026-05-19", "2026-05-20"           # it is evening in Bangkok on 20 May: Wall Street has not opened yet
# symbol: (days it trades, decimals, size of a daily step, volume, {date: price})
PATHS = {
    "AAPL": ("us", 2, 0.011, 52e6, {"2022-01-03": 150, "2024-01-02": 185, "2025-01-15": 230, "2025-04-08": 175, "2025-08-11": 226, "2025-12-31": 270, "2026-02-10": 262, "2026-04-06": 240, US_END: 285}),
    "NVDA": ("us", 2, 0.018, 210e6, {"2024-01-02": 14, "2025-03-10": 27.6, "2025-09-15": 44, "2026-01-20": 47, "2026-03-30": 41, US_END: 56}),       # after the 4-for-1 split
    "KO": ("us", 2, 0.006, 15e6, {"2024-01-02": 60, "2025-02-24": 71, "2025-11-20": 72, US_END: 66}),
    "TSLA": ("us", 2, 0.022, 90e6, {"2024-01-02": 248, "2025-02-03": 383, "2025-04-08": 222, "2025-07-21": 329, "2026-03-16": 395, US_END: 362}),
    "MSFT": ("us", 2, 0.010, 21e6, {"2024-01-02": 370, "2025-01-21": 428, "2025-10-28": 542, US_END: 505}),
    "DIS": ("us", 2, 0.011, 9e6, {"2024-01-02": 91, "2025-05-27": 118, "2025-11-14": 104, US_END: 109}),
    "V": ("us", 2, 0.009, 6e6, {"2024-01-02": 260, "2025-04-14": 330, "2026-01-12": 350, US_END: 337}),
    "GE": ("us", 2, 0.012, 5e6, {"2025-01-02": 168, "2026-04-08": 290, US_END: 301}),
    "VT": ("us", 2, 0.007, 3e6, {"2024-01-02": 103, "2025-01-15": 118, "2025-04-08": 101, "2025-12-31": 141, US_END: 148}),
    "SPY": ("us", 2, 0.007, 70e6, {"2024-01-02": 472, "2025-01-15": 592, "2025-04-08": 497, "2025-12-31": 683, "2026-03-30": 655, US_END: 741}),
    "QQQ": ("us", 2, 0.009, 45e6, {"2024-01-02": 402, "2025-01-15": 515, "2025-04-08": 416, "2025-12-31": 615, "2026-03-30": 583, US_END: 668}),
    "GC=F": ("us", 1, 0.007, 1.5e5, {"2024-01-02": 2065, "2025-10-20": 4360, US_END: 4212}),
    "AAPL80.BK": ("weekday", 2, 0.010, 4e5, {"2024-01-02": 19.9, "2025-05-12": 21.6, "2025-12-30": 26.9, "2026-04-20": 26.4, NOW: 28.75}),
    "THB=X": ("weekday", 4, 0.0025, 0, {"2024-01-02": 34.3, "2025-01-15": 34.62, "2025-06-30": 32.5, "2025-12-31": 31.5, NOW: 32.84}),
    "EURUSD=X": ("weekday", 4, 0.0035, 0, {"2024-01-02": 1.0956, "2025-01-15": 1.0291, "2025-12-31": 1.1742, NOW: 1.1618}),
    "BTC-USD": ("daily", 2, 0.021, 3e10, {"2024-01-02": 44900, "2025-01-15": 99000, "2025-08-20": 113250, "2025-10-06": 124000, "2026-02-05": 70500, NOW: 97250}),
    "DEMOEQ.BKFUND": ("weekday", 4, 0.006, 0, {"2024-01-02": 10, "2025-03-17": 11.2345, "2025-11-03": 12.6018, "2026-05-18": 13.4207}),
}


def days(first, last, kind):
    d, end = date.fromisoformat(first), date.fromisoformat(last)
    while d <= end:
        if kind == "daily" or (d.weekday() < 5 and not (kind == "us" and d.isoformat() in CLOSED)):
            yield d.isoformat()
        d += timedelta(days=1)


def walk(symbol, kind, decimals, step, volume, anchors):
    """[(date, open, high, low, close, volume)]: a random walk pulled onto each anchor price."""
    rng, dates = random.Random(symbol), list(days(min(anchors), max(anchors), kind))
    fixed = [(i, math.log(anchors[d])) for i, d in enumerate(dates) if d in anchors]
    closes = []
    for (i0, a), (i1, b) in zip(fixed, fixed[1:]):
        n, path = i1 - i0, [0.0]
        for _ in range(n):
            path.append(path[-1] + rng.gauss(0, step))
        closes += [math.exp(a + (b - a) * k / n + path[k] - path[-1] * k / n) for k in range(n)]
    closes.append(math.exp(fixed[-1][1]))
    rows, before = [], closes[0]
    for d, c in zip(dates, closes):
        o = before * math.exp(rng.gauss(0, step / 3))
        hi, lo = max(o, c) * (1 + abs(rng.gauss(0, step / 3))), min(o, c) * (1 - abs(rng.gauss(0, step / 3)))
        rows.append((d, *(f"{x:.{decimals}f}" for x in (o, hi, lo, c)), str(round(volume * math.exp(rng.gauss(0, 0.25))))))
        before = c
    return rows


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for symbol, spec in PATHS.items():
        text = "date,open,high,low,close,volume\n" + "".join(",".join(r) + "\n" for r in walk(symbol, *spec))
        (OUT / f"{symbol}.csv").write_text(text, encoding="utf-8", newline="\n")
        print(f"{symbol}: {text.count(chr(10)) - 1} days")
