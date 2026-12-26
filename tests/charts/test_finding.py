"""Checks the sentences Home and Returns lead with, and the count of fresh and old prices, against hand-worked examples."""
import pytest

from scripts.charts.answers import portfolio_answer

from .test_portfolio import cash_row, desk, prices, trade, view

BOUGHT = [trade("2026-01-05", "AAA", "BUY", 10, 100)]            # 1000 dollars, which buy 2 shares of an index fund at 500


def told(sentence):
    """The sentence as a reader sees it, each figure as {what it is}."""
    return "".join(part["text"] if "text" in part else "{%s}" % part["id"] for part in sentence)


def finding(aaa, spy, trades=BOUGHT, portfolio="Total", **more):
    hist = {"AAA": prices({"2026-01-05": 100, "2026-02-02": aaa})} | ({"SPY": prices({"2026-01-05": 500, "2026-02-02": spy})} if spy else {})
    return portfolio_answer(desk(trades, hist, **more).view("USD", "average", portfolio))["finding"]


def test_ahead_of_the_index_says_by_how_much_and_since_when():
    said = finding(120, 550)                                     # 1200 against 1100
    assert told(said) == "Since 5 Jan 2026 you are {ahead} ahead of the same money in the S&P 500."
    assert said[1]["figure"] == {"value": pytest.approx(100)}


def test_behind_the_index_the_word_says_which_way_and_the_figure_stays_the_one_shown_elsewhere():
    said = finding(100, 550)                                     # 1000 against 1100
    assert told(said) == "Since 5 Jan 2026 you are {ahead} behind the same money in the S&P 500."
    assert said[1]["figure"] == {"value": pytest.approx(-100)}   # the browser writes its size, without the minus


@pytest.mark.parametrize("aaa, word", [(110.0, "level with"), (110.05, "level with"), (109.95, "level with"), (110.06, "ahead of"), (109.94, "behind")])
def test_a_gap_under_a_twentieth_of_a_percent_is_level(aaa, word):
    assert word in told(finding(aaa, 550))                       # 0.05% of 1100 is 0.55, which is 0.055 a share


@pytest.mark.parametrize("price, word", [(111.0004, "level with"), (110.9996, "level with"), (111.05, "level with"), (111.06, "ahead of"), (110.94, "behind")])
@pytest.mark.parametrize("sold", [10, 9.99], ids=["all of it", "nearly all of it"])
def test_after_a_sale_a_gap_is_still_measured_against_what_the_index_position_was_worth(price, word, sold):
    """It is empty, or nearly, once the holding is sold; 0.05% of nothing would call a gap of half a cent a lead."""
    trades, hist = [*BOUGHT, trade("2026-01-20", "AAA", "SELL", sold, price)], {"AAA": prices({"2026-01-05": 100, "2026-01-20": 111}), "SPY": prices({"2026-01-05": 500, "2026-01-19": 555})}
    assert word in told(portfolio_answer(desk(trades, hist).view("USD", "average"))["finding"])                     # 0.05% of 1110 is 0.555


def test_level_shows_no_amount():
    assert told(finding(110, 550)) == "Since 5 Jan 2026 you are level with the same money in the S&P 500."


@pytest.mark.parametrize("then, ahead", [([], 1890), ([trade("2026-01-21", "BBB", "BUY", 10, 50)], 1790)], ids=["nothing held", "a loser held"])
def test_a_winner_that_was_sold_still_counts(then, ahead):
    """1,000 became 3,000 and was taken out, while the index position was worth 1,100 and is empty since: value against value would say level, or behind."""
    trades = [*BOUGHT, trade("2026-01-20", "AAA", "SELL", 10, 300), *then]
    hist = {"AAA": prices({"2026-01-05": 100, "2026-01-20": 300}), "BBB": prices({"2026-01-05": 50, "2026-02-02": 40}), "SPY": prices({"2026-01-05": 500, "2026-01-20": 555, "2026-02-02": 555})}
    said = portfolio_answer(desk(trades, hist, placed={"AAA": "Growth", "BBB": "Growth"}, order=["Growth"]).view("USD", "average", "Growth"))["finding"]
    assert told(said) == "Since 5 Jan 2026, Growth is {ahead} ahead of the same money in the S&P 500." and said[1]["figure"] == {"value": pytest.approx(ahead)}


