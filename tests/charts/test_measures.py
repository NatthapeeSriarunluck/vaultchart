"""Periods, returns, falls and risk against cases worked out by hand from docs/vaultchart/spec.md 9.1.

The ids P1 to P21 are the faults of the old app (docs/vaultchart/research/current-app.md) that must stay fixed."""
from datetime import date, timedelta

import pytest

from scripts.charts import measures
from scripts.charts.answers import FEW_DAYS, LONG_HISTORY, NO_FALL, NO_RATE, NOTHING_HELD, SIX_MONTHS, grid_answer, lots_answer, portfolio_answer, series_answer
from scripts.charts.measures import Falls, Span, money_rate, spread, start_date

from .test_portfolio import answer, cash_row, desk, holding, prices, row, trade, value, view


def period(a, id):
    return row(a["periods"], id)


def returns(a, id="1M"):
    got = period(a, id)["returns"]
    return value(got["simple"]), value(got["money"]), value(got["time"])


def day(start, n):
    return (date.fromisoformat(start) + timedelta(days=n)).isoformat()


# The month used below runs from the close of 1 April to 1 May: 30 days, so 16 April has half of it still to come.
# The share goes 100 -> 110 (16 April) -> 121. A first purchase in March means the month does not start from nothing.
MONTH = {"2026-03-01": 100, "2026-04-16": 110, "2026-05-01": 121}
FIRST = trade("2026-03-01", "AAA", "BUY", 10, 100)


def month(*more, closes=MONTH, **kw):
    return answer([FIRST, *more], {"AAA": prices(closes)}, today="2026-05-01", **kw)


# ---------- the worked example of 9.1 ----------
def test_the_worked_example_of_the_spec():
    # Day 0: 1,000 in, 10 at 100. Day 11: 1,100 in, 10 at 110. Day 365: price 121.
    trades = [cash_row("2025-01-01", "DEPOSIT", 1000.0), trade("2025-01-01", "AAA", "BUY", 10, 100),
              cash_row("2025-01-12", "DEPOSIT", 1100.0), trade("2025-01-12", "AAA", "BUY", 10, 110)]
    a = answer(trades, {"AAA": prices({"2025-01-01": 100, "2025-01-12": 110, "2026-01-01": 121})})
    s = a["summary"]
    assert (value(s["value"]), value(s["net_invested"]), value(s["total"]["amount"])) == pytest.approx((2420, 2100, 320))
    simple, money, time = returns(a, "ALL")
    assert simple == pytest.approx(320 / 2100)                                        # 15.24%
    assert time == pytest.approx(2200 / (1000 + 1100) * 121 / 110 - 1)                # 15.24%: with cash, a deposit counts from the start of its day
    assert value(a["methods"]["time_holdings"]) == pytest.approx(110 / 100 * 121 / 110 - 1)       # 21.00%, the holdings alone
    assert money == pytest.approx(0.1550, abs=5e-5)                                   # 15.50%
    assert 1000 * (1 + money) + 1100 * (1 + money) ** (354 / 365) == pytest.approx(2420)


# ---------- returns over a period ----------
def test_returns_with_a_deposit_in_the_middle_of_the_period():
    # P3: V0 1,000, 1,100 in at half time, V1 2,420. 1,000 x 1.21 + 1,100 x 1.1 = 2,420, so money-weighted is 21%.
    # The old approximation (modified Dietz) gave 320 / (1,000 + 550) = 20.65%.
    a = month(cash_row("2026-04-16", "DEPOSIT", 1100.0), trade("2026-04-16", "AAA", "BUY", 10, 110), cash_row("2026-03-01", "DEPOSIT", 1000.0))
    assert returns(a) == pytest.approx((320 / 2100, 0.21, 320 / 2100))            # time-weighted with cash: the deposit counts from the start of its day


def test_returns_with_a_withdrawal_in_the_period():
    # 5 sold at 110 and the 550 taken out. 1,000 x 1.21 - 550 x 1.1 = 605 = 5 shares at 121.
    a = month(cash_row("2026-03-01", "DEPOSIT", 1000.0), trade("2026-04-16", "AAA", "SELL", 5, 110), cash_row("2026-04-16", "WITHDRAW", 550.0))
    assert returns(a) == pytest.approx(((605 - 1000 + 550) / (1000 - 550), 0.21, 0.21))


def test_returns_when_everything_is_sold_in_the_period():
    # All 10 sold at 110: V1 is 0. 1,000 + F = -100, so there is no simple return.
    # Money-weighted: 1,000 x (1+r) = 1,100 x (1+r)^(1/2), so r = 21% for the month. Time-weighted stops at the sale: 10%.
    a = month(trade("2026-04-16", "AAA", "SELL", 10, 110))
    simple, money, time = returns(a)
    assert simple is None and period(a, "1M")["returns"]["simple"]["withheld"]
    assert (money, time) == pytest.approx((0.21, 0.10))
    assert value(period(a, "1M")["gain"]) == pytest.approx(100)


