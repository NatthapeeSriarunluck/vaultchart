"""Check the rules that always hold (docs/vaultchart/spec.md 11.4) and the server budgets (9.3) on the data the server would load.

Usage (from the repo root):
  scripts/py -m scripts.charts.check_ledger            one line per rule: pass or FAIL
  scripts/py -m scripts.charts.check_ledger --detail   also what failed: names and amounts, for the owner's own screen only

The output is pasted into pull requests, so without --detail it holds no amounts, tickers, trades, dates or portfolio
names. A failing rule says in which currency and cost basis; an error is named by its type alone. Exit code 1 when anything
fails. With VAULTCHART_FIXTURE set, the fixture is checked instead of the real ledger.
"""
import argparse
import gzip
import json
import math
import statistics
import time
import traceback
from collections import Counter, defaultdict
from dataclasses import replace
from threading import RLock
from typing import NamedTuple

from . import answers, contract, decisions, health, holding, journal, look, measures, memos, plan, reviews, year
from .portfolios import STOCKS, TOTAL, portfolio_by_type

INDEXES = tuple(answers.INDEXES)
CURRENCIES, BASES = ("THB", "USD"), ("average", "fifo")
CONTEXTS = [(base, basis) for base in CURRENCIES for basis in BASES]
EACH_CURRENCY = [(base, None) for base in CURRENCIES]           # for the rule that sets the two cost bases side by side
ROUTE = "/api/portfolio"
COLD_S, WARM_MS, SIZE_KB = 2, 50, 150

VALUE = "holdings' value plus cash is the Total's value"
PORTFOLIOS = "the portfolios' values add up to the Total's value without cash"
ONE_PORTFOLIO = "every holding ever traded is in exactly one portfolio, and together they are the Total's"
TOTAL_GAIN = "total gain is value less net invested, and unrealized plus realized plus income, less account fees, plus the currency gain on cash"
PARTS = "the parts of where the total gain came from add up to the total gain"
HOLDING_GAINS = "the total gains of the holdings add up to the total gain"
MONTHS = "the projected dividend months add up to the projected year, for all holdings and for each"
NEVER_NEGATIVE = "no quantity and no cash is below zero on any day"
LOTS = "the shares left and total gains of the lots add up to those of their holdings"
COST_BASES = "both cost bases give the same value and total gain"
WHOLE_PERIOD = "the period ALL agrees with the headline gain and simple return"
CHARTS = "the last point of each chart agrees with the table"
FALLS = "the deepest fall of a period is at least what its time-weighted return lost"
YEARS = "each year ends where its parts lead and where the next one starts, and the years together are the whole history"
SHARES = "weights and allocation shares add up to one"
WHAT_NEEDS_ATTENTION = "what needs attention is every verdict and every date that asks for something, once each, with the ledger's weight"
ALL_CLEAR = "there is no all-clear while a rule has fired, a memo is missing or old, or a price or a reading is missing"
CONTRACT = "every answer keeps to the contract: a figure withheld or missing has no value, a return has its period and method"
FINITE = "no figure is NaN or infinite"


class Problem(NamedTuple):
    where: str                  # currency and cost basis
    of: int                     # how many such checks the rule has
    detail: str                 # may name holdings and amounts: never printed without --detail
    error: str | None = None    # the type of an exception


# ---------- helpers ----------
def names(desk):
    return (TOTAL, *desk.order)


def portfolio(desk, base, basis, name=TOTAL):
    return desk.answer(ROUTE, desk.view(base, basis, name), INDEXES)


def years(v):
    return [s.id for s in measures.buckets(v.book.dates, "Y")]


def series(desk, v, kind, period="ALL", method="simple"):
    return desk.answer("/api/series", v, kind, period, method, INDEXES)


def differs(what, a, b, money=True):
    """[] when two figures agree, else one line. Money may be a hundredth apart, a fraction next to nothing."""
    if a is None or b is None:
        same = a is None and b is None
    else:
        same = math.isclose(a, b, rel_tol=1e-9, abs_tol=0.01 if money else 1e-9)
    return [] if same else [f"{what}: {a!r} is not {b!r}"]


