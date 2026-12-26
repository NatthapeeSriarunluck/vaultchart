"""/api/journal (docs/vaultchart/spec.md 9.3): what the owner wrote down, in order, and no history at all when a part of it cannot be read. Everything here is invented."""
import json
import time
from dataclasses import replace
from pathlib import Path

import pytest

from scripts.charts import __main__ as app
from scripts.charts import contract, journal

from .test_memos import SOFT, desk, entry, event_breaker, number_breaker, source

MAIN = Path(__file__).parent / "fixtures/main"
NOTHING = {"available": False, "first": None, "entries": []}


def written(day="2026-05-01", type="review", **k):
    return {"date": day, "type": type, **k}


def sold(day="2026-10-28", **k):
    """The entry of a sale, with the memo as it was: written on 1 August 2026."""
    return written(day, "acted", ticker="AAA", memo=entry(**{"memo_date": "2026-08-01", **k}))


def ask(entries):
    a = journal.answer(entries)
    assert contract.problems(a, contract.JournalAnswer) == []
    json.dumps(a, allow_nan=False)
    return a


def kept(*breakers, **k):
    (e,) = ask([sold(**k, breakers=list(breakers) or [number_breaker(6)])])["entries"]
    return e["memo"]


# ---------- what is in it ----------
def test_the_entries_stand_newest_first_and_those_of_one_day_as_they_were_written():
    a = ask([written("2026-03-02", note="a"), written("2026-05-01", note="b"), written("2026-01-31", note="c"), written("2026-05-01", note="d")])
    assert [(e["date"], e["note"]) for e in a["entries"]] == [("2026-05-01", "b"), ("2026-05-01", "d"), ("2026-03-02", "a"), ("2026-01-31", "c")]
    assert (a["available"], a["reason"], a["first"]) == (True, "", "2026-01-31")


@pytest.mark.parametrize("type", journal.TYPES)
def test_every_kind_of_entry_keeps_its_own_words(type):
    (e,) = ask([written(type=type, ticker="AAA", breaker="Operating margin, %", note="Read twice.")])["entries"]
    assert e == {"date": "2026-05-01", "ticker": "AAA", "type": type, "breaker": "Operating margin, %", "note": "Read twice.", "memo": None}


def test_what_an_entry_leaves_out_is_blank():
    for e in (written(), written(ticker=None, breaker=None, note=None, memo=None)):
        assert ask([e])["entries"] == [{"date": "2026-05-01", "ticker": "", "type": "review", "breaker": "", "note": "", "memo": None}]


def test_a_field_nobody_knows_is_left_out():
    assert "colour" not in ask([written(colour="green")])["entries"][0]


def test_text_that_is_far_too_long_is_passed_on_whole_and_soon():
    long, began = "Invented words, 5%. " * 50_000, time.perf_counter()
    b = number_breaker(6, measure=long, note=long)
    (e,) = ask([{**sold(thesis=long, breakers=[b]), "note": long, "breaker": long}])["entries"]
    assert e["note"] == e["breaker"] == e["memo"]["claim"] == e["memo"]["breakers"][0]["note"] == e["memo"]["breakers"][0]["measure"] == long
    assert time.perf_counter() - began < 5


@pytest.mark.parametrize("wrong", [{"ticker": ["AAA"]}, {"breaker": 5}, {"note": {"text": "a"}}])
def test_words_that_are_not_text_are_a_mistake_and_not_made_into_text(wrong):
    assert ask([written("2026-04-01"), written(**wrong)]) == {**NOTHING, "reason": "entry 2 of the journal could not be read"}


@pytest.mark.parametrize("value", [float("nan"), float("inf"), "6", True, None])
def test_a_reading_that_is_no_number_is_a_mistake(value):
    assert ask([sold(breakers=[number_breaker(value)])])["reason"] == "entry 1 of the journal could not be read"


# ---------- a kept memo ----------
def test_a_sold_holding_keeps_its_memo_as_it_stood_on_the_day_of_the_entry():
    memo = kept(number_breaker(6, 4, note="Seen once.", next_check="2026-10"), event_breaker(False, next_check="2026-11"), SOFT, power="Unproven")
    assert (memo["claim"], memo["power"], memo["date"]) == ("Invented claim.", "Unproven", "2026-08-01")
    assert [(b["name"], b["kind"], b["state"], b["next_check"], b["due"], b["note"]) for b in memo["breakers"]] == [
        ("Operating margin", "hard", "fired", "2026-10-01", True, "Seen once."), ("The law changes", "soft", "ok", "2026-11-01", False, ""), ("Operating margin", "soft", "fired", "2027-02-01", False, "")]
    assert [r["text"] for r in memo["breakers"][0]["readings"]] == ["6%", "4%"]


@pytest.mark.parametrize("day, day_of_memo, holds", [("2026-10-29", "2026-08-01", True), ("2026-10-30", "2026-08-01", False), ("2026-08-01", "2026-08-01", True), ("2026-07-31", "2026-08-01", False), ("2026-10-28", None, False)],
                         ids=["89 days old", "90 days old", "written that day", "not written yet", "without a date"])
def test_its_questions_are_answered_as_of_that_day_and_the_one_about_the_price_is_not_known(day, day_of_memo, holds):
    """It needs the price of that day, which nobody wrote down. Without a difference named it was not answered, whatever the price."""
    (e,) = ask([sold(day, memo_date=day_of_memo)])["entries"]
    assert [(q["id"], q["answered"]) for q in e["memo"]["questions"]] == [("why", True), ("how long", True), ("proof", True), ("price misses", None), ("wrong if", holds)]
    (e,) = ask([sold(day, memo_date=day_of_memo, difference=False)])["entries"]
    assert e["memo"]["questions"][3] == {"id": "price misses", "answered": False}


