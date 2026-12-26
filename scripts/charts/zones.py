"""Supply and demand zones on daily bars, for the chart's entry levels.

The rules follow "FluidTrades - SMC Lite" by Pmgjiv, an open-source TradingView indicator
(tradingview.com/script/YdtBEh4F-FluidTrades-SMC-Lite), and repeat TA.zones in
web/src/candle/indicators.js, which draws the same zones on the chart. Keep the two in step:

- a swing high (low) is a bar whose high (low) is the extreme of `swing` bars on each side
- each swing low starts a demand zone above it and each swing high a supply zone below it, ATR(50) x width/10 tall
- a new zone is skipped when its middle is within 2 ATR of the middle of a standing zone of the same kind
- at most `keep` zones of each kind are tracked; the oldest drops out
- a close through the far side of a zone breaks it
"""


def atr(h, l, c, n=50):
    """Wilder's average true range, seeded with the simple average of the first n true ranges."""
    out, prev, seed = [None] * len(h), None, 0.0
    for i in range(len(h)):
        tr = h[i] - l[i] if i == 0 else max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1]))
        if prev is None:
            seed += tr
            if i + 1 == n:
                out[i] = prev = seed / n
        else:
            out[i] = prev = tr / n + prev * (1 - 1 / n)
    return out


def zones(h, l, c, swing=10, keep=20, width=2.5, atr_len=50):
    """(demand, supply): the zones still standing after the last bar, newest first, as {top, bottom, poi, bar}."""
    a = atr(h, l, c, atr_len)
    slots = {"supply": [None] * keep, "demand": [None] * keep}

    def pivot(arr, i, sign):
        return all(sign * arr[i] >= sign * arr[i - j] and sign * arr[i] > sign * arr[i + j] for j in range(1, swing + 1))

    def add(kind, price, i, t):
        if a[t] is None:
            return
        buf = a[t] * width / 10
        top, bottom = (price, price - buf) if kind == "supply" else (price + buf, price)
        poi = (top + bottom) / 2
        if any(z and abs(poi - z["poi"]) <= 2 * a[t] for z in slots[kind]):
            return
        slots[kind].pop()
        slots[kind].insert(0, {"top": top, "bottom": bottom, "poi": poi, "bar": i})

    for t in range(2 * swing, len(c)):
        i = t - swing
        if pivot(h, i, 1):
            add("supply", h[i], i, t)
        elif pivot(l, i, -1):
            add("demand", l[i], i, t)
        slots["supply"] = [None if z and c[t] >= z["top"] else z for z in slots["supply"]]
        slots["demand"] = [None if z and c[t] <= z["bottom"] else z for z in slots["demand"]]
    return [z for z in slots["demand"] if z], [z for z in slots["supply"] if z]
