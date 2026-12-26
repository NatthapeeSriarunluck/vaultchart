"""/api/reviews (docs/vaultchart/spec.md 8.5): what is new since the last review, what the Total rests on, and the calendar. On hand-made memos and ledgers,
and beside the reference script (fixtures/expected.py) on ledgers made up at random. Everything here is invented; the hand-made memos are those of test_memos.py."""
import json
import runpy
from dataclasses import replace
from datetime import timedelta

import pytest

from scripts.charts import contract, memos, reviews

from .test_expected import SCRIPT, small
from .test_memos import FINE, HOLD, NO_CLAIM, SOFT, TODAY, desk, entry, event_breaker, memo_file, number_breaker, source
from .test_portfolio import cash_row, prices, trade, value
from .test_portfolio import desk as traded
from .test_random import PLACED, equal, made_up, the_app

NEVER = "The journal has no review yet, so this is the last seven days."
EVERY = [(base, basis) for base in ("THB", "USD") for basis in ("average", "fifo")]
iso = lambda days: (TODAY + timedelta(days=days)).isoformat()                    # from today, which is a Tuesday


def reviewed(*days):
    return [{"date": day, "type": "review"} for day in days]


def ask(d, memos=None, journal=(), base="THB", basis="average"):
    """`memos`: a Source, or the entries of the memo file. `journal`: its entries, or None when it could not be read."""
    s = memos if hasattr(memos, "file") else source(memos or {})
    d.health["memos"] = replace(s, journal=None if journal is None else list(journal))
    a = reviews.answer(d.view(base, basis))
    assert contract.problems(a, contract.ReviewsAnswer) == []
    json.dumps(a, allow_nan=False)
    return a


def moved(since):
    return value(since["change"]), value(since["added"]), value(since["gain"])


def rows(a, kind=None):
    return [(r["date"], r["name"], r["text"]) for r in a["calendar"] if kind in (None, r["kind"])]


# ---------- since the last review: which day ----------
@pytest.mark.parametrize("journal, day, known", [
    (reviewed("2026-12-01"), "2026-12-01", True),
    (reviewed("2026-12-10", "2026-12-18", "2026-11-01"), "2026-12-18", True),
    (reviewed("2026-12-22"), "2026-12-22", True),
    (reviewed("2026-12-01", "2026-12-23"), "2026-12-01", True),
    (reviewed("2026-12-23"), "2026-12-15", False),
    ([{"date": "2026-12-20", "type": "memo_reviewed"}, {"date": "2026-12-21", "type": "acted"}], "2026-12-15", False),
    ([], "2026-12-15", False),
], ids=["the only one", "the newest of three", "today", "not one in the future", "only one in the future", "a reviewed memo is no review", "an empty journal"])
def test_it_is_counted_from_the_newest_review_or_else_from_seven_days_ago(journal, day, known):
    since = ask(desk({"AAA": 10}), journal=journal)["since"]
    assert (since["date"], since["reviewed"], since["note"]) == (day, known, "" if known else NEVER)


@pytest.mark.parametrize("journal, note", [
    (None, "The journal could not be read, so this is the last seven days."),
    ([*reviewed("2026-12-20"), {"date": "2026-12-21", "type": "sold"}], "Entry 2 of the journal could not be read, so this is the last seven days."),
])
def test_a_journal_that_cannot_be_read_is_not_said_to_have_no_review(journal, note):
    since = ask(desk({"AAA": 10}), journal=journal)["since"]
    assert (since["date"], since["reviewed"], since["note"]) == ("2026-12-15", False, note)


# ---------- the change in the Total ----------
LEDGER = [cash_row("2026-01-01", "DEPOSIT", 1000.0), trade("2026-01-01", "AAA", "BUY", 5, 100), cash_row("2026-01-03", "DEPOSIT", 200.0), trade("2026-01-03", "AAA", "BUY", 1, 110),
          cash_row("2026-01-04", "DEPOSIT", 300.0), trade("2026-01-05", "AAA", "SELL", 2, 118), cash_row("2026-01-05", "DIVIDEND", 6.0, "AAA"), cash_row("2026-01-06", "WITHDRAW", 50.0), trade("2026-01-06", "BBB", "BUY", 1, 40)]