def val(figure):
    return figure["value"] if figure else 0.0


def total_of(figures):
    return sum(f["value"] for f in figures)


def every_answer(desk, base, basis):
    """(label, route, answer) of every route, for the Total and every portfolio."""
    for name in names(desk):
        v = desk.view(base, basis, name)
        yield f"{name} portfolio", ROUTE, portfolio(desk, base, basis, name)
        for route in ("/api/lots", "/api/trades"):
            yield f"{name} {route}", route, desk.answer(route, v)
        yield f"{name} grid", "/api/grid", desk.answer("/api/grid", v, INDEXES)
        for kind in contract.SERIES_KINDS:
            for period in measures.PERIODS:
                for method in measures.METHODS if kind == "return" else ("simple",):
                    yield f"{name} series {kind} {period} {method}", "/api/series", series(desk, v, kind, period, method)
        for h in v.open[:1]:
            yield f"{name} series of {h.ticker}", "/api/series", desk.answer("/api/series", v, "index_fall", "ALL", "simple", INDEXES, h.ticker)
        yield f"{name} rebalance", "/api/plan/rebalance", plan.rebalance(v, {}, 1000.0, False)
        yield f"{name} funds left closed", "/api/look", look.answer(v, {})
        yield f"{name} goal", "/api/plan/goal", plan.goal(v, 1000.0, 5.0, 3.0)
    total = desk.view(base, basis)
    for ticker in dict.fromkeys(h.ticker for h in (*total.open, *total.closed)):
        yield f"holding {ticker}", "/api/holding", holding.answer(total, ticker)
    yield "reviews", "/api/reviews", reviews.answer(total)
    yield "decisions", "/api/decisions", decisions.answer(total)
    for y in years(total):
        yield f"year {y}", "/api/year", year.answer(total, y)
    if (base, basis) == CONTEXTS[0]:
        yield "journal", "/api/journal", journal.answer(memos.found(desk).source.journal)
        yield "health", "/api/health", health.answer(desk, [])
        for route in ("/api/memos", "/api/attention"):
            yield route, route, memos.answer(route, desk)


# ---------- the rules: each takes (desk, base, basis) and lists what is wrong ----------
def value_and_cash(desk, base, basis):
    out = []
    for name in names(desk):
        a = portfolio(desk, base, basis, name)
        cash = val(a["cash"]["value"]) if a["cash"] else 0.0
        out += differs(f"{name} holdings + cash", total_of(r["value"] for r in a["holdings"]) + cash, val(a["summary"]["value"]))
        out += differs(f"{name} table total + cash", val(a["totals"]["value"]) + cash, val(a["summary"]["value"]))
        if name != TOTAL and a["cash"]:
            out.append(f"{name} holds cash")
    return out


def portfolios_add_up(desk, base, basis):
    total = portfolio(desk, base, basis)
    lines = total["portfolios"][1:]
    out = differs("portfolios", total_of(x["value"] for x in lines), val(total["summary"]["value"]) - (val(total["cash"]["value"]) if total["cash"] else 0.0))
    for line in lines:
        out += differs(f"{line['id']} line", val(line["value"]), val(portfolio(desk, base, basis, line["id"])["summary"]["value"]))
    return out


def one_portfolio_each(desk, base, basis):
    owned = {t["ticker"] for t in desk.trades if t["action"] == "BUY"}        # a sale of something never bought makes no holding
    inside = Counter(ticker for name in desk.order for ticker in desk.view(base, basis, name).book.holdings)
    whole = set(desk.view(base, basis).book.holdings)
    out = [f"{t} is in {inside[t]} portfolios" for t in sorted(owned | set(inside)) if inside[t] != 1]
    out += [f"{t} was bought and is not in the Total" for t in sorted(owned - whole)]
    out += [f"{t} is in a portfolio and not in the Total" for t in sorted(set(inside) - whole)]
    shown = [x["id"] for x in portfolio(desk, base, basis)["portfolios"]]
    if shown != [TOTAL, *desk.order] or len(set(shown)) != len(shown):
        out.append(f"the portfolios shown are {shown}")
    return out


