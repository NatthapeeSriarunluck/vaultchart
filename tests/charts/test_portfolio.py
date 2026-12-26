"""Checks the replay of the ledger, and the answers built from it, against hand-worked examples."""
import threading
from datetime import date, timedelta

import pytest

from scripts.charts import health
from scripts.charts.answers import Desk, grid_answer, lots_answer, portfolio_answer, series_answer, trades_answer
from scripts.charts.portfolio import Market, replay
from scripts.charts.portfolios import portfolio_by_type


def trade(day, ticker, action, qty, price, fee=0.0, currency="USD", broker="Test"):
    return {"date": day, "ticker": ticker, "action": action, "qty": qty, "price": price, "fee": fee, "currency": currency, "broker": broker}


def cash_row(day, action, amount, ticker="", currency="USD", broker=""):
    return {"date": day, "ticker": ticker, "action": action, "qty": 0.0, "price": 0.0, "fee": 0.0, "amount": amount, "currency": currency, "broker": broker}


def prices(closes, currency="USD", splits=(), divs=()):
    return {"currency": currency, "closes": closes, "splits": list(splits), "divs": list(divs)}


FLAT_FX = {"2026-01-01": 30.0}


def last_day(trades, hist):
    return max([t["date"] for t in trades] + [day for h in hist.values() for day in h["closes"]])


def book(trades, hist, fx=FLAT_FX, base="USD", today=None, basis="average"):
    """The replay of a few trades, up to the last day anything is known about."""
    today = today or last_day(trades, hist)
    return replay(trades, Market(hist, fx, base, min(t["date"] for t in trades), today), basis)


def desk(trades, hist, fx=FLAT_FX, today=None, placed=None, order=()):
    hist = {**hist, "THB=X": prices(fx, "THB")}
    today = today or last_day(trades, {k: h for k, h in hist.items() if k != "THB=X"})
    return Desk(trades, hist, today, placed or {}, list(order))


def view(trades, hist, base="USD", basis="average", **more):
    return desk(trades, hist, **more).view(base, basis)


def answer(trades, hist, **more):
    return portfolio_answer(view(trades, hist, **more))


def value(figure):
    return figure["value"]


def row(rows, id, key="id"):
    return next(r for r in rows if r[key] == id)


def holding(a, ticker):
    return row(a["holdings"], ticker, "ticker")


# ---------- cost, gain and return ----------
def test_average_cost_realized_and_unrealized_net_of_fees():
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100, fee=10),      # cost 1010
              trade("2026-01-02", "AAA", "BUY", 10, 120, fee=10),      # cost 1210, average 111 a share
              trade("2026-01-03", "AAA", "SELL", 5, 150, fee=5)]       # proceeds 745, cost 555, realized 190
    a = answer(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 120, "2026-01-03": 150})})
    s, h = a["summary"], holding(a, "AAA")
    assert value(s["realized"]) == pytest.approx(190)
    assert value(h["shares"]) == pytest.approx(15) and value(h["avg_cost"]) == pytest.approx(111)
    assert value(s["unrealized"]["amount"]) == pytest.approx(15 * 150 - 15 * 111)
    assert value(s["trade_fees"]) == pytest.approx(25)
    assert value(s["total"]["amount"]) == pytest.approx(190 + 15 * 39)
    assert value(s["total"]["amount"]) == pytest.approx(value(s["value"]) - value(s["net_invested"]))


def test_time_weighted_return_ignores_the_size_of_later_buys():
    # Price goes 100 -> 110 -> 99. A big buy at 110 hurts the money, not the time-weighted return.
    trades = [trade("2026-01-01", "AAA", "BUY", 1, 100), trade("2026-01-02", "AAA", "BUY", 100, 110)]
    b = book(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 110, "2026-01-03": 99})})
    assert b.level[-1] - 1 == pytest.approx(-0.01)                       # 99 / 100 - 1
    assert b.value[-1] - b.invested[-1] == pytest.approx(101 * 99 - 100 - 11000)


def test_a_large_buy_below_the_close_does_not_inflate_the_return():
    # Hold 1 share (100 -> 110), then buy 100 more at 105 on a day that closes at 110.
    trades = [trade("2026-01-01", "AAA", "BUY", 1, 100), trade("2026-01-02", "AAA", "BUY", 100, 105)]
    b = book(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 110})})
    assert b.level[-1] - 1 == pytest.approx(1.10 * (1 + 500 / 10610) - 1)   # 10% on the old share, then 4.7% on everything


def test_selling_everything_keeps_the_return_earned():
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-02", "AAA", "SELL", 10, 120)]
    a = answer(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 120, "2026-01-03": 500})})
    assert value(a["methods"]["time"]) == pytest.approx(0.20)
    assert value(a["summary"]["value"]) == 0 and a["holdings"] == []
    realized = a["closed"][0]["realized"]
    assert value(realized["amount"]) == pytest.approx(200) and value(realized["pct"]) == pytest.approx(0.20)


def test_base_currency_gain_includes_the_currency_move():
    # Buy $100 of stock at 30 THB per USD; the stock is flat but the dollar rises to 33.
    trades = [trade("2026-01-01", "AAA", "BUY", 1, 100)]
    hist = {"AAA": prices({"2026-01-01": 100, "2026-01-02": 100})}
    d = desk(trades, hist, fx={"2026-01-01": 30.0, "2026-01-02": 33.0})
    baht = portfolio_answer(d.view("THB", "average"))
    assert value(baht["summary"]["unrealized"]["amount"]) == pytest.approx(300)      # 3300 - 3000 THB
    assert value(holding(baht, "AAA")["price"]) == pytest.approx(100)                # still $100 in its own currency
    assert value(portfolio_answer(d.view("USD", "average"))["summary"]["unrealized"]["amount"]) == pytest.approx(0)


def test_unrealized_gain_splits_into_price_and_currency():
    # $100 of stock bought at 30 THB/USD; the stock rises 10% and the dollar rises to 33.
    trades = [trade("2026-01-01", "AAA", "BUY", 1, 100)]
    a = answer(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 110})}, base="THB", fx={"2026-01-01": 30.0, "2026-01-02": 33.0})
    s = a["summary"]
    assert value(s["from_prices"]) == pytest.approx(10 * 33) and value(s["from_currency"]) == pytest.approx(100 * 3)
    assert value(s["from_prices"]) + value(s["from_currency"]) == pytest.approx(value(s["unrealized"]["amount"]))


def test_trades_before_a_split_are_restated():
    trades = [trade("2026-01-01", "AAA", "BUY", 1, 1000)]
    v = view(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-05": 110}, splits=[("2026-01-03", 10.0)])})   # split-adjusted closes
    a = portfolio_answer(v)
    assert value(holding(a, "AAA")["shares"]) == pytest.approx(10) and value(holding(a, "AAA")["avg_cost"]) == pytest.approx(100)
    assert value(a["summary"]["unrealized"]["amount"]) == pytest.approx(100)
    (typed,) = trades_answer(v)["rows"]
    assert value(typed["shares"]) == 1 and value(typed["price"]) == 1000        # the ledger shows what was actually traded


def test_a_sale_without_a_purchase_is_left_out_and_reported():
    trades = [trade("2026-01-01", "AAA", "BUY", 1, 100), trade("2026-01-02", "ZZZ", "SELL", 5, 10)]
    d = desk(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 100})})
    s = portfolio_answer(d.view("USD", "average"))["summary"]
    assert value(s["realized"]) == 0 and value(s["net_invested"]) == pytest.approx(100)
    assert "ZZZ" in row(health.answer(d, [])["items"], "unmatched")["lines"][0]


def test_without_a_market_price_the_last_trade_price_is_used():
    a = answer([trade("2026-01-01", "FUND.BKFUND", "BUY", 100, 10, currency="THB")], {}, base="THB", today="2026-01-05")
    assert value(a["summary"]["value"]) == pytest.approx(1000)
    assert [u["ticker"] for u in a["unpriced"]] == ["FUND.BKFUND"] and holding(a, "FUND.BKFUND")["price_old"]


def test_expected_dividends_are_estimated_but_kept_out_of_the_gain():
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100)]
    a = answer(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-03": 100}, divs=[("2026-01-02", 1.5)])})
    assert value(a["summary"]["unrecorded_dividends"]) == pytest.approx(15) and a["summary"]["unrecorded_dividends"]["estimate"]
    assert value(a["summary"]["total"]["amount"]) == pytest.approx(0)


def test_ledger_order_is_kept_within_a_day():
    # Sold the old shares first, then bought back cheaper the same day: the sale must use the old cost.
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-02", "AAA", "SELL", 10, 120), trade("2026-01-02", "AAA", "BUY", 10, 110)]
    h = book(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 110})}).holdings["AAA"]
    assert h.realized == pytest.approx(200) and h.cost / h.shares == pytest.approx(110)