PRICES = {"AAA": prices({"2026-01-01": 100, "2026-01-03": 110, "2026-01-05": 118, "2026-01-06": 120}), "BBB": prices({"2026-01-01": 40})}


@pytest.mark.parametrize("base, basis", EVERY)
def test_the_change_is_what_was_added_and_the_gain(base, basis):
    """On 3 January, the day of the review, the Total was 6 x 110 + 590 = 1,250 dollars at its close. Now it is 4 x 120 + 40 + 1,042 = 1,562 with 250 put in since."""
    fx = {"2026-01-01": 30.0, "2026-01-04": 31.0, "2026-01-06": 32.0}
    since = ask(traded(LEDGER, PRICES, fx=fx), journal=reviewed("2026-01-03"), base=base, basis=basis)["since"]
    change, added = {"USD": (1562 - 1250, 250), "THB": (1562 * 32 - 1250 * 30, 300 * 31 - 50 * 32)}[base]
    assert moved(since) == pytest.approx((change, added, change - added))
    assert [(t["date"], t["action"], t["ticker"]) for t in since["trades"]] == [("2026-01-06", "BUY", "BBB"), ("2026-01-05", "SELL", "AAA")]        # the purchase on the day itself was there to be reviewed


def test_nothing_is_new_after_a_review_today():
    since = ask(traded(LEDGER, PRICES), journal=reviewed("2026-01-06"), base="USD")["since"]
    assert moved(since) == (0, 0, 0) and since["trades"] == since["readings"] == since["memos"] == []


@pytest.mark.parametrize("journal", [[], reviewed("2025-06-01"), reviewed("2025-12-31")], ids=["seven days ago", "long before", "the day before"])
def test_from_before_the_first_day_everything_is_new(journal):
    since = ask(traded(LEDGER, PRICES), journal=journal, base="USD")["since"]
    assert moved(since) == pytest.approx((1562, 1450, 112)) and len(since["trades"]) == 4


def test_a_review_on_the_first_day_leaves_that_day_out():
    assert moved(ask(traded(LEDGER, PRICES), journal=reviewed("2026-01-01"), base="USD")["since"]) == pytest.approx((562, 450, 112))


def test_without_a_cash_ledger_what_was_bought_and_sold_is_what_was_added():
    trades = [trade("2026-01-01", "AAA", "BUY", 5, 100), trade("2026-01-03", "AAA", "BUY", 1, 110), trade("2026-01-05", "AAA", "SELL", 2, 118)]
    assert moved(ask(traded(trades, PRICES), journal=reviewed("2026-01-02"), base="USD")["since"]) == pytest.approx((480 - 500, 110 - 236, 480 - 500 - 110 + 236))


def test_a_ledger_of_a_single_day():
    trades = [cash_row("2026-01-01", "DEPOSIT", 1000.0), trade("2026-01-01", "AAA", "BUY", 5, 98)]
    hist = {"AAA": prices({"2026-01-01": 100})}
    assert moved(ask(traded(trades, hist), base="USD")["since"]) == pytest.approx((1010, 1000, 10))
    a = ask(traded(trades, hist), journal=reviewed("2026-01-01"), base="USD")
    assert moved(a["since"]) == (0, 0, 0) and a["today"] == "2026-01-01"


def test_a_total_of_which_nothing_is_left():
    a = ask(traded([trade("2026-01-01", "AAA", "BUY", 1, 100), trade("2026-01-03", "AAA", "SELL", 1, 110)], PRICES), journal=reviewed("2026-01-02"), base="USD")
    assert moved(a["since"]) == pytest.approx((-100, -110, 10)) and a["resting"] == a["calendar"] == []
    assert value(a["fund"]["share"]) is None and a["fund"]["share"]["withheld"] == "The Total is worth nothing."


@pytest.mark.parametrize("route", ["/api/reviews", "/api/holding", "/api/journal"])
def test_without_any_ledger_every_route_says_that_there_are_no_trades(route, monkeypatch, tmp_path):
    from scripts.charts import __main__ as app
    monkeypatch.setattr(app, "TRADES", tmp_path / "none.json")
    monkeypatch.setattr(app, "_desk", {"at": 0.0, "desk": None, "indexes": ("SPY", "QQQ")})
    with pytest.raises(LookupError, match="^No trades loaded yet"):
        app.portfolio_route(route, {"ticker": "AAA"})


