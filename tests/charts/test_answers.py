"""What the portfolio routes answer: the committed figures, the contract, and what is kept in memory.

Fixture mode is chosen when scripts.charts.outside is first imported, so a fixture's answers are made in a child
process (this file, run as a module) that writes them as JSON, once for all the tests here.
"""
import csv
import dataclasses
import gc
import json
import os
import re
import runpy
import subprocess
import sys
import threading
import time
import typing
import weakref
from pathlib import Path

import pytest

from scripts.charts import answers, contract, holdings
from . import figures

ROOT = Path(__file__).resolve().parents[2]
MAIN = Path(__file__).parent / "fixtures/main"
EXPECTED = json.loads((MAIN / "expected.json").read_text(encoding="utf-8"))
PARITY = json.loads((MAIN / "parity.json").read_text(encoding="utf-8"))
ROUTES = ("/api/portfolio", "/api/lots", "/api/trades", "/api/grid")
WHOLE = ("/api/health", "/api/memos", "/api/attention", "/api/journal")               # one answer each, whatever is chosen on the page
BY_TYPE = {"all": "Total", "stocks": "Stocks", "etfs": "ETFs & funds", "bitcoin": "Bitcoin"}       # the portfolios of parity.json
# What was typed into the two calculators when parity.json was written.
GOALS = {"THB": {"monthly": 50000, "rate": 8, "years": 10}, "USD": {"monthly": 1500, "rate": 6.5, "years": 3}}
NEW_MONEY = {"THB": 60000, "USD": 1800}


# ---------- the child process ----------
def ever_held(app):
    a = app.portfolio_route("/api/portfolio", {})
    return [row["ticker"] for row in (*a["holdings"], *a["closed"])]


def views(app, q):
    """/api/holding of everything ever held."""
    return [app.portfolio_route("/api/holding", {**q, "ticker": t}) for t in ever_held(app)]


def answered(app, contexts, series_for):
    """{context: figures} from the routes. contexts: {name: the request's base, basis and p}."""
    out = {}
    for name, q in contexts.items():
        route = lambda path: app.portfolio_route(path, q)
        out[name] = figures.merged(figures.portfolio(route("/api/portfolio")), figures.lots(route("/api/lots")),
                                   figures.trades(route("/api/trades")), figures.grid(route("/api/grid")), figures.look(route("/api/look")))
        if q["p"] == "Total":                       # the holding view and Reviews cover the Total, whichever portfolio is chosen
            out[name] |= figures.merged(figures.holdings(views(app, q)), figures.reviews(route("/api/reviews"), route("/api/memos")),
                                        figures.years([app.portfolio_route("/api/year", {**q, "y": x["id"]}) for x in route("/api/grid")["years"]]))
        if name in series_for:
            out[name] |= figures.series(lambda k, r, m, t="": app.portfolio_route("/api/series", {**q, "kind": k, "r": r, "m": m, "ticker": t}), held=ever_held(app))
    return out


def price_answers(app, symbols):
    return {s: app.watched(app.watch_row(s)) for s in symbols}, {s: app.quote(s) for s in symbols}, app.holdings_list()["positions"]


