"""The rules that always hold (docs/vaultchart/spec.md 11.4): both fixtures keep them, and each of them can fail."""
import csv
import re
import subprocess
import sys
from datetime import date, timedelta

import pytest

from scripts.charts import answers, check_ledger, reconcile
from .test_fixture import FIXTURES, ROOT, fixture_env


# ---------- the fixtures keep every rule, and the printout names nothing ----------
def column(name, file, heading):
    path = FIXTURES / name / file
    return {row[heading] for row in csv.DictReader(path.read_text(encoding="utf-8-sig").splitlines()) if row[heading]} if path.exists() else set()


@pytest.mark.parametrize("name", ["main", "short"])
def test_a_fixture_keeps_every_rule_and_the_printout_names_nothing(name):
    run = subprocess.run([sys.executable, "-m", "scripts.charts.check_ledger"], cwd=ROOT, env=fixture_env(name), capture_output=True, text=True, encoding="utf-8")
    out = run.stdout + run.stderr
    lines = [line for line in run.stdout.splitlines() if not line.startswith(" ")]      # the indented line is the loading time
    assert run.returncode == 0, out
    assert len(lines) == 3 + len(check_ledger.RULES) and all(line.startswith("pass  ") for line in lines), out
    for word in column(name, "ledger.csv", "Ticker") | {"SPY", "QQQ"} | column(name, "portfolios.csv", "Portfolio"):
        assert not re.search(rf"(?<![\w.]){re.escape(word)}(?![\w])", out), word
    # an amount is made of digits, and only the three budgets print any
    assert not any(c.isdigit() for line in lines[3:] for c in line), out
    assert all(re.search(r"\(\d+\.\d+ (s|ms|kB) of \d+ (s|ms|kB)\)$", line) for line in lines[:3]), out


# ---------- a small invented ledger ----------
def day(n):
    return (date(2026, 1, 1) + timedelta(days=n)).isoformat()


def trade(n, ticker, action, qty, price):
    return {"date": day(n), "ticker": ticker, "action": action, "qty": qty, "price": price, "fee": 1.0, "currency": "USD", "broker": "Test"}


def cash(n, action, amount, ticker=""):
    return {"date": day(n), "ticker": ticker, "action": action, "qty": 0.0, "price": 0.0, "fee": 0.0, "amount": amount, "currency": "USD", "broker": ""}


def prices(start, divs=()):
    """A price for each of 220 days that wobbles upward, so there are falls to measure."""
    return {"currency": "USD", "closes": {day(n): start + n / 10 + (n % 7) for n in range(220)}, "splits": [], "divs": list(divs)}


def small_desk():
    """Two holdings in two portfolios, a partial sale, a dividend, a fee and cash, over seven months."""
    hist = {"AAA": prices(100, divs=[(day(60), 1.0), (day(150), 1.0)]), "BBB": prices(50), "SPY": prices(500), "QQQ": prices(400),
            "THB=X": {"currency": "THB", "closes": {day(0): 32.0, day(100): 34.0}, "splits": [], "divs": []}}
    trades = [cash(0, "DEPOSIT", 5000), trade(0, "AAA", "BUY", 10, 100), trade(20, "BBB", "BUY", 20, 55), cash(61, "DIVIDEND", 10, "AAA"),
              trade(90, "AAA", "SELL", 4, 118), cash(120, "FEE", 7), trade(130, "AAA", "BUY", 2, 120)]
    sheet = {"ok": True, "at": 0.0, "error": "", "latest_trade": day(130), "read_on": day(219)}
    return answers.Desk(trades=trades, hist=hist, today=day(219), placed={"AAA": "Stocks", "BBB": "Funds"}, order=["Stocks", "Funds"], sheet=sheet)


def found(desk, words):
    """The problems one rule finds."""
    return check_ledger.checked(desk, dict(check_ledger.RULES)[words])


def total_view(desk):
    return desk.view("THB", "average")


def total_answer(desk):
    """The kept answer of /api/portfolio, which a test can spoil before the rules read it."""
    return check_ledger.portfolio(desk, "THB", "average")


def failed_only_in_baht_average(problems):
    return [p.where for p in problems] == ["THB average"] and not problems[0].error


def test_the_small_ledger_keeps_every_rule():
    assert {words: problems for words, problems in check_ledger.rules(small_desk()) if problems} == {}