def test_same_day_buy_goes_first_when_the_ledger_lists_the_sale_first():
    trades = [trade("2026-01-02", "AAA", "SELL", 5, 120), trade("2026-01-02", "AAA", "BUY", 10, 100)]
    b = book(trades, {"AAA": prices({"2026-01-02": 120})})
    assert b.realized == pytest.approx(100) and not b.unmatched


def test_timed_trades_on_one_day_run_in_time_order():
    late_buy = dict(trade("2026-01-02", "AAA", "BUY", 10, 110), time="15:00:00")
    early_sell = dict(trade("2026-01-02", "AAA", "SELL", 10, 120), time="09:30:00")
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), late_buy, early_sell]      # the Sheet lists the later trade first
    h = book(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 110})}).holdings["AAA"]
    assert h.realized == pytest.approx(200) and h.cost / h.shares == pytest.approx(110)


def test_each_purchase_is_scored_on_its_own_with_sales_using_the_oldest_first():
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-02", "AAA", "BUY", 10, 120), trade("2026-01-03", "AAA", "SELL", 15, 150)]
    new, old = lots_answer(view(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 120, "2026-01-03": 150})}))["lots"]   # newest first
    assert (value(old["left"]), old["closed"], value(old["total"]["amount"]), value(old["held"])) == (0, "2026-01-03", pytest.approx(500), 2)
    assert (value(new["left"]), new["closed"], value(new["held"])) == (5, None, 1)
    assert value(new["total"]["amount"]) == pytest.approx(5 * 150 + 5 * 150 - 1200)      # sold 750, left 750, cost 1200
    assert value(new["total"]["pct"]) == pytest.approx(0.25)


@pytest.mark.parametrize("basis", ["average", "fifo"])
@pytest.mark.parametrize("sold, left", [
    (0.10000002, 0.20000003),       # leaves 0.00000003 of the first purchase: worth 0.09 baht, so it still counts
    (0.10000008, 0.19999997),       # takes 0.00000003 of the second one
    (0.30000001, 0.0)])             # leaves 0.00000004 of the whole holding: too little to be one, and its cost goes with the sale
def test_no_part_of_a_coin_is_lost_between_purchases(sold, left, basis):
    trades = [trade("2026-01-01", "BTC", "BUY", 0.10000005, 2_000_000, currency="THB"), trade("2026-01-02", "BTC", "BUY", 0.2, 2_500_000, currency="THB"),
              trade("2026-01-03", "BTC", "SELL", sold, 3_000_000, currency="THB")]
    v = view(trades, {"BTC": prices({"2026-01-03": 3_000_000}, "THB")}, base="THB", basis=basis)
    lots, s = lots_answer(v)["lots"], portfolio_answer(v)["summary"]
    gain = (sold + left) * 3_000_000 - 0.10000005 * 2_000_000 - 0.2 * 2_500_000
    assert sum(value(r["left"]) for r in lots) == pytest.approx(left, abs=1e-12)
    assert sum(value(r["total"]["amount"]) for r in lots) == pytest.approx(gain, abs=1e-6)
    assert value(s["total"]["amount"]) == pytest.approx(gain, abs=1e-6) and value(s["realized"]) + value(s["unrealized"]["amount"]) == pytest.approx(gain, abs=1e-6)
    assert all((r["closed"] is None) == (value(r["left"]) > 0) for r in lots)


@pytest.mark.parametrize("close", [90, 100, 109, 110, 130])
def test_shares_bought_and_sold_the_same_day_count_at_their_sale_price(close):
    """1,000 held and unchanged; 10,000 bought and sold again for 11,000: 1,000 made on 11,000, wherever the sold share closes."""
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-02", "BBB", "BUY", 100, 100), trade("2026-01-02", "BBB", "SELL", 100, 110)]
    a = answer(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 100}), "BBB": prices({"2026-01-02": close})})
    assert value(row(a["periods"], "ALL")["returns"]["time"]) == pytest.approx(1 / 11)
    # some of the same share held before: a sale takes those first, so 5 of today's 20 are sold again
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-02", "AAA", "BUY", 20, 100), trade("2026-01-02", "AAA", "SELL", 15, 120)]
    a = answer(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": close})})
    first, second = 10 * 20 / 1000, (5 * 20 + 15 * (close - 100)) / 2000
    assert value(row(a["periods"], "ALL")["returns"]["time"]) == pytest.approx((1 + first) * (1 + second) - 1)


def test_a_period_with_nothing_held_has_no_return_at_all():
    trades = [trade("2025-01-01", "AAA", "BUY", 10, 100), trade("2025-02-01", "AAA", "SELL", 10, 110)]
    a = answer(trades, {"AAA": prices({"2025-01-01": 100, "2025-02-01": 110, "2026-05-01": 120})})
    for period in ("1W", "1M", "YTD", "1Y"):
        returns = row(a["periods"], period)["returns"]
        assert {m: value(returns[m]) for m in ("simple", "money", "time")} == {"simple": None, "money": None, "time": None}, period
        assert returns["time"]["withheld"]
    assert value(row(a["periods"], "ALL")["returns"]["time"]) == pytest.approx(0.1)
    assert all(value(bar["pct"]) is None for bar in a["recent"]["day"])


@pytest.mark.parametrize("stray", ["2026-01-05", "2026-06-05"])
def test_a_sale_of_shares_never_bought_does_not_move_a_holdings_dates(stray):
    trades = [trade("2026-03-01", "AAA", "BUY", 10, 100), trade("2026-03-10", "AAA", "SELL", 10, 110), trade(stray, "AAA", "SELL", 5, 90)]
    closed = answer(trades, {"AAA": prices({"2026-03-01": 100, "2026-06-10": 110})})["closed"][0]
    assert (closed["first"], closed["last"], value(closed["days"])) == ("2026-03-01", "2026-03-10", 9)


def test_fifo_sells_the_oldest_shares_first_and_totals_match_average_cost():
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-02", "AAA", "BUY", 10, 120), trade("2026-01-03", "AAA", "SELL", 15, 150)]
    hist = {"AAA": prices({"2026-01-01": 100, "2026-01-02": 120, "2026-01-03": 150})}
    average, fifo = book(trades, hist), book(trades, hist, basis="fifo")
    assert average.realized == pytest.approx(15 * 150 - 15 * 110)
    assert fifo.realized == pytest.approx(15 * 150 - (10 * 100 + 5 * 120))          # 10 old shares, then 5 newer
    h = fifo.holdings["AAA"]
    assert h.cost / h.shares == pytest.approx(120)                                   # what is left is the newer lot
    assert fifo.value[-1] - fifo.invested[-1] == pytest.approx(average.value[-1] - average.invested[-1])
    assert fifo.level[-1] == pytest.approx(average.level[-1])


def test_realized_gain_is_bucketed_by_month():
    trades = [trade("2026-01-10", "AAA", "BUY", 10, 100), trade("2026-02-05", "AAA", "SELL", 4, 150), trade("2026-03-01", "AAA", "SELL", 6, 90)]
    months = grid_answer(view(trades, {"AAA": prices({"2026-01-10": 100, "2026-03-01": 90})}))["months"]
    got = {m["id"]: m["realized"] and value(m["realized"]) for m in months}
    assert got == {"2026-01": None, "2026-02": pytest.approx(200), "2026-03": pytest.approx(-60)}


def test_falls_and_asset_type():
    trades = [trade("2026-01-01", "AAA80.BK", "BUY", 10, 100, currency="THB")]
    a = answer(trades, {"AAA80.BK": prices({"2026-01-01": 100, "2026-01-02": 120, "2026-01-03": 90, "2026-01-04": 96}, currency="THB")}, base="THB")
    falls = a["falls"]
    assert value(falls["investments"]) == pytest.approx(90 / 120 - 1)
    assert (falls["investments_from"], falls["investments_to"]) == ("2026-01-02", "2026-01-03")
    assert value(falls["investments_now"]) == pytest.approx(96 / 120 - 1)
    assert holding(a, "AAA80.BK")["kind"] == "Thai DRs on US stocks" and holding(a, "AAA80.BK")["price_date"] == "2026-01-04"


def test_the_same_money_in_the_index():
    # 1,000 goes in when the index is at 100; the index ends at 150, so the same money would be worth 1,500.
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100)]
    hist = {"AAA": prices({"2026-01-01": 100, "2026-01-03": 90}), "SPY": prices({"2026-01-01": 100, "2026-01-03": 150})}
    assert value(answer(trades, hist)["same_money"]["SPY"]["value"]) == pytest.approx(1500)