def total_gain(desk, base, basis):
    out = []
    for name in names(desk):
        s = portfolio(desk, base, basis, name)["summary"]
        gain = val(s["total"]["amount"])
        out += differs(f"{name} value - net invested", val(s["value"]) - val(s["net_invested"]), gain)
        parts = val(s["unrealized"]["amount"]) + val(s["realized"]) + val(s["income"]) - val(s["account_fees"]) + val(s["cash_currency_gain"])
        out += differs(f"{name} unrealized + realized + income - fees + cash", parts, gain)
        if name != TOTAL and (val(s["account_fees"]) or s["cash_currency_gain"]):
            out.append(f"{name} has account fees or a gain on cash")
    return out


def parts_of_gain(desk, base, basis):
    out = []
    for name in names(desk):
        s = portfolio(desk, base, basis, name)["summary"]
        parts = sum(val(s[k]) for k in ("from_prices", "from_currency", "realized", "income", "cash_currency_gain")) - val(s["account_fees"])
        out += differs(f"{name} parts", parts, val(s["total"]["amount"]))
    return out


def holding_gains(desk, base, basis):
    out = []
    for name in names(desk):
        a, book = portfolio(desk, base, basis, name), desk.view(base, basis, name).book
        gain = total_of(r["total"]["amount"] for r in a["holdings"]) + total_of(r["total"] for r in a["closed"])
        if name == TOTAL:                       # what belongs to no holding: income without one, fee rows, cash
            loose = sum(t["amount"] for t in book.trades if t["action"] in ("DIVIDEND", "INTEREST") and t["ticker"] not in book.holdings)
            gain += loose - val(a["summary"]["account_fees"]) + val(a["summary"]["cash_currency_gain"])
        out += differs(f"{name} holdings' total gains", gain, val(a["summary"]["total"]["amount"]))
    return out


def dividend_months(desk, base, basis):
    out = []
    for name in names(desk):
        income = portfolio(desk, base, basis, name)["income"]
        annual = val(income["annual"])
        out += differs(f"{name} months", total_of(m["value"] for m in income["months"]), annual)
        out += differs(f"{name} payers", total_of(r["annual"] for r in income["rows"]), annual)
        for r in income["rows"]:
            out += differs(f"{name} {r['ticker']} months", total_of(r["months"].values()), val(r["annual"]))
        if len(income["months"]) != 12:
            out.append(f"{name} has {len(income['months'])} months")
    return out