def test_returns_across_a_split():
    # 5 bought at 200 before a 2 for 1 split are 10 at 100. The month: 1,000 -> 1,210, no money moved.
    trades = [trade("2026-03-01", "AAA", "BUY", 5, 200)]
    hist = {"AAA": prices({"2026-03-01": 100, "2026-05-01": 121}, splits=[("2026-04-16", 2.0)])}
    assert returns(answer(trades, hist)) == pytest.approx((0.21, 0.21, 0.21))


def test_returns_with_a_dividend_in_the_period():
    # No cash ledger, so the 50 paid on 16 April is money out. 1,000 x 1.21 - 50 x 1.1 = 1,155: price 115.50.
    # Time-weighted: (1,050 + 50) / 1,000 = 1.1, then 1,155 / 1,050 = 1.1.
    a = month(cash_row("2026-04-16", "DIVIDEND", 50.0, "AAA"), closes={"2026-03-01": 100, "2026-04-16": 105, "2026-05-01": 115.5})
    assert returns(a) == pytest.approx(((1155 - 1000 + 50) / 950, 0.21, 0.21))


def test_returns_in_baht_include_the_currency_move():
    # A flat $100 share while the dollar goes from 30 to 36.30 baht: 21% in baht, nothing in dollars.
    d = desk([FIRST], {"AAA": prices({"2026-03-01": 100})}, fx={"2026-01-01": 30.0, "2026-05-01": 36.3}, today="2026-05-01")
    assert returns(portfolio_answer(d.view("THB", "average"))) == pytest.approx((0.21, 0.21, 0.21))
    assert returns(portfolio_answer(d.view("USD", "average"))) == pytest.approx((0, 0, 0))


def test_returns_with_a_holding_bought_and_sold_inside_the_period():
    # AAA is flat at 1,000. BBB: 10 bought at 50 on 11 April, sold at 60 on 21 April. F = 500 - 600 = -100.
    trades = [FIRST, trade("2026-04-11", "BBB", "BUY", 10, 50), trade("2026-04-21", "BBB", "SELL", 10, 60)]
    hist = {"AAA": prices({"2026-03-01": 100}), "BBB": prices({"2026-04-11": 50, "2026-04-21": 60})}
    a = answer(trades, hist, today="2026-05-01")
    simple, money, time = returns(a)
    assert simple == pytest.approx(100 / 900)
    assert time == pytest.approx(100 / 1500)                                          # 100 made on the 1,500 held that day
    x = 1 + money                                                                     # 20 and 10 of the 30 days still to come
    assert 1000 * x + 500 * x ** (2 / 3) - 600 * x ** (1 / 3) == pytest.approx(1000)
    assert money == pytest.approx(0.088, abs=1e-3)


def test_each_period_starts_from_the_close_on_its_start_date():
    # One share, last day 31 March 2026. With no money moving, all three methods are last price / start price - 1.
    closes = {"2025-01-01": 100, "2025-03-31": 110, "2025-09-30": 120, "2025-12-31": 130, "2026-02-28": 150, "2026-03-24": 160, "2026-03-31": 180}
    a = answer([trade("2025-01-01", "AAA", "BUY", 1, 100)], {"AAA": prices(closes)})
    before = {"1W": 160, "1M": 150, "3M": 130, "6M": 120, "YTD": 130, "1Y": 110}
    for id, price in before.items():
        assert returns(a, id) == pytest.approx((180 / price - 1,) * 3), id
    # Since the first trade: 454 days, so money-weighted is the yearly rate and the other two are for the whole stretch.
    assert returns(a, "ALL") == pytest.approx((0.8, 1.8 ** (365 / 454) - 1, 0.8))


def test_a_period_that_starts_before_the_first_trade_is_withheld_with_a_reason():
    a = answer([trade("2026-04-20", "AAA", "BUY", 1, 100)], {"AAA": prices({"2026-04-20": 100, "2026-05-01": 110})})
    month_row = period(a, "1M")
    for figure in (month_row["gain"], *month_row["returns"].values()):
        assert figure["value"] is None and "20 Apr 2026" in figure["withheld"]
    assert returns(a, "1W") == pytest.approx((0.1, 0.1, 0.1))      # money-weighted too: as a yearly rate it would be in the thousands of percent