def test_holdings_fall_into_stocks_funds_and_bitcoin():
    assert portfolio_by_type("META80.BK", None) == "Stocks" and portfolio_by_type("AXON", {"kind": "EQUITY"}) == "Stocks"
    assert portfolio_by_type("VOO", {"kind": "ETF"}) == "ETFs & funds" and portfolio_by_type("TLWORLD-X.BKFUND", None) == "ETFs & funds"
    assert portfolio_by_type("BTC-USD", {"kind": "CRYPTOCURRENCY"}) == "Bitcoin"
    assert portfolio_by_type("VOO", None) == "ETFs & funds"                          # a known fund, even with no price data
    assert portfolio_by_type("TLUS500-UH-X.BKFUND", None) == "ETFs & funds"


def test_today_is_each_holdings_own_latest_session():
    # Monday in Bangkok before the US opens: the US share last traded on Friday, the Thai one trades today.
    trades = [trade("2026-01-05", "USA", "BUY", 10, 100), trade("2026-01-05", "THAI.BK", "BUY", 10, 30, currency="THB")]
    hist = {"USA": prices({"2026-01-07": 100, "2026-01-08": 110, "2026-01-09": 121}),                    # Wed, Thu, Fri
            "THAI.BK": prices({"2026-01-08": 30, "2026-01-09": 33, "2026-01-12": 36.3}, currency="THB")}
    fx = {"2026-01-01": 1.0}
    a = answer(trades, hist, fx=fx)
    usa, thai = holding(a, "USA"), holding(a, "THAI.BK")
    assert value(usa["today"]["amount"]) == pytest.approx(110) and value(usa["today"]["pct"]) == pytest.approx(0.10)   # Friday against Thursday, not zero
    assert value(thai["today"]["amount"]) == pytest.approx(33)
    assert value(a["summary"]["today"]["amount"]) == pytest.approx(143)              # 110 + 33
    assert value(a["summary"]["yesterday"]["amount"]) == pytest.approx(130)          # 10 x (110 - 100) + 10 x (33 - 30)
    assert value(usa["periods"]["1D"]["amount"]) == pytest.approx(110) and value(usa["periods"]["1D"]["pct"]) == pytest.approx(0.10)   # the 1D bar agrees
    assert value(thai["periods"]["1D"]["amount"]) == pytest.approx(33)
    # Pre-market opens the US share's new day: its price is filed under Monday and measured from Friday's close.
    hist["USA"]["closes"]["2026-01-12"] = 133.1
    b = book(trades, hist, fx=fx)
    assert b.session("USA") == pytest.approx((133.1, 121)) and b.session("USA", 1) == pytest.approx((121, 110))


@pytest.mark.parametrize("inside, today, bar", [
    ([], 100, 100),                                                                         # 10 shares, 100 -> 110: the two agree
    ([trade("2026-01-02", "AAA", "BUY", 10, 108)], 200, 120),                               # Today: 20 x 10. The bar: 10 x 10 + 10 x 2
    ([trade("2026-01-02", "AAA", "SELL", 5, 104)], 50, 70),                                 # Today: 5 x 10. The bar: 5 x 10 + 5 x 4
    ([cash_row("2026-01-02", "DIVIDEND", 7, "AAA")], 100, 107)])
def test_today_is_the_shares_held_now_and_the_1d_bar_what_was_really_gained(inside, today, bar):
    a = answer([trade("2026-01-01", "AAA", "BUY", 10, 100), *inside], {"AAA": prices({"2026-01-01": 100, "2026-01-02": 110})})
    h = holding(a, "AAA")
    assert value(h["today"]["amount"]) == pytest.approx(today) and value(h["periods"]["1D"]["amount"]) == pytest.approx(bar)


# ---------- sales: what is sold, in which order, and what is left ----------
def time_of(a, period="ALL"):
    return value(row(a["periods"], period)["returns"]["time"])


@pytest.mark.parametrize("bought, sold", [(107, 4), (6.49, 3.697), (142, 31), (9.29, 1.6)])
def test_a_partial_sale_first_in_first_out_comes_to_an_end(bought, sold):
    """What was left to sell shrank for ever without reaching zero, and the server with it stopped answering."""
    done = []
    trades = [trade("2026-01-01", "AAA", "BUY", bought, 100), trade("2026-01-02", "AAA", "SELL", sold, 110)]
    work = threading.Thread(target=lambda: done.append(book(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 110})}, basis="fifo")), daemon=True)
    work.start()
    work.join(5)
    assert done, "still selling after 5 seconds"
    h = done[0].holdings["AAA"]
    assert (h.realized, h.shares, h.cost) == pytest.approx((sold * 10, bought - sold, (bought - sold) * 100))


def at(t, clock):
    return {**t, "time": clock}


@pytest.mark.parametrize("newest_first", [False, True])
def test_the_order_of_timed_trades_does_not_depend_on_the_order_of_the_rows(newest_first):
    """5 x 20 = 100 from the first sale; then 15 shares cost 1,600, and 12 of them bring 12 x (130 - 1600 / 15) = 280."""
    today = [at(trade("2026-01-02", "AAA", "SELL", 5, 120), "09:00:00"), at(trade("2026-01-02", "AAA", "BUY", 10, 110), "10:00:00"),
             at(trade("2026-01-02", "AAA", "SELL", 12, 130), "15:00:00")]
    b = book([trade("2026-01-01", "AAA", "BUY", 10, 100), *(today[::-1] if newest_first else today)], {"AAA": prices({"2026-01-01": 100, "2026-01-02": 130})})
    assert (b.realized, b.holdings["AAA"].cost) == pytest.approx((380, 320))


@pytest.mark.parametrize("newest_first", [False, True])
def test_a_timed_sale_before_the_purchase_that_supplied_it_still_comes_after_it(newest_first):
    """A US session noted in Bangkok time: bought at 22:30, sold at 01:15, both under the date of the session."""
    today = [at(trade("2026-01-02", "AAA", "BUY", 10, 100), "22:30:00"), at(trade("2026-01-02", "AAA", "SELL", 10, 110), "01:15:00")]
    b = book(today[::-1] if newest_first else today, {"AAA": prices({"2026-01-02": 110, "2026-01-03": 110})})
    assert (b.held[-1], b.realized, dict(b.unmatched)) == (0, pytest.approx(100), {})


@pytest.mark.parametrize("basis", ["average", "fifo"])
def test_a_sale_of_more_than_is_held_sells_what_is_held_with_its_part_of_the_fee(basis):
    v = view([trade("2026-01-01", "AAA", "BUY", 5, 100), trade("2026-01-02", "AAA", "SELL", 10, 110, fee=10)], {"AAA": prices({"2026-01-01": 100})}, basis=basis)
    assert v.book.realized == pytest.approx(5 * 110 - 5 - 500) and dict(v.book.unmatched) == {"AAA": 5}
    assert value(lots_answer(v)["lots"][0]["total"]["amount"]) == pytest.approx(45)
    assert value(portfolio_answer(v)["summary"]["trade_fees"]) == pytest.approx(5)


@pytest.mark.parametrize("bought, sold", [(1.0, 0.9999999), (2.0, 1.9999999)])
def test_a_leftover_of_a_ten_millionth_share_closes_the_holding(bought, sold):
    """Subtracting leaves a hair more or less than 0.0000001, which must not decide."""
    v = view([trade("2026-01-01", "AAA", "BUY", bought, 100), trade("2026-01-02", "AAA", "SELL", sold, 110)], {"AAA": prices({"2026-01-01": 100})})
    assert ([h.ticker for h in v.open], [h.ticker for h in v.closed]) == ([], ["AAA"])


def test_a_sold_out_holding_of_billions_of_units_is_closed():
    bought = [220_927_820.0, 329_562_123.17, 784_866_200.42]                         # adding and taking off again leaves 0.00000012
    trades = [trade(f"2026-01-0{i + 1}", "SHIB", "BUY", n, 0.00001) for i, n in enumerate(bought)] + [trade("2026-01-05", "SHIB", "SELL", n, 0.00002) for n in bought]
    v = view(trades, {"SHIB": prices({"2026-01-01": 0.00001})})
    assert ([h.ticker for h in v.open], [h.ticker for h in v.closed]) == ([], ["SHIB"])


def test_a_small_last_sale_closes_a_holding_of_billions_of_units_too():
    """Rounding is as large as the most that was held, not as what was left before the last sale."""
    trades = [trade("2026-01-01", "SHIB", "BUY", n, 0.00001) for n in (430633946.35, 333836917.22, 759206801.19)]
    trades += [trade(f"2026-01-0{i}", "SHIB", "SELL", n, 0.00002) for i, n in enumerate((914206598.86, 609462571.76, 8494.14), 2)]
    a = answer(trades, {"SHIB": prices({"2026-01-01": 0.00001})})
    assert a["holdings"] == [] and value(a["closed_stats"]["win_rate"]) == 1
    assert value(a["closed_stats"]["realized"]["amount"]) == pytest.approx(15236.7766)