def never_negative(desk, base, basis):
    """Counts the shares again from the ledger rows, splits applied, and holds the replay against them on every day."""
    out = []
    for name in names(desk):
        book = desk.view(base, basis, name).book
        moves = defaultdict(lambda: defaultdict(lambda: [0.0, 0.0]))        # ticker -> day -> [bought, sold]
        for t in desk.trades:
            if t["action"] not in ("BUY", "SELL") or (name != TOTAL and desk.placed.get(t["ticker"]) != name):
                continue
            qty = t["qty"]
            for split_day, ratio in (desk.hist.get(t["ticker"]) or {}).get("splits", []):
                qty *= ratio if t["date"] < split_day else 1
            moves[t["ticker"]][t["date"]][t["action"] == "SELL"] += qty
        for ticker, by_day in moves.items():
            h, prices = book.holdings.get(ticker), book.prices(ticker)
            early = sum(sold for day, (_, sold) in by_day.items() if day < book.dates[0])       # sold before anything was bought
            if h is None:
                if any(bought for bought, _ in by_day.values()):
                    out.append(f"{name} {ticker} is missing from the replay")
                continue
            held, unmatched, wrong = 0.0, early, None
            for i, day in enumerate(book.dates):
                bought, sold = by_day.get(day, (0.0, 0.0))
                held += bought - sold
                if held < 0:
                    unmatched, held = unmatched - held, 0.0             # a sale of shares never bought is left out
                if held <= 1e-7:
                    held = 0.0
                worth = h.worths[i - h.start] if i >= h.start else 0.0
                if worth < -0.01:
                    wrong = f"worth {worth!r} on {day}"
                elif prices[i] and not math.isclose(worth / prices[i], held, rel_tol=1e-9, abs_tol=1e-6):
                    wrong = f"{worth / prices[i]!r} shares on {day}, the ledger says {held!r}"
                if wrong:
                    break
            if wrong:
                out.append(f"{name} {ticker}: {wrong}")
                continue
            if not math.isclose(h.shares, held, rel_tol=1e-9, abs_tol=1e-6) or h.shares < 0:
                out.append(f"{name} {ticker}: holds {h.shares!r}, the ledger says {held!r}")
            if not math.isclose(book.unmatched.get(ticker, 0.0), unmatched, rel_tol=1e-9, abs_tol=1e-5):
                out.append(f"{name} {ticker}: {unmatched!r} sold without a purchase, the replay says {book.unmatched.get(ticker, 0.0)!r}")
            out += [f"{name} {ticker}: below zero at {broker}" for broker, n in h.brokers.items() if n < -1e-6]
        out += [f"{name} {lot.ticker}: a lot below zero" for lot in book.lots if lot.left < -1e-6]
        if book.cash is None:
            continue
        for day, cash, value, held in zip(book.dates, book.cash_day, book.value, book.held):
            if cash < -0.01 or differs("", value - held, cash):
                out.append(f"{name} cash on {day}: {cash!r}, value less holdings {value - held!r}")
                break
        out += [f"{name} {c} cash is {amount!r}" for c, amount in book.cash.items() if amount < 0]
        # a currency below zero would be left out of book.cash, so what is left has to make up the last day's cash
        out += differs(f"{name} cash by currency", sum(a * book.market.rate(c, base, book.last) for c, a in book.cash.items()), book.cash_day[-1])
    return out


def lots_add_up(desk, base, basis):
    out = []
    for name in names(desk):
        v = desk.view(base, basis, name)
        left, gain = defaultdict(float), defaultdict(float)
        for r in desk.answer("/api/lots", v)["lots"]:
            left[r["ticker"]] += val(r["left"])
            gain[r["ticker"]] += val(r["total"]["amount"])
        for ticker in sorted(set(left) | set(v.book.holdings)):
            h = v.book.holdings.get(ticker)
            if h is None or not math.isclose(left[ticker], h.shares, rel_tol=1e-9, abs_tol=1e-6):
                out.append(f"{name} {ticker}: the lots have {left[ticker]!r} shares left, the holding {h and h.shares!r}")
            if h is not None:
                out += differs(f"{name} {ticker} lots' total gain", gain[ticker], h.unrealized + h.realized)
    return out


def cost_bases_agree(desk, base, _):
    out = []
    for name in names(desk):
        a, b = (portfolio(desk, base, basis, name)["summary"] for basis in BASES)
        out += differs(f"{name} value", val(a["value"]), val(b["value"]))
        out += differs(f"{name} total gain", val(a["total"]["amount"]), val(b["total"]["amount"]))
    return out


