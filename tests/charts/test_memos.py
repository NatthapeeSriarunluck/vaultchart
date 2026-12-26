"""Verdicts, "Needs attention" and its states (docs/vaultchart/spec.md 8.2, 9.3 and 11.4), on hand-made memos and holdings.

Everything here is invented. The model is chosen so that its numbers are round: at 10% a year its three cases are worth
20, 40 and 60 a share today, so fair value is 40, and the buy price is 40 x 1.1^5 / 1.15^5 = 32.03.
"""
import json
import re
import subprocess
from dataclasses import replace
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest

from scripts import thesis
from scripts.charts import answers, check_ledger, contract, health, memos

ROOT = Path(__file__).resolve().parents[2]
TODAY = date(2026, 12, 22)
MODEL = {"method": "eps_multiple", "price": 40.0, "r": 0.1, "shares": 10.0, "share_growth": 0.0,
         "scenarios": [{"prob": p, "multiple": m, "net_cash": 0.0, "segments": [{"base": 100.0, "growth": [0.1] * 5, "margin": 0.2}]} for p, m in ((0.25, 10), (0.5, 20), (0.25, 30))]}
CHEAP, FAIR, DEAR = 30.0, 40.0, 1000.0


# ---------- hand-made parts ----------
def number_breaker(*values, kind="hard", measure="Operating margin, %", op="<", value=5, periods=1, next_check="2027-02", **more):
    """A breaker with one reading for each value."""
    return {"type": kind, "measure": measure, "op": op, "value": value, "periods": periods, "next_check": next_check,
            "readings": [{"period": f"Q{i % 4 + 1} 2026", "value": v, "source": "Invented"} for i, v in enumerate(values)], **more}


def event_breaker(*values, kind="soft", next_check="2027-02", **more):
    """As the real file writes one: with no level and no number of periods."""
    return {"type": kind, "measure": "The law changes", "op": "event", "next_check": next_check, "readings": [{"period": "Dec 2026", "value": v, "source": "Invented"} for v in values], **more}


FIRED, FINE = number_breaker(4), number_breaker(6)
SOFT = number_breaker(4, kind="soft")
UNREAD = number_breaker()


def entry(*breakers, **k):
    """A memo that answers all five questions, so that only the price decides between buy and hold."""
    return {"thesis": "Invented claim.", "circle": True, "power": "Shown", "lasting": True, "difference": True, "memo_date": "2026-12-01", "weight": 99.0,
            "breakers": list(breakers) or [FINE], **k}


HOLD = {"lasting": False}                       # one question open, whatever the price
NO_CLAIM = {"thesis": "", "memo_date": None, "breakers": []}


def memo_file(stocks, as_of="2026-12-13", **k):
    return {"as_of": as_of, "exit_by": "2027-01-30", "legacy_deadline": "2027-12-01", "stocks": stocks, "index_default": {"held_as": "VOO", "weight": 5.0}, **k}


def desk(held, today=TODAY, cash=0, portfolios=None, unknown=()):
    """held: {ticker: baht}. Each was bought at 1 baht a share and still costs that, so its value is its number of shares."""
    kinds = {"VOO": "ETF", "NEWETF": "ETF", "BTC-USD": "CRYPTOCURRENCY"}
    start, flat = "2026-01-02", lambda kind="EQUITY": {"currency": "THB", "kind": kind, "closes": {"2026-01-02": 1.0, today.isoformat(): 1.0}, "splits": [], "divs": []}
    row = lambda action, ticker, qty: {"date": start, "ticker": ticker, "action": action, "qty": float(qty), "price": 1.0, "fee": 0.0, "amount": float(qty), "currency": "THB", "broker": "Test"}
    trades = ([row("DEPOSIT", "", cash + sum(held.values()))] if cash else []) + [row("BUY", t, n) for t, n in held.items()]
    hist = {**{t: flat(kinds.get(t, "EQUITY")) for t in held if t not in unknown}, "SPY": flat("ETF"), "QQQ": flat("ETF"), "THB=X": flat()}
    placed = {t: (portfolios or {}).get(t, "One") for t in held}
    return answers.Desk(trades=trades, hist=hist, today=today.isoformat(), placed=placed, order=list(dict.fromkeys(placed.values())),
                        sheet={"ok": True, "latest_trade": start}, health={"webull": {"live": True}, "tab": {"listed": {}}})


def source(stocks, price=FAIR, models=(), failed=(), **k):
    """Every company of `stocks` has the model above and the price given, unless `models` names those that have one; `failed`: no close came back."""
    modelled = models or list(stocks)
    return memos.Source(file=memo_file(stocks, **k), reason="", models={c: MODEL for c in modelled}, fair={"as_of": "2026-11-13", "horizon": 5, "hurdle": 0.15, "stocks": {}},
                        closes={c: None if c in failed else (price, "2026-12-21") for c in modelled})


def ask(d, s, route="/api/attention"):
    d.health["memos"] = s
    answer = memos.answer(route, d)
    assert contract.problems(answer, contract.ANSWERS[route]) == []
    for rule in (check_ledger.WHAT_NEEDS_ATTENTION, check_ledger.ALL_CLEAR):       # the second opinion of check_ledger agrees on every case here
        assert check_ledger.checked(d, dict(check_ledger.RULES)[rule]) == [], rule
    return answer


def one(s, held=None, today=TODAY, **k):
    """The Memo and the only row (or None) of one company, AAA, with this entry."""
    d = desk(held or {"AAA": 100}, today)
    src = source({"AAA": s}, **k)
    return next(m for m in ask(d, src, "/api/memos")["memos"] if m["id"] == "AAA"), next(iter(ask(d, src)["rows"]), None)


# ---------- each verdict, its rank and its words ----------
@pytest.mark.parametrize("s, price, act, rank, words", [
    (entry(number_breaker(6, 4, 4, periods=2)), FAIR, "sell", 1, "Operating margin below 5% for two quarters. Your rule says sell."),
    (entry(FIRED, number_breaker(7, measure="Late loans, points", op=">")), FAIR, "sell", 1, "Operating margin below 5%. Late loans above 5 points. Your rule says sell."),
    (entry(number_breaker(-3, measure="Free cash flow, $B", value=-2)), FAIR, "sell", 1, "Free cash flow below −$2B. Your rule says sell."),
    (entry(number_breaker(-3, measure="Free cash flow, $B", value=0)), FAIR, "sell", 1, "Free cash flow below zero. Your rule says sell."),
    (entry(number_breaker(900_000, measure="Paid users", value=1_200_000)), FAIR, "sell", 1, "Paid users below 1,200,000. Your rule says sell."),
    (entry(number_breaker(3, measure="Shops, cafes and stands")), FAIR, "sell", 1, "Shops, cafes and stands below 5. Your rule says sell."),
    (entry(event_breaker(False, True, kind="hard")), FAIR, "sell", 1, "The law changes: this has happened. Your rule says sell."),
    (entry(SOFT, event_breaker(True)), FAIR, "sell", 1, "Two soft breakers fired: Operating margin below 5%; The law changes: this has happened. Your rule says sell."),
    (entry(power="Contradicted"), FAIR, "sell", 1, "The evidence contradicts its Power. Your rule says sell."),
    (entry(**NO_CLAIM), FAIR, "exit", 2, "No memo. Write one or exit by 30 Jan 2027."),
    (entry(circle=False), FAIR, "exit", 2, "Outside your circle. Exit by 30 Jan 2027."),
    (entry(SOFT), FAIR, "review", 3, "A soft breaker fired. Re-read the memo."),
    (entry(), CHEAP, "buy", 4, "All five questions answered and the price is at or below your buy price."),
    (entry(), FAIR, "hold", None, "No add: price not yet answered."),
    (entry(lasting=False, power="Unproven", breakers=[]), CHEAP, "hold", None, "No add: how long, proof, “wrong if” not yet answered."),
])
def test_each_verdict_has_its_rank_and_its_words(s, price, act, rank, words):
    memo, row = one(s, price=price)
    assert (memo["verdict"], memo["reason"]) == (act, words)
    assert (row and (row["rank"], row["verdict"])) == (rank and (rank, act))
    if row:                                     # the same words; the days left are said after those of an exit
        assert row["reason"] == (words.rstrip(".") if act == "exit" else words) and row["days"] == (39 if act == "exit" else None)
        assert (row["name"], row["tickers"], row["weight"]) == ("AAA", ["AAA"], {"value": 1.0})