FOLLOWS_CASH = [seed for seed in range(24) if any(",Deposit," in row or ",Balance," in row for row in made_up(seed)[0])]        # without one the script and the app do not count alike (test_random.py)


@pytest.mark.parametrize("seed", FOLLOWS_CASH[:12])
def test_two_programs_give_the_same_change(tmp_path, seed):
    rows, closes, facts, last = made_up(seed)
    small(tmp_path, rows, closes, last, symbols=facts, portfolios=PLACED)
    script, d = runpy.run_path(SCRIPT, init_globals={"FOLDER": tmp_path, "LAST": last, "VIEWS": True}), the_app(rows, closes, facts, last)
    for days in (None, 0, 1, 30, 200, 1000):
        journal = [] if days is None else reviewed("2099-01-01", (last - timedelta(days=days)).isoformat())
        (tmp_path / "journal.json").write_text(json.dumps(journal), encoding="utf-8")            # the script reads it each time
        for base in ("THB", "USD"):
            theirs = script["Figures"]()
            script["review_figures"](theirs, base, {})
            for part, mine in zip(("change", "added", "gain"), moved(ask(d, journal=journal, base=base)["since"])):
                assert equal(mine, float(theirs["F326"][f"part={part}"])), (days, base, part, mine, theirs)


# ---------- new readings and memos ----------
def test_only_readings_recorded_after_the_day_are_new():
    read = number_breaker(6, 7, 4, periods=1)
    for r, day in zip(read["readings"], ("2026-12-15", "2026-12-16", "2026-12-20")):
        r["recorded"] = day
    happened = event_breaker(False, True)
    happened["readings"][0]["recorded"] = happened["readings"][1]["recorded"] = "2026-12-18"
    old = number_breaker(9, measure="Shops")                                          # nobody wrote down when it was read
    a = ask(desk({"AAA": 10, "AAA80.BK": 5}), {"AAA": entry(read, happened, old), "GONE": entry(read)})
    assert [(r["name"], r["measure"], r["text"], r["recorded"], r["state"]) for r in a["since"]["readings"]] == [
        ("AAA", "Operating margin", "4%", "2026-12-20", "fired"), ("AAA", "The law changes", "has not happened", "2026-12-18", "ok"), ("AAA", "The law changes", "happened", "2026-12-18", "fired"),
        ("AAA", "Operating margin", "7%", "2026-12-16", "ok")]                         # the newest first, and none of what is no longer held
    assert a["since"]["readings"][0]["period"] == "Q3 2026" and all(r["tickers"] == ["AAA", "AAA80.BK"] for r in a["since"]["readings"])


def test_a_reading_has_the_state_the_breaker_had_with_it_and_not_that_of_today():
    margin, law, draft = number_breaker(9, 4, 3, 8, 2, periods=2), event_breaker(True, False), number_breaker(1, measure="Shops, %", draft=True)
    for r in (*margin["readings"], *law["readings"], *draft["readings"]):
        r["recorded"] = "2026-12-20"
    a = ask(desk({"AAA": 10}), {"AAA": entry(margin, law, draft)})
    assert [(r["text"], r["state"]) for r in a["since"]["readings"]] == [("9%", "ok"), ("4%", "watch"), ("3%", "fired"), ("8%", "ok"), ("2%", "watch"),
                                                                         ("happened", "fired"), ("has not happened", "fired"), ("1%", "draft")]       # what has happened stays so


def test_the_companies_whose_entry_could_not_be_read_are_named_so_that_nothing_new_is_not_claimed():
    typo, stocks = number_breaker(6, op="<="), {"FINE": entry(), "ALL": entry(power="Strong", memo_date="2026-12-20"), "PART": entry(number_breaker(4), number_breaker(6, op="<="))}
    stocks |= {"ONE": entry(held_as="BOTH"), "TWO": entry(held_as="BOTH"), "GONE": entry(typo)}
    a = ask(desk({"FINE": 10, "ALL": 9, "PART": 8, "BOTH": 7, "MYSTERY": 6}, unknown=("MYSTERY",)), stocks)
    assert sorted(a["unread"]) == ["ALL", "BOTH", "PART"]                             # by the ticker that is held; nothing is written of MYSTERY, and GONE is no longer held
    assert ask(desk({"FINE": 10}), {"FINE": entry()})["unread"] == [] == ask(desk({"FINE": 10}), replace(source({}), file=None, reason="the memo file is not here"))["unread"]