def whole_period(desk, base, basis):
    out = []
    for name in names(desk):
        a = portfolio(desk, base, basis, name)
        total, row = a["summary"]["total"], next(p for p in a["periods"] if p["id"] == "ALL")
        simple = val(total["pct"])
        out += differs(f"{name} ALL gain", val(row["gain"]), val(total["amount"]))
        out += differs(f"{name} ALL simple return", val(row["returns"]["simple"]), simple, money=False)
        out += differs(f"{name} simple return since the first trade", val(a["methods"]["simple"]), simple, money=False)
        out += differs(f"{name} ALL time return", val(row["returns"]["time"]), val(a["methods"]["time"]), money=False)
        money = a["methods"]["money_year" if row["days"] >= measures.YEAR else "money_whole"]
        out += differs(f"{name} ALL money return", val(row["returns"]["money"]), val(money), money=False)
        line = next(x for x in portfolio(desk, base, basis)["portfolios"] if x["id"] == name)
        out += differs(f"{name} line gain", val(line["total"]["amount"]), val(total["amount"]))
        out += differs(f"{name} line return", val(line["total"]["pct"]), simple, money=False)
        for r in a["holdings"]:
            out += differs(f"{name} {r['ticker']} ALL gain", val(r["periods"]["ALL"]["amount"]), val(r["total"]["amount"]))
            out += differs(f"{name} {r['ticker']} ALL return", val(r["periods"]["ALL"]["pct"]), val(r["total"]["pct"]), money=False)
        out += differs(f"{name} table ALL gain", val(a["totals"]["periods"]["ALL"]), val(a["totals"]["total"]["amount"]))
    return out


def last_of(answer, line):
    """The last point of one line of a chart; None when the chart or the line is not there."""
    return next((x["values"][-1] for x in answer["lines"] if x["id"] == line and x["values"]), None)


def charts_agree(desk, base, basis):
    out = []
    for name in names(desk):
        v, a = desk.view(base, basis, name), portfolio(desk, base, basis, name)
        s = a["summary"]
        for period in measures.PERIODS:
            row = next(p for p in a["periods"] if p["id"] == period)
            value = series(desk, v, "value", period)
            if "withheld" not in value:
                out += differs(f"{name} {period} value chart", last_of(value, "me"), val(s["value"]))
                out += differs(f"{name} {period} net invested chart", last_of(value, "invested"), val(s["net_invested"]))
                for t in INDEXES:
                    out += differs(f"{name} {period} {t} value chart", last_of(value, t), val(a["same_money"][t]["value"]))
            out += differs(f"{name} {period} gain chart", last_of(series(desk, v, "gain", period), "me"), val(row["gain"]))
            for method in measures.METHODS:
                chart = series(desk, v, "return", period, method)
                for who, figure in (("me", row["returns"][method]), *((t, row["index"][t]["returns"][method]) for t in INDEXES)):
                    point = last_of(chart, who)
                    if method == "money" and row["days"] >= measures.YEAR:          # the table says it for a year, the chart for the stretch
                        point = measures.yearly(point, row["days"])
                    out += differs(f"{name} {period} {method} return chart of {who}", point, val(figure), money=False)
            points = [x for line in series(desk, v, "investments_fall", period)["lines"] for x in line["values"]]
            out += differs(f"{name} {period} fall chart, now", points[-1] if points else None, val(row["risk"]["fall_now"]), money=False)
            out += differs(f"{name} {period} fall chart, deepest", min(points, default=None), val(row["risk"]["fall"]), money=False)
        for all_time, of_period in (("investments_now", "fall_now"), ("investments", "fall")):
            out += differs(f"{name} {all_time}", val(a["falls"][all_time]), val(row["risk"][of_period]), money=False)          # `row` is the last period, ALL
        if a["cash"]:
            out += differs(f"{name} cash chart", last_of(series(desk, v, "cash"), "cash"), val(a["cash"]["value"]))
    return out


def falls_hold(desk, base, basis):
    """The high a fall is measured from is never under the start of its period, and there is a fall wherever there is a return."""
    out = []
    for name in names(desk):
        for row in portfolio(desk, base, basis, name)["periods"]:
            deepest, now, made = (val(x) for x in (row["risk"]["fall"], row["risk"]["fall_now"], row["returns"]["time"]))
            if None in (deepest, now, made):
                out += [] if deepest is now is made else [f"{name} {row['id']}: a fall without a time-weighted return, or a return without a fall"]
            elif not deepest - 1e-9 <= now <= min(made, 0.0) + 1e-9:
                out.append(f"{name} {row['id']}: deepest fall {deepest}, now {now}, time-weighted return {made}")
    return out