def test_readings_that_are_not_quarters_are_called_readings():
    b = number_breaker(3, 3, periods=2)
    yearly = {**b, "readings": [{**r, "period": f"FY{2024 + i}"} for i, r in enumerate(b["readings"])]}
    assert one(entry(yearly))[0]["reason"] == "Operating margin below 5% for two readings in a row. Your rule says sell."


def test_the_verdict_is_that_of_the_thesis_package():
    """Every kind of entry, priced and unpriced: the page may say it in other words, but never decides anything itself."""
    kinds = [entry(), entry(FIRED), entry(SOFT), entry(SOFT, SOFT), entry(**NO_CLAIM), entry(circle=False), entry(**HOLD), entry(power="Contradicted"), entry(memo_date="2026-01-01")]
    for s in kinds:
        for price in (CHEAP, FAIR):
            act, _ = thesis.verdict(s, memo_file({}), price, 32.03, TODAY)
            assert one(s, price=price)[0]["verdict"] == memos.VERDICTS[act]


def test_the_memo_carries_the_five_answers_the_breakers_and_the_price():
    s = entry(number_breaker(6, 4, periods=2, note="Seen once."), number_breaker(6, 7), FIRED, UNREAD, number_breaker(3, draft=True), event_breaker(False), event_breaker(False, True), event_breaker(False, draft=True),
              lasting=False, difference=False)
    s["breakers"][1]["readings"][0]["recorded"] = "2026-12-05"
    memo, _ = one(s, price=CHEAP)
    assert [b["state"] for b in memo["breakers"]] == ["watch", "ok", "fired", "no_reading", "draft", "ok", "fired", "draft"]
    assert [(b["value"], b["periods"]) for b in memo["breakers"][:6:5]] == [(5, 2), (True, 1)] and memo["breakers"][0]["note"] == "Seen once."
    assert memo["breakers"][1]["readings"] == [{"period": "Q1 2026", "value": 6, "source": "Invented", "recorded": "2026-12-05", "text": "6%"}, {"period": "Q2 2026", "value": 7, "source": "Invented", "text": "7%"}]
    assert {q["id"]: q["answered"] for q in memo["questions"]} == {"why": True, "how long": False, "proof": True, "price misses": False, "wrong if": False}
    assert memo["price"] == {"status": "ok", "price": 30.0, "buy": pytest.approx(32.03, abs=0.005), "as_of": "2026-12-21"}
    assert (memo["date"], memo["age"], memo["written"], memo["draft"], memo["claim"]) == ("2026-12-01", 21, True, True, "Invented claim.")


@pytest.mark.parametrize("b, said, texts", [
    (number_breaker(6, 5.25, periods=2), ("Operating margin", "Fires below 5% for two quarters", "5%"), ["6%", "5.25%"]),
    (number_breaker(3, op=">", measure="Late loans, points", periods=3), ("Late loans", "Fires above 5 points for three quarters", "5 points"), ["3 points"]),
    (number_breaker(-1.5, 0, measure="Free cash flow, $B", value=-2), ("Free cash flow", "Fires below −$2B", "−$2B"), ["−$1.5B", "zero"]),
    (number_breaker(1_250_000, measure="Shops, cafes and stands", value=1_200_000), ("Shops, cafes and stands", "Fires below 1,200,000", "1,200,000"), ["1,250,000"]),
    (number_breaker(periods=2), ("Operating margin", "Fires below 5% for two readings in a row", "5%"), []),
    (event_breaker(False), ("The law changes", "Fires once it has happened", ""), [""]),
], ids=["percent", "points", "money", "a number, and a comma in the name", "nothing read yet", "an event"])
def test_a_breaker_says_in_words_when_it_fires_and_what_was_read(b, said, texts):
    (got,) = one(entry(b))[0]["breakers"]
    assert (got["name"], got["rule"], got["limit"]) == said and [r["text"] for r in got["readings"]] == texts and got["measure"] == b["measure"]


def test_the_list_of_memos_says_what_needs_none_what_asks_for_something_and_what_comes_next():
    d = desk({"AAA": 30, "BBB": 20, "CCC": 10, "VOO": 15, "BTC-USD": 25}, portfolios={"VOO": "World"})
    d.names["VOO"], d.fair["AAA"] = "Invented fund", {"fair": 50.0, "price": 40.0}
    late, soon = entry(number_breaker(6, next_check="2026-11"), **HOLD), entry(number_breaker(6, next_check="2027-01"), number_breaker(6, next_check="2026-12", draft=True), **HOLD)
    a = ask(d, source({"AAA": late, "BBB": soon, "GONE": soon}), "/api/memos")
    assert [(x["ticker"], x["name"], x["portfolio"], x["weight"]) for x in a["unneeded"]] == [("BTC-USD", "", "One", {"value": 0.25}), ("VOO", "Invented fund", "World", {"value": 0.15})]
    assert [(m["id"], m["attention"], m["next"], m["written"]) for m in a["memos"]] == [("AAA", True, "2026-11-01", True), ("BBB", False, "2027-01-01", True), ("CCC", True, None, False), ("GONE", False, None, True)]
    assert a["memos"][0]["fair_gap"] == {"value": pytest.approx(0.25), "estimate": True} and a["memos"][1]["fair_gap"] == {"value": None, "missing": "There is no valuation model for it."}
    assert a["memos"][-1]["weight"] == {"value": None, "withheld": "No longer held."}


def test_the_gap_to_fair_value_is_that_of_the_company_whatever_is_held_most_of_it():
    """As its buy price and the line about fair values are (two share classes, one memo)."""
    d = desk({"BBB": 60, "AAA": 40})
    d.fair["AAA"] = {"fair": 50.0, "price": 40.0}
    (memo,) = ask(d, source({"AAA": entry(held_as="AAA and BBB")}), "/api/memos")["memos"]
    assert memo["tickers"] == ["BBB", "AAA"] and memo["fair_gap"] == {"value": pytest.approx(0.25), "estimate": True}
    d.fair["AAA"] = {"fair": 50.0, "price": None}                                     # there is a model, but its share price did not come
    d.kept.clear()
    assert ask(d, source({"AAA": entry(held_as="AAA and BBB")}), "/api/memos")["memos"][0]["fair_gap"] == {"value": None, "missing": "The share price could not be read."}