def test_a_holding_is_at_the_brokers_that_still_have_some_of_it():
    tiny = answer([trade("2026-01-01", "BTC-USD", "BUY", 1e-7, 100000, broker="Bitkub")], {"BTC-USD": prices({"2026-01-01": 100000})})
    assert holding(tiny, "BTC-USD")["brokers"] == ["Bitkub"] == [s["id"] for s in tiny["allocation"]["groups"]["broker"]["value"]]
    trades = [trade("2026-01-01", "AAA", "BUY", 0.4, 100, broker="A"), trade("2026-01-01", "AAA", "BUY", 1, 100, broker="B"),
              trade("2026-01-02", "AAA", "SELL", 0.1, 100, broker="A"), trade("2026-01-02", "AAA", "SELL", 0.3, 100, broker="A")]        # leaves 5.6e-17
    assert holding(answer(trades, {"AAA": prices({"2026-01-01": 100})}), "AAA")["brokers"] == ["B"]


def test_a_coin_bought_or_sold_by_the_ten_millionth_counts():
    trades = [trade("2026-01-01", "BTC", "BUY", 0.1, 3_000_000, currency="THB"), trade("2026-01-02", "BTC", "SELL", 1e-7, 4_000_000, currency="THB")]
    b = book(trades, {"BTC": prices({"2026-01-01": 4_000_000}, "THB")}, base="THB")
    assert (b.realized, b.holdings["BTC"].shares, dict(b.unmatched)) == (pytest.approx(0.1), pytest.approx(0.0999999, abs=1e-12), {})
    # as the first thing ever held: the 10% made later is the whole return
    trades = [trade("2026-01-01", "BTC", "BUY", 1e-7, 3_000_000, currency="THB"), trade("2026-01-03", "AAA", "BUY", 10, 100, currency="THB")]
    a = answer(trades, {"BTC": prices({"2026-01-01": 3_000_000}, "THB"), "AAA": prices({"2026-01-03": 100, "2026-01-04": 110}, "THB")}, base="THB")
    assert time_of(a) == pytest.approx(0.1, abs=1e-3)


def test_half_a_millionth_of_a_coin_is_still_a_holding_with_its_cost():
    trades = [trade("2026-01-01", "BTC", "BUY", 0.1000005, 3e6, currency="THB"), trade("2026-01-02", "BTC", "SELL", 0.1, 3e6, currency="THB")]
    assert value(holding(answer(trades, {"BTC": prices({"2026-01-01": 3e6}, "THB")}, base="THB"), "BTC")["avg_cost"]) == pytest.approx(3e6)


def test_a_purchase_sold_in_two_parts_is_closed():
    trades = [trade("2026-01-01", "AAA", "BUY", 0.4, 100), trade("2026-01-01", "AAA", "BUY", 1, 100), trade("2026-01-02", "AAA", "SELL", 0.1, 100), trade("2026-01-02", "AAA", "SELL", 0.3, 100)]
    lots = lots_answer(view(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-05": 100})}))["lots"]
    assert sorted(str(r["closed"]) for r in lots) == ["2026-01-02", "None"]


def test_a_sale_over_two_purchases_is_shared_out_against_the_index_too():
    """The second purchase: 1,200 in when the fund is at 100; 5 of its 10 shares sold for 750, the rest worth 750: a gain of 300.
    The fund doubled only after the sale: 12 units less 7.5 are 4.5, worth 900, so 900 + 750 - 1,200 = 450."""
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-02", "AAA", "BUY", 10, 120), trade("2026-01-03", "AAA", "SELL", 15, 150)]
    v = view(trades, {"AAA": prices({"2026-01-01": 150}), "SPY": prices({"2026-01-01": 100, "2026-01-04": 200})})
    assert value(row(lots_answer(v)["lots"], "AAA|2026-01-02")["index"]["amount"]) == pytest.approx(300 - 450)


def test_free_shares_that_were_sold_are_a_closed_holding():
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-01", "FREE", "BUY", 1, 0), trade("2026-01-02", "FREE", "SELL", 1, 50), trade("2026-01-02", "AAA", "SELL", 10, 90)]
    a = answer(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 90}), "FREE": prices({"2026-01-01": 50})})
    assert value(a["summary"]["realized"]) == value(a["closed_stats"]["realized"]["amount"]) == pytest.approx(-50)
    assert value(a["closed_stats"]["win_rate"]) == pytest.approx(0.5)
    assert {c["id"]: value(c["gain"]) for c in a["companies"]} == pytest.approx({"FREE": 50, "AAA": -100})


def test_free_shares_alone_say_that_nothing_was_spent():
    trades = [trade("2026-01-01", "FREE", "BUY", 2, 0), trade("2026-01-02", "FREE", "SELL", 1, 50)]
    hist = {"FREE": prices({"2026-01-01": 50})}
    held, sold = answer(trades, hist), answer([*trades, trade("2026-01-03", "FREE", "SELL", 1, 50)], hist)
    assert held["summary"]["unrealized"]["pct"]["withheld"] == sold["closed_stats"]["realized"]["pct"]["withheld"] == "Nothing was spent on them."
    assert sold["summary"]["unrealized"]["pct"]["withheld"] == "Nothing is held now."
    assert held["closed_stats"]["realized"]["pct"]["withheld"] == "Nothing has been fully sold yet."


# ---------- the daily chain on unusual days ----------
def test_two_sales_on_the_day_of_a_purchase_take_yesterdays_shares_first():
    """10 old shares go at 120; then 5 of today's, bought at 100, at 130, while the other 5 close at 100."""
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-02", "AAA", "BUY", 10, 100), trade("2026-01-02", "AAA", "SELL", 10, 120), trade("2026-01-02", "AAA", "SELL", 5, 130)]
    assert time_of(answer(trades, {"AAA": prices({"2026-01-01": 100})})) == pytest.approx(1.2 * 1.15 - 1)


@pytest.mark.parametrize("base", ["USD", "THB"])
def test_a_resale_counts_after_its_fee_in_either_currency(base):
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-02", "BBB", "BUY", 100, 100), trade("2026-01-02", "BBB", "SELL", 100, 110, fee=10)]
    assert time_of(answer(trades, {"AAA": prices({"2026-01-01": 100}), "BBB": prices({"2026-01-02": 100})}, base=base)) == pytest.approx(990 / 11000)


def test_a_day_trade_with_nothing_else_held_is_a_return():
    trades = [trade("2025-01-01", "AAA", "BUY", 1, 100), trade("2025-01-02", "AAA", "SELL", 1, 100), trade("2026-04-28", "AAA", "BUY", 10, 100), trade("2026-04-28", "AAA", "SELL", 10, 110)]
    assert time_of(answer(trades, {"AAA": prices({"2025-01-01": 100})}, today="2026-05-01"), "1W") == pytest.approx(0.1)


def test_a_period_does_not_count_what_was_sold_on_its_start_date():
    trades = [trade("2025-01-01", "AAA", "BUY", 1, 100), trade("2025-05-01", "AAA", "SELL", 1, 110)]
    assert time_of(answer(trades, {"AAA": prices({"2025-01-01": 100})}, today="2026-05-01"), "1Y") is None


def test_free_shares_alone_have_no_return_until_the_day_after():
    trades = [trade("2026-01-01", "AAA", "BUY", 1, 100), trade("2026-01-02", "AAA", "SELL", 1, 100), trade("2026-02-01", "FREE", "BUY", 1, 0)]
    hist = {"AAA": prices({"2026-01-01": 100}), "FREE": prices({"2026-02-01": 50, "2026-02-02": 55})}
    assert time_of(answer(trades, hist, today="2026-02-01"), "1W") is None
    assert time_of(answer(trades, hist, today="2026-02-02"), "1W") == pytest.approx(0.1)


def test_free_shares_given_on_the_day_of_a_sale_are_a_gain_on_what_was_held():
    # 5 of 10 sold at 120 and one share given, the rest at 100: 1,000 became 5 x 120 + 6 x 100 = 1,200.
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-02", "AAA", "SELL", 5, 120), trade("2026-01-02", "AAA", "BUY", 1, 0)]
    assert time_of(answer(trades, {"AAA": prices({"2026-01-01": 100})})) == pytest.approx(0.2)


def test_periods_after_a_total_loss_have_their_own_return():
    """AAA is written off at 0 in January; BBB goes 100 -> 110 -> 120 in the last month."""
    trades = [trade("2025-01-01", "AAA", "BUY", 10, 100), trade("2026-01-10", "AAA", "SELL", 10, 0), trade("2026-04-10", "BBB", "BUY", 10, 100)]
    a = answer(trades, {"AAA": prices({"2025-01-01": 100}), "BBB": prices({"2026-04-10": 100, "2026-04-20": 110, "2026-04-30": 120})}, today="2026-05-01")
    assert (time_of(a, "1W"), time_of(a, "1M"), time_of(a)) == pytest.approx((120 / 110 - 1, 0.2, -1))


