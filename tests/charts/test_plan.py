"""The two calculators of the Plan page, against cases worked out by hand (docs/vaultchart/spec.md, 8.5)."""
import pytest

from scripts.charts import plan
from .test_portfolio import cash_row, prices, row, trade, value, view

FLAT = {"AAA": prices({"2026-01-01": 60}), "BBB": prices({"2026-01-01": 50})}
START = [cash_row("2026-01-01", "DEPOSIT", 1000), trade("2026-01-01", "AAA", "BUY", 10, 60), trade("2026-01-01", "BBB", "BUY", 4, 50)]


def thousand():
    """600 in AAA (10 shares at 60), 200 in BBB (4 at 50) and 200 in cash."""
    return view(START, FLAT)


def said(answer, name="trade"):
    return {r["id"]: value(r[name]) for r in answer["rows"]}


def shares(answer):
    return {one["ticker"]: value(one["shares"]) for r in answer["rows"] for one in r["listings"]}


def near(want):
    return pytest.approx(want, abs=1e-9)


def test_an_unchanged_plan_shows_no_trades():
    a = plan.rebalance(thousand(), {})
    assert said(a) == near({"AAA": 0, "BBB": 0}) and shares(a) == near({"AAA": 0, "BBB": 0})
    assert said(a, "now") == said(a, "target") == near({"AAA": 0.6, "BBB": 0.2}) and said(a, "gap") == near({"AAA": 0, "BBB": 0})
    assert [value(a["cash"][k]) for k in ("value", "now", "target", "after")] == near([200, 0.2, 0.2, 200])
    assert [value(a[k]) for k in ("whole", "targets", "buy", "sell", "net")] == near([1000, 1, 0, 0, 0]) and a["complete"]


def test_cash_is_no_row_and_what_is_not_kept_is_spent():
    """10% of 1,000 stays: 900 is left for AAA and BBB, three to one."""
    a = plan.rebalance(thousand(), {"Cash": 10})
    assert [r["id"] for r in a["rows"]] == ["AAA", "BBB"] and said(a, "target") == near({"AAA": 0.675, "BBB": 0.225})
    assert said(a) == near({"AAA": 75, "BBB": 25}) and shares(a) == near({"AAA": 1.25, "BBB": 0.5})
    assert a["cash"]["typed"] and [value(x) for x in (a["cash"]["after"], a["buy"], a["sell"], a["net"])] == near([100, 100, 0, 100])


def test_new_money_is_part_of_what_the_shares_are_taken_of():
    """1,000 more makes 2,000. AAA is 30% of that now and is to be 50%; BBB and the cash share the rest as they are, one to one."""
    a = plan.rebalance(thousand(), {"AAA": 50}, 1000)
    assert value(a["whole"]) == 2000 and said(a, "now") == near({"AAA": 0.3, "BBB": 0.1}) and value(a["cash"]["now"]) == near(0.1)
    assert said(a, "gap") == near({"AAA": 0.2, "BBB": 0.15}) and said(a) == near({"AAA": 400, "BBB": 300})
    assert value(a["cash"]["after"]) == near(500) and value(a["net"]) == near(700)


def test_a_sale_pays_for_a_purchase():
    a = plan.rebalance(thousand(), {"AAA": 40, "BBB": 40})
    assert said(a) == near({"AAA": -200, "BBB": 200}) and shares(a) == near({"AAA": -200 / 60, "BBB": 4})
    assert [value(a[k]) for k in ("buy", "sell", "net")] == near([200, -200, 0]) and value(a["cash"]["after"]) == near(200)


def test_only_buying_spends_the_new_money_and_the_cash_that_need_not_be_kept():
    """Of 1,100 a tenth stays in cash, so 200 + 100 - 110 = 190 can go into BBB, which is 350 short. AAA is over its target and is left alone."""
    typed = {"AAA": 40, "BBB": 50, "Cash": 10}
    a = plan.rebalance(thousand(), typed, 100, True)
    assert said(a) == near({"AAA": 0, "BBB": 190}) and value(a["sell"]) == 0 and value(a["cash"]["after"]) == near(110)
    none = plan.rebalance(thousand(), {"AAA": 40, "BBB": 30, "Cash": 30}, 0, True)                     # more cash is wanted than there is
    assert said(none) == {"AAA": 0, "BBB": 0} and value(none["cash"]["after"]) == near(200)


def test_only_buying_goes_no_further_than_the_targets():
    a = plan.rebalance(thousand(), {"Cash": 0}, 0, True)
    assert said(a) == near({"AAA": 150, "BBB": 50}) and value(a["cash"]["after"]) == near(0)


