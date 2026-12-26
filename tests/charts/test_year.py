"""/api/year (docs/vaultchart/spec.md 8.6): the findings of the Year in review, on cases worked out by hand. Everything here is invented."""
from dataclasses import replace

import pytest

from scripts.charts import contract, year

from .test_decisions import written
from .test_memos import source
from .test_portfolio import cash_row, desk, prices, trade, value

SPY = {"2025-01-01": 100, "2025-12-31": 100, "2026-01-02": 100, "2026-06-01": 125, "2026-12-31": 150}


def ask(y, trades, hist, base="USD", journal=(), spy=SPY, kinds=None, **more):
    hist = {t: {"kind": (kinds or {}).get(t, "EQUITY"), **h} for t, h in hist.items()} | ({"SPY": prices(spy)} if spy else {})
    d = desk(trades, hist, **more)
    d.health["memos"] = replace(source({}), journal=journal if journal is None else list(journal))
    a = year.answer(d.view(base, "average"), y)
    assert contract.problems(a, contract.YearAnswer) == []
    parts = {p["id"]: value(p["amount"]) for p in a["parts"]}
    assert parts["start"] + sum(x for id, x in parts.items() if id not in ("start", "end")) == pytest.approx(parts["end"], abs=1e-6)
    return a


def slide(a, id):
    return next(s for s in a["slides"] if s["id"] == id)


def said(a, id):
    """The sentence of a slide, its figures in braces with two decimals."""
    s = slide(a, id)
    return "".join(p["text"] if "text" in p else f"{{{round(value(p['figure']), 4):g}}}" for p in s["say"]) or s["missing"]


def parts(a):
    return {p["id"]: round(value(p["amount"]), 6) for p in a["parts"]}


# Bought in 2025 for 1,000, worth 1,200 on 31 December. In 2026: 500 more goes in and buys 4 at 125 on 1 June; 3 are sold at 160 on 1 September.
TRADES = [cash_row("2025-01-01", "DEPOSIT", 1000), trade("2025-01-01", "AAA", "BUY", 10, 100),
          cash_row("2026-06-01", "DEPOSIT", 500), trade("2026-06-01", "AAA", "BUY", 4, 125), trade("2026-09-01", "AAA", "SELL", 3, 160)]
AAA = {"2025-01-01": 100, "2025-12-31": 120, "2026-03-02": 90, "2026-06-01": 125, "2026-09-01": 160, "2026-12-31": 150}


def test_a_year_that_has_ended_starts_from_the_close_before_it():
    a = ask("2026", TRADES, {"AAA": prices(AAA)}, today="2027-01-05")
    # 11 shares at 150, and 480 of cash from the sale.
    assert said(a, "ended") == f"You ended 2026 at {{2130}}, up {{{round((2130 - 1200 - 500) / 1700, 4):g}}}."
    assert (a["years"], a["over"], a["start"], a["end"]) == (["2025", "2026", "2027"], True, "2025-12-31", "2026-12-31")
    assert (a["line"]["dates"][0], a["line"]["dates"][-1], a["line"]["value"][0], a["line"]["value"][-1]) == ("2025-12-31", "2026-12-31", 1200, 2130)


@pytest.mark.parametrize("price, sentence", [
    (150, "So far in 2027 you are at {1500}, neither up nor down."),
    (150.04, "So far in 2027 you are at {1500.4}, neither up nor down."),      # 0.03%, which would be written as 0.0%
    (149.96, "So far in 2027 you are at {1499.6}, neither up nor down."),
    (150.1, "So far in 2027 you are at {1501}, up {0.0007}."),
])
def test_a_year_that_has_hardly_moved_is_neither_up_nor_down(price, sentence):
    # 1,000 went in during 2026 and was worth 1,500 when 2027 began: it is not level with what was put in.
    trades = [cash_row("2026-01-02", "DEPOSIT", 1000), trade("2026-01-02", "AAA", "BUY", 10, 100)]
    a = ask("2027", trades, {"AAA": prices({"2026-01-02": 100, "2026-12-31": 150, "2027-01-04": price})}, today="2027-01-05")
    assert said(a, "ended") == sentence