def test_a_fee_larger_than_what_was_held_loses_everything_and_no_more():
    """One share worth 1 is sold for 1 with a fee of 2. BBB then makes 10%, which must not make the whole return worse."""
    trades = [trade("2025-01-01", "AAA", "BUY", 1, 200), trade("2026-01-10", "AAA", "SELL", 1, 1, fee=2), trade("2026-04-10", "BBB", "BUY", 10, 100)]
    a = answer(trades, {"AAA": prices({"2025-01-01": 200, "2026-01-09": 1}), "BBB": prices({"2026-04-10": 100, "2026-04-20": 110})}, today="2026-05-01")
    assert (time_of(a), time_of(a, "1M"), value(a["falls"]["investments"])) == pytest.approx((-1, 0.1, -1)) and value(a["periods"][-1]["risk"]["days"]["worst"]["pct"]) >= -1


# ---------- where the history starts ----------
def test_the_deepest_fall_of_the_investments_is_dated_on_the_day_everything_was_lost():
    trades = [trade("2025-01-01", "AAA", "BUY", 10, 100), trade("2026-01-10", "AAA", "SELL", 10, 0), trade("2026-04-10", "BBB", "BUY", 10, 100)]
    falls = answer(trades, {"AAA": prices({"2025-01-01": 100}), "BBB": prices({"2026-04-10": 100, "2026-04-20": 90, "2026-04-30": 120})}, today="2026-05-01")["falls"]
    assert (value(falls["investments"]), falls["investments_from"], falls["investments_to"], value(falls["investments_now"])) == (-1, "2025-01-01", "2026-01-10", -1)


def test_the_chart_of_the_fall_in_the_investments_stays_down_after_a_total_loss():
    trades = [trade("2025-01-01", "AAA", "BUY", 10, 100), trade("2026-01-10", "AAA", "SELL", 10, 0), trade("2026-04-10", "BBB", "BUY", 10, 100)]
    v = view(trades, {"AAA": prices({"2025-01-01": 100}), "BBB": prices({"2026-04-10": 100, "2026-04-20": 90, "2026-04-30": 120})}, today="2026-05-01")
    line = series_answer(v, "investments_fall", "ALL", "simple")["lines"][0]["values"]
    assert (min(line), line[-1]) == (-1, -1)


def test_a_gain_of_nothing_is_no_win():
    # Bought at the close, and sold for what it cost: in baht both leave a trillionth of a baht behind.
    fx, spy = {"2026-01-01": 32.22}, prices({"2026-01-01": 500})
    s = lots_answer(desk([trade("2026-01-01", "AAA", "BUY", 143.5408, 24.048)], {"AAA": prices({"2026-01-01": 24.048}), "SPY": spy}, fx=fx).view("THB", "average"))["stats"]
    assert (s["winners"], s["losers"], s["beat"], value(s["total"])) == (0, 0, 0, 0)
    trades = [trade("2026-01-01", "AAA", "BUY", 168.9362, 31.5284), trade("2026-01-01", "AAA", "BUY", 506.8087, 31.5284),
              trade("2026-01-02", "AAA", "SELL", 168.9362, 31.5284), trade("2026-01-02", "AAA", "SELL", 506.8087, 31.5284)]
    c = portfolio_answer(desk(trades, {"AAA": prices({"2026-01-01": 31.5284})}, fx={"2026-01-01": 32.52}).view("THB", "average"))["closed_stats"]
    assert (c["winners"], c["losers"], value(c["win_rate"]), c["biggest_win"], c["biggest_loss"]) == (0, 0, 0, None, None)


def test_the_share_of_purchases_that_beat_the_index_says_why_it_is_missing():
    stats = lambda trades, **hist: lots_answer(view(trades, {"AAA": prices({"2026-01-01": 50}), **hist}))["stats"]["beat_rate"]["withheld"]
    free, spy = [trade("2026-01-01", "AAA", "BUY", 1, 0)], prices({"2026-01-01": 500})
    assert stats(free, SPY=spy) == "Nothing was spent on them."
    assert stats([cash_row("2026-01-01", "DEPOSIT", 100)], SPY=spy) == "There are no purchases yet."
    assert stats([trade("2026-01-01", "AAA", "BUY", 1, 50)]) == "No prices for the S&P 500 fund."


def test_a_dividend_taken_back_is_in_the_income_bars():
    a = answer([trade("2025-01-01", "AAA", "BUY", 10, 100), cash_row("2025-01-06", "DIVIDEND", 12, "AAA"), cash_row("2025-01-10", "DIVIDEND", -5, "AAA")], {"AAA": prices({"2025-01-01": 100})})
    assert value(a["summary"]["income"]) == 7
    assert [value(b["received"]) for size in a["income"]["bars"].values() for b in size if b["received"]] == [7] * len(a["income"]["bars"])


def test_a_holding_long_worth_nothing_does_not_hide_the_correlations():
    days = [(date(2025, 1, 1) + timedelta(days=i)).isoformat() for i in range(400)]
    moving = lambda k: {d: 100 + (i * k) % 7 for i, d in enumerate(days)}
    hist = {"AAA": prices(moving(3)), "BBB": prices(moving(5)), "DEAD": prices({d: 5 if i < 20 else 0 for i, d in enumerate(days)})}
    a = answer([trade(days[0], t, "BUY", 1, 100) for t in hist], hist)
    assert a["correlation"]["labels"] == ["AAA", "BBB"]


def test_a_month_has_its_own_return_however_often_everything_was_lost_before():
    days = [(date(2025, 1, 1) + timedelta(days=i)).isoformat() for i in range(80)]
    trades = [trade(d, "AAA", "SELL" if i % 2 else "BUY", 1, 0 if i % 2 else 100) for i, d in enumerate(days)] + [trade("2026-04-10", "BBB", "BUY", 10, 100)]
    a = answer(trades, {"AAA": prices({days[0]: 100}), "BBB": prices({"2026-04-10": 100, "2026-04-20": 121})}, today="2026-05-15")
    assert (time_of(a, "1M"), time_of(a)) == (pytest.approx(0.21), -1)