def test_a_memo_that_was_never_written_is_kept_as_empty():
    memo = kept(thesis=None, power=None, memo_date=None)
    assert (memo["claim"], memo["power"], memo["date"]) == ("", "", None) and not any(q["answered"] for q in memo["questions"] if q["id"] != "how long")


# ---------- what cannot be read ----------
def without(key):
    return lambda: {k: v for k, v in sold().items() if k != key}


def spoilt(**k):
    return lambda: sold(**k)


def without_in_memo(key):
    return lambda: {**sold(), "memo": {k: v for k, v in sold()["memo"].items() if k != key}}


MALFORMED = {
    "no date": without("date"), "no type": without("type"), "an empty entry": dict, "null": lambda: None, "a sentence": lambda: "Sold it.", "a list": lambda: ["2026-05-01", "review"], "a number": lambda: 7,
    "a kind nobody knows": lambda: written(type="sold"), "a kind in capitals": lambda: written(type="Review"), "no kind": lambda: written(type=None),
    "a day that does not exist": lambda: written("2026-02-30"), "a date in words": lambda: written("1 May 2026"), "a month": lambda: written("2026-05"),
    "a date with a time": lambda: written("2026-05-01T10:00"), "a date as a number": lambda: written(20260501),
    "no date at all": lambda: written(None),
    "a memo in words": lambda: written(memo="I liked it."), "a memo as a list": lambda: written(memo=[1]),
    **{f"a memo without its {key}": without_in_memo(key) for key in ("thesis", "power", "memo_date", "circle", "lasting", "difference", "breakers")},
    "a Power nobody knows": spoilt(power="Strong"), "a memo with a wrong date": spoilt(memo_date="August"), "no list of breakers": spoilt(breakers=None),
    "a breaker nobody can judge": spoilt(breakers=[number_breaker(6, op="<=")]), "a breaker of no kind": spoilt(breakers=[number_breaker(6, kind="firm")]), "a reading in words": spoilt(breakers=[number_breaker("six")]),
    "a reading left open": spoilt(breakers=[number_breaker(None)]), "an event with a number": spoilt(breakers=[event_breaker(1)]), "a check in words": spoilt(breakers=[number_breaker(6, next_check="soon")]),
}


@pytest.mark.parametrize("bad", MALFORMED.values(), ids=MALFORMED.keys())
def test_one_entry_that_cannot_be_read_is_named_and_then_no_history_is_shown(bad):
    assert ask([written(), bad(), written()]) == {**NOTHING, "reason": "entry 2 of the journal could not be read"}


def test_the_first_entry_that_cannot_be_read_is_the_one_named():
    assert ask([None, None])["reason"] == "entry 1 of the journal could not be read"


@pytest.mark.parametrize("file", [None, {}, {"entries": []}, "", 3])
def test_a_file_that_is_no_list_of_entries_could_not_be_read(file):
    assert ask(file) == {**NOTHING, "reason": "the journal could not be read"}


# ---------- the file ----------
@pytest.fixture
def path(monkeypatch, tmp_path):
    monkeypatch.setattr(app.outside, "file", lambda name: tmp_path / name)
    return tmp_path / "journal.json"


def test_no_file_yet_is_an_empty_journal_that_can_be_read(path):
    assert app.journal_file() == [] and ask(app.journal_file()) == {**NOTHING, "available": True, "reason": ""}


@pytest.mark.parametrize("spoil", [lambda p: p.write_text("[{", encoding="utf-8"), lambda p: p.write_text("", encoding="utf-8"), lambda p: p.write_bytes(b'[{"note": "\xff"}]'), lambda p: p.mkdir()],
                         ids=["not finished", "empty", "not UTF-8", "a folder"])
def test_a_file_that_cannot_be_read_is_not_an_empty_journal(path, spoil):
    spoil(path)
    assert app.journal_file() is None and ask(app.journal_file())["reason"] == "the journal could not be read"


def test_the_route_answers_from_the_file_and_the_memos_stay_when_it_is_spoilt(path, monkeypatch):
    d = desk({"AAA": 10})
    monkeypatch.setattr(app, "desk", lambda indexes=(): d)

    def route(path_, entries):
        path.write_text(entries, encoding="utf-8")
        d.health["memos"] = replace(source({"AAA": entry()}), journal=app.journal_file())
        return app.portfolio_route(path_, {})

    assert [e["note"] for e in route("/api/journal", json.dumps([written(note="Quiet month.")]))["entries"]] == ["Quiet month."]
    assert route("/api/journal", "[{") == {**NOTHING, "reason": "the journal could not be read"} and route("/api/memos", "[{")["available"] is True


# ---------- the invented journal the pages are tested with ----------
def test_one_of_the_two_sold_holdings_of_the_main_fixture_has_a_kept_memo():
    a = ask(json.loads((MAIN / "journal.json").read_text(encoding="utf-8")))
    assert a["available"] and [e["ticker"] for e in a["entries"] if e["memo"]] == ["MSFT"] and "DIS" not in {e["ticker"] for e in a["entries"]}
    (e,) = [e for e in a["entries"] if e["memo"]]
    assert (e["date"], e["type"], e["memo"]["power"], [b["state"] for b in e["memo"]["breakers"]]) == ("2025-10-28", "acted", "Shown", ["fired", "ok"]) and e["memo"]["claim"].startswith("Invented:")
    assert e["memo"]["date"] < e["date"]        # written before the sale