def test_a_year_without_a_percentage_says_why():
    # 1,200 was there when the year began, and 1,300 was taken out in it.
    trades = [cash_row("2025-01-01", "DEPOSIT", 1000), trade("2025-01-01", "AAA", "BUY", 10, 100), trade("2026-09-01", "AAA", "SELL", 10, 300), cash_row("2026-09-02", "WITHDRAW", 1300)]
    a = ask("2026", trades, {"AAA": prices({"2025-01-01": 100, "2025-12-31": 120, "2026-09-01": 300})}, today="2027-01-05")
    assert said(a, "ended") == "You ended 2026 at {1700}."
    assert slide(a, "ended")["note"] == "No percentage: nothing was at work in this period, or more was taken out than was put to work."


def test_the_same_money_goes_into_the_index_at_the_price_of_its_day():
    a = ask("2026", TRADES, {"AAA": prices(AAA)}, today="2027-01-05")
    # 1,200 at 100 and 500 at 125 are 16 units, worth 150 each. The gain is 430 against 700.
    assert said(a, "index") == "The same money in the S&P 500 would have been {2400}. You were behind by {-270}."
    assert (a["line"]["index"][0], a["line"]["index"][-1]) == (1200, 2400)


def test_the_change_of_the_value_is_split_into_what_made_it():
    a = ask("2026", TRADES, {"AAA": prices(AAA)}, today="2027-01-05")
    assert parts(a) == {"start": 1200, "added": 500, "prices": 430, "currency": 0, "income": 0, "fees": 0, "end": 2130}
    assert said(a, "sources") == "You put in {500}. Prices added {430}, currency added {0} and income added {0}."


def test_currency_is_what_the_exchange_rate_did_to_the_shares_and_to_the_cash():
    fx = {"2025-01-01": 30, "2026-07-01": 33}
    trades = [cash_row("2025-01-01", "DEPOSIT", 1500), trade("2025-01-01", "AAA", "BUY", 10, 100), cash_row("2026-08-03", "DIVIDEND", 10, "AAA"), cash_row("2026-09-01", "FEE", 4)]
    a = ask("2026", trades, {"AAA": prices({"2025-01-01": 100, "2025-12-31": 100, "2026-12-31": 110})}, base="THB", fx=fx, today="2027-01-05")
    # The price: 10 dollars on 10 shares, at 33. The rate: 3 baht on 1,000 of shares and on 500 of cash.
    assert parts(a) == {"start": 45000, "added": 0, "prices": 3300, "currency": 4500, "income": 330, "fees": -132, "end": 52998}
    assert [p["level"] for p in a["parts"]] == [45000, 45000, 48300, 52800, 53130, 52998, 52998]
    assert said(a, "sources") == "You put in {0}. Prices added {3300}, currency added {4500}, income added {330}, and account fees took {-132}."


def test_a_sale_counts_the_price_since_the_year_began_and_not_since_the_purchase():
    trades = [cash_row("2025-01-01", "DEPOSIT", 1000), trade("2025-01-01", "AAA", "BUY", 10, 100), trade("2026-06-01", "AAA", "SELL", 10, 150, fee=5)]
    a = ask("2026", trades, {"AAA": prices(AAA)}, base="THB", today="2027-01-05")
    assert parts(a)["prices"] == pytest.approx((1500 - 5 - 1200) * 30)
    assert [(m["ticker"], round(value(m["gain"]), 6)) for m in a["made"]] == [("AAA", 8850)]