def test_a_sale_of_something_never_bought_needs_no_portfolio():
    desk = small_desk()
    desk.trades.append(trade(100, "CCC", "SELL", 1, 10))
    desk.hist["CCC"] = prices(10)
    assert found(desk, check_ledger.ONE_PORTFOLIO) == []


@pytest.mark.parametrize("ticker, n, later", [("CCC", 0, None), ("BBB", 0, None), ("AAA", 0, 10)])
def test_a_sale_before_the_first_purchase_is_no_fault_of_the_replay(ticker, n, later):
    """Of something never bought, or bought only later."""
    desk = small_desk()
    move = lambda t: {**t, "date": (date.fromisoformat(t["date"]) + timedelta(days=5)).isoformat()} if t["date"] == day(0) else t
    desk.trades[:] = [trade(n, ticker, "SELL", 1, 10), *map(move, desk.trades)]
    desk.hist["CCC"] = prices(10)
    assert found(desk, check_ledger.NEVER_NEGATIVE) == []


# ---------- and each rule can fail ----------
def test_a_total_value_that_is_not_holdings_plus_cash_is_found():
    desk = small_desk()
    total_view(desk).book.value[-1] += 100
    assert failed_only_in_baht_average(found(desk, check_ledger.VALUE))


def test_a_portfolio_value_that_does_not_add_up_is_found():
    desk = small_desk()
    desk.view("THB", "average", "Funds").book.value[-1] += 100
    assert failed_only_in_baht_average(found(desk, check_ledger.PORTFOLIOS))


def test_a_holding_in_no_portfolio_is_found():
    desk = small_desk()
    desk.order.remove("Funds")
    assert "BBB is in 0 portfolios" in found(desk, check_ledger.ONE_PORTFOLIO)[0].detail


def test_a_total_gain_that_is_not_the_sum_of_its_kinds_is_found():
    desk = small_desk()
    total_view(desk).book.account_fees += 50                # a fee the value never paid
    assert failed_only_in_baht_average(found(desk, check_ledger.TOTAL_GAIN))


def test_parts_that_do_not_add_up_to_the_total_gain_are_found():
    desk = small_desk()
    total_answer(desk)["summary"]["from_prices"]["value"] += 1
    assert failed_only_in_baht_average(found(desk, check_ledger.PARTS))


def test_a_holding_whose_gain_is_off_is_found():
    desk = small_desk()
    total_view(desk).book.holdings["AAA"].realized += 10
    assert failed_only_in_baht_average(found(desk, check_ledger.HOLDING_GAINS))


def test_a_dividend_month_that_is_off_is_found():
    desk = small_desk()
    total_answer(desk)["income"]["months"][0]["value"]["value"] += 1
    assert failed_only_in_baht_average(found(desk, check_ledger.MONTHS))


def test_a_quantity_below_zero_in_the_middle_of_the_history_is_found():
    desk = small_desk()
    h = total_view(desk).book.holdings["AAA"]
    h.worths[50] = -h.worths[50]                            # one day only; the end is untouched
    problems = found(desk, check_ledger.NEVER_NEGATIVE)
    assert failed_only_in_baht_average(problems) and day(50) in problems[0].detail


def test_shares_the_ledger_does_not_show_on_one_day_are_found():
    desk = small_desk()
    total_view(desk).book.holdings["AAA"].worths[100] *= 2  # 6 shares are held that day, not 12
    assert day(100) in found(desk, check_ledger.NEVER_NEGATIVE)[0].detail


def test_cash_below_zero_on_one_day_is_found():
    desk = small_desk()
    total_view(desk).book.cash_day[40] = -5.0
    assert failed_only_in_baht_average(found(desk, check_ledger.NEVER_NEGATIVE))


def test_a_lot_with_a_share_too_many_is_found():
    desk = small_desk()
    total_view(desk).book.lots[0].left += 1
    assert failed_only_in_baht_average(found(desk, check_ledger.LOTS))


def test_cost_bases_that_disagree_on_value_are_found():
    desk = small_desk()
    desk.view("THB", "fifo").book.value[-1] += 10
    assert [p.where for p in found(desk, check_ledger.COST_BASES)] == ["THB both cost bases"]