def test_the_days_of_the_file_are_sent_with_dashes_however_they_are_typed():
    a = ask(desk({"AAA": 10}), source({"AAA": entry()}, as_of="20261213", exit_by="20270130", legacy_deadline="20271201"), "/api/memos")
    assert (a["as_of"], a["exit_by"], a["legacy_deadline"]) == ("2026-12-13", "2027-01-30", "2027-12-01")


def test_an_entry_no_longer_held_that_cannot_be_read_says_so_and_costs_no_all_clear():
    d, s = desk({"AAA": 10}), source({"AAA": entry(**HOLD), "GONE": entry(power="Strong")})
    memo = ask(d, s, "/api/memos")["memos"][1]
    assert (memo["id"], memo["unsure"], memo["written"], memo["reason"]) == ("GONE", True, False, "No longer held.") and ask(d, s)["state"] == "calm"


# ---------- days ----------
@pytest.mark.parametrize("today, rank, days, words", [
    (date(2026, 12, 22), 2, 39, "No memo. Write one or exit by 30 Jan 2027"),
    (date(2027, 1, 30), 2, 0, "No memo. Write one or exit by 30 Jan 2027"),
    (date(2027, 1, 31), 1, None, "No memo, and the deadline of 30 Jan 2027 has passed. Your rule says sell."),
])
@pytest.mark.parametrize("listed", [True, False])
def test_a_company_without_a_memo_is_an_exit_until_the_deadline_and_a_sale_from_the_day_after(today, rank, days, words, listed):
    a = ask(desk({"AAA": 10, "BBB": 30}, today), source({"BBB": entry(**HOLD, memo_date=None), **({"AAA": entry(**NO_CLAIM)} if listed else {})}, as_of="2026-12-20"))
    row, = a["rows"]
    assert (row["rank"], row["days"], row["reason"], row["date"], row["name"], row["weight"]) == (rank, days, words, "2027-01-30", "AAA", {"value": 0.25})


def test_a_memo_outside_the_circle_is_sold_after_the_deadline():
    _, row = one(entry(circle=False), today=date(2027, 1, 31))
    assert (row["rank"], row["date"], row["reason"]) == (1, "2027-01-30", "Outside your circle, and the deadline of 30 Jan 2027 has passed. Your rule says sell.")


@pytest.mark.parametrize("today, act", [(date(2027, 11, 30), None), (date(2027, 12, 1), "sell")])
def test_power_must_be_shown_by_the_legacy_deadline(today, act):
    s = entry(number_breaker(6, next_check="2028-02"), power="Unproven", memo_date="2027-11-01")
    _, row = one(s, today=today, as_of="2027-11-20")
    assert (row and row["verdict"]) == act
    assert row is None or (row["reason"], row["date"]) == ("Its Power was not shown by 1 Dec 2027. Your rule says sell.", "2027-12-01")


@pytest.mark.parametrize("age, due", [(89, False), (90, True)])
def test_a_memo_is_due_at_ninety_days(age, due):
    memo, row = one(entry(memo_date=(TODAY - timedelta(days=age)).isoformat(), **HOLD))
    assert memo["age"] == age and bool(row) is due
    assert not due or (row["rank"], row["reason"], row["date"], row["days"]) == (5, "The memo is 90 days old and due for review.", "2026-12-22", None)


@pytest.mark.parametrize("today, due", [(date(2027, 1, 31), False), (date(2027, 2, 1), True)])
@pytest.mark.parametrize("next_check", ["2027-02", "2027-02-18"])
def test_a_check_is_due_from_the_first_day_of_its_month_in_both_date_forms(next_check, today, due):
    memo, row = one(entry(number_breaker(6, next_check=next_check), **HOLD), today=today)
    assert (memo["breakers"][0]["next_check"], memo["breakers"][0]["due"]) == ("2027-02-01", due) and bool(row) is due
    assert not due or (row["rank"], row["reason"], row["date"]) == (5, "One breaker is due for a reading.", "2027-02-01")


def test_a_memo_and_its_breakers_can_be_due_together():
    _, row = one(entry(number_breaker(6, next_check="2026-10"), number_breaker(6, next_check="2026-12"), memo_date="2026-09-01", **HOLD))
    assert (row["reason"], row["date"]) == ("The memo is 112 days old and two breakers are due for a reading.", "2026-10-01")      # since the first of them


def test_a_draft_breaker_is_never_due_nor_counted_as_unread():
    a = ask(desk({"AAA": 100}), source({"AAA": entry(FINE, number_breaker(draft=True, next_check="2026-01"), **HOLD)}))
    assert (a["state"], a["rows"]) == ("calm", [])
    assert a["lines"] == [{"kind": "draft", "text": "1 breaker is a draft, not in force until you accept it.", "tickers": ["AAA"]}]


# ---------- the state ----------
@pytest.mark.parametrize("stocks, more, state, text", [
    ({"AAA": entry(**HOLD), "BBB": entry()}, {}, "calm", "Nothing needs doing. 2 memos checked, no breaker fired. Next check: Feb 2027."),
    ({"AAA": entry(UNREAD, **HOLD), "BBB": entry(FINE, UNREAD, UNREAD)}, {}, "calm_with_gaps", "No rule has fired, but 3 breakers have no reading."),
    ({"AAA": entry(FIRED), "BBB": entry(UNREAD)}, {}, "attention", ""),
    ({"AAA": entry(**HOLD), "BBB": entry()}, {"failed": ["BBB"]}, "unknown", "Memos could not be checked (the last close of BBB could not be read), so this is not an all-clear."),
    ({"AAA": entry(**HOLD), "BBB": entry()}, {"as_of": "2026-09-01"}, "unknown", "Memos could not be checked (the memo file is from 1 Sep 2026, more than 100 days ago), so this is not an all-clear."),
    ({"AAA": entry(UNREAD), "BBB": entry()}, {"as_of": "2026-09-01"}, "unknown", "Memos could not be checked (the memo file is from 1 Sep 2026, more than 100 days ago), so this is not an all-clear."),
], ids=["calm", "a reading is missing", "a rule has fired", "a price failed", "an old file", "an old file comes before a missing reading"])
def test_each_state_and_its_words(stocks, more, state, text):
    a = ask(desk({"AAA": 100, "BBB": 50}), source(stocks, **more))
    assert (a["state"], a["text"], a["unsure"]) == (state, text, state == "unknown")
    assert a["portfolios"] == ({"Total": None, "One": None} if state == "unknown" else {"Total": len(a["rows"]), "One": len(a["rows"])})
    assert ("Nothing needs doing" in a["text"]) is (state == "calm")
    assert [line["kind"] for line in a["lines"]] == (["not_read"] if "BBB" in stocks and state in ("attention", "unknown") and any(not b["readings"] for s in stocks.values() for b in s["breakers"]) else [])