def test_readings_that_nobody_dated_are_counted_so_that_nothing_new_is_not_claimed():
    dated = number_breaker(6)
    dated["readings"][0]["recorded"] = "2026-12-01"
    a = ask(desk({"AAA": 10, "BBB": 5}), {"AAA": entry(dated, number_breaker(9, 8, measure="Shops")), "BBB": entry(event_breaker(False)), "GONE": entry(number_breaker(1))})
    assert (a["since"]["readings"], a["since"]["undated"]) == ([], 3)
    assert ask(desk({"AAA": 10}), {"AAA": entry(dated)})["since"]["undated"] == 0
    dated["readings"][0]["recorded"] = None
    assert ask(desk({"AAA": 10}), {"AAA": entry(dated)})["since"]["undated"] == 1


@pytest.mark.parametrize("recorded", [20261220, True, "2026-12", "20 Dec 2026"])
def test_a_reading_with_a_date_that_is_none_costs_only_its_own_memo(recorded):
    wrong = number_breaker(6)
    wrong["readings"][0]["recorded"] = recorded
    fine = number_breaker(6)
    fine["readings"][0]["recorded"] = "2026-12-20"
    a = ask(desk({"AAA": 10, "BBB": 5}), {"AAA": entry(wrong), "BBB": entry(fine)})
    assert [r["name"] for r in a["since"]["readings"]] == ["BBB"]
    assert [r["names"] for r in a["resting"] if r["id"] == "unread"] == [["AAA"]]


def test_a_day_written_without_dashes_is_the_same_day():
    old = number_breaker(6)
    old["readings"][0]["recorded"] = "20261201"
    a = ask(desk({"AAA": 10}), {"AAA": entry(old, memo_date="20261130")})
    assert (a["since"]["readings"], a["since"]["memos"]) == ([], [])
    old["readings"][0]["recorded"] = "20261220"
    assert [r["recorded"] for r in ask(desk({"AAA": 10}), {"AAA": entry(old)})["since"]["readings"]] == ["2026-12-20"]


def test_only_memos_written_after_the_day_are_new():
    stocks = {"AAA": entry(memo_date="2026-12-15"), "BBB": entry(memo_date="2026-12-16"), "CCC": entry(memo_date="2026-12-20"), "DDD": entry(**NO_CLAIM | {"memo_date": "2026-12-20"}), "GONE": entry(memo_date="2026-12-20")}
    a = ask(desk({"AAA": 10, "BBB": 9, "CCC": 8, "DDD": 7}), stocks)
    assert a["since"]["memos"] == [{"name": "CCC", "tickers": ["CCC"], "date": "2026-12-20"}, {"name": "BBB", "tickers": ["BBB"], "date": "2026-12-16"}]


# ---------- what the Total rests on ----------
EACH_KIND = {"SHOWN": entry(), "MORE": entry(FINE, **HOLD), "UNPROVEN": entry(power="Unproven"), "NONE": entry(power="None"), "BLANK": entry(power=""), "AGAINST": entry(power="Contradicted"),
             "EMPTY": entry(**NO_CLAIM), "BROKEN": entry(power="Strong"), "FIRED": entry(number_breaker(4), number_breaker(6, op="<=")), "TWICE": entry(held_as="BOTH"), "AGAIN": entry(held_as="BOTH")}
HELD = {"SHOWN": 50, "MORE": 60, "UNPROVEN": 30, "NONE": 20, "BLANK": 10, "AGAINST": 5, "EMPTY": 40, "LONE": 45, "BROKEN": 7, "FIRED": 3, "BOTH": 4, "MYSTERY": 2, "BTC-USD": 12, "VOO": 15}


@pytest.mark.parametrize("base, basis", EVERY)
def test_each_kind_of_case_has_its_share_and_together_they_are_all_of_the_total(base, basis):
    d = desk(HELD, cash=17, unknown=("MYSTERY",))
    a = ask(d, EACH_KIND, base=base, basis=basis)
    whole = sum(HELD.values()) + 17
    want = {"shown": (110, ["MORE", "SHOWN"]), "unproven": (60, ["UNPROVEN", "NONE", "BLANK"]), "contradicted": (5, ["AGAINST"]), "no_memo": (85, ["LONE", "EMPTY"]),
            "unread": (16, ["BROKEN", "AGAIN", "FIRED", "MYSTERY"]), "unneeded": (27, ["VOO", "BTC-USD"]), "cash": (17, [])}
    assert [x["id"] for x in a["resting"]] == list(want)
    for x in a["resting"]:
        worth, names = want[x["id"]]
        assert value(x["share"]) == pytest.approx(worth / whole) and x["names"] == names, x          # the largest first
    assert sum(value(x["share"]) for x in a["resting"]) == pytest.approx(1)