def years_add_up(desk, base, basis):
    v, a, out, end = desk.view(base, basis), portfolio(desk, base, basis), [], 0.0
    s, whole, made = a["summary"], Counter(), Counter()
    returns = {row["id"]: val(row["returns"]["simple"]) for row in desk.answer("/api/grid", v, INDEXES)["years"]}
    for y in years(v):
        found = year.answer(v, y)
        parts = {x["id"]: val(x["amount"]) for x in found["parts"]}
        out += differs(f"{y} starts", parts["start"], end)
        end = parts.pop("end")
        out += differs(f"{y} parts", sum(parts.values()), end)
        out += differs(f"{y} last part reaches the end", found["parts"][-2]["level"], end)
        out += differs(f"{y} simple return", measures.simple(parts["start"], end, parts["added"]), returns[y], money=False)
        whole.update(parts)
        made.update({x["ticker"]: val(x["gain"]) for x in found["made"]})
    for what, found, wanted in (("value", end, s["value"]), ("added", whole["added"], s["net_invested"]), ("income", whole["income"], s["income"]), ("fees", -whole["fees"], s["account_fees"])):
        out += differs(f"{what} of all years", found, val(wanted))
    totals = {r["ticker"]: val(r["total"]["amount"]) for r in a["holdings"]} | {r["ticker"]: val(r["total"]) for r in a["closed"]}
    for ticker in totals:
        out += differs(f"{ticker} in all years", made[ticker], totals[ticker])
    return out


def shares_add_up(desk, base, basis):
    out = []

    def one(what, figures):
        values = [f["value"] for f in figures if f["value"] is not None]
        if values:
            out.extend(differs(what, sum(values), 1.0, money=False))

    for name in names(desk):
        a = portfolio(desk, base, basis, name)
        cash = [a["cash"]] if a["cash"] else []
        if val(a["summary"]["value"]) > 1e-7:
            one(f"{name} weights", [r["weight"] for r in a["holdings"]] + [c["share"] for c in cash])
        if a["holdings"] or cash:
            one(f"{name} cost shares", [r["cost_share"] for r in a["holdings"]] + [c["cost_share"] for c in cash])
        for metric, slices in a["allocation"]["holdings"].items():
            one(f"{name} allocation by {metric}", [x["share"] for x in slices])
        for grouping, metrics in a["allocation"]["groups"].items():
            for metric, slices in metrics.items():
                one(f"{name} {grouping} by {metric}", [x["share"] for x in slices])
                for x in slices:
                    out += differs(f"{name} {grouping} {x['id']} by {metric}, its holdings", total_of(p["amount"] for p in x["parts"]), val(x["amount"]))
        one(f"{name} income shares", [r["share"] for r in a["income"]["rows"]])
        one(f"{name} paying value shares", [r["value_share"] for r in a["income"]["rows"]])
    a = portfolio(desk, base, basis)
    if val(a["summary"]["value"]) > 1e-7:
        one("portfolio shares", [x["share"] for x in a["portfolios"][1:]] + [c["share"] for c in [a["cash"]] if c])
    return out


def asks(held):
    """(the held memos whose verdict asks for something, the tickers of the others with something due), read off the memos alone."""
    acts = [x["id"] for x in held if x["verdict"] in ("sell", "exit", "review", "buy")]
    return acts, {t for x in held if x["id"] not in acts and (any(b["due"] for b in x["breakers"]) or (x["age"] or 0) >= 90) for t in x["tickers"]}