def test_a_portfolio_is_called_by_its_name_from_its_own_first_purchase():
    trades = [trade("2026-01-02", "BBB", "BUY", 1, 10), *BOUGHT]
    said = finding(120, 550, trades, "Growth", placed={"AAA": "Growth", "BBB": "Other"}, order=["Growth", "Other"])
    assert told(said) == "Since 5 Jan 2026, Growth is {ahead} ahead of the same money in the S&P 500."


def test_without_prices_of_the_index_the_sentence_says_why():
    assert told(finding(120, None)) == "The S&P 500 comparison is not available: No price for SPY."


# ---------- a sentence for each period, which Returns leads with ----------
YEARS = {"AAA": prices({"2025-01-06": 100, "2026-01-05": 150, "2026-01-31": 160, "2026-02-02": 165}), "SPY": prices({"2025-01-06": 500, "2026-01-05": 550, "2026-02-02": 605})}


def said_of(trades, hist, period, method="simple", portfolio="Total", **more):
    a = portfolio_answer(desk(trades, hist, **more).view("USD", "average", portfolio))
    return next(p for p in a["periods"] if p["id"] == period)["finding"][method]


@pytest.mark.parametrize("period, opening", [("1W", "Over the last week"), ("1M", "Over the last month"), ("3M", "Over the last three months"), ("6M", "Over the last six months"),
                                             ("YTD", "This year so far"), ("1Y", "Over the last year"), ("ALL", "Since 6 Jan 2025")])
def test_each_period_has_its_own_words(period, opening):
    trades = [trade("2025-01-06", "AAA", "BUY", 10, 100)]
    assert told(said_of(trades, YEARS, period)) == told(said_of(trades, YEARS, period, "money")) == f"{opening}: you {{you}}, the S&P 500 with the same money {{index}}."
    assert told(said_of(trades, YEARS, period, "time")) == f"{opening}: you {{you}}, the S&P 500 {{index}}."                # it knows no amounts


def test_its_two_figures_are_those_of_the_table():
    trades = [trade("2025-01-06", "AAA", "BUY", 10, 100)]
    a = portfolio_answer(desk(trades, YEARS).view("USD", "average"))
    for row in a["periods"]:
        for method, said in row["finding"].items():
            assert [part["figure"] for part in said if "figure" in part] == [row["returns"][method], row["index"]["SPY"]["returns"][method]]


def test_a_portfolio_is_called_by_its_name():
    placed = {"AAA": "Growth"}
    assert told(said_of([trade("2025-01-06", "AAA", "BUY", 10, 100)], YEARS, "1Y", portfolio="Growth", placed=placed, order=["Growth"])).startswith("Over the last year: Growth {you}, ")


def test_a_period_without_a_return_or_an_index_says_what_is_lacking():
    late = [trade("2026-01-05", "AAA", "BUY", 10, 150)]
    assert told(said_of(late, YEARS, "1Y")) == "Not enough history for the last year."
    assert told(said_of(late, {"AAA": YEARS["AAA"]}, "1W")) == "Over the last week: you {you}. The S&P 500 beside it is not available."
    sold = [*late, trade("2026-01-06", "AAA", "SELL", 10, 150)]
    assert told(said_of(sold, YEARS, "1W", "time")).startswith("Over the last week there is no return to show. No percentage: nothing was at work in this period")


def test_prices_are_counted_as_current_old_or_absent():
    trades = [trade("2026-01-05", t, "BUY", 1, 10) for t in ("AAA", "BBB", "CCC")] + [trade("2026-01-05", "DDD", "BUY", 1, 10), trade("2026-01-06", "DDD", "SELL", 1, 10)]
    hist = {"AAA": prices({"2026-01-05": 10, "2026-02-02": 10}), "BBB": prices({"2026-01-05": 10, "2026-01-28": 10}), "DDD": prices({"2026-01-05": 10})}
    assert portfolio_answer(view(trades, hist, today="2026-02-02"))["prices"] == {"current": 1, "old": 1, "none": 1}      # what was sold needs no price


def test_with_nothing_but_cash_there_are_no_prices_to_count():
    a = portfolio_answer(view([cash_row("2026-01-05", "DEPOSIT", 100)], {"SPY": prices({"2026-01-05": 500})}))
    assert a["prices"] == {"current": 0, "old": 0, "none": 0}