@pytest.mark.parametrize("more, why", [
    ({"as_of": "2026-09-01"}, "the memo file is from 1 Sep 2026, more than 100 days ago"),
    ({"failed": ["BBB"]}, "the last close of BBB could not be read"),
    ({"as_of": "2026-09-01", "failed": ["BBB"]}, "the memo file is from 1 Sep 2026, more than 100 days ago and the last close of BBB could not be read"),
])
def test_a_fired_breaker_still_shows_when_something_could_not_be_checked(more, why):
    a = ask(desk({"AAA": 100, "BBB": 50}), source({"AAA": entry(FIRED), "BBB": entry()}, **more))
    assert (a["state"], a["unsure"], a["warning"]) == ("attention", True, f"Some memos could not be checked ({why}), so this list may be incomplete.")
    assert [r["name"] for r in a["rows"]] == ["AAA"] and a["portfolios"] == {"Total": 1, "One": 1}


@pytest.mark.parametrize("days, old", [(100, False), (101, True)])
def test_the_file_is_old_after_a_hundred_days(days, old):
    d, s = desk({"AAA": 100}), source({"AAA": entry(**HOLD)}, as_of=(TODAY - timedelta(days=days)).isoformat())
    assert ask(d, s, "/api/memos")["old"] is old and ask(d, s)["state"] == ("unknown" if old else "calm")


def test_without_the_memo_file_nothing_is_known_and_nothing_is_said_to_be_in_order():
    s = memos.Source(None, "the memo file is not here", {"AAA": MODEL}, {"as_of": "2026-11-13", "horizon": 5, "hurdle": 0.15, "stocks": {"AAA": MODEL}}, {"AAA": (60.0, "2026-12-21")})
    d = desk({"AAA": 100, "VOO": 100})
    m, a = ask(d, s, "/api/memos"), ask(d, s)
    assert (m["available"], m["reason"], m["as_of"], m["exit_by"], m["memos"]) == (False, "the memo file is not here", None, None, [])
    # that AAA has no memo cannot be known either: it may be in the file. What does not need the file is still said.
    assert (a["state"], a["text"], a["rows"], a["count"], a["unsure"]) == ("unknown", "Memos could not be checked (the memo file is not here), so this is not an all-clear.", [], 0, True)
    assert a["portfolios"] == {"Total": None, "One": None} and [line["kind"] for line in a["lines"]] == ["price"]


@pytest.mark.parametrize("file", [{}, {"as_of": "soon"}, [], ["a list"], "text", memo_file([]), memo_file({"AAA": "a note"}), {**memo_file({}), "exit_by": None}])
def test_a_memo_file_in_another_form_is_a_file_that_could_not_be_read(file):
    a = ask(desk({"AAA": 100}), memos.Source(file, "", {}, None))
    assert memos.to_price(memos.Source(file, "", {"AAA": MODEL}, None), ["AAA"]) == ["AAA"]           # and loading goes on
    assert (a["state"], a["text"]) == ("unknown", "Memos could not be checked (the memo file is not in the form it should have), so this is not an all-clear.")


@pytest.mark.parametrize("spoilt", [{"memo_date": "last week"}, {"breakers": [{"type": "hard"}]}, {"breakers": None}, {"breakers": [number_breaker("4,5")]}, {"breakers": [number_breaker(6, next_check="soon")]},
    # words that the rules do not know: they would pass over the first three, take the fourth for "above" and the fifth for "yes"
    {"breakers": [number_breaker(4, kind="Hard")]}, {"power": "contradicted"}, {"breakers": [number_breaker(4, op="<=")]}, {"breakers": [number_breaker(8, op="<=")]}, {"breakers": [event_breaker("no", kind="hard")]}])
def test_a_mistake_in_one_entry_costs_only_that_verdict(spoilt):
    d, stocks = desk({"AAA": 100, "BBB": 50}), {"AAA": entry(**spoilt), "BBB": entry(**HOLD)}
    memo = ask(d, source(stocks), "/api/memos")["memos"][0]
    assert (memo["id"], memo["verdict"], memo["reason"]) == ("AAA", None, "The entry of AAA in the memo file could not be read.")
    assert ask(d, source(stocks))["state"] == "unknown"
    a = ask(d, source({**stocks, "BBB": entry(FIRED)}))
    assert a["state"] == "attention" and "AAA" in a["warning"] and [r["name"] for r in a["rows"]] == ["BBB"]


ODD = {"power": {"power": "Partly shown"}, "a soft breaker": {"breakers": [FIRED, {**number_breaker(6, kind="soft"), "op": "<="}]}, "an event that is no yes or no": {"breakers": [FIRED, event_breaker(0)]},
       "the date": {"memo_date": "2026-13-40"}}


@pytest.mark.parametrize("odd", ODD.values(), ids=ODD)
def test_a_mistake_in_an_entry_does_not_take_back_a_sale_that_the_rest_of_it_makes_certain(odd):
    """As scripts/thesis has it. The list still says that something could not be read, as that might ask for more."""
    s = {**entry(FIRED), **odd}
    memo, row = one(s)
    assert (row["verdict"], row["reason"], memo["verdict"], memo["unsure"]) == ("sell", "Operating margin below 5%. Your rule says sell.", "sell", True)
    assert memo["power"] == s["power"] and not {q["id"]: q["answered"] for q in memo["questions"]}["wrong if"]
    assert ask(desk({"AAA": 1}), source({"AAA": s}))["warning"] == "Some memos could not be checked (the entry of AAA in the memo file could not be read), so this list may be incomplete."


@pytest.mark.parametrize("s, act", [(entry(**NO_CLAIM, power="?"), "exit"), (entry(SOFT, power="?"), "review"), (entry(power="?"), None), (entry(**HOLD, power="?"), None)])
def test_with_a_mistake_in_its_entry_a_memo_never_says_hold_or_buy(s, act):
    memo, row = one(s, price=CHEAP)
    assert (memo["verdict"], row and row["verdict"], memo["unsure"]) == (act, act, True)


def test_a_reading_of_a_draft_may_wait_to_be_filled_in():
    memo, row = one(entry(FIRED, event_breaker(None, draft=True), number_breaker(None, draft=True)))
    assert (row["verdict"], memo["unsure"], [(b["state"], b["readings"]) for b in memo["breakers"][1:]]) == ("sell", False, [("draft", []), ("draft", [])])


def test_unreadable_valuation_models_leave_buy_and_hold_unknown_but_not_a_sale():
    d, stocks = desk({"AAA": 100, "BBB": 50}), {"AAA": entry(**HOLD), "BBB": entry(FIRED)}
    a = ask(d, replace(source(stocks), models=None, fair=None))
    assert [r["name"] for r in a["rows"]] == ["BBB"] and a["warning"] == "Some memos could not be checked (the valuation models could not be read), so this list may be incomplete."


def test_only_funds_and_bitcoin_need_no_memo_at_all():
    a = ask(desk({"VOO": 50, "BTC-USD": 50}), source({}))
    assert (a["state"], a["text"], a["count"]) == ("calm", "Nothing needs doing. No holding needs a memo.", 0)