@pytest.mark.parametrize("deposit", [1000, None])
def test_interest_and_account_fees_are_no_part_of_the_time_weighted_return(deposit):
    """5 AAA go from 100 to 110. Interest of 50 and a fee of 20 are the account's: they count in the gain, not in what the holdings returned."""
    trades = [cash_row("2026-01-01", "DEPOSIT", deposit)] if deposit else []
    trades += [trade("2026-01-01", "AAA", "BUY", 5, 100), cash_row("2026-01-02", "INTEREST", 50.0), cash_row("2026-01-03", "FEE", 20.0)]
    a = answer(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-04": 110})})
    assert time_of(a) == pytest.approx(0.1) and value(a["summary"]["total"]["amount"]) == pytest.approx(80)
    if deposit:
        assert value(a["methods"]["time_with_cash"]) == pytest.approx(0.08)


@pytest.mark.parametrize("stray", ["ZZZ", "AAA"])
def test_a_sale_of_something_never_bought_does_not_start_the_history(stray):
    trades = [trade("2025-01-10", stray, "SELL", 1, 290), trade("2026-01-05", "AAA", "BUY", 10, 100)]
    hist = {"AAA": prices({"2026-01-05": 100, "2026-04-15": 110}), "SPY": prices({"2025-01-10": 100, "2026-01-05": 200, "2026-04-15": 210})}
    v = view(trades, hist)
    a = portfolio_answer(v)
    everything = row(a["periods"], "ALL")
    assert (a["first_trade"], everything["days"]) == ("2026-01-05", 100)
    assert value(everything["returns"]["money"]) == pytest.approx(0.1) and value(everything["index"]["SPY"]["returns"]["time"]) == pytest.approx(0.05)
    assert value(row(a["periods"], "1Y")["gain"]) is None and value(a["yearly"]["me"]["time"]) is None
    # it is not hidden: Data health and the transactions still have it
    assert dict(v.book.unmatched) == {stray: 1} and [(r["date"], value(r["amount"])) for r in trades_answer(v)["rows"] if r["action"] == "SELL"] == [("2025-01-10", None)]


def test_a_ledger_with_nothing_but_a_stray_sale_still_answers():
    v = view([trade("2026-01-01", "ZZZ", "SELL", 1, 290)], {"AAA": prices({"2026-01-05": 100})})
    assert value(portfolio_answer(v)["summary"]["value"]) == 0 and dict(v.book.unmatched) == {"ZZZ": 1}


def test_a_deposit_before_the_first_purchase_starts_the_history():
    trades = [cash_row("2025-01-01", "DEPOSIT", 3000.0), trade("2025-12-01", "AAA", "BUY", 10, 100)]
    a = answer(trades, {"AAA": prices({"2025-12-01": 100, "2026-03-01": 110})})
    assert (a["first_trade"], value(a["summary"]["value"]), value(a["summary"]["net_invested"])) == ("2025-01-01", 3100, 3000)
    assert value(row(a["periods"], "1Y")["gain"]) == pytest.approx(100)
    assert row(answer([trade("2026-01-05", "AAA", "BUY", 1, 100)], {"AAA": prices({"2026-01-05": 100})})["periods"], "1Y")["gain"]["withheld"].startswith("The first entry was on 5 Jan 2026")


def test_the_recent_bars_start_with_the_first_day():
    trades = [trade("2026-01-05", "AAA", "BUY", 10, 100)]
    recent = answer(trades, {"AAA": prices({"2026-01-05": 104, "2026-01-06": 105})})["recent"]
    assert [(b["id"], value(b["pct"])) for b in recent["day"]] == [("2026-01-05", pytest.approx(0.04)), ("2026-01-06", pytest.approx(105 / 104 - 1))]
    recent = answer(trades, {"AAA": prices({"2026-01-05": 104, "2026-01-12": 104})})["recent"]
    assert [(b["id"], value(b["pct"])) for b in recent["week"]] == [("2026-01-05", pytest.approx(0.04)), ("2026-01-12", pytest.approx(0))]


# ---------- a page that must open whatever it holds ----------
@pytest.mark.parametrize("trades, closes", [
    ([trade("2026-01-01", "AAA", "BUY", 10, 5)], {"2026-01-01": 5, "2026-01-02": 0}),       # all that is held is worth nothing
    ([trade("2026-01-01", "AAA", "BUY", 10, 0)], None)])                                    # a fund with units, no price typed and none found
def test_the_page_opens_when_everything_held_is_worth_nothing(trades, closes):
    a = answer(trades, {"AAA": prices(closes)} if closes else {}, today="2026-01-02")
    assert (value(a["totals"]["value"]), value(a["totals"]["weight"])) == (0, None) and a["totals"]["weight"]["withheld"]


def test_the_page_opens_when_a_price_was_0_all_year():
    days = [(date(2026, 1, 1) + timedelta(days=i)).isoformat() for i in range(400)]
    hist = {"AAA": prices({d: 0 if i else 5 for i, d in enumerate(days)}), "BBB": prices({d: 100 + i % 7 for i, d in enumerate(days)})}
    a = answer([trade(days[0], "AAA", "BUY", 1, 5), trade(days[0], "BBB", "BUY", 1, 100)], hist)
    assert holding(a, "AAA")["from_high"] == {"value": None, "withheld": "Its price was 0 all year."} and value(holding(a, "AAA")["high_52w"]) == 0


def test_a_benchmark_younger_than_the_first_deposit_says_so():
    trades = [cash_row("2025-01-01", "DEPOSIT", 3000.0), trade("2025-12-01", "AAA", "BUY", 10, 100)]
    a = portfolio_answer(view(trades, {"AAA": prices({"2025-12-01": 100}), "NEW": prices({"2025-06-01": 50})}, today="2026-05-01"), ("NEW",))
    assert a["same_money"]["NEW"]["value"]["missing"] == "The prices of NEW start after your first entry."


def test_nothing_held_has_no_weight_and_nothing_lost_has_no_dates():
    a = answer([trade("2026-01-01", "AAA", "BUY", 1, 100), trade("2026-01-02", "AAA", "SELL", 1, 110)], {"AAA": prices({"2026-01-01": 100, "2026-01-02": 110})})
    assert a["holdings"] == [] and (value(a["totals"]["value"]), value(a["totals"]["weight"])) == (0, None)
    assert (value(a["falls"]["investments"]), a["falls"]["investments_from"], a["falls"]["investments_to"]) == (0, "", "")


# ---------- cash and income ----------
def test_a_recorded_dividend_counts_in_the_gain_and_replaces_the_estimate():
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), cash_row("2026-01-02", "DIVIDEND", 12.0, "AAA")]
    a = answer(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-03": 100}, divs=[("2026-01-02", 1.5)])})
    s = a["summary"]
    assert value(s["income"]) == pytest.approx(12) and value(s["total"]["amount"]) == pytest.approx(12)
    assert value(a["methods"]["time"]) == pytest.approx(0.012)                       # 12 on 1,000
    assert value(s["unrecorded_dividends"]) == 0 and value(holding(a, "AAA")["income"]) == pytest.approx(12)     # the 15.00 estimate is dropped


def test_deposits_turn_on_cash_tracking():
    # 1,000 in, 600 of it buys 6 shares at 100, the price rises to 110: holdings 660 + cash 400, then 100 taken out.
    trades = [cash_row("2026-01-01", "DEPOSIT", 1000.0), trade("2026-01-01", "AAA", "BUY", 6, 100), cash_row("2026-01-03", "WITHDRAW", 100.0)]
    v = view(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 110, "2026-01-03": 110})})
    a, b = portfolio_answer(v), v.book
    s = a["summary"]
    assert value(a["cash"]["value"]) == pytest.approx(300) and value(s["value"]) == pytest.approx(960)
    assert value(s["net_invested"]) == pytest.approx(900) and value(s["total"]["amount"]) == pytest.approx(60)
    assert value(s["unrealized"]["amount"]) == pytest.approx(60)
    assert value(a["methods"]["time"]) == pytest.approx(0.10)                        # the holdings alone: 600 grew to 660
    assert value(a["methods"]["time_with_cash"]) == pytest.approx(0.06)              # 60 earned on the whole 1,000; the withdrawal changes nothing
    assert [x - 1 for x in b.level] == pytest.approx([0, 0.10, 0.10])
    assert value(row(a["allocation"]["groups"]["kind"]["value"], "Cash")["amount"]) == pytest.approx(300) and not b.unmatched
    assert (value(holding(a, "AAA")["low_52w"]), value(holding(a, "AAA")["high_52w"])) == (100, 110)


def test_a_buy_the_cash_cannot_cover_counts_as_a_deposit_that_day():
    # Cash is kept per currency: 1,000 THB cannot pay for a $100 share, so the $100 (3,000 THB) is a deposit made that day.
    trades = [cash_row("2026-01-01", "DEPOSIT", 1000.0, currency="THB"), trade("2026-01-01", "AAA", "BUY", 1, 100),
              trade("2026-01-02", "AAA", "SELL", 1, 100), trade("2026-01-03", "AAA", "BUY", 1, 100)]     # the sale pays for the next buy
    v = view(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-03": 100})}, base="THB")
    a = portfolio_answer(v)
    s = a["summary"]
    assert value(a["cash"]["value"]) == pytest.approx(1000) and a["cash"]["currencies"] == "THB"
    assert value(s["net_invested"]) == pytest.approx(4000) and value(s["value"]) == pytest.approx(4000)
    assert value(a["methods"]["time"]) == pytest.approx(0) and not v.book.unmatched
    assert value(s["cash_currency_gain"]) == pytest.approx(0) and v.book.cash_day == pytest.approx([1000, 3000 + 1000, 1000])


def test_balance_rows_true_the_cash_up_to_the_broker_statement():
    # Buy 10 at 100 (an unlogged 1,000 deposit), sell them at 110: the tracker now holds 1,100 of cash. The brokers
    # really hold 150 + 50, so 900 left the account without a row: a withdrawal booked on the day of the check.
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-02", "AAA", "SELL", 10, 110),
              cash_row("2026-01-03", "BALANCE", 150.0, broker="Dime"), cash_row("2026-01-03", "BALANCE", 50.0, broker="Webull")]
    v = view(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 110, "2026-01-03": 110})})
    a, rows = portfolio_answer(v), trades_answer(v)["rows"]
    s = a["summary"]
    assert v.book.cash_day == pytest.approx([0, 1100, 200])
    assert value(a["cash"]["value"]) == pytest.approx(200) and value(s["value"]) == pytest.approx(200)
    assert value(s["net_invested"]) == pytest.approx(100)
    assert value(s["total"]["amount"]) == pytest.approx(100) and value(s["realized"]) == pytest.approx(100)    # the gain is untouched by the true-up
    assert value(a["methods"]["time"]) == pytest.approx(0.10)
    assert [(t["date"], t["action"], value(t["amount"])) for t in rows if t["inferred"]] == [("2026-01-03", "WITHDRAW", pytest.approx(900))]
    assert not any(t["action"] == "BALANCE" for t in rows)