def test_a_whole_period_gain_unlike_the_headline_is_found():
    desk = small_desk()
    next(p for p in total_answer(desk)["periods"] if p["id"] == "ALL")["gain"]["value"] += 1
    assert failed_only_in_baht_average(found(desk, check_ledger.WHOLE_PERIOD))


def test_a_fall_smaller_than_what_the_period_lost_is_found():
    desk = small_desk()
    month = next(p for p in total_answer(desk)["periods"] if p["id"] == "1M")
    month["returns"]["time"]["value"] = month["risk"]["fall_now"]["value"] - 0.01
    assert failed_only_in_baht_average(found(desk, check_ledger.FALLS))


def test_a_deepest_fall_that_is_less_than_the_fall_now_is_found():
    desk = small_desk()
    risk = next(p for p in total_answer(desk)["periods"] if p["id"] == "1M")["risk"]
    assert risk["fall_now"]["value"] < -0.01
    risk["fall"]["value"] = 0.0
    assert failed_only_in_baht_average(found(desk, check_ledger.FALLS))


def test_a_fall_where_nothing_was_held_is_found():
    desk = small_desk()
    next(p for p in total_answer(desk)["periods"] if p["id"] == "1M")["returns"]["time"] = {"value": None, "withheld": "No."}
    assert failed_only_in_baht_average(found(desk, check_ledger.FALLS))


def test_a_chart_that_ends_away_from_the_table_is_found(monkeypatch):
    run = answers.run
    monkeypatch.setattr(answers, "run", lambda *args: [None if x is None else x + 0.01 for x in run(*args)])
    assert len(found(small_desk(), check_ledger.CHARTS)) == 4            # both currencies, both cost bases


@pytest.mark.parametrize("figure", ["fall", "fall_now"])
def test_a_chart_of_the_fall_that_starts_from_another_high_than_the_figures_is_found(figure):
    desk = small_desk()
    next(p for p in total_answer(desk)["periods"] if p["id"] == "1M")["risk"][figure]["value"] -= 0.01
    assert failed_only_in_baht_average(found(desk, check_ledger.CHARTS))


def test_a_year_that_leaves_a_fee_out_is_found():
    desk = small_desk()
    trades = total_view(desk).book.trades
    trades[:] = [t for t in trades if t["action"] != "FEE"]
    assert failed_only_in_baht_average(found(desk, check_ledger.YEARS))


def test_weights_that_do_not_add_up_to_one_are_found():
    desk = small_desk()
    total_answer(desk)["holdings"][0]["weight"]["value"] += 0.1
    assert failed_only_in_baht_average(found(desk, check_ledger.SHARES))


def test_a_figure_marked_withheld_that_still_has_a_value_is_found():
    desk = small_desk()
    total_answer(desk)["summary"]["value"]["withheld"] = "No."
    assert failed_only_in_baht_average(found(desk, check_ledger.CONTRACT))


def test_a_figure_that_is_not_a_number_is_found():
    desk = small_desk()
    total_answer(desk)["summary"]["highest"]["value"] = float("nan")
    assert failed_only_in_baht_average(found(desk, check_ledger.FINITE))


# ---------- what is printed ----------
def test_a_failing_rule_prints_how_many_and_where_but_no_name_or_amount(capsys):
    desk = small_desk()
    desk.order.remove("Funds")
    assert check_ledger.report(desk) is False
    out = capsys.readouterr().out
    assert f"FAIL  {check_ledger.ONE_PORTFOLIO} (4 of 4 failed: THB average, THB fifo, USD average, USD fifo)\n" in out
    assert not any(word in out for word in ("AAA", "BBB", "Funds", "Stocks"))


def test_a_crash_inside_a_rule_prints_only_its_type(capsys, monkeypatch):
    def crash(view):
        raise ValueError("AAA is worth 12345.67")

    monkeypatch.setattr(answers, "lots_answer", crash)
    assert check_ledger.report(small_desk()) is False
    out, err = capsys.readouterr()
    assert "error: ValueError" in out and not err
    assert not any(word in out for word in ("AAA", "12345", "Traceback", "worth"))