# ---------- where each period starts ----------
@pytest.mark.parametrize("id, last, start", [
    ("1D", "2026-03-01", "2026-02-28"),
    ("1W", "2026-01-03", "2025-12-27"),
    ("1M", "2026-12-22", "2026-11-22"),
    ("1M", "2026-03-31", "2026-02-28"),      # no 31 February: the month's last day
    ("1M", "2024-03-31", "2024-02-29"),      # leap year
    ("1M", "2026-01-15", "2025-12-15"),
    ("3M", "2026-05-31", "2026-02-28"),
    ("6M", "2024-08-31", "2024-02-29"),
    ("1Y", "2024-02-29", "2023-02-28"),
    ("YTD", "2026-01-01", "2025-12-31"),
    ("YTD", "2026-12-31", "2025-12-31"),
])
def test_where_a_period_starts(id, last, start):
    assert start_date(id, last) == start


def test_year_to_date_on_1_january_is_one_day():
    s = measures.span("YTD", ["2025-12-30", "2025-12-31", "2026-01-01"])
    assert (s.start, s.end, s.days) == (1, 2, 1)
    assert measures.span("YTD", ["2026-01-01"]) is None                               # nothing held on 31 December


# ---------- money-weighted ----------
def test_money_weighted_doubling_in_a_year():
    assert money_rate(100, 200, []) == pytest.approx(1.0)
    assert money_rate(0, 0, []) is None
    assert money_rate(100, 0, []) == money_rate(0, 0, [(1.0, 100)]) == -1             # money in, nothing back: all of it was lost


def test_money_weighted_with_two_solutions_takes_the_one_nearest_zero():
    # y = (1+r)^(1/2): 100y^2 - 260y + 165 = 0 has y = 1.1 and y = 1.5, so r = 21% or 125%.
    flows = [(0.5, -260.0), (0.0, 165.0)]
    assert money_rate(100, 0, flows) == pytest.approx(0.21)
    assert money_rate(100, 0, flows, guess=1.25) == pytest.approx(0.21)               # even when started beside the other


def test_money_weighted_with_no_solution_is_withheld():
    # 100y^2 - 150y + 100 = 0 has no root: 150^2 < 4 x 100 x 100.
    assert money_rate(100, 0, [(0.5, -150.0), (0.0, 100.0)]) is None


def test_money_weighted_is_the_rate_that_solves_money_taken_out_and_put_back():
    # A week from 1 April, V0 1,000. 1,500 out with 1/7 of the week to come, 1,000 back in on the last day, V1 1,000.
    # 1,000x - 1,500x^(1/7) + 1,000 = 1,000, so x^(6/7) = 1.5 and r = 1.5^(7/6) - 1.
    trades = [trade("2026-03-01", "AAA", "BUY", 10, 100), trade("2026-04-07", "AAA", "SELL", 10, 150), trade("2026-04-08", "AAA", "BUY", 10, 100)]
    a = answer(trades, {"AAA": prices({"2026-03-01": 100, "2026-04-07": 150, "2026-04-08": 100})})
    assert value(period(a, "1W")["returns"]["money"]) == pytest.approx(1.5 ** (7 / 6) - 1)


def test_a_money_weighted_return_with_no_solution_says_why():
    # V0 1,000, 1,500 out half way, 2,000 in on the last day for shares that close at 1,000.
    # y = x^(1/2): 1,000y^2 - 1,500y + 2,000 = 1,000 has no root: 1,500^2 < 4 x 1,000 x 1,000.
    a = month(trade("2026-04-16", "AAA", "SELL", 10, 150), trade("2026-05-01", "AAA", "BUY", 10, 200),
              closes={"2026-03-01": 100, "2026-04-16": 150, "2026-04-17": 100})
    got = period(a, "1M")["returns"]["money"]
    assert got["value"] is None and got["withheld"] == NO_RATE


def test_money_weighted_after_everything_was_sold_is_the_real_rate_and_not_minus_100():
    """Losing everything "solves" every stretch that ends with nothing held: 1,000 x 0 = 1,050 x 0. The rate that counts is
    1,000x = 1,050x^(27/28), so x = 1.05^28."""
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-02-02", "AAA", "SELL", 10, 105)]
    v = view(trades, {"AAA": prices({"2026-01-01": 100, "2026-02-02": 105})}, today="2026-03-01")
    in_table = value(period(portfolio_answer(v), "1M")["returns"]["money"])
    assert in_table == pytest.approx(1.05 ** 28 - 1) == pytest.approx(series_answer(v, "return", "1M", "money")["lines"][0]["values"][-1])


