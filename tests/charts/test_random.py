"""The app and the reference script (fixtures/expected.py), written apart from each other, on ledgers made up at random."""
import random
from datetime import date, timedelta

import pytest

from scripts.charts import holdings, look, year
from scripts.charts.answers import Desk, grid_answer, lots_answer, portfolio_answer, series_answer, trades_answer

from . import figures
from .test_expected import COLUMNS, small

PLACED = {"AAA": "One", "BBB": "One", "CCC": "Two", "DDD": "Two"}
LEVELS = {"THB=X": (33.0,), "SPY": (600.0,), "QQQ": (500.0,), "AAA": (5.0, 100.0), "BBB": (30.0, 900.0), "CCC": (5.0, 100.0), "DDD": (200.0, 3000.0)}
CASH = ("Deposit", "Withdraw", "Interest", "Fee", "Dividend", "Balance")
BROKERS = ("Dime", "Dime", "Webull", "Nobody's", "")       # one the app does not know, and none
CHARTS = {"F012", "F014", "F016", "F161"}               # some of them; when one is there, all are
NO_MODELS = {"F091", "F092", "F093", "F095"}          # the fair values need the repo's own valuation models


def made_up(seed):
    """(rows, closes, facts about the tickers, last day) with what has gone wrong before: sales in parts, of everything, of more than is held and of all but
    next to nothing, several trades a day with and without a time, free shares, sales for nothing, a split, and rows for cash."""
    r = random.Random(seed)
    first, length = date(2025, 1, 1) + timedelta(days=r.randrange(300)), r.choice((5, 40, 200, 420))
    iso = lambda i: (first + timedelta(days=i)).isoformat()
    closes = {}
    for ticker, levels in LEVELS.items():
        level, closes[ticker] = r.choice(levels), {}
        for i in range(length + 1):
            closes[ticker][iso(i)] = level = round(level * (1 + r.gauss(0, 0.004 if ticker == "THB=X" else 0.02)), 6)

    kept_at = random.Random(f"brokers {seed}")          # its own, so that these ledgers stay what they were
    rows, held, timed = [], dict.fromkeys(PLACED, 0.0), r.random() < 0.3
    for d in [iso(0), *sorted(iso(r.randrange(length)) for _ in range(r.randrange(30)))]:
        ticker, places = r.choice(list(PLACED)), r.choice((0, 2, 7))
        selling, mine = r.random() < (0.6 if held[ticker] else 0.05), held[ticker]
        if selling:
            shares = r.choice((mine, mine, mine - 1e-7, mine * 1.5, round(mine * r.random(), places), 1))
        else:
            shares = round(r.choice((1, 10, 100, 0.01)) * r.uniform(0.5, 9), max(places, 2))
        price = r.choice((0, *[round(closes[ticker][d] * r.uniform(0.9, 1.1), 6)] * 9))
        fee = r.choice(("", round(price * r.random() / 50, 4)))
        clock = f"{r.randrange(24):02d}:{r.randrange(60):02d}" if timed else ""
        held[ticker] = round(max(0.0, mine - shares) if selling else mine + shares, 7)
        rows.append([d, ticker, "Sell" if selling else "Buy", f"{max(shares, 0):.7f}", price, fee, "THB" if ticker == "DDD" else "USD", kept_at.choice(BROKERS), "", clock])

    pay = lambda d, action, amount, ticker="": rows.append([d, ticker, action, "", round(amount, 2), "", r.choice(("USD", "THB")), "Dime" if action == "Balance" else "Test", "", ""])
    if r.random() < 0.7:
        pay(iso(0), "Deposit", r.uniform(100, 90000))
        for _ in range(r.randrange(8)):
            pay(iso(r.randrange(length)), r.choice(CASH), r.uniform(1, 900))
    pay(iso(r.randrange(length)), "Dividend", r.uniform(1, 90), r.choice([row[1] for row in rows if row[1]]))
    facts = {"DDD": {"currency": "THB"}, "CCC": {"splits": r.choice(([], [], [[iso(length // 2), 4, 1]]))}}
    return [",".join(map(str, row)) for row in sorted(rows, key=lambda row: row[0])], closes, facts, first + timedelta(days=length)


def the_app(rows, closes, facts, last):
    _, ledger = holdings.build_text("\n".join([",".join(COLUMNS), *rows]))
    hist = {t: {"currency": "THB" if t in ("THB=X", "DDD") else "USD", "closes": c, "splits": [(d, new / old) for d, new, old in facts.get(t, {}).get("splits", [])], "divs": []}
            for t, c in closes.items()}
    placed = {t["ticker"]: PLACED[t["ticker"]] for t in ledger if t["action"] == "BUY"}          # what was never bought is in no portfolio
    return Desk(ledger, hist, last.isoformat(), placed, sorted(set(placed.values())))


def name_of(key):
    return key.split(" ")[0].removeprefix("row=").split("#")[0]


def equal(a, b):
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(a - b) <= max(1e-6, 1e-7 * abs(b))
    return a == b


def disagreements(folder, seed):
    """[(context, figure, key, the app's value, the script's)]"""
    rows, closes, facts, last = made_up(seed)
    script, desk, out = small(folder, rows, closes, last, symbols=facts, portfolios=PLACED)["contexts"], the_app(rows, closes, facts, last), []
    follows_cash = any(",Deposit," in row or ",Balance," in row for row in rows)              # without one the app follows no cash, and the script does (expected.md, section 2)
    left_out = NO_MODELS if follows_cash else NO_MODELS | {"F317"}                              # so the Total is not compared, nor a weight in it
    for context, theirs in script.items():
        base, basis, portfolio = context.split("|")
        if portfolio not in ("Total", *desk.order) or portfolio == "Total" and not follows_cash:
            continue                                # nothing was ever bought in it, or see above
        v = desk.view(base, basis, portfolio)
        mine = figures.merged(figures.portfolio(portfolio_answer(v)), figures.lots(lots_answer(v)), figures.trades(trades_answer(v)), figures.grid(grid_answer(v)), figures.look(look.answer(v, {})))
        if theirs.keys() & CHARTS:                  # the script works out the charts of one context
            mine |= figures.series(lambda kind, period, method, ticker="": series_answer(v, kind, period, method, ("SPY", "QQQ"), ticker), held=list(v.book.holdings))
        if portfolio == "Total":
            mine |= figures.years([year.answer(v, y) for y in sorted({day[:4] for day in v.book.dates})])
        # Rows that share a day, a ticker and an action are numbered by the app and left out by the script.
        shared = {name_of(key) for keys in mine.values() for key in keys if "#" in key}
        for id in (mine.keys() | theirs.keys()) - left_out:
            ours, its = mine.get(id, {}), theirs.get(id, {})
            for key in ours.keys() | its.keys():
                a, b = ours.get(key), its.get(key)
                if name_of(key) not in shared and not equal(a, b):
                    out.append((context, id, key, a, b))
    return out


@pytest.mark.parametrize("seed", range(24))
def test_two_programs_give_the_same_figures(tmp_path, seed):
    assert disagreements(tmp_path, seed)[:5] == []
