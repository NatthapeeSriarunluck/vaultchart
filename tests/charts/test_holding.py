"""/api/holding (docs/vaultchart/spec.md 8.3 and 9.1): one holding with its lots, its trades and its two charts, on cases worked out by hand, and beside the
reference script (fixtures/expected.py) on ledgers made up at random. test_answers.py does the same for the main fixture."""
import runpy
from datetime import date

import pytest

from scripts.charts import contract, holding
from scripts.charts.answers import portfolio_answer

from .test_expected import SCRIPT, small
from .test_portfolio import cash_row, desk, prices, row, trade, value, view
from .test_random import PLACED, equal, made_up, the_app

SPY = prices({"2026-01-01": 100, "2026-01-03": 110, "2026-01-04": 125})
CONTEXTS = [(base, basis) for base in ("THB", "USD") for basis in ("average", "fifo")]


def ask(v, ticker="AAA"):
    a = holding.answer(v, ticker)
    assert contract.problems(a, contract.HoldingAnswer) == []
    return a


def lines(chart):
    return {line["id"]: line["values"] for line in chart["lines"]}


def bought_twice_and_sold_in_part(base="USD", basis="average", **more):
    """10 at 100 with a fee of 10, 10 at 120, then 5 sold at 150 with a fee of 5. A dividend of 8 comes on the last day, when a share is worth 160."""
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100, fee=10), trade("2026-01-03", "AAA", "BUY", 10, 120), trade("2026-01-04", "AAA", "SELL", 5, 150, fee=5),
              trade("2026-01-02", "BBB", "BUY", 1, 50, fee=3), cash_row("2026-01-05", "DIVIDEND", 8.0, "AAA")]
    hist = {"AAA": prices({"2026-01-01": 100, "2026-01-02": 90, "2026-01-03": 120, "2026-01-04": 150, "2026-01-05": 160}), "BBB": prices({"2026-01-01": 50}), "SPY": SPY}
    return view(trades, hist, base, basis, **more)


# ---------- the parts ----------
@pytest.mark.parametrize("basis", ["average", "fifo"])
def test_the_lots_run_from_the_oldest_each_with_its_own_price_and_result(basis):
    first, second = ask(bought_twice_and_sold_in_part(basis=basis))["lots"]
    assert [(lot["id"], lot["open"], value(lot["shares"]), value(lot["price"]), value(lot["held"])) for lot in (first, second)] == [("AAA|2026-01-01", "2026-01-01", 5, 100, 4), ("AAA|2026-01-03", "2026-01-03", 10, 120, 2)]
    assert [value(lot["cost"]) for lot in (first, second)] == pytest.approx([101, 120])                 # with its fee; the average of the two would be 110.5
    assert [value(lot["gain"]) for lot in (first, second)] == pytest.approx([160 / 101 - 1, 160 / 120 - 1])
    # The first lot cost 1,010: 10.1 units of SPY at 100. Its sale brought 745, which is 5.96 units at 125; 4.14 are left, worth 517.50.
    # So it made 745 + 5 x 160 - 1,010 = 535 and the index 745 + 517.50 - 1,010 = 252.50. The dividend is no part of a lot.
    assert value(first["index"]["amount"]) == pytest.approx(535 - 252.5) and value(first["index"]["pct"]) == pytest.approx(282.5 / 1010)
    assert value(second["index"]["amount"]) == pytest.approx(400 - (1200 / 110 * 125 - 1200))


def test_two_purchases_on_one_day_are_two_lots():
    v = view([trade("2026-01-01", "AAA", "BUY", 1, 100), trade("2026-01-01", "AAA", "BUY", 2, 101)], {"AAA": prices({"2026-01-01": 100})})
    assert [(lot["id"], value(lot["price"])) for lot in ask(v)["lots"]] == [("AAA|2026-01-01", 100), ("AAA|2026-01-01#2", 101)]


def test_its_trades_are_the_newest_first_with_its_dividends_among_them():
    a = ask(bought_twice_and_sold_in_part())
    assert [(t["date"], t["action"], value(t["amount"])) for t in a["trades"]] == [("2026-01-05", "DIVIDEND", 8), ("2026-01-04", "SELL", 745), ("2026-01-03", "BUY", 1200), ("2026-01-01", "BUY", 1010)]
    assert {t["ticker"] for t in a["trades"]} == {"AAA"}