def test_a_gain_with_nothing_held_before_or_after_has_no_money_weighted_rate():
    # a dividend after the sale is all that February has; and a day trade between two empty stretches
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-20", "AAA", "SELL", 10, 110), cash_row("2026-02-10", "DIVIDEND", 12.0, "AAA")]
    february = row(grid_answer(view(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-20": 110})}, today="2026-02-28"))["months"], "2026-02")
    assert {m: value(february["returns"][m]) for m in ("simple", "money", "time")} == {"simple": None, "money": None, "time": None}
    assert money_rate(0, 0, [(0.5, 1000.0), (0.5, -1100.0)]) is None


@pytest.mark.parametrize("today", ["2026-05-01", "2035-01-01"])
def test_everything_lost_is_minus_100_in_a_year_too(today):
    trades = [trade("2025-01-01", "AAA", "BUY", 10, 100), trade("2025-06-01", "AAA", "SELL", 10, 0)]
    a = answer(trades, {"AAA": prices({"2025-01-01": 100})}, today=today)
    assert returns(a, "ALL") == (-1, -1, -1)
    assert [value(a["yearly"]["me"][m]) for m in ("simple", "money", "time")] == [-1, -1, -1]
    assert value(period(a, "ALL")["risk"]["calmar"]) == measures.calmar(-1.0, 485, -1.0) == -1        # -100% a year over a fall of 100%


def test_a_loss_of_nearly_everything_has_a_money_weighted_return():
    # Bought and sold at a loss within two days: at that rate for the whole year next to nothing is left, but the rate is there.
    trades = [trade("2024-12-01", "OLD", "BUY", 1, 100), trade("2024-12-02", "OLD", "SELL", 1, 100),
              trade("2025-01-20", "AAA", "BUY", 10, 100), trade("2025-01-22", "AAA", "SELL", 10, 84)]
    a = answer(trades, {"OLD": prices({"2024-12-01": 100}), "AAA": prices({"2025-01-20": 100})}, today="2025-12-31")
    assert returns(a, "1Y") == pytest.approx((-1, 0.84 ** 182.5 - 1, -0.16))           # 160 net put in, and lost
    # Money only ever went in, and all that is left of it is what rounding left.
    assert money_rate(0.0, 2.3e-13, [(1.0, 475.63), (26 / 30, 669.71)]) == -1
    # What rounding leaves does not make up a rate where there is none, or hide the one there is.
    assert money_rate(0.0, 0.0, [(0.5, 1000.0), (0.5, -1100.0)]) is None and money_rate(500.0, 2e-13, [(0.9, -840.0), (0.5, 1000.0)]) is None
    assert money_rate(100.0, 0.0, [(0.5, -300.0), (0.0, 1000.1), (0.0, -1000.1 + 1e-13)]) == pytest.approx(8)


def test_a_loss_of_nearly_everything_is_found_when_another_rate_is_close_to_it():
    sold_early = [(1.0, 1000.0), (171 / 181, -990.0), (161 / 181, 200.0)]                       # then worthless: 1000x - 990x^(171/181) + 200x^(161/181) = 0
    assert money_rate(0.0, 0.0, sold_early) == pytest.approx(-0.9981093, abs=1e-6)
    assert money_rate(643.2, 547.0149092708772, [(145 / 181, 606.11), (66 / 181, -2066.29), (2 / 181, 667.99)]) == pytest.approx(-0.99996, abs=1e-5)       # not +1.319


def test_rounding_does_not_decide_whether_there_is_a_money_weighted_return():
    assert money_rate(1.8e-15, 1.98e-15, []) is None                                  # an account emptied to the cent, and its rounding
    assert money_rate(0.0, 1000.0000000000001, [(0.0, 1000.0)]) == pytest.approx(0)   # put in on the last day: nothing made or lost yet


# ---------- falls ----------
# 10 bought at 100 on 1 March, worth 90 from 1 April on: a fall of 10%, whatever is taken out or put in after it.
FELL = {"2026-03-01": 100, "2026-04-01": 90}


@pytest.mark.parametrize("more", [[], [trade("2026-04-10", "AAA", "SELL", 8, 90)], [trade("2026-04-10", "AAA", "SELL", 10, 90)], [trade("2026-04-10", "AAA", "BUY", 90, 90)]],
                         ids=["nothing", "most of it sold", "all of it sold", "nine times as much put in"])
def test_money_in_or_out_is_no_part_of_a_fall(more):
    a = month(*more, closes=FELL)
    assert (value(a["falls"]["investments"]), value(a["falls"]["investments_now"])) == pytest.approx((-0.1, -0.1))
    assert (a["falls"]["investments_from"], a["falls"]["investments_to"], value(a["falls"]["investments_days"])) == ("2026-03-01", "2026-04-01", 31)
    risk = period(a, "ALL")["risk"]
    assert (value(risk["fall"]), value(risk["fall_now"]), risk["fall_day"], value(risk["longest_fall"])) == (pytest.approx(-0.1), pytest.approx(-0.1), "2026-04-01", 31)


def test_a_fall_is_over_on_the_first_day_back_at_the_high():
    """From 100 on 1 March to 90 on 1 April; back at 100 on 20 April, above it on the 25th, and a smaller fall after that."""
    risk = period(month(closes={**FELL, "2026-04-20": 100, "2026-04-25": 110, "2026-04-28": 105}), "ALL")["risk"]
    assert (risk["fall_from"], risk["fall_day"], value(risk["fall_days"]), value(risk["recovery"])) == ("2026-03-01", "2026-04-01", 31, 19)
    still = period(month(closes={**FELL, "2026-04-20": 99.99}), "ALL")["risk"]
    assert (still["recovery"]["value"], still["recovery"]["withheld"]) == (None, "Not yet back at the high it fell from.")
    deeper = period(month(closes={**FELL, "2026-04-20": 101, "2026-04-25": 80}), "ALL")["risk"]                     # the first one was over, the deepest is not
    assert (deeper["fall_from"], deeper["fall_day"], value(deeper["fall_days"]), value(deeper["recovery"])) == ("2026-04-20", "2026-04-25", 5, None)
    never = period(month(closes={"2026-03-01": 100}), "ALL")["risk"]
    assert (never["fall_from"], never["fall_day"], value(never["fall_days"]), never["recovery"]["withheld"]) == ("", "", 0, NO_FALL)


def test_the_index_has_its_own_fall_and_its_own_days():
    a = answer([FIRST], {"AAA": prices(FELL), "SPY": prices({"2026-03-01": 500, "2026-04-10": 400, "2026-04-12": 500})}, today="2026-05-01")
    risk = period(a, "ALL")["risk"]
    theirs = risk["index"]
    assert (value(theirs["fall"]), theirs["fall_from"], theirs["fall_day"], value(theirs["recovery"])) == (pytest.approx(-0.2), "2026-03-01", "2026-04-10", 2)
    assert (theirs["days"]["best"]["day"], value(theirs["days"]["best"]["pct"]), theirs["days"]["worst"]["day"], value(theirs["days"]["up"])) == ("2026-04-12", pytest.approx(0.25), "2026-04-10", 0.5)
    assert (risk["days"]["worst"]["day"], value(risk["days"]["worst"]["pct"]), value(risk["days"]["up"])) == ("2026-04-01", pytest.approx(-0.1), 0)


def test_a_purchase_after_a_fall_does_not_soften_it():
    # P1: 10 at 100 fall to 80. 100 more at 80, then 72: the value goes 8,800 -> 7,920, the price is 28% under 100.
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-03", "AAA", "BUY", 100, 80)]
    a = answer(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 80, "2026-01-04": 72})})
    assert value(a["falls"]["investments"]) == pytest.approx(-0.28) == pytest.approx(value(period(a, "ALL")["risk"]["fall"]))