# ---------- the price ----------
@pytest.mark.parametrize("s", [entry(FIRED), entry(SOFT, SOFT), entry(power="Contradicted"), entry(**NO_CLAIM), entry(circle=False), entry(SOFT)], ids=["hard", "two soft", "Power", "no memo", "circle", "soft"])
def test_a_sale_an_exit_and_a_review_do_not_depend_on_a_price(s):
    rows = []
    for how in ({"price": 0.01}, {"price": FAIR}, {"price": 1e6}, {"failed": ["AAA"]}, {"models": ["BBB"]}):
        a = ask(desk({"AAA": 100}), source({"AAA": s}, **how))
        rows.append((a["rows"], a["state"], a["unsure"], a["warning"]))
    assert rows[0][0] and rows[0][1] == "attention" and all(r == rows[0] for r in rows)


@pytest.mark.parametrize("price", [0.01, 32.04, 39.0, 1e6])
def test_no_price_alone_makes_a_row_that_says_sell_exit_or_review(price):
    _, row = one(entry(), price=price)
    assert row is None if price > 32.03 else row["verdict"] == "buy"


def test_a_price_that_could_not_be_read_makes_the_verdict_not_read():
    memo, row = one(entry(), failed=["AAA"])
    assert (memo["verdict"], memo["reason"], memo["price"]) == (None, "The last close of AAA could not be read.", {"status": "failed", "price": None, "buy": None, "as_of": None}) and row is None
    assert memo["written"] and memo["breakers"]              # the memo itself is still shown
    assert memo["questions"][3] == {"id": "price misses", "answered": None}          # it turns on that price
    memo, _ = one(entry(difference=False), failed=["AAA"])
    assert memo["questions"][3] == {"id": "price misses", "answered": False}


def test_a_model_that_is_not_complete_is_a_failed_price():
    s = replace(source({"AAA": entry()}), models={"AAA": {"name": "Aaa"}})
    memo, = ask(desk({"AAA": 100}), s, "/api/memos")["memos"]
    assert (memo["price"]["status"], memo["verdict"], memo["reason"]) == ("failed", None, "The valuation models could not be read.")


def test_a_memo_whose_price_failed_can_still_be_due():
    _, row = one(entry(memo_date="2026-09-01"), failed=["AAA"])
    assert (row["verdict"], row["rank"]) == ("due", 5)


@pytest.mark.parametrize("model", [None, {**MODEL, "method": "midcycle"}], ids=["none", "mid-cycle"])
def test_having_no_model_is_normal(model):
    s = replace(source({"AAA": entry()}), models={"AAA": model} if model else {}, closes={})
    d = desk({"AAA": 100})
    memo, = ask(d, s, "/api/memos")["memos"]
    assert (memo["price"]["status"], memo["verdict"], memo["reason"]) == ("no_model", "hold", "No add: price not yet answered.") and ask(d, s)["state"] == "calm"


def fair_lines(prices, stocks=None):
    """The information lines when these companies trade at these prices and are all worth 40."""
    s = source({c: entry(**HOLD) for c in prices} if stocks is None else stocks)
    s = replace(s, models={}, fair={"as_of": "2026-11-13", "horizon": 5, "hurdle": 0.15, "stocks": {c: MODEL for c in prices}}, closes={c: p and (p, "2026-12-21") for c, p in prices.items()})
    a = ask(desk({c: 100 - i for i, c in enumerate(prices)}), s)
    return [line["text"] for line in a["lines"] if line["kind"] == "price"], a


@pytest.mark.parametrize("price, words", [(51.99, None), (52.0, "30% above"), (28.01, None), (28.0, "30% below"), (58.0, "45% above")])
def test_a_holding_is_listed_for_information_from_thirty_percent_off_its_fair_value(price, words):
    lines, a = fair_lines({"GYM": price})
    assert lines == ([f"GYM is {words} its fair value (model of 13 Nov). Judge it; a price alone says nothing about the business."] if words else [])
    assert (a["state"], a["count"]) == ("calm", 0)           # and it is never a row


def test_several_far_from_fair_value_share_one_line():
    lines, _ = fair_lines({"GYM": 58.0, "OX": 40.0, "FERN": 20.0})
    assert lines == ["GYM is 45% above its fair value and FERN 50% below (model of 13 Nov). Judge them; a price alone says nothing about the business."]


def test_a_missing_close_is_said_beside_the_fair_value_too():
    lines, a = fair_lines({"GYM": None})                     # it has a fair value and no buy price, so its verdict is known
    assert lines == ["The last close of GYM could not be read, so it is not set beside the fair value."] and a["state"] == "calm"


# ---------- which close ----------
def chart(bars, regular_end=None, gmtoffset=-18000):
    """Yahoo's daily chart: bars at the opening of each New York day."""
    at = lambda day, hour: int(datetime.fromisoformat(day).replace(tzinfo=timezone.utc).timestamp()) + int(hour * 3600) - gmtoffset
    meta = {"gmtoffset": gmtoffset, "regularMarketPrice": 999.0, "regularMarketTime": 1}
    if regular_end:
        meta["currentTradingPeriod"] = {"regular": {"start": at(regular_end[0], 9.5), "end": at(*regular_end)}, "post": {"start": at(*regular_end), "end": at(regular_end[0], 20)}}
    return {"meta": meta, "timestamp": [at(day, 9.5) for day, _ in bars], "indicators": {"quote": [{"close": [c for _, c in bars]}]}}, at


FRIDAY, MONDAY, TUESDAY = ("2026-12-18", 100.0), ("2026-12-21", 101.0), ("2026-12-22", 102.0)


@pytest.mark.parametrize("now, expect", [
    (("2026-12-22", 8), MONDAY), (("2026-12-22", 9.5), MONDAY), (("2026-12-22", 15.9), MONDAY), (("2026-12-22", 16.1), MONDAY),
    (("2026-12-22", 16.4), TUESDAY), (("2026-12-22", 23), TUESDAY), (("2026-12-23", 3), TUESDAY),
], ids=["before the market", "at the opening", "just before the end", "a delayed feed has not settled", "after the end", "that night", "the next day"])
def test_the_close_is_that_of_the_last_session_that_is_over(now, expect):
    result, at = chart([FRIDAY, MONDAY, TUESDAY], ("2026-12-22", 16))
    day, close = expect
    assert memos.completed(result, at(*now)) == (close, day)


def test_todays_bar_is_not_trusted_when_nothing_says_when_today_ends():
    for hours in (None, ("2026-12-23", 16)):                 # none at all, or those of another day
        result, at = chart([FRIDAY, MONDAY, TUESDAY], hours)
        assert memos.completed(result, at("2026-12-22", 23)) == (101.0, "2026-12-21")
        assert memos.completed(result, at("2026-12-23", 1)) == (102.0, "2026-12-22")


def test_a_day_whose_close_is_not_filled_in_yet_is_passed_over():
    result, at = chart([FRIDAY, MONDAY, ("2026-12-22", None)], ("2026-12-22", 16))
    assert memos.completed(result, at("2026-12-22", 20)) == (101.0, "2026-12-21")
    assert memos.completed(chart([("2026-12-22", 5.0)], ("2026-12-22", 16))[0], at("2026-12-22", 12)) is None
    assert memos.completed(chart([])[0], at("2026-12-22", 12)) is None