def test_a_broker_keeps_its_last_stated_balance_until_its_next_row():
    # Dime is typed in by hand on day 2 (150); Webull is read every day (50, then 30). Each check uses Dime's 150 as it stands.
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-02", "AAA", "SELL", 10, 110),
              cash_row("2026-01-02", "BALANCE", 150.0, broker="Dime"), cash_row("2026-01-02", "BALANCE", 50.0, broker="Webull"),
              cash_row("2026-01-03", "BALANCE", 30.0, broker="Webull")]
    b = book(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 110, "2026-01-03": 110})})
    assert b.cash_day == pytest.approx([0, 200, 180])
    assert [(t["date"], t["action"], t["amount"]) for t in b.trades if t.get("inferred")] == [
        ("2026-01-02", "WITHDRAW", pytest.approx(900)), ("2026-01-03", "WITHDRAW", pytest.approx(20))]
    assert b.value[-1] - b.invested[-1] == pytest.approx(100)


def test_a_balance_above_the_tracked_cash_is_a_deposit_and_only_touches_its_own_currency():
    trades = [cash_row("2026-01-01", "DEPOSIT", 1000.0, currency="THB"), trade("2026-01-01", "AAA", "BUY", 1, 100),
              cash_row("2026-01-02", "BALANCE", 40.0, broker="Webull")]
    a = answer(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 100})}, base="THB")
    s = a["summary"]
    assert value(a["cash"]["value"]) == pytest.approx(1000 + 40 * 30) and a["cash"]["currencies"] == "THB + USD"   # the baht are left alone
    assert value(s["net_invested"]) == pytest.approx(1000 + 3000 + 1200) and value(s["total"]["amount"]) == pytest.approx(0)


def test_a_currency_move_on_cash_is_shown_as_its_own_gain():
    # $100 sits in cash while the dollar goes from 30 to 33 THB: 300 THB of gain that no holding earned.
    trades = [cash_row("2026-01-01", "DEPOSIT", 200.0), trade("2026-01-01", "AAA", "BUY", 1, 100)]
    a = answer(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 100})}, base="THB", fx={"2026-01-01": 30.0, "2026-01-02": 33.0})
    s = a["summary"]
    assert value(s["total"]["amount"]) == pytest.approx(600) and value(s["unrealized"]["amount"]) == pytest.approx(300)
    assert value(s["cash_currency_gain"]) == pytest.approx(300)


def test_total_gain_is_the_sum_of_its_parts_with_a_currency_gain_on_cash():
    # Day 1 (30 THB/USD): 300 USD in; buy 2 at 100 plus 2 fee (202), cash 98.
    # Day 2 (30): interest 2, dividend 4, account fee 5: cash 99.
    # Day 3 (33): cash gain 99 x 3 = 297.   Day 4 (33): sell 1 at 120 less 1 fee (119): cash 218.
    # Day 5 (36): cash gain 218 x 3 = 654. Price 110.
    trades = [cash_row("2026-01-01", "DEPOSIT", 300.0), trade("2026-01-01", "AAA", "BUY", 2, 100, fee=2),
              cash_row("2026-01-02", "INTEREST", 2.0), cash_row("2026-01-02", "DIVIDEND", 4.0, "AAA"), cash_row("2026-01-02", "FEE", 5.0),
              trade("2026-01-04", "AAA", "SELL", 1, 120, fee=1)]
    hist = {"AAA": prices({"2026-01-01": 100, "2026-01-04": 120, "2026-01-05": 110})}
    s = answer(trades, hist, base="THB", fx={"2026-01-01": 30.0, "2026-01-03": 33.0, "2026-01-05": 36.0})["summary"]
    assert value(s["value"]) == pytest.approx(110 * 36 + 218 * 36)                   # 11,808
    assert value(s["net_invested"]) == pytest.approx(300 * 30)                       # 9,000
    assert value(s["unrealized"]["amount"]) == pytest.approx(110 * 36 - 101 * 30)    # 930
    assert value(s["realized"]) == pytest.approx(119 * 33 - 101 * 30)                # 897
    assert value(s["income"]) == pytest.approx((2 + 4) * 30)                         # 180
    assert value(s["account_fees"]) == pytest.approx(5 * 30)                         # 150
    assert value(s["cash_currency_gain"]) == pytest.approx(297 + 654)                # 951
    assert value(s["total"]["amount"]) == pytest.approx(930 + 897 + 180 - 150 + 951)     # 2,808 = 11,808 - 9,000


def test_a_dividend_belongs_to_its_holdings_portfolio_and_cash_to_the_total_only():
    # Stocks: 10 AAA at 100, flat, paid 12. Funds: 1 BBB at 50, flat. Interest of 3 has no ticker.
    trades = [cash_row("2026-01-01", "DEPOSIT", 2000.0), trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-01", "BBB", "BUY", 1, 50),
              cash_row("2026-01-02", "DIVIDEND", 12.0, "AAA"), cash_row("2026-01-02", "INTEREST", 3.0)]
    hist = {"AAA": prices({"2026-01-01": 100, "2026-01-02": 100}), "BBB": prices({"2026-01-01": 50, "2026-01-02": 50})}
    d = desk(trades, hist, placed={"AAA": "Stocks", "BBB": "Funds"}, order=["Stocks", "Funds"])
    stocks = portfolio_answer(d.view("USD", "average", "Stocks"))["summary"]
    assert value(stocks["value"]) == pytest.approx(1000) and value(stocks["net_invested"]) == pytest.approx(1000 - 12)
    assert value(stocks["total"]["amount"]) == pytest.approx(12) and value(stocks["income"]) == pytest.approx(12)
    assert value(portfolio_answer(d.view("USD", "average", "Funds"))["summary"]["total"]["amount"]) == pytest.approx(0)
    total = portfolio_answer(d.view("USD", "average"))["summary"]
    assert value(total["total"]["amount"]) == pytest.approx(15) and value(total["value"]) == pytest.approx(2015)


# ---------- against the index ----------
def test_the_row_of_cash_stands_beside_the_portfolios_whichever_is_chosen():
    trades = [cash_row("2026-01-01", "DEPOSIT", 3000.0), trade("2026-01-02", "AAA", "BUY", 10, 100)]
    d = desk(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 100})}, placed={"AAA": "Growth"}, order=["Growth"])
    total, growth = (portfolio_answer(d.view("USD", "average", name)) for name in ("Total", "Growth"))
    assert (value(total["cash_row"]["value"]), value(total["cash_row"]["share"])) == (2000, pytest.approx(2 / 3))
    assert growth["cash_row"] == total["cash_row"] and growth["cash"] is None      # no portfolio has cash of its own


def test_selling_part_of_a_winner_takes_the_same_money_out_of_the_index():
    # 1,000 buys 10 index units at 100. Selling 4 shares at 200 takes 800, which is 8 units: 2 left, worth 300 at 150.
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-02", "AAA", "SELL", 4, 200)]
    hist = {"AAA": prices({"2026-01-01": 100, "2026-01-02": 200, "2026-01-03": 200}), "SPY": prices({"2026-01-01": 100, "2026-01-03": 150})}
    index = holding(answer(trades, hist), "AAA")["index"]
    assert value(index["value"]) == pytest.approx(300)
    assert value(index["gain"]) == pytest.approx(300 + 800 - 1000)                   # 100
    assert value(index["ahead"]["amount"]) == pytest.approx(1000 - 100)              # the holding gained 400 + 600
    assert value(index["ahead"]["pct"]) == pytest.approx(0.9)                        # 900 on 1,000 spent


def test_a_sale_worth_more_than_the_index_position_empties_it_and_no_further():
    # The index position is worth 1,000 when 1,600 is taken out: it is emptied, and the other 600 is not taken.
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-02", "AAA", "SELL", 8, 200)]
    hist = {"AAA": prices({"2026-01-01": 100, "2026-01-02": 200, "2026-01-03": 200}), "SPY": prices({"2026-01-01": 100, "2026-01-03": 150})}
    v = view(trades, hist)
    a = portfolio_answer(v)
    index = holding(a, "AAA")["index"]
    assert value(index["value"]) == 0 and value(index["gain"]) == pytest.approx(0)   # put in 1,000, took out 1,000
    assert value(index["ahead"]["amount"]) == pytest.approx(1000)                    # the holding: 800 realized + 200 unrealized
    assert value(a["same_money"]["SPY"]["value"]) == 0 and min(v.index("SPY").value) >= 0
    assert value(lots_answer(v)["lots"][0]["index"]["amount"]) == pytest.approx(1000)     # the one purchase, the same rule


# ---------- expected dividends ----------
def test_the_twelve_dividend_months_add_up_to_the_year():
    # Today is 10 Mar 2024. Paid 29 Feb 2024 (due 28 Feb 2025, the last column) and 5 Mar 2024 (due 5 Mar 2025:
    # this month next year, so it goes in the first column).
    trades = [trade("2024-01-02", "AAA", "BUY", 10, 100)]
    hist = {"AAA": prices({"2024-01-02": 100}, divs=[("2024-02-29", 1.0), ("2024-03-05", 2.0)])}
    income = answer(trades, hist, fx={"2024-01-01": 30.0}, today="2024-03-10")["income"]
    months = {m["name"]: value(m["value"]) for m in income["months"]}
    assert len(months) == 12 and (months["2024-03"], months["2025-02"]) == (pytest.approx(20), pytest.approx(10))
    assert sum(months.values()) == pytest.approx(value(income["annual"])) == pytest.approx(30)
    assert [p["date"] for p in income["calendar"]] == ["2025-02-28", "2025-03-05"]