def test_only_the_trades_that_count_have_a_mark():
    trades = [trade("2026-01-01", "BBB", "BUY", 1, 50), trade("2026-01-02", "AAA", "SELL", 3, 90), trade("2026-01-03", "AAA", "BUY", 1, 100), cash_row("2026-01-04", "DIVIDEND", 2.0, "AAA"),
              trade("2026-01-04", "AAA", "SELL", 4, 110), trade("2026-01-05", "BBB", "BUY", 1, 50)]
    a = ask(view(trades, {"AAA": prices({"2026-01-01": 100}), "BBB": prices({"2026-01-01": 50})}))
    marks = [{"date": "2026-01-03", "action": "BUY"}, {"date": "2026-01-04", "action": "SELL"}]         # of the last sale 1 of the 4 counts; the first sold nothing it had
    assert a["against"]["marks"] == a["price"]["marks"] == marks
    assert [t["date"] for t in a["trades"]] == ["2026-01-04", "2026-01-04", "2026-01-03", "2026-01-02"] and value(a["trades"][-1]["amount"]) is None       # it is listed all the same


def test_fees_are_those_of_its_purchases_and_sales_each_at_the_rate_of_its_day():
    fx = {"2026-01-01": 30.0, "2026-01-04": 40.0}
    assert value(ask(bought_twice_and_sold_in_part())["fees"]) == pytest.approx(15)
    assert value(ask(bought_twice_and_sold_in_part("THB", fx=fx))["fees"]) == pytest.approx(10 * 30 + 5 * 40)
    # Tax taken from a dividend is no fee, and of a sale of twice what is held half the fee counts.
    trades = [trade("2026-01-01", "AAA", "BUY", 1, 100, fee=1), {**cash_row("2026-01-02", "DIVIDEND", 9.0, "AAA"), "fee": 1.0}, trade("2026-01-03", "AAA", "SELL", 2, 100, fee=6)]
    assert value(ask(view(trades, {"AAA": prices({"2026-01-01": 100})}))["fees"]) == pytest.approx(1 + 3)


def test_it_says_what_it_is_and_where_it_is_kept():
    trades = [trade("2026-01-01", "AAA80.BK", "BUY", 1, 100, currency="THB", broker="B"), trade("2026-01-02", "AAA80.BK", "BUY", 1, 100, currency="THB", broker="A")]
    d = desk(trades, {"AAA80.BK": prices({"2026-01-01": 100}, "THB")}, placed={"AAA80.BK": "One"}, order=["One"])
    d.names["AAA80.BK"] = "Invented receipt"
    a = ask(d.view("USD", "average"), "AAA80.BK")
    assert (a["ticker"], a["name"], a["of"], a["currency"], a["kind"], a["brokers"]) == ("AAA80.BK", "Invented receipt", "One", "THB", "Thai DRs on US stocks", ["A", "B"])
    assert (a["portfolio"], a["base"], a["basis"], a["price"]["base"]) == ("Total", "USD", "average", "USD")


# ---------- the two charts ----------
def test_both_charts_have_every_day_since_the_first_purchase():
    v = view([trade("2026-01-01", "BBB", "BUY", 1, 50), trade("2026-01-03", "AAA", "BUY", 1, 120)], {"AAA": prices({"2026-01-01": 100, "2026-01-03": 120, "2026-01-05": 150}), "BBB": prices({"2026-01-01": 50}), "SPY": SPY})
    a = ask(v)
    assert a["against"]["dates"] == a["price"]["dates"] == ["2026-01-03", "2026-01-04", "2026-01-05"]
    assert lines(a["price"]) == {"me": [120, 120, 150]}                       # a day without a price has the one before it
    assert lines(a["against"])["me"] == [0, 0, 30] and lines(a["against"])["SPY"] == pytest.approx([0, 120 * (125 / 110 - 1), 120 * (125 / 110 - 1)])
    assert (a["against"]["kind"], a["price"]["kind"], a["against"]["period"], a["against"]["method"]) == ("holding_gain", "holding_price", "ALL", None)


def test_the_gain_of_each_day_and_that_of_the_same_money_in_the_index():
    got = lines(ask(bought_twice_and_sold_in_part())["against"])
    # 10 shares that cost 1,010; then 20 that cost 2,210; then 15 and 745 taken out; then a dividend of 8 as well.
    assert got["me"] == pytest.approx([1000 - 1010, 900 - 1010, 2400 - 2210, 15 * 150 + 745 - 2210, 15 * 160 + 745 + 8 - 2210])
    units = 10.1 + 1200 / 110                                                 # 745 of it is sold at 125, and 8 as well
    assert got["SPY"] == pytest.approx([0, 0, 10.1 * 10, units * 125 - 2210, units * 125 - 2210])