def needs_attention(desk, base, basis):
    """Held against the memos themselves, and the weights against the table of holdings in this currency and cost basis."""
    a, m, out = memos.answer("/api/attention", desk), memos.answer("/api/memos", desk), []
    holdings = portfolio(desk, base, basis)["holdings"]
    weight, held = {r["ticker"]: val(r["weight"]) or 0.0 for r in holdings}, [x for x in m["memos"] if x["tickers"]]
    for x in held:
        out += differs(f"{x['id']} weight", val(x["weight"]) or 0.0, sum(weight[t] for t in x["tickers"]), money=False)
    ranks, (acts, due) = [r["rank"] for r in a["rows"]], asks(held)
    asking = due | {t for x in held if x["id"] in acts for t in x["tickers"]}
    if ranks != sorted(ranks) or len(ranks) != a["count"] or a["more"] != max(0, a["count"] - a["first"]):
        out.append(f"rows of rank {ranks}, {a['more']} more, {a['count']} in all")
    if not len(acts) + bool(due) <= a["count"] <= len(acts) + len(due):
        out.append(f"{a['count']} rows for the verdicts of {acts} and what is due for {sorted(due)}")
    by_portfolio = {name: n for name, n in a["portfolios"].items() if name != TOTAL}
    if set(by_portfolio) != set(desk.order) or (a["state"] == "unknown") != (None in a["portfolios"].values()):
        out.append(f"portfolios {a['portfolios']} in state {a['state']}")
    elif a["state"] != "unknown" and not a["portfolios"][TOTAL] == sum(by_portfolio.values()) == len(asking):
        out.append(f"portfolios {a['portfolios']} for {sorted(asking)}")
    return out


def no_false_calm(desk, base, basis):
    """The state worked out again from the memos and the holdings alone."""
    a, m = memos.answer("/api/attention", desk), memos.answer("/api/memos", desk)
    held, listed = [x for x in m["memos"] if x["tickers"]], {t for x in m["memos"] for t in x["tickers"]}
    companies = [h.ticker for h in desk.view(base, basis).open if portfolio_by_type(h.ticker, desk.hist.get(h.ticker)) == STOCKS]
    out = [f"{t} is a company with no memo and is not mentioned" for t in companies if m["available"] and t not in listed]
    unread = [x["id"] for x in held for b in x["breakers"] if b["state"] == "no_reading"]
    unsure = not m["available"] or m["old"] or any(x["verdict"] is None or x["unsure"] for x in held)
    right = "unknown" if not m["available"] else "attention" if any(asks(held)) else "unknown" if unsure else "calm_with_gaps" if unread else "calm"
    if a["state"] != right or a["unsure"] != unsure:
        out.append(f"the state is {a['state']} (unsure: {a['unsure']}), it should be {right} (unsure: {unsure})")
    if right != "calm" and "Nothing needs doing" in a["text"]:
        out.append(f"{right} says: {a['text']}")
    return out


def keeps_contract(desk, base, basis):
    return [f"{label}: {p}" for label, route, answer in every_answer(desk, base, basis) for p in contract.problems(answer, contract.ANSWERS[route])]


def not_finite(value, at):
    if isinstance(value, float):
        return [] if math.isfinite(value) else [f"{at}: {value}"]
    if isinstance(value, dict):
        return [p for k, v in value.items() for p in not_finite(v, f"{at}.{k}")]
    if isinstance(value, (list, tuple)):
        return [p for i, v in enumerate(value) for p in not_finite(v, f"{at}[{i}]")]
    return []


def all_finite(desk, base, basis):
    return [p for label, _, answer in every_answer(desk, base, basis) for p in not_finite(answer, label)]


RULES = [(VALUE, value_and_cash), (PORTFOLIOS, portfolios_add_up), (ONE_PORTFOLIO, one_portfolio_each), (TOTAL_GAIN, total_gain), (PARTS, parts_of_gain),
         (HOLDING_GAINS, holding_gains), (MONTHS, dividend_months), (NEVER_NEGATIVE, never_negative), (LOTS, lots_add_up), (COST_BASES, cost_bases_agree),
         (WHOLE_PERIOD, whole_period), (CHARTS, charts_agree), (FALLS, falls_hold), (YEARS, years_add_up), (SHARES, shares_add_up), (WHAT_NEEDS_ATTENTION, needs_attention), (ALL_CLEAR, no_false_calm),
         (CONTRACT, keeps_contract), (FINITE, all_finite)]