def like_the_browser(app):
    """The answers under the two conditions parity.json was written in: NVDA at its last close (it looked sold out, so it
    got no price before the market opened) and portfolios by type."""
    from scripts.charts import portfolios
    desk = app.desk()
    closed = next(value for key, (_, value) in app._cache.items() if key[:2] == ("hist", "NVDA"))       # before today's price went in
    placed, order, _ = portfolios.place(desk.placed, desk.hist, None)
    app._desk["desk"] = dataclasses.replace(desk, hist={**desk.hist, "NVDA": closed}, placed=placed, order=order, kept={})
    app._desk["at"] = app.outside.now()
    out = {}
    for name in PARITY["contexts"]:
        base, basis, group = name.split("|")
        q = dict(base=base, basis=basis, p=BY_TYPE[group])
        route = lambda path, **more: app.portfolio_route(path, {**q, **more})
        a, lots = route("/api/portfolio"), route("/api/lots")
        got = figures.merged(figures.portfolio(a, extra=True), figures.lots(lots), figures.trades(route("/api/trades")), figures.grid(route("/api/grid")),
                             figures.series(lambda k, r, m: route("/api/series", kind=k, r=r, m=m), every_day=True))

        def rebalance(targets, new=0, buy=""):
            return route("/api/plan/rebalance", targets=json.dumps(targets), new=new, buy=buy)

        untouched = rebalance({})
        over = {r["id"]: 20 + i for i, r in enumerate(untouched["rows"])}
        overdone, equal, new = rebalance(over), untouched["equal"], NEW_MONEY[base]
        plans = {"untouched": untouched, "money": rebalance({}, new), "one": rebalance({untouched["rows"][0]["id"]: 10}), "equal": rebalance(equal, new),
                 "buyonly": rebalance(equal, new, "1"), "over": overdone, "scaled": rebalance(overdone["scaled"])}
        got = figures.browser_only(got, a, lots, route("/api/plan/goal", **GOALS[base]), plans)
        out[name] = {id: {key: got[id][key] for key in want if key in got.get(id, {})} for id, want in PARITY["contexts"][name].items()}
    return out


def broken_contract(app):
    """Every answer of every route: each portfolio, currency and cost basis, and every chart. -> [what is wrong]"""
    wrong, count, routes, held = [], 0, set(), ever_held(app)

    def check(route, q):
        nonlocal count
        answer, count = app.portfolio_route(route, q), count + 1
        routes.add(route)
        found = contract.problems(answer, contract.ANSWERS[route])
        try:
            json.dumps(answer, allow_nan=False)
        except ValueError as e:
            found.append(f"not valid JSON: {e}")
        wrong.extend(f"{route} {q}: {p}" for p in found[:3])

    for route in WHOLE:
        check(route, {})
    for base in ("THB", "USD"):
        for basis in ("average", "fifo"):
            check("/api/reviews", {"base": base, "basis": basis})
            check("/api/decisions", {"base": base, "basis": basis})
            for row in app.portfolio_route("/api/grid", {})["years"]:
                check("/api/year", {"base": base, "basis": basis, "y": row["id"]})
            for ticker in held:
                check("/api/holding", {"base": base, "basis": basis, "ticker": ticker})
            for p in ["Total", *app.desk().order]:
                q = {"base": base, "basis": basis, "p": p}
                for route in (*ROUTES, "/api/plan/goal", "/api/look"):
                    check(route, q)
                check("/api/plan/rebalance", {**q, "new": "1000"})
                for kind in app.SERIES_KINDS:
                    for period in app.measures.PERIODS:
                        for method in app.measures.METHODS:
                            check("/api/series", {**q, "kind": kind, "r": period, "m": method})
    return {"wrong": wrong[:20], "checked": count, "portfolios": app.desk().order, "held": held, "years": len(app.portfolio_route("/api/grid", {})["years"]), "routes": sorted(routes)}


def refusals(app):
    """What each unknown name raises. A KeyError or IndexError would be a bug (500), so the exact type matters."""
    asked = [(route, {"p": "Nope"}) for route in (*ROUTES, "/api/series", "/api/plan/goal", "/api/plan/rebalance", "/api/look")]
    asked += [("/api/series", {key: "nope"}) for key in ("kind", "r", "m")] + [("/api/series", {"kind": "index", "ticker": "NOPE"}), ("/api/series", {"kind": "value", "ticker": "KO"}), ("/api/series", {"kind": "index", "ticker": "KO", "p": "Bitcoin"})]
    asked += [("/api/holding", q) for q in ({}, {"ticker": "NOPE"}, {"ticker": "GE"})]             # GE was sold and never bought
    asked += [("/api/year", q) for q in ({}, {"y": "2024"}, {"y": "nope"})]
    out = {}
    for route, q in asked:
        try:
            app.portfolio_route(route, q)
            out[f"{route} {q}"] = "answered"
        except Exception as e:
            out[f"{route} {q}"] = type(e).__name__
    return out


