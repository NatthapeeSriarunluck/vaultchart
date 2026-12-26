"""Extra portfolio views that sit on top of the core maths: concentration, correlation and expected dividends.
Pure functions, no network."""
from datetime import date, timedelta


def concentration(weights):
    """weights: {name: value}. How many equally sized holdings the portfolio behaves like, and the top shares."""
    total = sum(v for v in weights.values() if v > 0)
    if total <= 0:
        return None
    shares = sorted(((v / total, k) for k, v in weights.items() if v > 0), reverse=True)
    top = lambda n: sum(w for w, _ in shares[:n])
    return {"holdings": len(shares), "effective": 1 / sum(w * w for w, _ in shares),
            "largest": shares[0][1], "top1": top(1), "top3": top(3), "top5": top(5)}


def correlation(series, days=250):
    """series: {label: {ISO date: close}}. Correlation of daily returns over the dates every series shares
    (the most recent `days` of them). Returns None unless there are at least two series and 30 shared days."""
    labels = list(series)
    if len(labels) < 2:
        return None
    shared = sorted(set.intersection(*({day for day, close in s.items() if close} for s in series.values())))[-(days + 1):]
    if len(shared) < 31:
        return None
    rets = {k: [series[k][b] / series[k][a] - 1 for a, b in zip(shared, shared[1:])] for k in labels}

    def pearson(x, y):
        mx, my = sum(x) / len(x), sum(y) / len(y)
        cov = sum((a - mx) * (b - my) for a, b in zip(x, y))
        vx, vy = sum((a - mx) ** 2 for a in x), sum((b - my) ** 2 for b in y)
        return cov / (vx * vy) ** 0.5 if vx > 0 and vy > 0 else 0.0

    matrix = [[1.0 if a == b else pearson(rets[a], rets[b]) for b in labels] for a in labels]
    pairs = [matrix[i][j] for i in range(len(labels)) for j in range(i + 1, len(labels))]
    return {"labels": labels, "matrix": matrix, "average": sum(pairs) / len(pairs), "days": len(shared) - 1,
            "from": shared[0], "to": shared[-1]}


def a_year_on(day):
    """The same date one year later; 29 February becomes the 28th."""
    year = int(day[:4]) + 1
    return f"{year}-02-28" if day[5:] == "02-29" else f"{year}{day[4:]}"


def next_months(today):
    """Twelve calendar months, from the one `today` is in."""
    first = int(today[:4]) * 12 + int(today[5:7]) - 1
    return [f"{m // 12}-{m % 12 + 1:02d}" for m in range(first, first + 12)]


def payers(shares, hist, today, to_base):
    """What each holding is expected to pay over a year if it repeats the last twelve months, largest first.

    shares: {ticker: shares held now}; hist: {ticker: {"currency", "divs": [(date, per share)]}}; to_base(currency) ->
    multiplier into the display currency. Gross, before withholding tax. A payment is due one year after it was last paid."""
    since = (date.fromisoformat(today) - timedelta(days=365)).isoformat()
    rows = []
    for ticker, held in shares.items():
        h = hist.get(ticker) or {}
        paid = [(d, a) for d, a in h.get("divs", []) if since < d <= today]
        if not paid:
            continue
        worth = held * to_base(h["currency"])
        rows.append({"ticker": ticker, "currency": h["currency"], "per_share": sum(a for _, a in paid), "last_paid": paid[-1][0],
                     "annual": sum(a for _, a in paid) * worth, "due": [(a_year_on(d), a * worth) for d, a in paid]})
    return sorted(rows, key=lambda r: -r["annual"])