def test_the_fall_leaves_money_put_in_aside_and_counts_the_trades_made_in_it():
    trades = [*TRADES, cash_row("2026-02-02", "DEPOSIT", 110), trade("2026-02-02", "BBB", "BUY", 1, 110)]
    a = ask("2026", trades, {"AAA": prices({**AAA, "2026-02-02": 110}), "BBB": prices({"2026-02-02": 110})}, today="2027-01-05")
    f = slide(a, "fall")
    assert a["fall"] == {"start": "2025-12-31", "end": "2026-03-02", "trades": [{"date": "2026-02-02", "action": "BUY"}]}
    assert "from 31 Dec 2025 to 2 Mar 2026. In that stretch you bought {1} time and sold {0} times." in said(a, "fall")
    assert f["say"][1]["figure"]["value"] == pytest.approx(110 / 120 * (900 + 110) / (1100 + 110) - 1)
    assert a["line"]["investments"][0] == 0


def test_a_year_without_a_fall_says_so():
    a = ask("2026", [trade("2026-01-02", "AAA", "BUY", 1, 100)], {"AAA": prices({"2026-01-02": 100, "2026-12-31": 150})})
    assert (said(a, "fall"), a["fall"]) == ("In 2026 your investments never stood below an earlier high of the year.", None)


def test_a_high_of_the_year_before_is_no_high_of_this_one():
    # All of 2026 lies under the 200 of November 2025, and no day of it under an earlier one of its own.
    a = ask("2026", [trade("2025-11-01", "AAA", "BUY", 1, 200)], {"AAA": prices({"2025-11-01": 200, "2025-12-31": 120, "2026-06-01": 130, "2026-12-31": 150})})
    assert (said(a, "fall"), a["fall"]) == ("In 2026 your investments never stood below an earlier high of the year.", None)


def test_the_gains_are_ranked_and_the_best_three_are_counted_together():
    ends = {"AAA": 150, "BBB": 130, "CCC": 120, "DDD": 110, "EEE": 95, "FFF": 80}
    trades = [trade("2026-01-02", t, "BUY", 1, 100) for t in ends]
    a = ask("2026", trades, {t: prices({"2026-01-02": 100, "2026-12-31": p}) for t, p in ends.items()})
    assert [(m["ticker"], value(m["gain"])) for m in a["made"]] == [("AAA", 50), ("BBB", 30), ("CCC", 20), ("DDD", 10), ("EEE", -5), ("FFF", -20)]
    assert said(a, "holdings") == f"Three holdings made {{{round(100 / 110, 4):g}}} of the gains. Two lost, and the worst cost {{-20}}."


@pytest.mark.parametrize("ends, sentence", [
    ({"AAA": 150, "BBB": 90}, "One holding made {1} of the gains. One cost {-10}."),
    ({"AAA": 90}, "No holding gained. One cost {-10}."),
    ({"AAA": 110, "BBB": 110}, "Two holdings made {1} of the gains. None lost."),
])
def test_a_year_with_few_holdings_is_told_in_words_that_fit(ends, sentence):
    a = ask("2026", [trade("2026-01-02", t, "BUY", 1, 100) for t in ends], {t: prices({"2026-01-02": 100, "2026-12-31": p}) for t, p in ends.items()})
    assert said(a, "holdings") == sentence


def test_a_sale_of_something_never_bought_made_nothing():
    a = ask("2026", [trade("2026-01-02", "AAA", "BUY", 1, 100), trade("2026-02-02", "GONE", "SELL", 1, 50)], {"AAA": prices({"2026-01-02": 100, "2026-12-31": 150}), "GONE": prices({"2026-01-02": 50})})
    assert ([m["ticker"] for m in a["made"]], said(a, "activity")) == (["AAA"], "You opened {1} holding, closed {0}, and made {1} trade. Fees were {0} in all.")