# ---------- which holding is which memo ----------
def test_a_holding_belongs_to_the_entry_that_names_it_or_to_the_company_behind_it():
    held = {"AAA": 10, "AAA80.BK": 40, "BBB19.BK": 20, "ODD80.BK": 15, "CCC": 5}
    stocks = {"AAA": entry(**HOLD, held_as="AAA and AAA80.BK"), "BBB": entry(**HOLD), "CCC": entry(**HOLD, held_as="CCC80.BK"), "INTC": entry(**HOLD, held_as="ODD80.BK")}
    m = ask(desk(held, cash=10), source(stocks), "/api/memos")["memos"]
    assert [(x["id"], x["tickers"], x["weight"]["value"]) for x in m] == [         # the weight is over the Total, cash included, and never the file's 99
        ("AAA", ["AAA80.BK", "AAA"], pytest.approx(0.5)), ("BBB", ["BBB19.BK"], pytest.approx(0.2)), ("INTC", ["ODD80.BK"], pytest.approx(0.15)), ("CCC", ["CCC"], pytest.approx(0.05))]


def test_a_ticker_that_two_entries_name_has_no_verdict():
    d, stocks = desk({"AAA80.BK": 40, "BBB": 5}), {"AAA": entry(FIRED, held_as="AAA80.BK"), "AAB": entry(**HOLD, held_as="AAA80.BK, AAB"), "BBB": entry(**HOLD, held_as="BBB")}
    a = ask(d, source(stocks))
    assert (a["state"], a["rows"]) == ("unknown", []) and "a ticker of AAB and AAA is named by two entries of the memo file" in a["text"]
    memo = {m["id"]: (m["tickers"], m["reason"]) for m in ask(d, source(stocks), "/api/memos")["memos"]}
    assert memo["AAA"] == ([], "A ticker of AAA is named by two entries of the memo file.") and memo["AAB"][0] == ["AAA80.BK"]        # the one that lost it is not called sold


@pytest.mark.parametrize("held", ["AAA", "AAA80.BK"])
def test_the_entry_of_a_company_that_names_no_ticker_counts_when_another_names_it(held):
    """Such as a block that was copied and not edited: the rule that fired must not go unsaid."""
    a = ask(desk({held: 40}), source({"AAA": entry(FIRED), "AAB": entry(**HOLD, held_as=held)}))
    assert a["state"] == "unknown" and "a ticker of AAB and AAA is named by two entries" in a["text"]


def test_an_entry_whose_ticker_another_one_names_as_well_keeps_the_rule_for_its_own():
    d, stocks = desk({"AAA": 10, "AAA80.BK": 40}), {"AAA": entry(FIRED, held_as="AAA AAA80.BK"), "AAB": entry(**HOLD, held_as="AAA80.BK")}
    a = ask(d, source(stocks))
    assert [r["name"] for r in a["rows"]] == ["AAA"] and "is named by two entries" in a["warning"]


def test_a_memo_has_the_companys_name_however_it_is_held():
    d, s = desk({"AAA": 10, "ODD80.BK": 5}), source({"AAA": entry(), "INTC": entry(held_as="ODD80.BK"), "GONE": entry()})
    d.names.update({"AAA": "Aaa Inc.", "ODD80.BK": "Receipt on Intel"})
    s.models["GONE"] = {**MODEL, "name": "Gone Inc."}
    assert [(m["id"], m["name"]) for m in ask(d, s, "/api/memos")["memos"]] == [("AAA", "Aaa Inc."), ("INTC", "Receipt on Intel"), ("GONE", "Gone Inc.")]


@pytest.mark.parametrize("draft", [{"file": {"draft": True}, "memo": {}}, {"file": {}, "memo": {"draft": True}}])
def test_a_memo_is_a_draft_when_it_or_the_whole_file_says_so(draft):
    memo, = ask(desk({"AAA": 1}), source({"AAA": entry(**draft["memo"])}, **draft["file"]), "/api/memos")["memos"]
    assert memo["draft"] and not one(entry())[0]["draft"]


def test_a_company_in_two_tickers_is_one_row_and_counts_in_each_portfolio():
    d = desk({"AAA": 10, "AAA80.BK": 40, "BBB": 25}, cash=25, portfolios={"AAA": "One", "AAA80.BK": "Two", "BBB": "Two"})
    a = ask(d, source({"AAA": entry(FIRED), "BBB": entry(**HOLD)}))
    row, = a["rows"]
    assert (row["name"], row["tickers"], row["weight"]["value"]) == ("AAA", ["AAA80.BK", "AAA"], 0.5)
    assert (a["count"], a["portfolios"]) == (1, {"Total": 2, "One": 1, "Two": 1})
    assert ask(d, source({"AAA": entry(FIRED), "BBB": entry(**HOLD)}), "/api/memos")["memos"][0]["portfolios"] == ["Two", "One"]


def test_only_single_companies_need_a_memo():
    held = {"AAA": 1, "NEW80.BK": 2, "VOO": 3, "NEWETF": 4, "FUND.BKFUND": 5, "BTC-USD": 6, "SPY80.BK": 7}         # the last one is a receipt on a fund
    a = ask(desk(held), source({}))
    assert [(r["name"], r["rank"]) for r in a["rows"]] == [("NEW", 2), ("AAA", 2)] and (a["count"], a["portfolios"]["Total"]) == (2, 2)
    assert [m["id"] for m in ask(desk(held), source({}), "/api/memos")["memos"]] == ["NEW", "AAA"]
    assert all(not m["written"] and not any(q["answered"] for q in m["questions"]) for m in ask(desk(held), source({}), "/api/memos")["memos"])


def test_a_fund_in_the_memo_file_is_treated_as_the_file_says():
    a = ask(desk({"FUND.BKFUND": 5, "OTHER.BKFUND": 5}), source({"FUND": entry(**NO_CLAIM, held_as="FUND.BKFUND"), "OTHER": entry(SOFT)}, models=["AAA"]))
    assert [(r["name"], r["verdict"]) for r in a["rows"]] == [("FUND", "exit"), ("OTHER", "review")]


def test_the_index_fund_new_money_goes_to_is_no_memo():
    assert ask(desk({"VOO": 100}), source({}), "/api/memos")["memos"] == []


def test_a_holding_nobody_can_say_the_kind_of_is_no_all_clear():
    """With no answer from the price source, NEW may be a company or an ETF. A Thai receipt and a company the app knows are told by name."""
    a = ask(desk({"NEW": 10, "VOO": 10}, unknown=("NEW", "VOO")), source({}))
    assert (a["state"], a["rows"]) == ("unknown", []) and "the price source of NEW did not answer" in a["text"]
    a = ask(desk({"NEW80.BK": 20, "AMZN": 10}, unknown=("NEW80.BK", "AMZN")), source({}))
    assert [r["name"] for r in a["rows"]] == ["NEW", "AMZN"]


def test_memos_of_what_is_no_longer_held_come_last_and_ask_for_nothing():
    d, s = desk({"AAA": 10}), source({"GONE": entry(FIRED, UNREAD), "BAD": entry(memo_date="?"), "AAA": entry(**HOLD)}, failed=["GONE"])
    assert [(m["id"], m["tickers"], m["verdict"], m["reason"]) for m in ask(d, s, "/api/memos")["memos"]] == [
        ("AAA", ["AAA"], "hold", "No add: how long, price not yet answered."), ("GONE", [], None, "No longer held."), ("BAD", [], None, "No longer held.")]
    assert (ask(d, s)["state"], ask(d, s)["count"], ask(d, s)["lines"]) == ("calm", 0, [])