def test_a_kind_without_a_holding_is_not_there():
    a = ask(desk({"AAA": 10}), {"AAA": entry(), "GONE": entry(power="Contradicted")})
    assert [(x["id"], value(x["share"]), x["names"]) for x in a["resting"]] == [("shown", 1, ["AAA"])]


def test_a_case_whose_price_is_missing_rests_on_what_it_did():
    s = source({"AAA": entry(), "BBB": entry(power="Unproven")}, failed=("AAA", "BBB"))
    assert [(x["id"], x["names"]) for x in ask(desk({"AAA": 10, "BBB": 5}), s)["resting"]] == [("shown", ["AAA"]), ("unproven", ["BBB"])]


def test_a_company_and_its_receipt_are_one_name():
    a = ask(desk({"AAA": 10, "AAA80.BK": 30, "BBB": 40}), {"AAA": entry()})
    assert [(x["id"], value(x["share"]), x["names"]) for x in a["resting"]] == [("shown", 0.5, ["AAA"]), ("no_memo", 0.5, ["BBB"])]


# ---------- the index fund ----------
@pytest.mark.parametrize("held_as, held, ticker, share", [
    ("VOO", {"AAA": 60, "VOO": 40}, "VOO", 0.4),
    ("VOO or VOO80.BK", {"AAA": 60, "VOO80.BK": 40}, "VOO80.BK", 0.4),
    ("VOO, VOO80.BK", {"AAA": 50, "VOO": 20, "VOO80.BK": 30}, "VOO80.BK", 0.5),
    ("VOO", {"AAA": 50, "VOO80.BK": 50}, "VOO80.BK", 0.5),
    ("VOO", {"AAA": 100}, "VOO", 0.0),
], ids=["itself", "as a receipt", "as both, the larger one named", "as a receipt that nobody named", "not held yet"])
def test_the_index_funds_share_is_that_of_every_ticker_it_is_held_as(held_as, held, ticker, share):
    s = source({"AAA": entry()}, index_default={"held_as": held_as, "target": "a fifth, in time"})
    assert ask(desk(held), s)["fund"] == {"ticker": ticker, "share": {"value": pytest.approx(share)}, "target": "a fifth, in time"}


@pytest.mark.parametrize("named", [None, {}, {"held_as": ""}, "VOO"])
def test_without_an_index_fund_in_the_file_there_is_none(named):
    assert ask(desk({"AAA": 10}), source({"AAA": entry()}, index_default=named))["fund"] is None


# ---------- the calendar ----------
def test_the_calendar_runs_from_today_to_ninety_days_ahead_the_soonest_first():
    report = lambda symbol, day: {"symbol": symbol, "name": "", "date": day, "days": 0, "when": "", "eps_estimate": None, "revenue_estimate": None}
    d = replace(desk({"AAA": 10, "BBB": 5, "CCC": 4, "DDD": 3}), earnings=[report("AAA", iso(90)), report("BBB", iso(91)), report("CCC", iso(0)), report("DDD", iso(-2)), report("DDD", iso(5)), report("BBB", iso(5))])
    a = ask(d, {t: entry(memo_date=iso(-89), breakers=[]) for t in ("DDD",)} | {t: entry(memo_date=None, breakers=[]) for t in ("AAA", "BBB", "CCC")})
    assert (a["today"], a["until"]) == ("2026-12-22", "2027-03-22") == (iso(0), iso(90))
    assert [(r["date"], r["name"], r["kind"], r["days"]) for r in a["calendar"]] == [
        (iso(0), "CCC", "earnings", 0), (iso(1), "DDD", "memo", 1), (iso(5), "BBB", "earnings", 5), (iso(5), "DDD", "earnings", 5), (iso(90), "AAA", "earnings", 90)]