@pytest.mark.parametrize("base, basis", CONTEXTS)
def test_the_last_day_is_the_total_gain_and_the_gap_is_the_one_of_the_figures(base, basis):
    a = ask(bought_twice_and_sold_in_part(base, basis, fx={"2026-01-01": 30.0, "2026-01-03": 31.0, "2026-01-05": 33.0}))
    last = {id: values[-1] for id, values in lines(a["against"]).items()}
    assert last["me"] == pytest.approx(value(a["now"]["total"]["amount"])) and last["me"] - last["SPY"] == pytest.approx(value(a["now"]["index"]["ahead"]["amount"]))
    assert value(a["now"]["index"]["ahead"]["pct"]) == pytest.approx((last["me"] - last["SPY"]) / {"USD": 2210, "THB": 1010 * 30 + 1200 * 31}[base])


def test_its_rows_are_those_of_the_tables():
    v = bought_twice_and_sold_in_part()
    whole = portfolio_answer(v)
    assert ask(v)["now"] == row(whole["holdings"], "AAA", "ticker") and ask(v)["sold"] is None


# ---------- sold ----------
def test_a_sold_holding_has_no_lots_and_its_gain_stays_while_the_index_moves_on():
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-03", "AAA", "SELL", 10, 44)]
    a = ask(view(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 80, "2026-01-03": 44, "2026-01-05": 500}), "SPY": SPY}))
    assert a["now"] is None and a["lots"] == [] and a["brokers"] == [] and value(a["sold"]["total"]) == -560
    assert a["against"]["dates"][-1] == a["price"]["dates"][-1] == "2026-01-05" and lines(a["price"])["me"][-1] == 500
    # 440 taken out at 110 are 4 of its 10 units. The other 6 go on to 125.
    assert lines(a["against"]) == {"me": [0, -200, -560, -560, -560], "SPY": pytest.approx([0, 0, 100, 440 + 750 - 1000, 440 + 750 - 1000])}
    assert value(a["sold"]["index"]["ahead"]["amount"]) == pytest.approx(-560 - 190)


def test_more_taken_out_than_the_index_was_worth_leaves_nothing_in_it():
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-03", "AAA", "SELL", 10, 150)]
    a = ask(view(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-03": 150, "2026-01-04": 150}), "SPY": SPY}))
    assert lines(a["against"]) == {"me": [0, 0, 500, 500], "SPY": pytest.approx([0, 0, 100, 100])}


def test_bought_sold_and_bought_again_is_one_holding_from_its_first_purchase():
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-02", "AAA", "SELL", 10, 130), trade("2026-01-04", "AAA", "BUY", 5, 120)]
    a = ask(view(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 130, "2026-01-04": 120, "2026-01-05": 126}), "SPY": SPY}))
    assert a["sold"] is None and value(a["now"]["shares"]) == 5 and a["now"]["first"] == a["against"]["dates"][0] == "2026-01-01"
    assert [(lot["open"], value(lot["shares"])) for lot in a["lots"]] == [("2026-01-04", 5)]
    assert lines(a["against"])["me"] == pytest.approx([0, 300, 300, 300, 330]) and [m["action"] for m in a["price"]["marks"]] == ["BUY", "SELL", "BUY"]


# ---------- what is missing ----------
def test_without_a_price_history_there_is_no_price_chart_and_the_gain_uses_the_last_trade():
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-03", "AAA", "BUY", 1, 120)]
    a = ask(view(trades, {"AAA": None, "SPY": SPY}, today="2026-01-04"))
    assert (a["price"]["dates"], a["price"]["lines"], a["price"]["withheld"]) == ([], [], "No price history was found for it.")
    assert "withheld" not in a["against"] and lines(a["against"])["me"][-1] == pytest.approx(11 * 120 - 1120) == value(a["now"]["total"]["amount"])


def test_dividends_that_could_not_be_read_are_not_nothing():
    trades = [trade("2026-01-01", t, "BUY", 10, 100) for t in ("AAA", "BBB", "SOLD")] + [trade("2026-01-02", "SOLD", "SELL", 10, 100)]
    v = view(trades, {"AAA": None, "BBB": prices({"2026-01-01": 100}, divs=[("2026-01-03", 0.5)]), "SOLD": None, "SPY": SPY}, today="2026-01-04")
    lost = {"value": None, "missing": "Its dividends could not be read."}
    assert ask(v)["now"]["dividends"] == ask(v, "SOLD")["sold"]["dividends"] == lost and ask(v, "BBB")["now"]["dividends"] == {"value": 5, "estimate": True}
    assert v.desk.answer("/api/portfolio", v, ("SPY",))["totals"]["dividends"] == {"value": 5, "estimate": True}