def test_a_loss_on_the_first_day_of_a_period_is_a_fall():
    risk = period(month(closes={"2026-03-01": 100, "2026-04-25": 95}), "1W")["risk"]                # the week starts from the close of 24 April
    assert (value(risk["fall"]), value(risk["fall_now"]), risk["fall_day"], value(risk["longest_fall"])) == (pytest.approx(-0.05), pytest.approx(-0.05), "2026-04-25", 7)
    a = month(closes={"2026-03-01": 90})                                                             # bought at 100 on a day that closed at 90
    assert (value(a["falls"]["investments"]), a["falls"]["investments_from"], a["falls"]["investments_to"]) == (pytest.approx(-0.1), "2026-03-01", "2026-03-01")


def test_a_period_after_everything_was_lost_starts_afresh():
    trades = [trade("2025-01-01", "AAA", "BUY", 10, 100), trade("2026-01-10", "AAA", "SELL", 10, 0), trade("2026-03-20", "BBB", "BUY", 10, 100)]
    a = answer(trades, {"AAA": prices({"2025-01-01": 100}), "BBB": prices({"2026-03-20": 100, "2026-04-10": 90, "2026-04-30": 120})}, today="2026-05-01")
    assert (value(period(a, "1M")["risk"]["fall"]), value(period(a, "1M")["risk"]["fall_now"])) == (pytest.approx(-0.1), 0)
    assert (value(period(a, "6M")["risk"]["fall"]), value(period(a, "6M")["risk"]["fall_now"])) == (-1, -1)


def test_nothing_held_has_no_fall_rather_than_a_fall_of_zero():
    a = month(trade("2026-03-20", "AAA", "SELL", 10, 90))                                            # sold before the month began
    risk = period(a, "1M")["risk"]
    assert {risk[k]["withheld"] for k in ("fall", "fall_now", "longest_fall")} == {NOTHING_HELD} and risk["fall_day"] == ""
    assert value(period(a, "1M")["returns"]["time"]) is None and value(period(a, "ALL")["risk"]["fall"]) == pytest.approx(-0.1)
    v = desk([cash_row("2026-03-01", "DEPOSIT", 100.0)], {}, today="2026-05-01").view("USD", "average")
    assert portfolio_answer(v)["falls"]["investments"]["withheld"] == series_answer(v, "investments_fall", "ALL", "simple")["withheld"] == NOTHING_HELD