def kept_in_memory(app):
    q = {"base": "THB"}
    twice = lambda route: (app.portfolio_route(route, q), app.portfolio_route(route, q))
    first, second = twice("/api/portfolio")
    desk = app.desk()
    app._desk["at"] = 0.0                                   # twenty seconds have passed: everything is read again
    return {"same answers": all(a is b for a, b in map(twice, ("/api/lots", "/api/trades", "/api/grid", "/api/series"))),
            "same summary": first["summary"] is second["summary"], "same desk after reading again": app.desk() is desk}


def replaced(app):
    """Whether a Desk that every route has answered from leaves memory as soon as another takes its place."""
    old = app._desk["desk"]                                 # broken_contract() asked every route, and no Desk was made since
    asked, old = sorted({key if isinstance(key, str) else key[0] for key in old.kept}), weakref.ref(old)
    gc.disable()                                            # or it could find the Desk in time by chance
    try:
        app._desk["desk"] = dataclasses.replace(app._desk["desk"], kept={}, busy=threading.RLock())
        return {"kept": asked, "gone": old() is None}
    finally:
        gc.enable()


def work(name, out):
    from scripts.charts import __main__ as app
    app.sync_sheet(True)
    found = {"contract": broken_contract(app), "memos": app.portfolio_route("/api/memos", {}), "attention": app.portfolio_route("/api/attention", {})}
    found["replaced"] = replaced(app)
    if name == "main":
        symbols = [key.removeprefix("row=").removesuffix(" period=1W") for key in EXPECTED["any"]["F262"] if key.startswith("row=") and key.endswith(" period=1W")]
        found["refusals"] = refusals(app)
        found["memory"] = kept_in_memory(app)
        contexts = {n: dict(zip(("base", "basis", "p"), n.split("|"))) for n in EXPECTED["contexts"]}
        found["contexts"] = answered(app, contexts, {"THB|average|Total"})
        every = {n: views(app, q) for n, q in contexts.items() if q["p"] == "Total"}
        found["any"] = figures.merged(figures.prices(*price_answers(app, symbols)), figures.holding_prices(every["THB|average|Total"]))
        found["by day"] = {n: {"F324": figures.holdings(v, every_day=True)["F324"], **figures.holding_prices(v, every_day=True)} for n, v in every.items()}
        found["chosen"] = all(app.portfolio_route(route, {**more, "p": "Growth"}) == app.portfolio_route(route, more) for route, more in (("/api/holding", {"ticker": "KO"}), ("/api/reviews", {}), ("/api/year", {"y": "2026"}), ("/api/decisions", {})))
        found["benchmarks"] = {t: app.portfolio_route("/api/portfolio", {"bm": t}) for t in ("AAPL", "NOSUCH")}
        found["parity any"] = figures.browser_prices(*price_answers(app, symbols))
        found["parity"] = like_the_browser(app)               # last: it changes the Desk
    found["refused"] = app.outside.REFUSED
    Path(out).write_text(json.dumps(found, allow_nan=False), encoding="utf-8")


