"""The app and the reference script (fixtures/expected.py), written apart from each other, on ledgers made up at random."""
import copy
import random
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import pytest

from scripts.charts import answers, holdings, look, measures, year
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


# ---------- the money-weighted chart keeps its earlier days ----------
def edited(desk, r):
    """The next refresh: usually only a newest price, else something that rewrites days gone by."""
    trades, hist, today = copy.deepcopy(desk.trades), copy.deepcopy(desk.hist), desk.today
    what, ticker = r.choice(("price", "price", "price", "day", "old price", "old rate", "new trade", "changed trade", "deleted trade", "split", "nothing")), r.choice(list(LEVELS))
    if what in ("price", "old price", "old rate"):
        closes = hist["THB=X" if what == "old rate" else ticker]["closes"]
        closes[max(closes) if what == "price" else r.choice(list(closes))] *= 1 + r.gauss(0, 0.02)
    elif what == "day":
        today = (date.fromisoformat(today) + timedelta(days=1)).isoformat()
        for h in hist.values():
            h["closes"][today] = h["closes"][max(h["closes"])] * (1 + r.gauss(0, 0.02))
    elif what == "split":
        hist[r.choice(list(PLACED))]["splits"] = [(r.choice(trades)["date"], 2.0)]
    elif what == "deleted trade" and sum(t["action"] == "BUY" for t in trades) > 1:
        trades.pop(r.randrange(len(trades)))
    elif what == "changed trade":
        t = r.choice(trades)
        t.update({k: t[k] * r.choice((0.5, 1.001, 3)) for k in ("qty", "price", "amount") if t.get(k)})
    elif what == "new trade" and any(t["action"] in ("BUY", "SELL") for t in trades):
        t = dict(r.choice([t for t in trades if t["action"] in ("BUY", "SELL")]), action="BUY", qty=r.uniform(0.1, 9), date=r.choice(list(hist["SPY"]["closes"])))
        trades = sorted([*trades, t], key=lambda t: t["date"])
    return Desk(trades, hist, today, desk.placed, desk.order)


def from_nothing(v, who):
    """The same line with nothing kept: one rate after the other, each started from the one before."""
    price, track, out, last = v.book.prices(who) if who != "me" else None, v.me if who == "me" else v.index(who), [], 0.0
    for i in range(v.end + 1):
        rate = None if track is None or price and not price[i] else track.money(measures.Span("ALL", -1, i), last)
        last = last if rate is None else rate
        out.append(rate)
    return out


def bits(values):
    return [None if x is None else x.hex() for x in values]


def lines_of(desk, base, basis, name):
    try:
        v = desk.view(base, basis, name)
    except LookupError:
        return []
    return [(bits(line["values"]), bits(from_nothing(v, line["id"]))) for line in series_answer(v, "return", "ALL", "money", ("SPY", "QQQ"))["lines"]]


@pytest.mark.parametrize("seed", range(12))
def test_the_money_weighted_chart_is_bit_for_bit_what_it_is_from_nothing_whatever_changed(seed):
    r, desk = random.Random(f"edits {seed}"), the_app(*made_up(seed))
    for _ in range(12):
        for base, basis, name in r.sample([(a, b, c) for a in ("THB", "USD") for b in ("average", "fifo") for c in ("Total", *desk.order)], 3):
            for kept, whole in lines_of(desk, base, basis, name):
                assert kept == whole
        desk = edited(desk, r)


def test_two_refreshes_at_once_do_not_mix_their_money_weighted_charts():
    r, first = random.Random(1), the_app(*made_up(3))
    desks = [first, *(edited(first, r) for _ in range(7))]
    with ThreadPoolExecutor(8) as pool:
        for lines in pool.map(lambda i: lines_of(Desk(desks[i % 8].trades, desks[i % 8].hist, desks[i % 8].today, first.placed, first.order), "THB", "average", "Total"), range(48)):
            assert all(kept == whole for kept, whole in lines)


def test_a_new_price_works_out_the_newest_money_weighted_day_alone(monkeypatch):
    answers.last_rates.cache_clear()
    desk, solved, rate = the_app(*made_up(3)), [], measures.money_rate
    monkeypatch.setattr(measures, "money_rate", lambda *a: solved.append(a) or rate(*a))
    chart = lambda d: series_answer(d.view("THB", "average"), "return", "ALL", "money")["lines"]
    before, days = chart(desk), len(solved)
    hist = copy.deepcopy(desk.hist)
    for h in hist.values():
        h["closes"][max(h["closes"])] *= 1.01
    after = chart(Desk(desk.trades, hist, desk.today, desk.placed, desk.order))
    assert days > 60 and len(solved) - days <= len(after)          # one day of each line
    assert [x["values"][:-1] for x in after] == [x["values"][:-1] for x in before] and after[0]["values"][-1] != before[0]["values"][-1]


def test_only_so_many_money_weighted_lines_are_kept():
    for i in range(100):
        answers.last_rates("THB", f"Portfolio {i}", "me")
    assert answers.last_rates.cache_info().currsize <= 32


def test_a_stretch_counts_the_money_moved_after_its_start_up_to_its_end():
    r = random.Random(5)
    flow = [r.choice((0.0, 0.0, r.uniform(-900, 900))) for _ in range(40)]
    track = measures.Track([1.0] * 40, flow, [])
    for start in range(-1, 40):
        for end in range(max(start, 0), 40):
            assert repr(track.added(measures.Span("", start, end))) == repr(sum(f for i, f in enumerate(flow) if f and start < i <= end))