def test_what_was_opened_and_closed_and_what_it_was_charged():
    trades = [trade("2025-01-01", "OLD", "BUY", 1, 100, fee=9), trade("2025-01-01", "AAA", "BUY", 1, 100),
              trade("2026-02-02", "OLD", "SELL", 1, 100, fee=1), trade("2026-02-02", "NEW", "BUY", 1, 100, fee=2), trade("2026-03-02", "NEW", "BUY", 1, 100, fee=2),
              trade("2026-04-01", "DAY", "BUY", 1, 100), trade("2026-04-01", "DAY", "SELL", 1, 100), cash_row("2026-05-01", "FEE", 3)]
    flat = prices({"2025-01-01": 100, "2026-12-31": 100})
    a = ask("2026", trades, {t: flat for t in ("OLD", "AAA", "NEW", "DAY")}, today="2027-01-05")
    assert said(a, "activity") == "You opened {2} holdings, closed {2}, and made {5} trades. Fees were {8} in all."
    assert [(w["id"], value(w["start"]), value(w["end"])) for w in a["weights"]] == [("NEW", 0, pytest.approx(2 / 3)), ("AAA", 0.5, pytest.approx(1 / 3)), ("OLD", 0.5, 0)]


def test_the_first_year_has_no_weights_at_its_start():
    a = ask("2026", [trade("2026-01-02", "AAA", "BUY", 1, 100)], {"AAA": prices({"2026-01-02": 100, "2026-12-31": 150})})
    assert (a["weights"][0]["start"]["value"], a["weights"][0]["start"]["withheld"], a["start"]) == (None, "Nothing was held yet.", "2026-01-02")


def test_a_year_that_is_not_over_says_so_far():
    a = ask("2026", TRADES, {"AAA": prices(AAA)}, today="2026-10-01")
    assert (a["over"], a["end"], a["line"]["dates"][-1]) == (False, "2026-10-01", "2026-10-01")
    assert said(a, "ended").startswith("So far in 2026 you are at {")
    assert said(a, "index").startswith("The same money in the S&P 500 would be {")


def test_without_prices_of_the_index_the_slide_says_why():
    a = ask("2026", TRADES, {"AAA": prices(AAA)}, today="2027-01-05", spy=None)
    assert (said(a, "index"), a["line"]["index"]) == ("No price for SPY.", None)


@pytest.mark.parametrize("y", ["2024", "2028", "", "soon"])
def test_there_is_nothing_to_look_back_on_in_a_year_without_entries(y):
    with pytest.raises(LookupError, match="There is nothing to look back on in .*the first entry is from 1 Jan 2025"):
        ask(y, TRADES, {"AAA": prices(AAA)}, today="2027-01-05")


# ---------- the journal ----------
def test_breakers_are_counted_with_the_days_until_they_were_acted_on():
    journal = [written("2025-01-01", "review"), written("2026-02-02", "breaker_fired", "AAA", breaker="Margin"), written("2026-02-12", "acted", "AAA", breaker="Margin"),
               written("2026-03-02", "breaker_fired", "AAA", breaker="Growth"), written("2026-03-22", "acted", "AAA"), written("2026-08-03", "breaker_fired", "AAA", breaker="Debt")]
    a = ask("2026", TRADES, {"AAA": prices(AAA)}, today="2027-01-05", journal=journal)
    assert said(a, "discipline") == "{3} breakers fired. You acted on {2}, after {15} days on average. Of your purchases, {1} had no memo."
    assert [(f["breaker"], f["acted"], value(f["delay"])) for f in a["fired"]] == [("Margin", "2026-02-12", 10), ("Growth", "2026-03-22", 20), ("Debt", None, None)]
    assert a["no_memo"] == [{"date": "2026-06-01", "ticker": "AAA"}]


def test_one_that_was_acted_on_fired_also_when_no_entry_says_when():
    journal = [written("2025-01-01", "review"), written("2025-12-30", "breaker_fired", "AAA", breaker="Margin"), written("2026-01-05", "acted", "AAA", breaker="Margin"), written("2026-02-12", "acted", "AAA", breaker="Debt")]
    now, before = (ask(y, TRADES, {"AAA": prices(AAA)}, today="2027-01-05", journal=journal) for y in ("2026", "2025"))
    assert [(f["breaker"], f["date"], f["acted"], f["delay"].get("withheld")) for f in now["fired"]] == [("Debt", None, "2026-02-12", "The journal does not say when it fired.")]
    assert said(now, "discipline").startswith("{1} breaker fired. You acted on {1}. ")
    assert [(f["breaker"], f["acted"], value(f["delay"])) for f in before["fired"]] == [("Margin", "2026-01-05", 6)]      # it fired in 2025, whenever it was acted on