def test_a_sheet_that_cannot_be_read_stops_the_check_without_saying_why(capsys, monkeypatch):
    from scripts.charts import __main__ as app
    monkeypatch.setattr(app, "sync_sheet", lambda force: {"ok": False, "error": "https://example.test/secret"})
    assert check_ledger.main([]) == 1
    out = capsys.readouterr().out
    assert "could not be read" in out and "secret" not in out


# ---------- reconcile.py ----------
def test_reconcile_prices_what_is_held_in_its_own_currency():
    hist = {"AAA": {"currency": "USD", "closes": {day(0): 100, day(5): 130, day(9): 500}, "splits": [(day(3), 2.0)], "divs": []},
            "T80.BK": None,                                  # no price history: valued at the last trade
            "THB=X": {"currency": "THB", "closes": {day(0): 32.0}, "splits": [], "divs": []}}
    dr = {**trade(1, "T80.BK", "BUY", 100, 20), "currency": "THB"}
    trades = [trade(0, "AAA", "BUY", 3, 100), dr, trade(4, "AAA", "SELL", 1, 60)]
    # AAA: 3 shares are 6 after the split, 5 after the sale; its price on day 6 is the close of day 5, in dollars
    assert sorted(reconcile.holdings_at(trades, hist, day(6))) == [("THB", 100.0, pytest.approx(20.0)), ("USD", 5.0, pytest.approx(130.0))]
    assert reconcile.holdings_at([], hist, day(6)) == []


# ---------- ledgers on which the app breaks a rule ----------
def one_share(rows, closes, last):
    """A Desk of one holding, AAA, with the price the same from each given day on."""
    flat = {"currency": "USD", "closes": {day(0): 100}, "splits": [], "divs": []}
    hist = {"AAA": {**flat, "closes": {day(n): c for n, c in closes.items()}}, "SPY": flat, "QQQ": flat,
            "THB=X": {"currency": "THB", "closes": {day(0): 32.0}, "splits": [], "divs": []}}
    return answers.Desk(trades=rows, hist=hist, today=day(last), placed={"AAA": "Stocks"}, order=["Stocks"])


def test_a_dividend_dated_before_the_first_purchase_still_belongs_to_its_holding():
    # 5 of dividend on day 0, 1 share bought at 100 on day 1, price unchanged: total gain 5, all of it AAA's
    desk = one_share([cash(0, "DIVIDEND", 5, "AAA"), {**trade(1, "AAA", "BUY", 1, 100), "fee": 0.0}], {0: 100}, 2)
    a = check_ledger.portfolio(desk, "USD", "average", "Stocks")
    assert a["summary"]["total"]["amount"]["value"] == pytest.approx(5)
    assert sum(r["total"]["amount"]["value"] for r in a["holdings"]) == pytest.approx(5)


def test_the_money_weighted_chart_ends_where_the_table_does_after_a_quick_double():
    # 100 in on day 0, 200 out on day 5, nothing left on day 100: 100 x = 200 x^(95/100), so x = 2^20 and r = 1,048,575
    desk = one_share([{**trade(0, "AAA", "BUY", 1, 100), "fee": 0.0}, {**trade(5, "AAA", "SELL", 1, 200), "fee": 0.0}], {0: 100, 5: 200}, 100)
    v = desk.view("USD", "average")
    table = next(p for p in check_ledger.portfolio(desk, "USD", "average")["periods"] if p["id"] == "ALL")["returns"]["money"]["value"]
    chart = check_ledger.last_of(check_ledger.series(desk, v, "return", "ALL", "money"), "me")
    assert chart == (None if table is None else pytest.approx(table))


def test_the_money_weighted_chart_draws_after_two_same_day_losses():
    # buy at 100 and sell at 90 on day 0, the same on day 2 (20 put in, all lost, nothing held), then buy and keep 1 share on day 4
    rows = [{**trade(n, "AAA", action, 1, price), "fee": 0.0}
            for n, action, price in ((0, "BUY", 100), (0, "SELL", 90), (2, "BUY", 100), (2, "SELL", 90), (4, "BUY", 100))]
    desk = one_share(rows, {0: 100}, 6)
    chart = check_ledger.series(desk, desk.view("USD", "average"), "return", "ALL", "money")
    # on day 6: 10x + 10x^(4/6) + 100x^(2/6) = 100 gives x = 1 + r between 0 and 1
    assert -1 < check_ledger.last_of(chart, "me") < 0