@pytest.mark.parametrize("day, monday", [("2026-12-22", "2026-12-21"), ("2026-12-27", "2026-12-21"), ("2026-12-28", "2026-12-28"), ("2027-01-01", "2026-12-28"), ("2027-01-03", "2026-12-28")])
def test_a_line_belongs_to_the_week_that_begins_on_monday(day, monday):
    d = replace(desk({"AAA": 10}), earnings=[{"symbol": "AAA", "name": "", "date": day, "days": 0, "when": "", "eps_estimate": None, "revenue_estimate": None}])
    assert [(r["date"], r["week"]) for r in ask(d, {"AAA": entry(memo_date=None, breakers=[])})["calendar"]] == [(day, monday)]


def test_earnings_carry_the_estimates_and_open_what_is_held_of_the_company():
    d = replace(desk({"BBB": 40, "AAA": 10, "AAA80.BK": 30}), earnings=[{"symbol": "AAA", "name": "", "date": iso(3), "days": 3, "when": "after the market closes", "eps_estimate": 1.25, "revenue_estimate": 5e9},
                                                                       {"symbol": "BBB", "name": "", "date": iso(4), "days": 4, "when": "", "eps_estimate": None, "revenue_estimate": 0}])
    first, second = [r for r in ask(d, {t: entry(memo_date=None, breakers=[]) for t in ("AAA", "BBB")})["calendar"]]
    assert (first["tickers"], first["text"], first["eps"], first["revenue"], first["amount"]) == (["AAA80.BK", "AAA"], "Earnings, after the market closes", {"value": 1.25, "estimate": True}, {"value": 5e9, "estimate": True}, None)
    assert (second["text"], second["eps"], value(second["revenue"])) == ("Earnings", {"value": None, "missing": "No estimate was given."}, 0)


def test_a_dividend_is_expected_a_year_after_it_was_paid():
    d = desk({"AAA": 10, "BBB": 5})
    d.hist["AAA"] = {**d.hist["AAA"], "divs": [("2026-01-20", 0.5), ("2026-03-20", 0.7), ("2026-04-20", 0.9)]}
    a = ask(d, {t: entry(memo_date=None, breakers=[]) for t in ("AAA", "BBB")})
    assert [(r["id"], r["tickers"], r["text"], r["amount"]) for r in a["calendar"]] == [
        ("dividend|AAA|2027-01-20", ["AAA"], "Expected dividend", {"value": 5.0, "estimate": True}), ("dividend|AAA|2027-03-20", ["AAA"], "Expected dividend", {"value": 7.0, "estimate": True})]


def test_breakers_that_fall_due_on_one_day_share_a_line_and_drafts_and_overdue_ones_have_none():
    due = [number_breaker(6, next_check="2027-02"), event_breaker(False, next_check="2027-02-18"), number_breaker(next_check="2027-03", measure="Shops, $B"), number_breaker(6, next_check="2027-02", measure="Not yet accepted", draft=True),
           number_breaker(6, next_check="2027-01", measure="Alone, and not yet accepted", draft=True), number_breaker(6, next_check="2026-12", measure="Overdue"),
           number_breaker(6, next_check=None, measure="Never"), number_breaker(6, next_check="2027-04", measure="Too far")]
    a = ask(desk({"AAA": 10}), {"AAA": entry(*due, memo_date=None), "GONE": entry(*due, memo_date=None)})
    assert rows(a) == [("2027-02-01", "AAA", "Two breakers are due for a reading: Operating margin; The law changes"), ("2027-03-01", "AAA", "One breaker is due for a reading: Shops")]


@pytest.mark.parametrize("age, there", [(89, True), (90, True), (91, False), (0, True)], ids=["tomorrow", "today", "overdue", "written today"])
def test_a_memo_falls_due_ninety_days_after_it_was_written(age, there):
    a = ask(desk({"AAA": 10}), {"AAA": entry(memo_date=iso(-age), breakers=[])})
    day = TODAY - timedelta(days=age)
    assert rows(a) == ([(iso(90 - age), "AAA", f"The memo of {day.day} {day:%b} {day.year} is due for review")] if there else [])


def test_an_entry_without_a_claim_has_no_memo_that_could_fall_due():
    d = desk({"AAA": 10})
    assert rows(ask(d, {"AAA": entry(**NO_CLAIM | {"memo_date": iso(-10)})}), "memo") == []
    (memo,) = memos.found(d).memos()["memos"]
    assert (memo["written"], memo["next"]) == (False, None)