def test_the_chart_of_a_period_draws_the_fall_its_figures_give():
    # The month starts from the close of 1 April, 84: down to 63 is 25%, and 77 is 8.33% under it. From the 100 of March it would be 37% and 23%.
    closes = {"2026-03-01": 100, "2026-03-10": 70, "2026-04-01": 84, "2026-04-16": 63, "2026-05-01": 77}
    v = desk([FIRST], {"AAA": prices(closes)}, today="2026-05-01").view("USD", "average")
    chart, risk = series_answer(v, "investments_fall", "1M", "simple"), period(portfolio_answer(v), "1M")["risk"]
    line = chart["lines"][0]["values"]
    assert (min(line), line[-1]) == pytest.approx((-0.25, 77 / 84 - 1))
    assert (min(line), line[-1]) == (value(risk["fall"]), value(risk["fall_now"]))
    assert (chart["dates"][0], line[0], len(line)) == ("2026-04-01", 0, len(chart["dates"]))
    sold = desk([FIRST, trade("2026-03-20", "AAA", "SELL", 10, 70)], {"AAA": prices(closes)}, today="2026-05-01").view("USD", "average")
    assert series_answer(sold, "investments_fall", "1M", "simple")["withheld"] == NOTHING_HELD


def test_rounding_is_no_fall_and_no_new_high():
    hair = 1 + 2.3e-16
    fell = Falls([100.0, 100.0 / hair / hair, 100.0 * hair, 80.0], Span("ALL", -1, 3, 3), 100.0)
    assert fell.each[1] == 0 and (fell.low_at, fell.from_at) == (3, 0)
    assert Falls([100.0, 100.0 * (1 - 2.3e-16)], Span("ALL", -1, 1, 1), 100.0).deepest == 0


@pytest.mark.parametrize("left, sold, again", [(0.01, 24103.3635, 42208.3456), (0.001, 6147.5399, 44344.957), (0.0001, 31250.6947, 45693.3549)])
def test_a_large_purchase_beside_a_crumb_is_no_fall_and_gives_no_calmar(left, sold, again):
    # A fund that never falls. All but a crumb of it is sold, then far more is bought at the day's price: what rounding leaves of the purchase is no loss on the crumb.
    nav = {day("2025-01-01", n): 13.1249 + 0.0005 * (n - (n >= 90)) for n in range(300)}
    trades = [trade("2025-01-01", "AAA", "BUY", sold + left, 13.1249), trade("2025-03-02", "AAA", "SELL", sold, nav["2025-03-02"]),
              trade("2025-04-01", "AAA", "BUY", again, nav["2025-04-01"])]
    a = answer(trades, {"AAA": prices(nav)}, today=day("2025-01-01", 299))
    risk = period(a, "ALL")["risk"]
    assert (value(risk["fall"]), risk["fall_day"], a["falls"]["investments_from"], risk["calmar"].get("withheld")) == (0, "", "", NO_FALL)


def test_without_a_fall_there_is_no_date_of_one():
    a = answer([trade("2025-01-01", "AAA", "BUY", 1, 100)], {"AAA": prices({"2025-01-01": 100, "2025-01-06": 110})})
    assert (value(period(a, "ALL")["risk"]["fall"]), period(a, "ALL")["risk"]["fall_day"]) == (0, "")


def test_calmar_sets_the_return_against_the_fall_of_the_same_investments():
    # The six months start from the close of 1 November. Both lose 10% the day after; most of the holding is then sold, which is no fall.
    closes = prices({"2025-03-01": 100, "2025-11-02": 90})
    a = answer([trade("2025-03-01", "AAA", "BUY", 10, 100), trade("2025-12-01", "AAA", "SELL", 9, 90)], {"AAA": closes, "SPY": closes}, today="2026-05-01")
    risk = period(a, "6M")["risk"]
    assert value(risk["calmar"]) == pytest.approx((0.9 ** (365 / 181) - 1) / 0.1) == pytest.approx(value(risk["index"]["calmar"]))


def test_one_day_gives_no_risk_ratio():
    assert spread([-0.05]) == {"volatility": None, "sharpe": None, "sortino": None}


# ---------- risk ----------
def test_risk_ratios_use_the_sample_variance():
    # P2: returns -1% and +3%: mean 1%, variance (0.02^2 + 0.02^2) / (2 - 1) = 0.0008. Downside: (0.01^2 + 0) / 2.
    got = spread([-0.01, 0.03])
    assert got["volatility"] == pytest.approx((0.0008 * 365) ** 0.5)
    assert got["sharpe"] == pytest.approx(0.01 * 365 / (0.0008 * 365) ** 0.5)
    assert got["sortino"] == pytest.approx(0.01 * 365 / (0.00005 * 365) ** 0.5)