@pytest.mark.parametrize("spy", [None, prices({"2026-01-02": 100})], ids=["no prices at all", "none yet on the day it was bought"])
def test_without_prices_of_the_index_its_line_is_left_out(spy):
    trades = [trade("2026-01-01", "AAA", "BUY", 1, 100)]
    a = ask(view(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-03": 130}), **({"SPY": spy} if spy else {})}))
    assert lines(a["against"]) == {"me": [0, 0, 30]} and value(a["now"]["index"]["ahead"]["amount"]) is None and a["now"]["index"]["ahead"]["amount"]["missing"]


@pytest.mark.parametrize("ticker", ["ZZZ", "", "aaa", "SOLD", "PAID"])
def test_what_was_never_bought_is_not_found(ticker):
    trades = [trade("2026-01-01", "AAA", "BUY", 1, 100), trade("2026-01-02", "SOLD", "SELL", 1, 100), cash_row("2026-01-02", "DIVIDEND", 5.0, "PAID")]
    with pytest.raises(LookupError, match=f"^{ticker} was never held.$") as raised:
        holding.answer(view(trades, {"AAA": prices({"2026-01-01": 100})}), ticker)
    assert type(raised.value) is LookupError                # a KeyError would be answered as a bug


# ---------- a split ----------
def test_a_split_restates_the_lots_and_leaves_the_trades_as_typed():
    trades = [trade("2026-01-01", "AAA", "BUY", 1, 1000, fee=10), trade("2026-01-04", "AAA", "BUY", 5, 110)]
    a = ask(view(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-04": 110, "2026-01-05": 120}, splits=[("2026-01-03", 10.0)]), "SPY": SPY}))
    assert [(value(lot["shares"]), value(lot["price"]), value(lot["cost"])) for lot in a["lots"]] == [(10, 100, 101), (5, 110, 110)]
    assert [(value(t["shares"]), value(t["price"])) for t in a["trades"]] == [(5, 110), (1, 1000)]
    assert lines(a["price"])["me"] == [100, 100, 100, 110, 120] and lines(a["against"])["me"] == pytest.approx([-10, -10, -10, 90, 240])     # no jump on the day of the split


@pytest.mark.parametrize("day, there", [("2026-01-03", True), ("2025-12-30", False), ("2026-01-01", False), (None, False)], ids=["since", "before it was bought", "on the first day", "never"])
def test_it_says_when_the_trades_stand_as_typed_beside_shares_after_a_split(day, there):
    a = ask(view([trade("2026-01-01", "AAA", "BUY", 1, 1000)], {"AAA": prices({"2026-01-01": 100, "2026-01-04": 110}, splits=[(day, 10.0)] if day else [])}))
    assert a["split"] is there


def test_the_answer_is_kept_for_its_own_currency_cost_basis_and_ticker():
    d = bought_twice_and_sold_in_part().desk
    answers = {(base, basis, t): holding.answer(d.view(base, basis), t) for base, basis in CONTEXTS for t in ("AAA", "BBB")}
    assert [(a["base"], a["basis"], a["ticker"]) for a in answers.values()] == list(answers)
    assert holding.answer(d.view("THB", "fifo"), "BBB") is answers["THB", "fifo", "BBB"]


# ---------- beside the reference script ----------
@pytest.mark.parametrize("seed", range(12))
def test_two_programs_give_the_same_figures_and_charts_on_every_day(tmp_path, seed):
    rows, closes, facts, last = made_up(seed)
    small(tmp_path, rows, closes, last, symbols=facts, portfolios=PLACED)
    script, d, wrong, days = runpy.run_path(SCRIPT, init_globals={"FOLDER": tmp_path, "LAST": last, "VIEWS": True}), the_app(rows, closes, facts, last), [], 0
    for base, basis in CONTEXTS:
        theirs = script["context"](base, basis, "Total")
        for t in d.view(base, basis).book.holdings:
            a = ask(d.view(base, basis), t)
            against, price, ahead = lines(a["against"]), lines(a["price"])["me"], (a["now"] or a["sold"])["index"]["ahead"]
            mine = {"fees": value(a["fees"]), "amount": value(ahead["amount"]), "pct": value(ahead["pct"])}
            its = {"fees": theirs["F323"][f"row={t}"], "amount": theirs["F332"][f"row={t} part=amount"], "pct": theirs["F332"][f"row={t} part=pct"]}
            for i, (day, (gain, index, close)) in enumerate(script["day_by_day"](base, t).items()):
                assert day == date.fromisoformat(a["against"]["dates"][i]) == date.fromisoformat(a["price"]["dates"][i])
                mine |= {(day, "gain"): against["me"][i], (day, "index"): against["SPY"][i], (day, "price"): price[i]}
                its |= {(day, "gain"): gain, (day, "index"): index, (day, "price"): close}
                days += 1
            assert len(a["against"]["dates"]) == i + 1
            wrong += [(base, basis, t, key, mine[key], its[key]) for key in mine if not equal(mine[key], None if its[key] is None else float(its[key]))]        # the script counts some in fractions
    assert wrong[:5] == [] and days