def test_a_total_worth_nothing_leaves_the_weight_out_and_the_row_in():
    d = desk({"AAA": 10})
    d.hist["AAA"]["closes"][TODAY.isoformat()] = 0.0
    row, = ask(d, source({"AAA": entry(FIRED)}))["rows"]
    assert row["weight"] == {"value": None, "withheld": "The Total is worth nothing."}


# ---------- the rows ----------
def test_rows_are_the_soonest_first_then_the_heaviest_and_home_shows_three():
    held = {"BUYS": 60, "SOFTS": 50, "SMALLEXIT": 10, "BIGEXIT": 20, "SELLS": 5, "DUE": 70, "HOLDS": 80}
    stocks = {"BUYS": entry(), "SOFTS": entry(SOFT, FINE), "BIGEXIT": entry(**NO_CLAIM), "SELLS": entry(FIRED), "DUE": entry(memo_date="2026-09-01"), "HOLDS": entry(**HOLD)}
    a = ask(desk(held), source(stocks, price=CHEAP))
    assert [(r["name"], r["rank"]) for r in a["rows"]] == [("SELLS", 1), ("BIGEXIT", 2), ("SMALLEXIT", 2), ("SOFTS", 3), ("BUYS", 4), ("DUE", 5)]
    assert (a["count"], a["first"], a["more"], a["portfolios"]) == (6, 3, 3, {"Total": 6, "One": 6}) and a["state"] == "attention"


def test_a_holding_appears_once_at_its_highest_rank():
    a = ask(desk({"AAA": 10}), source({"AAA": entry(SOFT, number_breaker(6, next_check="2026-01"), memo_date="2026-01-01")}))
    assert [(r["name"], r["verdict"]) for r in a["rows"]] == [("AAA", "review")]


def test_memos_due_on_one_date_are_one_row_that_counts_as_one():
    due = lambda day, **k: entry(memo_date=day, **HOLD, **k)
    held = {"AAA": 10, "BBB": 30, "BBB80.BK": 5, "CCC": 20, "DDD": 50}
    a = ask(desk(held), source({"AAA": due("2026-09-01"), "BBB": due("2026-09-01"), "CCC": due("2026-09-01"), "DDD": due("2026-08-01")}))
    together, alone = a["rows"]                 # 65 of the 115 are due since 30 Nov
    assert (together["name"], together["weight"], together["reason"], together["tickers"], together["date"]) == ("", None, "3 memos are due for review.", ["BBB", "BBB80.BK", "CCC", "AAA"], "2026-11-30")
    assert (alone["name"], alone["date"]) == ("DDD", "2026-10-30")
    assert (a["count"], a["more"], a["portfolios"]["Total"]) == (2, 0, 5)           # two rows, five holdings


def test_exits_on_one_date_keep_a_row_each():
    a = ask(desk({"AAA": 10, "BBB": 30}), source({}))
    assert [r["name"] for r in a["rows"]] == ["BBB", "AAA"]


# ---------- the lines under them ----------
def test_breakers_without_a_reading_are_said_not_to_have_passed():
    a = ask(desk({"AAA": 10, "BBB": 5}), source({"AAA": entry(FIRED, UNREAD, UNREAD), "BBB": entry(UNREAD, event_breaker())}))
    assert a["lines"] == [{"kind": "not_read", "text": "4 breakers have no reading. They are not counted as passed.", "tickers": ["AAA", "BBB"]}]


@pytest.mark.parametrize("spoil, title", [
    (lambda d: d.sheet.update(ok=False, error="no answer"), "The Google Sheet could not be read"),
    (lambda d: d.hist.update({"FUND.BKFUND": None}), "Holdings with no price"),
    (lambda d: d.hist["FUND.BKFUND"].update(closes={"2026-01-02": 1.0}), "Prices more than four days old"),
    (lambda d: d.health.update(skipped=["Row 9 was left out."]), "Sheet rows that were left out"),
    (lambda d: d.trades.append({**d.trades[1], "ticker": "ZZZ", "action": "SELL"}), "Sales with no purchase on record"),
    (lambda d: d.health["webull"].update(live=False), "Webull's cash could not be read"),
    (lambda d: d.health.update(not_assigned=["AAA"]), None),
    (lambda d: d.health.update(tab={"listed": None, "error": "No tab."}), None),
])
def test_the_data_line_names_what_changes_a_figure_on_home(spoil, title):
    d = desk({"AAA": 10, "FUND.BKFUND": 10}, cash=10)
    spoil(d)
    a = ask(d, source({"AAA": entry(**HOLD)}))
    assert [line for line in a["lines"] if line["kind"] == "data"] == ([{"kind": "data", "text": f"Data health, for figures on this page: {title}.", "tickers": []}] if title else [])


def test_the_brokers_cash_does_not_matter_where_there_is_none():
    d = desk({"AAA": 10})
    d.health["webull"]["live"] = False
    assert ask(d, source({"AAA": entry(**HOLD)}))["lines"] == []


def test_a_reading_that_failed_is_in_the_data_line_and_no_all_clear():
    """What there is then is from an earlier reading: the memo file, the prices and the date may all have moved on."""
    d, gone = desk({"AAA": 10}), "the newest prices and memos could not be read"
    d.health["memos"] = source({"AAA": entry(**HOLD)})
    a = memos.answer("/api/attention", d, "Yahoo is down.")
    assert [line["text"] for line in a["lines"]] == ["Data health, for figures on this page: The newest prices and trades could not be read."]
    assert (a["state"], a["unsure"], a["text"]) == ("unknown", True, f"Memos could not be checked ({gone}), so this is not an all-clear.") and a["portfolios"]["Total"] is None
    d.health["memos"] = source({"AAA": entry(FIRED)})
    a = memos.answer("/api/attention", d, "Yahoo is down.")
    assert (a["state"], a["unsure"], a["warning"], len(a["rows"])) == ("attention", True, f"Some memos could not be checked ({gone}), so this list may be incomplete.", 1)
    assert memos.answer("/api/attention", d)["unsure"] is False


def test_every_data_health_item_was_judged():
    """A new item has to be put with those that change a figure on Home, or here."""
    import re
    ids = set(re.findall(r'add\("(\w+)"', Path(health.__file__).read_text(encoding="utf-8")))
    assert ids - memos.ON_HOME == {"portfolios", "portfolio_rows", "not_assigned"} and memos.ON_HOME < ids


# ---------- the real memo file ----------
def test_the_memo_file_itself_can_be_read_in_full():
    """Held in invented amounts on the file's own date: every entry gives a verdict and keeps to the contract."""
    data = thesis.load()
    d = desk({s["held_as"]: 1 for s in data["stocks"].values()}, today=date.fromisoformat(data["as_of"]))
    s = memos.Source(data, "", {}, None, {})
    m = ask(d, s, "/api/memos")["memos"]
    assert {x["id"] for x in m} == set(data["stocks"]) and all(x["verdict"] and x["tickers"] for x in m)
    assert ask(d, s)["state"] in ("attention", "calm", "calm_with_gaps")