def checked(desk, check):
    """What one rule finds, in every currency and cost basis. A crash is a failure like any other."""
    contexts = EACH_CURRENCY if check is cost_bases_agree else CONTEXTS
    out = []
    for base, basis in contexts:
        where = f"{base} {basis or 'both cost bases'}"
        try:
            found = check(desk, base, basis)
            if found:
                out.append(Problem(where, len(contexts), "\n".join(found)))
        except Exception as e:
            out.append(Problem(where, len(contexts), traceback.format_exc(), type(e).__name__))
    return out


# ---------- budgets ----------
def measured(desk):
    """(seconds to compute /api/portfolio with nothing kept, ms to answer it again, kB gzipped), each the worst of the currencies and cost bases."""
    cold, warm, size = [], [], []
    for base, basis in CONTEXTS:
        fresh = replace(desk, kept={}, busy=RLock())
        began = time.perf_counter()
        portfolio(fresh, base, basis)
        cold.append(time.perf_counter() - began)
        times = []
        for _ in range(5):
            began = time.perf_counter()
            body = json.dumps({**portfolio(fresh, base, basis), "sheet": fresh.sheet}).encode()
            times.append((time.perf_counter() - began) * 1000)
        warm.append(statistics.median(times))
        size.append(len(gzip.compress(body)) / 1000)
    return max(cold), max(warm), max(size)


def budgets(desk):
    words = (f"{ROUTE} is computed in under {COLD_S} s cold", f"{ROUTE} answers in under {WARM_MS} ms warm", f"{ROUTE} is under {SIZE_KB} kB gzipped")
    try:
        cold, warm, size = measured(desk)
    except Exception as e:
        for line in words:
            yield line, [Problem("", 1, traceback.format_exc(), type(e).__name__)]
        return
    for line, got, limit, text in zip(words, (cold, warm, size), (COLD_S, WARM_MS, SIZE_KB),
                                      (f"{cold:.2f} s of {COLD_S} s", f"{warm:.1f} ms of {WARM_MS} ms", f"{size:.1f} kB of {SIZE_KB} kB")):
        yield f"{line} ({text})", [] if got < limit else [Problem("", 1, text)]


# ---------- the check ----------
def rules(desk):
    """(rule in words, list of Problems) for the budgets and then every rule."""
    yield from budgets(desk)
    for words, check in RULES:
        yield words, checked(desk, check)


def report(desk, detail=False):
    """Print one line for each rule. True when all of them hold."""
    good = True
    for words, problems in rules(desk):
        if not problems:
            print(f"pass  {words}", flush=True)
            continue
        good = False
        notes = []
        if problems[0].where:
            notes.append(f"{len(problems)} of {problems[0].of} failed: {', '.join(p.where for p in problems)}")
        errors = sorted({p.error for p in problems if p.error})
        if errors:
            notes.append(f"error: {', '.join(errors)}")
        print(f"FAIL  {words}" + (f" ({'; '.join(notes)})" if notes else ""), flush=True)
        if detail:
            for p in problems:
                print("".join(f"        {p.where} {line}\n" for line in p.detail.splitlines()[:40]), end="")
    return good


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--detail", action="store_true", help="also print what failed, with names and amounts; do not paste that anywhere")
    args = parser.parse_args(argv)
    try:
        from . import __main__ as app              # reads the local copy's place on import
        began = time.perf_counter()
        read = app.sync_sheet(True)
        if not read["ok"]:
            print("FAIL  the Google Sheet could not be read, so nothing was checked")
            if args.detail:
                print(f"        {read['error']}")
            return 1
        desk = app.desk()
        print(f"      loading the data took {time.perf_counter() - began:.1f} s (not counted)", flush=True)
        return 0 if report(desk, args.detail) else 1
    except Exception as e:                          # the message and the traceback may hold names and amounts
        print(f"FAIL  the check stopped before it finished (error: {type(e).__name__})")
        if args.detail:
            traceback.print_exc()
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