def test_an_earnings_report_stays_until_the_day_is_over_in_new_york():
    """At midnight in Bangkok it is noon there, and most reports come after the market closes. The list itself names nothing that is over there (__main__.py)."""
    report = lambda day: {"symbol": "AAA", "name": "", "date": day, "days": 0, "when": "after the market closes", "eps_estimate": None, "revenue_estimate": None}
    d = replace(desk({"AAA": 10}), earnings=[report(iso(-2)), report(iso(-1))])
    assert [(r["date"], r["days"]) for r in ask(d, {"AAA": entry(memo_date=None, breakers=[])})["calendar"]] == [(iso(-1), 0)]


def test_an_exit_has_its_deadline_and_the_last_day_for_a_power_covers_all_of_them():
    stocks = {"AAA": entry(memo_date=None, breakers=[], circle=False), "BBB": entry(**NO_CLAIM), "DDD": entry(memo_date=None, breakers=[], power="Unproven"), "EEE": entry(memo_date=None, breakers=[], power="None"),
              "FFF": entry(memo_date=None, breakers=[]), "GGG": entry(memo_date=None, power="Contradicted", breakers=[]), "GONE": entry(memo_date=None, breakers=[], power="Unproven")}
    a = ask(desk({"AAA": 10, "BBB": 9, "CCC": 8, "DDD": 7, "EEE": 6, "FFF": 5, "GGG": 4}), source(stocks, legacy_deadline="2027-03-22"))
    assert rows(a, "deadline") == rows(a) == [
        ("2027-01-30", "AAA", "Exit by this day: it is outside your circle"), ("2027-01-30", "BBB", "Write a memo by this day, or exit"), ("2027-01-30", "CCC", "Write a memo by this day, or exit"),
        ("2027-03-22", "", "From this day the rule says sell, unless its Power is shown: DDD and EEE")]
    assert a["calendar"][-1]["tickers"] == ["DDD", "EEE"]


def test_a_deadline_that_has_passed_or_that_nothing_waits_for_is_not_there():
    late = source({"AAA": entry(**NO_CLAIM), "BBB": entry(memo_date=None, breakers=[], power="Unproven")}, exit_by="2026-12-21", legacy_deadline="2026-12-22")
    assert rows(ask(desk({"AAA": 10, "BBB": 5}), late)) == []
    assert rows(ask(desk({"AAA": 10}), source({"AAA": entry(memo_date=None, breakers=[])}, legacy_deadline="2027-01-01"))) == []


def test_every_line_has_an_id_of_its_own():
    d = replace(desk({"AAA": 10, "BBB": 9, "VOO": 3}), earnings=[{"symbol": t, "name": "", "date": "2027-01-30", "days": 39, "when": "", "eps_estimate": None, "revenue_estimate": None} for t in ("AAA", "BBB")])
    a = ask(d, {"AAA": entry(FINE, SOFT, number_breaker(6, next_check="2027-01")), "BBB": entry(**NO_CLAIM)})
    ids = [r["id"] for r in a["calendar"]]
    assert len(set(ids)) == len(ids) == 6 and {r["kind"] for r in a["calendar"]} == {"earnings", "breaker", "memo", "deadline"}


# ---------- without the memo file ----------
def test_without_the_memo_file_trades_earnings_and_dividends_are_still_there():
    d = replace(desk({"AAA": 10}), earnings=[{"symbol": "AAA", "name": "", "date": iso(3), "days": 3, "when": "", "eps_estimate": None, "revenue_estimate": None}])
    a = ask(d, replace(source({}), file=None, reason="the memo file is not here"), journal=reviewed("2026-01-01"))
    assert (a["available"], a["fund"], a["resting"]) == (False, None, []) and rows(a) == [(iso(3), "AAA", "Earnings")]
    assert (a["since"]["reviewed"], a["since"]["readings"], a["since"]["memos"]) == (True, [], []) and [t["ticker"] for t in a["since"]["trades"]] == ["AAA"]


def test_a_memo_file_of_another_form_counts_as_none():
    assert ask(desk({"AAA": 10}), replace(source({}), file={"stocks": {}}))["available"] is False
    assert ask(desk({"AAA": 10}), replace(source({}), file=memo_file({})))["available"] is True
