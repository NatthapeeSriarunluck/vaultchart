"""Named portfolios (docs/vaultchart/spec.md 9.2): which holding belongs to which. Pure, no network.

The names come from a second tab of the Google Sheet, `Ticker,Portfolio`. Without it, holdings fall into portfolios by
type. The Total is every portfolio together plus the cash, so no portfolio can be called that.
"""
import csv
import io
from collections import Counter, defaultdict

from .classify import OTHER
from .portfolio import kind_of, underlying

TOTAL = "Total"
STOCKS, FUNDS, CRYPTO = BY_TYPE = ("Stocks", "ETFs & funds", "Bitcoin")


def portfolio_by_type(ticker, info):
    """Single companies, funds of any sort, or crypto."""
    known = OTHER.get(ticker) or OTHER.get(underlying(ticker))      # our own list first, so a failed price lookup cannot move a fund, nor a receipt on one
    if known:
        return CRYPTO if known[0] == "Crypto" else FUNDS
    kind = kind_of(ticker, info)
    return CRYPTO if kind == "Crypto" else FUNDS if kind in ("ETFs", "Funds", "Thai mutual funds") else STOCKS


def read(text):
    """({ticker: portfolio}, warnings) from the tab's CSV. Raises ValueError unless its heading is exactly Ticker,Portfolio."""
    rows = list(csv.reader(io.StringIO(text.lstrip("\ufeff"))))
    if not rows or [c.strip() for c in rows[0]] != ["Ticker", "Portfolio"]:
        raise ValueError("the portfolios tab does not start with the headings Ticker and Portfolio")
    listed, warnings = {}, []
    for row in rows[1:]:
        ticker, name = [c.strip() for c in (row + ["", ""])[:2]]
        ticker = ticker.upper()
        if not ticker and not name:
            continue
        if not ticker or not name:
            warnings.append(f"A row of the portfolios tab was left out: {ticker or name} has no {'portfolio' if ticker else 'ticker'}.")
            continue
        if name.lower() == TOTAL.lower():
            warnings.append(f"{ticker}: a portfolio cannot be called {TOTAL}, which is all of them together. Give it another name.")
            continue
        if listed.get(ticker, name) != name:
            warnings.append(f"{ticker} is listed in two portfolios, {listed[ticker]} and {name}. The last one counts.")
        listed.pop(ticker, None)                    # so the order of the portfolios follows the rows that count
        listed[ticker] = name
    return listed, warnings


def place(tickers, hist, listed):
    """({ticker: portfolio}, the portfolios in order, tickers that are not listed). `listed` is None when there is no tab."""
    placed = {t: (listed or {}).get(t) or portfolio_by_type(t, hist.get(t)) for t in tickers}
    used = set(placed.values())
    order = [name for name in dict.fromkeys([*(listed or {}).values(), *BY_TYPE]) if name in used]
    return placed, order, sorted(t for t in tickers if listed is not None and t not in listed)


def cash_homes(trades, placed):
    """{broker: the portfolio its cash counts in}: the one with the most of that broker's purchases, the first by name of equals.
    Under "" is the portfolio with the most of all of them, for a cash row that names no broker or one that never traded."""
    rows = defaultdict(Counter)
    for t in trades:
        if t["action"] == "BUY" and t["ticker"] in placed:
            rows[t.get("broker", "")][placed[t["ticker"]]] += 1
            rows[None][placed[t["ticker"]]] += 1
    most = lambda count: min(count, key=lambda name: (-count[name], name))
    return {"": most(rows[None]), **{broker: most(count) for broker, count in rows.items() if broker}} if rows else {}