@pytest.mark.parametrize("journal, sentence, rows", [
    # One entry answers every firing before it that it can be about.
    ([written("2026-02-02", "breaker_fired", "AAA", breaker="Margin"), written("2026-05-02", "breaker_fired", "AAA", breaker="Margin"), written("2026-05-12", "acted", "AAA", breaker="Margin")],
     "{2} breakers fired. You acted on {2}, after {54.5} days on average.", [("2026-02-02", "2026-05-12", 99), ("2026-05-02", "2026-05-12", 10)]),
    # The name is left out when it fired, or when it was acted on.
    ([written("2026-02-02", "breaker_fired", "AAA"), written("2026-02-12", "acted", "AAA", breaker="Margin")], "{1} breaker fired. You acted on {1}, after {10} days on average.", [("2026-02-02", "2026-02-12", 10)]),
    ([written("2026-02-02", "breaker_fired", "AAA", breaker="Debt"), written("2026-02-02", "breaker_fired", "AAA", breaker="Margin"), written("2026-02-12", "acted", "AAA")],
     "{2} breakers fired. You acted on {2}, after {10} days on average.", [("2026-02-02", "2026-02-12", 10)] * 2),
    # Another breaker, another holding, and a day before it fired are no answer to it.
    ([written("2026-02-02", "breaker_fired", "AAA", breaker="Debt"), written("2026-02-12", "acted", "AAA", breaker="Margin")], "{2} breakers fired. You acted on {1}.", [("2026-02-02", None, None), (None, "2026-02-12", None)]),
    ([written("2026-02-02", "breaker_fired", "AAA", breaker="Debt"), written("2026-02-12", "acted", "BBB", breaker="Debt")], "{2} breakers fired. You acted on {1}.", [("2026-02-02", None, None), (None, "2026-02-12", None)]),
    ([written("2026-02-02", "acted", "AAA", breaker="Debt"), written("2026-02-12", "breaker_fired", "AAA", breaker="Debt")], "{2} breakers fired. You acted on {1}.", [(None, "2026-02-02", None), ("2026-02-12", None, None)]),
])
def test_a_breaker_was_acted_on_by_the_first_entry_after_it_that_can_be_about_it(journal, sentence, rows):
    a = ask("2026", TRADES, {"AAA": prices(AAA)}, today="2027-01-05", journal=[written("2025-01-01", "review"), *journal])
    assert said(a, "discipline").startswith(sentence + " Of your purchases, ")
    assert [(f["date"], f["acted"], value(f["delay"])) for f in a["fired"]] == rows


def test_a_journal_begun_during_the_year_says_from_when_it_covers():
    a = ask("2026", TRADES, {"AAA": prices(AAA)}, today="2027-01-05", journal=[written("2026-12-01", "review")])
    assert said(a, "discipline") == "Your journal begins on 1 Dec 2026, so this covers the time from then on. {0} breakers fired. Of your purchases, {0} had no memo."


@pytest.mark.parametrize("journal, reason", [
    (None, "The journal could not be read."), ([], "The journal has no entries yet."), ([written("2027-01-02", "review")], "The journal begins on 2 Jan 2027, after this year.")])
def test_without_a_journal_for_the_year_the_slide_says_why(journal, reason):
    a = ask("2026", TRADES, {"AAA": prices(AAA)}, today="2027-01-05", journal=journal)
    assert (said(a, "discipline"), a["fired"], a["no_memo"]) == (reason, [], [])