def away_and_back(today):
    """Held 1 to 3 January, then nothing until a day in the summer. Returns that began with money: +10%, 0, -10%."""
    again = day(today, -1)
    trades = [trade("2025-01-01", "AAA", "BUY", 1, 100), trade("2025-01-03", "AAA", "SELL", 1, 110),
              trade(again, "AAA", "BUY", 1, 110), trade(today, "AAA", "SELL", 1, 99)]
    hist = {"AAA": prices({"2025-01-01": 100, "2025-01-02": 110, again: 110, today: 99})}
    return period(answer(trades, hist), "ALL")["risk"]


def test_only_days_that_began_with_money_invested_count_in_risk():
    # P2: three returns, mean 0, variance (0.01 + 0.01) / 2 = 0.01. The empty months are not zeros.
    risk = away_and_back("2025-07-01")                                                # 181 days after 1 January
    assert value(risk["volatility"]) == pytest.approx((0.01 * 365) ** 0.5)
    assert value(risk["sharpe"]) == pytest.approx(0, abs=1e-9)


def test_six_calendar_months_are_always_long_enough_for_the_risk_figures():
    ends = [day("2024-01-01", i) for i in range(4 * 366)]
    assert min((date.fromisoformat(end) - date.fromisoformat(start_date("6M", end))).days for end in ends) == measures.HALF_YEAR


def test_yearly_risk_figures_are_withheld_under_181_days():
    risk = away_and_back("2025-06-30")                                                # 180 days
    for key in ("volatility", "sharpe", "sortino", "calmar", "alpha"):
        assert risk[key]["value"] is None and risk[key]["withheld"] == SIX_MONTHS, key


def test_a_missing_risk_figure_says_why():
    steady = {day("2025-01-01", i): 100 + i for i in range(300)}
    buy = trade("2025-01-01", "AAA", "BUY", 1, 100)
    reason = lambda risk, key: risk[key].get("withheld") or risk[key].get("missing")

    rising = period(answer([buy], {"AAA": prices(steady)}), "ALL")["risk"]
    assert (reason(rising, "sortino"), reason(rising, "calmar")) == (FEW_DAYS, NO_FALL)          # held all along, and never fell
    assert reason(rising, "beta") == reason(rising, "alpha") == reason(rising["index"], "volatility") == "No price for SPY."

    # one night held, then only dollars, which lose 10% in baht in June: the dollars are no investment, but "there was no fall" would be untrue
    one_night = [cash_row("2025-01-01", "DEPOSIT", 1000.0), buy, trade("2025-01-02", "AAA", "SELL", 1, 101)]
    a = answer(one_night, {"AAA": prices(steady)}, fx={"2025-01-01": 30.0, "2025-06-01": 27.0}, base="THB")
    risk = period(a, "6M")["risk"]
    assert reason(risk, "fall") == NOTHING_HELD and {reason(risk, k) for k in ("volatility", "sharpe", "sortino", "calmar")} == {FEW_DAYS}
    assert reason(period(a, "ALL")["risk"], "volatility") == FEW_DAYS

    # prices of the S&P 500 that start late are what its figures lack, whatever is known about the days after
    for late in (10, 297, 299):
        spy = {d: 500 + i % 5 for i, d in enumerate(steady) if i >= late}
        risk = period(answer([buy], {"AAA": prices({d: 100 + i % 9 for i, d in enumerate(steady)}), "SPY": prices(spy)}), "ALL")["risk"]
        theirs = [f for k, f in risk["index"].items() if k not in ("fall_from", "fall_day", "days")]
        lacking = [f for f in (risk["beta"], risk["alpha"], risk["correlation"], *theirs) if f["value"] is None]
        assert risk["index"]["calmar"] in lacking and {f.get("missing") for f in lacking} == {"The prices of SPY start after your first entry."}, late

    today = answer([buy], {"AAA": prices({"2025-01-01": 100})})["periods"][-1]["risk"]["days"]["best"]["pct"]
    assert today["withheld"] == "Needs a day that began with money invested."


def test_beta_is_stated_on_a_short_history():
    # The share moves twice as much as the index every day: beta 2.
    mine, theirs = [100.0], [100.0]
    for r in (0.05, -0.05, 0.05, 0.01):
        theirs.append(theirs[-1] * (1 + r))
        mine.append(mine[-1] * (1 + 2 * r))
    closes = lambda xs: {day("2026-01-01", i): x for i, x in enumerate(xs)}
    a = answer([trade("2026-01-01", "AAA", "BUY", 1, 100)], {"AAA": prices(closes(mine)), "SPY": prices(closes(theirs))})
    risk = period(a, "ALL")["risk"]
    assert value(risk["beta"]) == pytest.approx(2) and risk["volatility"]["value"] is None