def test_the_book_has_one_entry_for_every_calendar_day():
    b = book([trade("2026-01-01", "AAA", "BUY", 1, 100)], {"AAA": prices({"2026-01-01": 100})}, today="2026-01-10")
    assert b.dates == [(date(2026, 1, 1) + timedelta(days=i)).isoformat() for i in range(10)]


# ---------- small rules that a slip would change without any total noticing ----------
@pytest.mark.parametrize("newest, old", [("2026-01-06", False), ("2026-01-05", True)])
def test_a_price_is_called_old_when_it_is_more_than_four_days_old(newest, old):
    a = answer([trade("2026-01-01", "AAA", "BUY", 10, 100)], {"AAA": prices({"2026-01-01": 100, newest: 110})}, today="2026-01-10")
    assert holding(a, "AAA")["price_old"] is old


@pytest.mark.parametrize("session", ["pre", "post", None])
def test_a_price_from_outside_the_trading_hours_is_said_to_be_one(session):
    a = answer([trade("2026-01-01", "AAA", "BUY", 10, 100)], {"AAA": {**prices({"2026-01-01": 100, "2026-01-06": 110}), "session": session}})
    assert holding(a, "AAA")["session"] == session
    assert holding(answer([trade("2026-01-01", "AAA", "BUY", 10, 100)], {"AAA": prices({"2026-01-01": 100})}), "AAA")["session"] is None


def test_the_highest_value_in_a_year_leaves_out_an_older_peak():
    a = answer([trade("2024-06-03", "AAA", "BUY", 10, 100)], {"AAA": prices({"2024-06-03": 100, "2024-07-01": 300, "2024-08-01": 90, "2026-03-02": 150, "2026-06-01": 120})})
    assert (value(a["summary"]["highest"]), value(a["summary"]["highest_1y"])) == (3000, 1500)


def test_companies_run_from_the_largest_gain_to_the_largest_loss():
    trades = [trade("2026-01-01", ticker, "BUY", 1, 100) for ticker in ("AAA", "BBB", "CCC")]
    a = answer(trades, {ticker: prices({"2026-01-01": 100, "2026-01-02": close}) for ticker, close in (("AAA", 90), ("BBB", 150), ("CCC", 110))})
    assert [(c["id"], value(c["gain"])) for c in a["companies"]] == [("BBB", 50), ("CCC", 10), ("AAA", -10)]


def test_a_chart_kept_for_one_benchmark_is_not_the_answer_for_another():
    v = view([trade("2026-01-01", "AAA", "BUY", 1, 100)], {t: prices({"2026-01-01": 100, "2026-01-02": 110}) for t in ("AAA", "SPY", "QQQ")})
    drawn = lambda *funds: [ln["id"] for ln in v.desk.answer("/api/series", v, "return", "ALL", "simple", funds)["lines"]]
    assert (drawn("SPY"), drawn("QQQ"), drawn("SPY", "QQQ")) == (["me", "SPY"], ["me", "QQQ"], ["me", "SPY", "QQQ"])


def test_the_chart_of_a_price_can_show_any_holding_with_its_own_trades():
    trades = [trade("2026-01-01", "AAA", "BUY", 1, 100), trade("2026-01-02", "BBB", "BUY", 2, 50), trade("2026-01-03", "AAA", "SELL", 1, 90), trade("2026-01-03", "NONE", "BUY", 1, 7)]
    v = view(trades, {"AAA": prices({"2026-01-01": 100, "2026-01-02": 120, "2026-01-03": 90}), "BBB": prices({"2026-01-01": 50}), "SPY": prices({"2026-01-01": 500})})
    drawn = lambda kind, ticker: v.desk.answer("/api/series", v, kind, "ALL", "simple", ("SPY",), ticker)
    price, fall = drawn("index", "AAA"), drawn("index_fall", "AAA")
    assert [(ln["id"], ln["values"]) for ln in price["lines"]] == [("AAA", [100, 120, 90])] and fall["lines"][0]["values"] == pytest.approx([0, 0, -0.25])
    assert price["marks"] == fall["marks"] == [{"date": "2026-01-01", "action": "BUY"}, {"date": "2026-01-03", "action": "SELL"}]       # AAA was sold, and is still there to look at
    assert [ln["id"] for ln in drawn("index", "")["lines"]] == ["SPY"] and len(drawn("index", "")["marks"]) == 4                       # all trades, on the index
    assert (drawn("index", "NONE")["withheld"], drawn("index", "NONE")["lines"]) == ("No price history was found for it.", [])


def test_transactions_say_which_row_of_the_sheet_they_come_from_and_which_rows_gave_none():
    typed = lambda n, **cells: {"row": n, "cells": cells}
    trades = [{**cash_row("2026-01-01", "DEPOSIT", 500), "sheet": typed(2, Date="2026-01-01", Action="Deposit", Price="500")},
              {**trade("2026-01-02", "AAA", "BUY", 1, 100), "sheet": typed(3, Date="2026-01-02", Ticker="AAA", Action="Buy")},
              {**cash_row("2026-01-03", "BALANCE", 350, broker="Dime"), "sheet": typed(5, Date="2026-01-03", Action="Balance", Price="350")},
              cash_row("2026-01-04", "BALANCE", 350, broker="Webull")]                                    # one the app read from the broker itself
    d = desk(trades, {"AAA": prices({"2026-01-01": 100})}, placed={"AAA": "One"}, order=["One"])
    d.unused = [{**typed(4, Date="2026-01-02", Action="Transfer"), "why": "nobody knows it."}]
    a = trades_answer(d.view("USD", "average"))
    assert [(r["action"], r["sheet"] and r["sheet"]["row"], r["inferred"]) for r in a["rows"]] == [("DEPOSIT", None, True), ("WITHDRAW", None, True), ("BUY", 3, False), ("DEPOSIT", 2, False)]
    assert [(o["row"], o["check"]) for o in a["others"]] == [(5, True), (4, False)] and a["others"][1]["why"] == "nobody knows it."
    assert trades_answer(d.view("USD", "average", "One"))["others"] == []                                # they belong to no portfolio


def test_a_holding_kept_at_two_brokers_is_split_between_them():
    trades = [trade("2026-01-01", "AAA", "BUY", 3, 100, broker="Dime"), trade("2026-01-01", "AAA", "BUY", 1, 100, broker="Webull"), trade("2026-01-01", "BBB", "BUY", 1, 100, broker="Webull")]
    groups = answer(trades, {t: prices({"2026-01-01": 100}) for t in ("AAA", "BBB")})["allocation"]["groups"]["broker"]["value"]
    assert [(g["id"], value(g["amount"]), value(g["share"]), [(p["id"], value(p["amount"]), value(p["share"])) for p in g["parts"]]) for g in groups] == [
        ("Dime", 300, 0.6, [("AAA", 300, 0.6)]), ("Webull", 200, 0.4, [("AAA", 100, 0.2), ("BBB", 100, 0.2)])]


def test_fair_value_is_set_against_the_holdings_that_have_a_model_only():
    """AAA is worth 1,200 and its model says 50% more than its price; BBB, worth 800, has no model."""
    trades = [trade("2026-01-01", "AAA", "BUY", 10, 100), trade("2026-01-01", "BBB", "BUY", 8, 100)]
    d = desk(trades, {"AAA": prices({"2026-01-01": 120}), "BBB": prices({"2026-01-01": 100})})
    d.fair, d.fair_as_of = {"AAA": {"fair": 180.0, "price": 120.0}}, "2026-01-01"
    f = portfolio_answer(d.view("USD", "average"))["fair"]
    assert {k: value(f[k]) for k in ("covered", "value", "gap", "coverage")} == pytest.approx({"covered": 1200, "value": 1800, "gap": 0.5, "coverage": 0.6})


def test_a_model_without_the_share_price_still_says_what_it_is_worth():
    d = desk([trade("2026-01-01", "AAA", "BUY", 10, 100)], {"AAA": prices({"2026-01-01": 120})})
    d.fair = {"AAA": {"fair": 180.0, "price": None}}
    a, lost = portfolio_answer(d.view("USD", "average")), {"value": None, "missing": "The share price could not be read."}
    (row,) = a["holdings"]
    assert row["fair_price"] == {"value": 180.0, "estimate": True} and row["share_price"] == row["fair_gap"] == row["fair_value"] == lost and value(a["fair"]["coverage"]) == 0