def test_nothing_is_said_about_trades_until_the_targets_add_up():
    a, why = plan.rebalance(thousand(), {"AAA": 90, "BBB": 30}), "The targets add up to 120%, not 100%."
    assert not a["complete"] and value(a["targets"]) == near(1.2)
    held_back = [a["buy"], a["sell"], a["net"], a["cash"]["after"], *(r["trade"] for r in a["rows"]), *(one[k] for r in a["rows"] for one in r["listings"] for k in ("trade", "shares"))]
    assert len(held_back) == 10 and all(f == {"value": None, "withheld": why} for f in held_back)
    assert said(a, "gap") == near({"AAA": 0.3, "BBB": 0.1}) and a["scaled"] == {"AAA": 75, "BBB": 25}
    every = plan.rebalance(thousand(), {"AAA": 50, "BBB": 30, "Cash": 10})                             # all typed, and too little
    assert every["buy"]["withheld"] == "The targets add up to 90%, not 100%." and every["scaled"] == {"AAA": 55.56, "BBB": 33.33, "Cash": 11.11}
    assert plan.rebalance(thousand(), every["scaled"])["complete"]


def test_a_portfolio_holds_no_cash():
    v = view(START, FLAT, placed={"AAA": "One", "BBB": "One"}, order=["One"]).desk.view("USD", "average", "One")
    a = plan.rebalance(v, {"AAA": 50, "Cash": 40}, 200)                                                 # a share typed for the Total's cash does not count here
    assert a["cash"] is None and value(a["whole"]) == 1000 and said(a, "now") == near({"AAA": 0.6, "BBB": 0.2}) and said(a, "target") == near({"AAA": 0.5, "BBB": 0.5})
    assert said(a) == near({"AAA": -100, "BBB": 300}) and value(a["net"]) == near(200) and a["equal"] == {"AAA": 50, "BBB": 50}


def test_a_company_held_in_two_ways_is_one_row_and_the_trade_is_split_between_them():
    """300 in the US share and 100 in the receipt: three quarters and a quarter of every trade, so that no more is sold than there is."""
    trades = [trade("2026-01-01", "AAPL", "BUY", 3, 100), trade("2026-01-01", "AAPL80.BK", "BUY", 100, 30, currency="THB"), trade("2026-01-01", "BBB", "BUY", 8, 50)]
    v = view(trades, {"AAPL": prices({"2026-01-01": 100}), "AAPL80.BK": prices({"2026-01-01": 30}, "THB"), "BBB": prices({"2026-01-01": 50})})
    a = plan.rebalance(v, {"AAPL": 25})
    assert said(a) == near({"AAPL": -200, "BBB": 200})
    both = row(a["rows"], "AAPL")["listings"]
    assert [(one["ticker"], value(one["trade"]), value(one["shares"])) for one in both] == [("AAPL", near(-150), near(-1.5)), ("AAPL80.BK", near(-50), near(-50))]
    out = plan.rebalance(v, {"AAPL": 0})
    assert shares(out) == near({"AAPL": -3, "AAPL80.BK": -100, "BBB": 8})                               # everything there is, and no more


@pytest.mark.parametrize("n", [3, 7, 30, 32, 41])
def test_shares_that_are_filled_in_add_up_to_exactly_a_hundred(n):
    equal = plan.parts_of({f"T{i}": 1.0 for i in range(n)}, 100.0)
    assert round(sum(equal.values()), 9) == 100 and max(equal.values()) - min(equal.values()) < 0.0101


def test_equal_weights_leave_the_cash_as_it_is():
    a = plan.rebalance(thousand(), {})
    assert a["equal"] == {"AAA": 40, "BBB": 40}
    after = plan.rebalance(thousand(), a["equal"])
    assert after["complete"] and value(after["cash"]["target"]) == near(0.2) and said(after) == near({"AAA": -200, "BBB": 200})
    assert plan.rebalance(thousand(), {"Cash": 5})["equal"] == {"AAA": 47.5, "BBB": 47.5}


def test_a_month_of_the_past_is_set_against_the_month_before_it():
    """12% a year is 0.9489% a month. January is to bring 100 from nothing. February starts from the 110 there really was:
    110 x 1.009489 + 100 = 211.04, and was 215. March is not over."""
    trades = [trade("2026-01-10", "AAA", "BUY", 1, 100), trade("2026-02-10", "AAA", "BUY", 1, 90)]
    v = view(trades, {"AAA": prices({"2026-01-10": 100, "2026-01-31": 110, "2026-02-10": 90, "2026-02-28": 107.5, "2026-03-05": 100})})
    january, february, march = plan.goal(v, 100, 12, 1)["past"]
    planned = lambda month: [value(month["plan"][k]) for k in ("value", "paid", "growth")]
    assert planned(january) == near([100, 100, 0]) and january["met"] == {"value": True, "paid": True, "growth": True}
    assert planned(february) == pytest.approx([110 * 1.12 ** (1 / 12) + 100, 200, 110 * 1.12 ** (1 / 12) - 100]) and value(february["value"]) == 215
    assert february["met"] == {"value": True, "paid": False, "growth": True}                            # 190 was paid in, and 200 planned
    assert march["met"] is None and value(march["value"]) == 200


def test_a_month_that_brought_exactly_the_plan_has_met_it():
    v = view([trade("2026-01-10", "AAA", "BUY", 1, 100)], {"AAA": prices({"2026-01-10": 100, "2026-02-05": 100})})
    assert plan.goal(v, 100, 0, 1)["past"][0]["met"] == {"value": True, "paid": True, "growth": True}