def test_the_30_day_chart_has_no_value_for_the_first_30_days():
    closes = {day("2025-01-01", i): 100 + i % 3 for i in range(200)}
    v = view([trade("2025-01-01", "AAA", "BUY", 1, 100)], {"AAA": prices(closes)})
    chart = series_answer(v, "volatility", "ALL", "time")
    assert chart["dates"][0] == "2025-01-31" and len(chart["dates"]) == len(chart["lines"][0]["values"]) == 170
    assert None not in chart["lines"][0]["values"]


def test_the_30_day_chart_needs_a_long_history_and_not_a_long_period():
    chart = lambda days, id: series_answer(view([trade("2025-01-01", "AAA", "BUY", 1, 100)], {"AAA": prices({day("2025-01-01", i): 100 + i % 3 for i in range(days)})}), "volatility", id, "simple")
    assert chart(100, "1M")["withheld"] == chart(100, "ALL")["withheld"] == LONG_HISTORY != SIX_MONTHS
    assert "withheld" not in chart(200, "1M") and len(chart(200, "1M")["dates"]) == 31


# ---------- the old app's faults ----------
def test_the_chart_and_the_table_start_a_period_on_the_same_day():
    # P4: a month to 31 March starts from the close of 28 February, in the table, on the chart and on the holding.
    closes = {"2026-01-01": 100, "2026-02-27": 140, "2026-02-28": 150, "2026-03-31": 180}
    v = view([trade("2026-01-01", "AAA", "BUY", 1, 100)], {"AAA": prices(closes)})
    a = portfolio_answer(v)
    for method in ("simple", "money", "time"):
        chart = series_answer(v, "return", "1M", method)
        line = chart["lines"][0]["values"]
        assert chart["dates"][0] == period(a, "1M")["start"] == "2026-02-28" and line[0] == 0
        assert line[-1] == pytest.approx(value(period(a, "1M")["returns"][method])) == pytest.approx(0.2), method
    assert value(holding(a, "AAA")["periods"]["1M"]["pct"]) == pytest.approx(0.2)


def test_a_dividend_due_in_this_month_next_year_is_in_the_months():
    # P5: paid on 5 December 2026, so due 5 December 2027, outside December 2026 to November 2027.
    hist = {"AAA": prices({"2026-01-01": 100}, divs=[("2026-12-05", 2.0)])}
    income = answer([trade("2026-01-01", "AAA", "BUY", 10, 100)], hist, today="2026-12-22")["income"]
    assert income["months"][0]["name"] == "2026-12" and value(income["months"][0]["value"]) == pytest.approx(20)
    assert value(income["annual"]) == pytest.approx(20)


def test_the_two_yields_are_on_value_and_on_cost():
    # P6: 30 a year on a holding worth 1,000 that cost 800.
    hist = {"AAA": prices({"2026-01-01": 80, "2026-06-01": 100}, divs=[("2026-03-01", 3.0)])}
    a = answer([trade("2026-01-01", "AAA", "BUY", 10, 80)], hist)
    income = a["income"]
    assert value(income["yield_on_value"]) == pytest.approx(0.03) and value(income["yield_on_cost"]) == pytest.approx(0.0375)
    assert value(income["rows"][0]["yield_on_value"]) == pytest.approx(0.03) and value(income["rows"][0]["yield_on_cost"]) == pytest.approx(0.0375)


def test_total_gain_has_the_recorded_dividend_and_never_the_estimate():
    # P7, P8, P10: a flat share, 12 recorded, 15 expected from the public figures.
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), cash_row("2026-02-01", "DIVIDEND", 12.0, "AAA"),
              trade("2026-01-01", "BBB", "BUY", 1, 50), cash_row("2026-02-01", "DIVIDEND", 5.0, "BBB"), trade("2026-02-02", "BBB", "SELL", 1, 50)]
    hist = {"AAA": prices({"2026-01-01": 100, "2026-02-10": 100}, divs=[("2026-02-01", 1.5)]), "BBB": prices({"2026-01-01": 50})}
    a = answer(trades, hist)
    h = holding(a, "AAA")
    assert value(h["total"]["amount"]) == pytest.approx(12) and value(h["total"]["pct"]) == pytest.approx(0.012)
    assert value(h["income"]) == pytest.approx(12) and value(h["dividends"]) == pytest.approx(15) and h["dividends"]["estimate"]
    assert value(h["periods"]["ALL"]["amount"]) == pytest.approx(12)
    assert value(a["closed"][0]["total"]) == pytest.approx(5)
    assert value(a["summary"]["total"]["amount"]) == pytest.approx(12 + 5)


def test_days_held_are_whole_days():
    # P21: bought on the 1st, today the 3rd: two days, whatever the time of day.
    lots = lots_answer(view([trade("2026-01-01", "AAA", "BUY", 1, 100)], {"AAA": prices({"2026-01-01": 100, "2026-01-03": 100})}))["lots"]
    assert value(lots[0]["held"]) == 2 and isinstance(value(lots[0]["held"]), int)