@pytest.fixture(scope="module")
def made(tmp_path_factory):
    folder, running = tmp_path_factory.mktemp("answers"), {}
    for name in ("main", "short"):
        env = {**os.environ, "VAULTCHART_FIXTURE": str(Path(__file__).parent / "fixtures" / name)}
        running[name] = subprocess.Popen([sys.executable, "-m", "tests.charts.test_answers", name, str(folder / f"{name}.json")], cwd=ROOT, env=env,
                                         stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace")
    out = {}
    for name, process in running.items():
        _, errors = process.communicate(timeout=120)
        assert process.returncode == 0, errors[-3000:]
        out[name] = json.loads((folder / f"{name}.json").read_text(encoding="utf-8"))
    return out


def shown(found, most=3):
    """A few of each difference, to keep a failure readable."""
    return {id: (len(rows), rows[:most]) for id, rows in found.items()}


# ---------- the committed figures ----------
def test_every_expected_figure_is_what_the_api_gives(made):
    got = made["main"]["contexts"]
    assert len(got) == 20 and got.keys() == EXPECTED["contexts"].keys()
    wrong = {name: shown(figures.differences(got[name], want)) for name, want in EXPECTED["contexts"].items()}
    assert {name: d for name, d in wrong.items() if d} == {}


def test_every_price_figure_is_what_the_api_gives(made):
    assert shown(figures.differences(made["main"]["any"], EXPECTED["any"])) == {}


def test_the_two_charts_of_a_holding_are_right_on_every_day(made):
    """expected.json has the first day, the days with a trade and the last one. The script can give the others too."""
    script, days = runpy.run_path(str(MAIN.parent / "expected.py")), 0
    for name, got in made["main"]["by day"].items():
        want, ccy = {"F324": {}, "F325": {}}, name.split("|")[0]
        for t in made["main"]["contract"]["held"]:
            for day, (gain, index, price) in script["day_by_day"](ccy, t).items():
                want["F324"] |= {f"row={t}|{day}": gain, f"row={t}|{day} bench=SPY": index}
                want["F325"][f"row={t}|{day}"] = price
                days += 1
        assert shown(figures.differences(got, want)) == {}, name
    assert len(made["main"]["by day"]) == 4 and days > 10_000


def test_the_holding_view_and_reviews_cover_the_total_whichever_portfolio_is_chosen(made):
    assert made["main"]["chosen"] is True


def test_a_sale_with_no_purchase_makes_no_portfolio(made):
    """GE was sold and never bought, so it is left out of every figure (expected.md, section 1). The tab does not list it."""
    assert made["main"]["contract"]["portfolios"] == ["Quality", "Growth", "World index", "Bitcoin"]


# ---------- parity: what the browser used to work out ----------
PAID = {row["Ticker"] for row in csv.DictReader((MAIN / "ledger.csv").open(encoding="utf-8")) if row["Action"] == "Dividend" and row["Ticker"]}
SHIFTED = ("1M", "3M", "6M", "1Y")          # the periods the old chart or the old table started on another day
UNDER_SIX_MONTHS = ("1W", "1M", "3M", "YTD")


def bitcoins_1y(c, k, got, was):
    return c["group"] == "bitcoin" and k.get("period") == "1Y" and got is None


def both(got, was):
    return got is not None and was is not None


# (figure ids, cause, which contexts, keys and values may differ). The causes are those of expected.md, section 8.
INTENDED = [
    ("F013 F014 F161", "P4: one start date for the charts and the tables",
     lambda c, k, got, was: k["period"] in SHIFTED),
    ("F044", "P4: an index's return starts from the same close as the portfolio's",
     lambda c, k, got, was: k.get("period") in SHIFTED),
    ("F017 F018 F019", "P4: a holding's 3 and 6 months were 91 and 182 days",
     lambda c, k, got, was: k["period"] in ("3M", "6M")),
    ("F017 F018 F019 F084 F169", "P10: total gain includes recorded dividends",
     lambda c, k, got, was: both(got, was) and got > was and (k["row"] in PAID if "row" in k else c["group"] in ("all", "stocks"))),
    ("F154 F158 F159 F160", "P3: money-weighted is the rate that solves the flows",
     lambda c, k, got, was: k["method"] == "money" and both(got, was)),
    ("F155", "P3: money-weighted is the rate that solves the flows",
     lambda c, k, got, was: k["method"] == "money" and both(got, was)),
    ("F057 F155", "490 days: a year is counted from the start date, not one day more",
     lambda c, k, got, was: c["group"] != "bitcoin" and both(got, was)),
    ("F057 F155", "Bitcoin's history is under a year, so its yearly rate is withheld",
     lambda c, k, got, was: c["group"] == "bitcoin" and got is None),
    ("F165 F166 F167 F168 F174 F175 F176 F177 F178 F179 F180 F181 F182", "Bitcoin's 1Y is withheld",
     bitcoins_1y),
    ("F177 F178 F179 F180 F183 F185 F186 F187 F191", "P2: days with money invested, divided by n - 1",
     lambda c, k, got, was: k.get("period") in (None, "6M", "1Y", "ALL") and both(got, was)),       # F183, the rolling figures, has no period
    ("F180 F185", "P2: volatility is withheld under 181 days",
     lambda c, k, got, was: k["period"] in UNDER_SIX_MONTHS and got is None),
    ("F177 F178 F179 F182 F186 F187 F190 F191", "six calendar months are long enough, also when they have 181 days",
     lambda c, k, got, was: k["period"] == "6M" and got is not None and was is None),
    ("F073 F154 F158 F160 F161 F165 F168 F172 F173 F181 F182 F184 F189 F190", "interest and account fees are no part of the time-weighted return",
     lambda c, k, got, was: c["group"] == "all" and k.get("method", "time") == "time" and both(got, was) and abs(got - was) < 0.002),
    ("F011 F016 F047 F048 F049 F174 F175 F176 F179 F188 F191", "one fall, on the time-weighted return from the period's own start",
     lambda c, k, got, was: both(got, was)),
    ("F174", "a period without a fall has no day of its deepest fall",
     lambda c, k, got, was: k.get("part") == "date" and got is None),
    ("F141 F142", "P5: payments due in this month next year go in the first column",
     lambda c, k, got, was: k["view"] == "2026-05" and both(got, was) and got > was),
    ("F261", "P21: whole days, never rounded up",
     lambda c, k, got, was: got == was - 1),
    ("F262", "P4: the watchlist's months are calendar months too",
     lambda c, k, got, was: k["period"] in ("1M", "3M", "6M") and both(got, was)),
    ("F224 F225 F226 F229 F230 F231 F232 F233", "P12: cash is a share to keep, and no row of the plan",
     lambda c, k, got, was: c["group"] == "all"),
    ("F229 F231", "the new money is part of what the shares are taken of",
     lambda c, k, got, was: k["view"] in ("money", "equal", "buyonly") and both(got, was)),
    ("F225 F226 F232 F233", "no trades until the targets add up to 100%",
     lambda c, k, got, was: got is None and (k["view"] == "over" or (k["view"] == "one" and c["group"] == "bitcoin"))),      # Bitcoin is all there is in its portfolio, so 10% of it is not enough
    ("F266", "not an API figure: where a price sits in its year's range, drawn from three figures the API does give",
     lambda c, k, got, was: got is None),
]
# F052, F053 (retired) are not in parity.json. Everything else it holds under another key, or for a retired figure the API
# still has the number for, is mapped by figures.browser_only and browser_prices and compared like the rest.


def test_the_api_gives_what_the_browser_did_except_where_the_rules_changed(made):
    got = {**made["main"]["parity"], "any": made["main"]["parity any"]}
    outside, used = {}, set()
    for name, want in [*PARITY["contexts"].items(), ("any", PARITY["any"])]:
        context = dict(zip(("base", "basis", "group"), name.split("|")))
        for id, rows in want.items():
            for key, was in rows.items():
                found = got[name].get(id, {}).get(key)
                if figures.same(found, was):
                    continue
                parts = dict(re.findall(r"(row|view|period|method|bench|part)=(.*?)(?= (?:view|period|method|bench|part)=|$)", key))
                causes = [cause for ids, cause, allows in INTENDED if id in ids.split() and allows(context, parts, found, was)]
                used.update((id, cause) for cause in causes)
                if not causes:
                    outside.setdefault(id, []).append((name, key, found, was))
    assert shown(outside) == {}, "differences that no intended change explains"
    unused = sorted({(id, cause) for ids, cause, _ in INTENDED for id in ids.split()} - used)
    assert unused == [], "entries of the table that match no difference"


def test_the_goal_gives_exactly_what_the_browser_did(made):
    calculators = [f"F{n}" for n in range(219, 224)]
    compared = 0
    for name, want in PARITY["contexts"].items():
        for id in calculators:
            for key, was in want.get(id, {}).items():
                found = made["main"]["parity"][name].get(id, {}).get(key)
                assert figures.same(found, was), (name, id, key, found, was)
                compared += 1
    assert compared > 500


# ---------- the contract ----------
@pytest.mark.parametrize("name", ["main", "short"])
def test_every_answer_of_every_route_keeps_to_the_contract(made, name):
    found = made[name]["contract"]
    assert found["wrong"] == []
    assert made[name]["refused"] == []
    # four routes, then for each currency and cost basis: Reviews, the decisions, everything ever held, and for each portfolio seven routes and every chart, period and method
    charts = len(contract.SERIES_KINDS) * len(typing.get_args(contract.Period)) * len(typing.get_args(contract.Method))
    assert found["checked"] == len(WHOLE) + 4 * (2 + found["years"] + len(found["held"]) + (1 + len(found["portfolios"])) * (7 + charts))
    assert found["routes"] == sorted(contract.ANSWERS) and found["held"]


def test_the_main_fixture_has_every_verdict_from_closes_and_the_ledger_alone(made):
    answer, a = made["main"]["memos"], made["main"]["attention"]
    got = {m["id"]: (m["verdict"], m["tickers"]) for m in answer["memos"]}
    assert got == {"AAPL": ("buy", ["AAPL", "AAPL80.BK"]), "DEMOEQ": ("exit", ["DEMOEQ.BKFUND"]), "KO": ("hold", ["KO"]), "NVDA": ("review", ["NVDA"]),
                   "V": ("exit", ["V"]), "TSLA": ("sell", ["TSLA"])}                        # the largest first; V has no memo; bitcoin and VT need none
    assert [(r["name"], r["rank"]) for r in a["rows"]] == [("TSLA", 1), ("DEMOEQ", 2), ("V", 2), ("NVDA", 3), ("AAPL", 4), ("KO", 5)] and (a["state"], a["count"], a["first"], a["more"]) == ("attention", 6, 3, 3)
    assert a["portfolios"] == {"Total": 7, "Quality": 4, "Growth": 2, "World index": 1, "Bitcoin": 0}
    assert (answer["as_of"], answer["old"], answer["today"]) == ("2026-05-04", False, "2026-05-20")
    # the market is about to open on 20 May: 19 May is the last day that has a close, whatever is paid before the opening
    assert {m["price"]["as_of"] for m in answer["memos"] if m["price"]["status"] == "ok"} == {"2026-05-19"}
    assert next(m for m in answer["memos"] if m["id"] == "AAPL")["price"]["price"] == 285.0
    # and the weights are those of the table of holdings, not the old ones of the memo file
    weights = {k.removeprefix("row="): v for k, v in EXPECTED["contexts"]["THB|average|Total"]["F021"].items()}
    assert {m["id"]: m["weight"]["value"] for m in answer["memos"]} == pytest.approx({m["id"]: sum(weights[t] for t in m["tickers"]) for m in answer["memos"]})


def test_the_short_fixture_keeps_memos_of_what_is_no_longer_held_apart(made):
    answer, a = made["short"]["memos"], made["short"]["attention"]
    assert {m["id"]: m["verdict"] for m in answer["memos"] if m["tickers"]} == {"DEMOEQ": "exit", "KO": "hold", "AAPL": "buy"}
    assert {m["id"]: (m["verdict"], m["reason"]) for m in answer["memos"] if not m["tickers"]} == dict.fromkeys(("NVDA", "TSLA"), (None, "No longer held."))
    assert [(r["name"], r["rank"]) for r in a["rows"]] == [("DEMOEQ", 2), ("AAPL", 4), ("KO", 5)] and (a["more"], a["warning"]) == (0, "")


def test_an_unknown_portfolio_chart_period_method_holding_or_year_is_not_found(made):
    found = made["main"]["refusals"]
    assert len(found) == 20 and set(found.values()) == {"LookupError"}, found


def test_the_browsers_types_are_what_the_contract_writes():
    assert contract.TYPESCRIPT.read_bytes().decode("utf-8") == contract.write()


ONE = {"value": 1.0}


@pytest.mark.parametrize("answer, shape, said", [
    ({"amount": ONE}, contract.Change, "answer.pct: missing"),
    ({"value": 1.0, "extra": 1}, contract.Figure, "answer.extra: not in Figure"),
    ({"value": 1.0, "withheld": "Too short."}, contract.Figure, "answer: has a value and is marked withheld"),
    ({"value": None}, contract.Figure, "answer: no value and no reason"),
    ({"value": 0.1, "method": "time"}, contract.Figure, "answer: a return without its period"),
    ({"value": float("nan")}, contract.Figure, "answer.value"),
    ({"value": True}, contract.Figure, "answer.value"),
    ({"simple": ONE, "money": ONE}, contract.ByMethod, "answer[time]: missing"),
], ids=["a missing field", "an unknown field", "a value with a reason", "no value and no reason", "a method without a period",
        "not a number", "true where a number belongs", "a missing key of a fixed set"])
def test_the_contract_check_catches(answer, shape, said):
    assert any(problem.startswith(said) for problem in contract.problems(answer, shape))


# ---------- what is kept in memory ----------
def test_a_second_request_is_answered_from_memory(made):
    assert made["main"]["memory"] == {"same answers": True, "same summary": True, "same desk after reading again": True}


def invented(price=11.0, sold=False):
    """A Desk of one holding: 10 bought at 10 baht, worth `price` each now; sold=True adds a sale of one."""
    rows = "Date,Ticker,Action,Shares,Price,Commission,Currency,Note\n2026-01-02,AAA,Buy,10,10,0,THB,\n"
    rows += "2026-01-03,AAA,Sell,1,10,0,THB,\n" if sold else ""
    closes = lambda values: {"currency": "THB", "closes": values, "splits": [], "divs": []}
    hist = {"AAA": closes({"2026-01-02": 10.0, "2026-01-05": price}), "THB=X": closes({"2026-01-02": 33.0})}
    return answers.Desk(trades=holdings.build_text(rows)[1], hist=hist, today="2026-01-05", placed={"AAA": "Stocks"}, order=["Stocks"])


def test_the_desk_is_kept_until_a_price_or_a_trade_changes(monkeypatch):
    from scripts.charts import __main__ as server
    reading, clock = [invented()], [0.0]
    monkeypatch.setattr(server, "load_desk", lambda indexes: dataclasses.replace(reading[0], kept={}))
    monkeypatch.setattr(server, "_desk", {"at": 0.0, "desk": None, "indexes": ("SPY", "QQQ")})
    monkeypatch.setattr(server.outside, "now", lambda: clock[0])

    def read_again():
        clock[0] += server.DESK_EVERY
        return server.desk()

    first = server.desk()
    reading[0] = invented(price=12.0)
    assert server.desk() is first                               # not yet twenty seconds
    reading[0] = invented()
    assert read_again() is first                                # read again, nothing changed
    reading[0] = invented(price=12.0)
    priced = read_again()
    assert priced is not first
    reading[0] = invented(price=12.0, sold=True)
    assert read_again() is not priced


def test_requests_that_arrive_together_make_one_replay(monkeypatch):
    desk, real, replays, got = invented(), answers.replay, [], []

    def slow(*args):
        replays.append(1)
        time.sleep(0.05)                                        # long enough for the others to arrive
        return real(*args)

    monkeypatch.setattr(answers, "replay", slow)
    threads = [threading.Thread(target=lambda: got.append(desk.answer("/api/lots", desk.view("THB", "average")))) for _ in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert len(replays) == 1 and len(got) == 8 and all(answer is got[0] for answer in got)


# ---------- the memory of a Desk that is replaced ----------
@pytest.mark.parametrize("name", ["main", "short"])
def test_a_replaced_desk_leaves_memory_at_once(made, name):
    """Nothing it kept may point back at it: such a circle stays until Python's garbage collection, and a new Desk comes every 20 seconds."""
    assert made[name]["replaced"] == {"kept": ["/api/grid", "/api/holding", "/api/lots", "/api/portfolio", "/api/series", "/api/trades", "daily", "lines", "market", "memos", "view"], "gone": True}


def test_a_request_can_finish_with_the_desk_that_was_replaced_meanwhile():
    view = invented().view("THB", "average")                    # the View alone holds the Desk now, as in the routes
    gc.collect()
    assert view.desk.answer("/api/lots", view) == (desk := invented()).answer("/api/lots", desk.view("THB", "average"))
    assert view.desk.view("THB", "average").book is view.book   # and what was worked out is still shared


# ---------- benchmarks ----------
def test_a_benchmark_a_request_asks_for_is_not_the_one_dropped(monkeypatch):
    from scripts.charts import __main__ as server
    read = []
    monkeypatch.setattr(server, "load_desk", lambda indexes: read.append(indexes) or invented())
    monkeypatch.setattr(server, "with_indexes", lambda desk, loaded, indexes: read.append(indexes) or invented())
    monkeypatch.setattr(server, "_desk", {"at": 0.0, "desk": None, "indexes": tuple(answers.INDEXES)})
    server.desk(("AAA", "BBB", "CCC", "DDD"))
    server.desk(("AAA", "EEE"))                                 # one too many: BBB is the oldest that nobody asks for now
    assert read == [("SPY", "QQQ", "AAA", "BBB", "CCC", "DDD"), ("SPY", "QQQ", "CCC", "DDD", "AAA", "EEE")]


def test_another_benchmark_than_the_usual_two_works(made):
    answer = made["main"]["benchmarks"]["AAPL"]
    assert [x["id"] for x in answer["indexes"]] == ["SPY", "AAPL"] and contract.problems(answer, contract.PortfolioAnswer) == []

    def on(file, day):
        with (MAIN / "prices" / file).open(encoding="utf-8") as f:
            return [float(r["close"]) for r in csv.DictReader(f) if r["date"] <= day][-1]

    # AAPL's price before the market opens on the last day, in baht, over its close on the day of the first trade
    now = json.loads((MAIN / "symbols.json").read_text(encoding="utf-8"))["AAPL"]["pre"] * on("THB=X.csv", answer["as_of"])
    then = on("AAPL.csv", answer["first_trade"]) * on("THB=X.csv", answer["first_trade"])
    since_first = next(row for row in answer["periods"] if row["id"] == "ALL")["index"]["AAPL"]["returns"]["time"]
    assert since_first["value"] == pytest.approx(now / then - 1)


def test_a_benchmark_with_no_prices_is_marked_missing_not_an_error(made):
    answer = made["main"]["benchmarks"]["NOSUCH"]
    none = {"value": None, "missing": "No price for NOSUCH."}
    assert answer["same_money"]["NOSUCH"]["value"] == none
    assert all(row["index"]["NOSUCH"]["gain"] == none for row in answer["periods"])
    assert contract.problems(answer, contract.PortfolioAnswer) == []


if __name__ == "__main__":
    work(*sys.argv[1:])