# ---------- the routes ----------
@pytest.fixture
def server(monkeypatch, tmp_path):
    """The server with a memo file, models and prices of our own, and nothing outside."""
    from scripts.charts import __main__ as app
    files = {"theses.json": memo_file({"AAA": entry(**HOLD)}), "assumptions.json": {"as_of": "2026-11-13", "horizon": 5, "hurdle": 0.15, "stocks": {"AAA": MODEL}}, "watchlist.json": {"stocks": {}}}
    for name, data in files.items():
        (tmp_path / name).write_text(json.dumps(data), encoding="utf-8")
    result, at = chart([FRIDAY, MONDAY, TUESDAY], ("2026-12-22", 16))
    asked = []
    monkeypatch.setattr(app.outside, "file", lambda name: tmp_path / name)
    monkeypatch.setattr(app.outside, "now", lambda: at("2026-12-22", 12))
    monkeypatch.setattr(app, "_cache", {})
    monkeypatch.setattr(app, "fetch", lambda path, params: asked.append(path) or {"chart": {"result": [result]}})
    app.test_folder, app.test_asked = tmp_path, asked
    yield app
    del app.test_folder, app.test_asked


def test_the_price_is_the_companys_own_share_at_the_last_close_and_only_where_there_is_a_model(server):
    s = server.memo_source(["AAA80.BK", "BBB", "FUND.BKFUND"])
    assert s.closes == {"AAA": (101.0, "2026-12-21")} and server.test_asked == ["/v8/finance/chart/AAA"]
    server.memo_source(["AAA80.BK"])
    assert len(server.test_asked) == 1              # kept for a while: a close changes once a day


def test_a_price_source_that_does_not_answer_is_a_failed_price(server, monkeypatch):
    def silent(path, params):
        raise OSError("no network")
    monkeypatch.setattr(server, "fetch", silent)
    assert server.memo_source(["AAA"]).closes == {"AAA": None}


def test_the_route_says_when_the_memo_file_is_missing_or_spoilt(server):
    path = server.test_folder / "theses.json"
    path.write_text("{ not json", encoding="utf-8")
    assert (server.memo_source([]).file, server.memo_source([]).reason) == (None, "the memo file could not be read")
    path.unlink()
    assert (server.memo_source([]).file, server.memo_source([]).reason) == (None, "the memo file is not here")
    for spoilt in ('{"stocks": []}', "[]", "{"):
        (server.test_folder / "watchlist.json").write_text(spoilt, encoding="utf-8")
        assert server.memo_source([]).models is None


def test_both_answers_are_kept_until_the_memo_file_changes(server, monkeypatch):
    d, path = desk({"AAA": 10}), server.test_folder / "theses.json"
    joins, real = [], memos.Found
    monkeypatch.setattr(memos, "Found", lambda *args: joins.append(1) or real(*args))
    monkeypatch.setattr(server, "desk", lambda **k: d)
    route = lambda path: server.portfolio_route(path, {})
    d.health["memos"] = server.memo_source(["AAA"])
    assert route("/api/attention")["state"] == "calm" and route("/api/memos")["memos"][0]["verdict"] == "hold"
    d.health["memos"] = server.memo_source(["AAA"])          # read again, nothing changed
    assert route("/api/attention")["state"] == "calm" and len(joins) == 1
    path.write_text(json.dumps(memo_file({"AAA": entry(FIRED)})), encoding="utf-8")
    d.health["memos"] = server.memo_source(["AAA"])
    assert route("/api/attention")["state"] == "attention" and len(joins) == 2
    for value, verdict in ((0, None), (False, "hold")):      # 0 for "has not happened" is a mistake, and Python counts the two as equal
        path.write_text(json.dumps(memo_file({"AAA": entry(event_breaker(value), **HOLD)})), encoding="utf-8")
        d.health["memos"] = server.memo_source(["AAA"])
        assert route("/api/memos")["memos"][0]["verdict"] == verdict


# ---------- the check on the real ledger ----------
@pytest.mark.parametrize("rule, spoil", [
    (check_ledger.WHAT_NEEDS_ATTENTION, lambda found: found.cases[0].memo["weight"].update(value=0.5)),
    (check_ledger.WHAT_NEEDS_ATTENTION, lambda found: setattr(found, "rows", lambda real=found.rows: real()[1:])),
    (check_ledger.WHAT_NEEDS_ATTENTION, lambda found: setattr(found, "rows", lambda real=found.rows: real()[::-1])),
    (check_ledger.ALL_CLEAR, lambda found: setattr(found, "rows", lambda: [])),
    (check_ledger.ALL_CLEAR, lambda found: setattr(found, "doubt", lambda: "something")),
    (check_ledger.ALL_CLEAR, lambda found: found.cases.pop()),
], ids=["a weight", "a lost row", "the order", "a false calm", "a false doubt", "a company nobody mentions"])
def test_the_check_finds_an_attention_answer_that_is_wrong(rule, spoil):
    d = desk({"AAA": 60, "BBB": 40})
    ask(d, source({"AAA": entry(FIRED), "BBB": entry(SOFT)}))
    spoil(d.kept["memos"][1])
    found = check_ledger.checked(d, dict(check_ledger.RULES)[rule])
    assert len(found) == 4 and not any(p.error for p in found)


# ---------- the hosted copy ----------
def excluded(path):
    """If excludeFiles in vercel.json keeps a file out of the app: {a,b} is any of them, ** any folders, * a name, !(a|b) a name that is none of these."""
    globs = json.loads((ROOT / "vercel.json").read_text(encoding="utf-8"))["functions"]["api/index.py"]["excludeFiles"].strip("{}").split(",")
    parts = {"**": ".*", "*": "[^/]*"}
    regex = lambda glob: "".join(parts.get(p) or (rf"(?!(?:{re.escape(p[2:-1]).replace(chr(92) + '|', '|')})(?:/|$))[^/]+" if p.startswith("!(") else re.escape(p)) for p in re.split(r"(!\([^)]*\)|\*\*|\*)", glob) if p)
    return any(re.fullmatch(regex(glob), path) for glob in globs)


def test_the_hosted_copy_ships_the_memo_file_and_what_reads_it_and_nothing_else_of_that_folder():
    """.vercelignore has the grammar of .gitignore, so git can say which files it leaves out. Of the rest, excludeFiles keeps from the app what only the checks read."""
    left_out = subprocess.run(["git", "ls-files", "-z", "--cached", "--ignored", "--exclude-from=.vercelignore"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split("\0")
    tracked = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split("\0")
    shipped = {p for p in set(tracked) - set(left_out) if not excluded(p)}
    assert {p for p in shipped if p.startswith("scripts/thesis/")} - {"scripts/thesis/journal.json"} == {"scripts/thesis/__init__.py", "scripts/thesis/theses.json"}      # the journal goes along once there is one
    assert {"scripts/__init__.py", "scripts/charts/__main__.py", "scripts/valuation/__init__.py", "scripts/valuation/watchlist.py", "scripts/valuation/assumptions.json", "scripts/valuation/watchlist.json", "api/index.py"} <= shipped
    assert not any(p.startswith(("wiki/", "raw/", "Research/", "tests/")) for p in shipped)
    assert {"/".join(p.split("/")[:2]) for p in shipped} == {"api/index.py", "middleware.js", "vercel.json", "scripts/__init__.py", "scripts/charts", "scripts/valuation", "scripts/thesis"}
