"""The committed answers are the ones the reference script gives, and they match figures worked out by hand."""
import csv
import json
import runpy
from datetime import date, timedelta
from pathlib import Path

import pytest

MAIN = Path(__file__).parent / "fixtures/main"
SCRIPT = str(MAIN.parent / "expected.py")
EXPECTED = json.loads((MAIN / "expected.json").read_text(encoding="utf-8"))
TOTAL = EXPECTED["contexts"]["THB|average|Total"]
COLUMNS = "Date,Ticker,Action,Shares,Price,Commission,Currency,Broker,Note,Time".split(",")


def differences(a, b, path=""):
    if isinstance(a, dict) and isinstance(b, dict):
        return [x for k in a.keys() | b.keys() for x in differences(a.get(k, "missing"), b.get(k, "missing"), f"{path} > {k}")]
    if isinstance(a, float) and isinstance(b, float):       # the last digits depend on the machine
        return [] if a == pytest.approx(b, rel=1e-10, abs=1e-9) else [f"{path}: {a}, committed {b}"]
    return [] if a == b else [f"{path}: {a}, committed {b}"]


def small(tmp_path, rows, closes, last, *, symbols=None, portfolios=None, webull=None, webull_cash=None):
    """The script's answers for a small invented folder whose last day is `last`.

    rows: ledger lines in the order of COLUMNS. Columns left out at the end are blank, a blank currency is USD.
    closes: {ticker: close}, or {ticker: {date: the close from that day on}}. Left out, SPY and QQQ stand at 100
    and a dollar is 30 baht.
    symbols: {ticker: what to add in symbols.json}, such as splits. portfolios: {ticker: name}; left out, every
    ticker of the ledger is in `Mine`. webull, webull_cash: what those two files hold.
    """
    ledger = [dict(zip(COLUMNS, next(csv.reader([row])) + [""] * len(COLUMNS))) for row in rows]
    first = min(date.fromisoformat(r["Date"]) for r in ledger) - timedelta(days=30)
    closes = {"SPY": 100, "QQQ": 100, "THB=X": 30, **closes}
    if portfolios is None:
        portfolios = {r["Ticker"]: "Mine" for r in ledger if r["Ticker"]}

    def write(name, columns, lines):
        with open(tmp_path / name, "w", encoding="utf-8", newline="") as f:
            csv.writer(f, lineterminator="\n").writerows([columns, *lines])

    write("ledger.csv", COLUMNS, [[r[c] or ("USD" if c == "Currency" else "") for c in COLUMNS] for r in ledger])
    write("portfolios.csv", ["Ticker", "Portfolio"], portfolios.items())
    (tmp_path / "prices").mkdir(exist_ok=True)
    facts = {}
    for ticker, steps in closes.items():
        steps = {date.fromisoformat(d): c for d, c in steps.items()} if isinstance(steps, dict) else {first: steps}
        close, lines = steps[min(steps)], []
        for d in (first + timedelta(days=i) for i in range((last - first).days + 1)):
            close = steps.get(d, close)
            lines.append([d, close, close])
        write(f"prices/{ticker}.csv", ["date", "high", "close"], lines)
        facts[ticker] = {"currency": "USD", "market": "us", "kind": "EQUITY", **(symbols or {}).get(ticker, {})}
    facts["THB=X"].update(currency="THB", market="fx")
    for name, content in (("symbols", facts), ("webull", webull or {}), ("webull_cash", webull_cash or {})):
        (tmp_path / f"{name}.json").write_text(json.dumps(content), encoding="utf-8")
    return json.loads(runpy.run_path(SCRIPT, init_globals={"FOLDER": tmp_path, "LAST": last})["answers"]())


def test_the_script_gives_the_committed_answers():
    script = runpy.run_path(SCRIPT)
    assert differences(json.loads(script["answers"]()), EXPECTED) == []


def test_figures_worked_out_by_hand():
    """Plain arithmetic on ledger.csv, prices/ and symbols.json. One dollar is 32.84 baht on the last day."""
    usd = {"AAPL": (7.35 + 3.15 + 2.4 + 1.3) * 286.35, "NVDA": (4.25 * 4 - 6.5) * 55.42, "KO": 11.9 * 66, "TSLA": (1.85 - 0.6) * 358.9,
           "V": (2.6 - 1.1) * 337, "VT": (14.62 + 2.1) * 148}
    thb = {"AAPL80.BK": (640 + 310 - 260) * 28.75, "BTC-USD": 0.00845 * 97250 * 32.84, "DEMOEQ.BKFUND": (2150.5 + 905.25) * 13.4207}
    value = {**{t: v * 32.84 for t, v in usd.items()}, **thb}
    assert {k.removeprefix("row="): v for k, v in TOTAL["F028"].items() if k not in ("", "row=Cash")} == pytest.approx(value)
    assert TOTAL["F005"][""] == pytest.approx(sum(value.values()) + TOTAL["F125"][""])

    # 260 of AAPL80.BK sold out of 640 bought at 21.60 and 310 bought at 26.40.
    first, second, proceeds = 640 * 21.6 + 22.15, 310 * 26.4 + 13.7, 260 * 28.91 - 11.97
    realized = {basis: EXPECTED["contexts"][f"THB|{basis}|Total"]["F033"]["row=AAPL80.BK"] for basis in ("average", "fifo")}
    assert realized == pytest.approx({"average": proceeds - (first + second) * 260 / 950, "fifo": proceeds - first * 260 / 640})


# ---------------------------------------------------------------- one small portfolio for each rule

def contexts(answers, *names):
    """The USD contexts, `average` unless the name says otherwise."""
    return [answers["contexts"][f"USD|{name}" if "|" in name else f"USD|average|{name}"] for name in names]


def test_bought_and_sold_on_one_day_and_nothing_held_since(tmp_path):
    rows = ["2025-01-01,AAA,Buy,10,100", "2025-01-02,AAA,Buy,10,100", "2025-01-02,AAA,Sell,10,120",
            "2025-01-02,AAA,Sell,5,130", "2025-01-03,AAA,Sell,5,100"]
    for mine in contexts(small(tmp_path, rows, {"AAA": 100}, date(2026, 3, 1)), "Mine", "Total"):
        # 2 January: the 10 older shares went from 1,000 to 1,200. The 10 new ones cost 1,000 and became
        # 5 x 130 + 5 x 100 = 1,150. On 3 January nothing changed in price.
        assert mine["F154"]["period=ALL method=time"] == pytest.approx(1.2 * 1.15 - 1)
        assert mine["F154"]["period=1M method=time"] is None
        assert mine["F062"][""] == pytest.approx(10 * 120 + 5 * 130 + 5 * 100 - 20 * 100)


def test_rows_of_one_day_run_in_time_order_when_all_have_a_time(tmp_path):
    def realized(sale_time, buy_time):
        rows = ["2025-01-01,AAA,Buy,10,100", f"2025-01-02,AAA,Sell,10,120,,,,,{sale_time}", f"2025-01-02,AAA,Buy,10,110,,,,,{buy_time}"]
        return [c["F033"]["row=AAA"] for c in contexts(small(tmp_path, rows, {"AAA": 100}, date(2025, 1, 10)), "Mine", "fifo|Mine")]

    # Bought first, the average cost is (1,000 + 1,100) / 20 = 105. Sold first, it is still 100. FIFO sells the older 10 anyway.
    assert realized("15:00:00", "9:30") == pytest.approx([10 * (120 - 105), 10 * (120 - 100)])
    assert realized("15:00:00", "") == pytest.approx([10 * (120 - 100), 10 * (120 - 100)])


def test_sales_come_after_purchases_only_when_more_would_be_sold_than_held(tmp_path):
    def left(*rows):
        mine, = contexts(small(tmp_path, list(rows), {"AAA": 100}, date(2025, 1, 10)), "Mine")
        return mine["F029"]["row=AAA"], mine["F023"]["row=AAA"], mine["F033"]["row=AAA"]

    # Nothing is held at 09:00, so the sale waits for the purchase: 5 of the 10 are left.
    assert left("2025-01-02,AAA,Sell,5,110,,,,,09:00", "2025-01-02,AAA,Buy,10,100,,,,,10:00") == pytest.approx((5, 100, 5 * 10))
    # 10 held. 0.0000005 too many is rounding: all 10 go first, and the 4 bought at 90 are all that is left.
    assert left("2025-01-01,AAA,Buy,10,100", "2025-01-02,AAA,Sell,10.0000005,100", "2025-01-02,AAA,Buy,4,90") == pytest.approx((4, 90, 0), abs=1e-9)
    # 0.000002 too many is not: 14 are held first, at (1,000 + 360) / 14 on average.
    average = 1360 / 14
    assert left("2025-01-01,AAA,Buy,10,100", "2025-01-02,AAA,Sell,10.000002,100", "2025-01-02,AAA,Buy,4,90") == pytest.approx(
        (14 - 10.000002, average, 10.000002 * (100 - average)))


def test_a_trade_with_no_number_of_shares_is_ignored(tmp_path):
    rows = ["2025-01-01,AAA,Buy,,100,1", "2025-02-01,AAA,Buy,10,100,2", "2025-02-02,AAA,Sell,,150,4"]
    for mine in contexts(small(tmp_path, rows, {"AAA": 100}, date(2025, 2, 10)), "Mine", "Total"):
        assert mine["F240"] == {"row=2025-02-01|AAA|BUY|USD": 10 * 100 + 2}
        assert mine["F065"]["part=trade"] == 2
        assert "row=2025-02 method=time" in mine["F158"] and "row=2025-01 method=time" not in mine["F158"]


def test_only_the_shares_held_are_sold_with_their_part_of_the_commission(tmp_path):
    rows = ["2025-01-01,AAA,Buy,10,100", "2025-01-02,AAA,Sell,25,120,5"]
    mine, fifo, total = contexts(small(tmp_path, rows, {"AAA": 100}, date(2025, 1, 10)), "Mine", "fifo|Mine", "Total")
    commission = 5 * 10 / 25
    for c in (mine, fifo, total):
        assert c["F253"]["row=AAA"] == pytest.approx(10 * 120 - commission - 10 * 100)
        assert c["F065"]["part=trade"] == pytest.approx(commission)
        assert c["F240"]["row=2025-01-02|AAA|SELL|USD"] == pytest.approx(10 * 120 - commission)
        assert (c["F237"]["row=2025-01-02|AAA|SELL|USD"], c["F239"]["row=2025-01-02|AAA|SELL|USD"]) == (25, 5)      # as typed
    assert total["F125"][""] == pytest.approx(10 * 120 - commission)     # the 1,000 for the purchase was topped up


def test_a_row_without_a_real_date_is_ignored(tmp_path):
    rows = ["2025-01-01,AAA,Buy,10,100", "2025-02-30,AAA,Buy,5,100", "5/18/2025,AAA,Buy,5,100", ",AAA,Buy,5,100"]
    first = [r for r in rows if r.startswith("2025-01")]
    (tmp_path / "a").mkdir(), (tmp_path / "b").mkdir()
    clean = small(tmp_path / "a", first, {"AAA": 100}, date(2025, 3, 10))
    # small() reads the dates itself, so the odd rows are added to the file afterwards
    small(tmp_path / "b", first, {"AAA": 100}, date(2025, 3, 10))
    with open(tmp_path / "b" / "ledger.csv", "a", encoding="utf-8", newline="") as f:
        f.writelines(row + "," * (len(COLUMNS) - 5) + "\n" for row in rows[1:])
    assert json.loads(runpy.run_path(SCRIPT, init_globals={"FOLDER": tmp_path / "b", "LAST": date(2025, 3, 10)})["answers"]()) == clean


def test_where_a_context_starts(tmp_path):
    rows = ["2025-01-01,ZZZ,Sell,5,200,3", "2025-02-01,,Deposit,,1000", "2025-03-01,AAA,Buy,10,100", "2025-04-01,BBB,Dividend,,5",
            "2025-05-01,BBB,Buy,1,100", "2026-02-02,AAA,Buy,1,100"]
    closes = {"AAA": {"2025-01-01": 100, "2025-06-01": 110}, "BBB": 100, "ZZZ": 100}
    answers = small(tmp_path, rows[:3] + rows[5:], closes, date(2026, 2, 1), portfolios={"AAA": "A", "ZZZ": "Z"})
    assert sorted(answers["contexts"]) == [f"{c}|{b}|{p}" for c in ("THB", "USD") for b in ("average", "fifo") for p in ("A", "Total")]
    a, total = contexts(answers, "A", "Total")
    # The deposit is 365 days before the last day: 1,000 became 1,100 in exactly a year. The purchase is only 337 days back.
    assert total["F155"]["method=money"] == pytest.approx(0.1)
    assert total["F155"]["method=time"] == pytest.approx(0.1)
    assert total["F154"]["period=1Y method=simple"] == pytest.approx(1100 / 1000 - 1)
    assert total["F042"][""] == 1000 and total["F065"] == {"part=trade": 0, "part=account": 0}          # nothing of the stray sale of ZZZ
    assert "row=2025-02 method=time" in total["F158"] and "row=2025-01 method=time" not in total["F158"]
    assert a["F155"]["method=time"] is None and a["F154"]["period=1Y method=time"] is None
    assert "row=2025-03 method=time" in a["F158"] and "row=2025-02 method=time" not in a["F158"]

    b, = contexts(small(tmp_path, rows, closes, date(2026, 2, 1), portfolios={"AAA": "A", "BBB": "B"}), "B")
    assert "row=2025-04 method=time" in b["F158"] and "row=2025-03 method=time" not in b["F158"]     # its dividend


@pytest.mark.parametrize("bought, sold, price, left", [
    ("10", "9.9999999", 100, None),                          # leaves exactly 0.0000001
    ("10", "9.9999998", 100, 0.0000002),
    ("1000000000", "999999999.9995", 0.001, None),           # leaves 0.0005; 10^-12 of a billion is 0.001
    ("1000000000", "999999999.998", 0.001, 0.002),
])
def test_a_sale_that_leaves_next_to_nothing_sells_out(tmp_path, bought, sold, price, left):
    rows = [f"2025-01-01,AAA,Buy,{bought},{price}", f"2025-01-05,AAA,Sell,{sold},{2 * price}"]
    cost, proceeds = float(bought) * price, float(sold) * 2 * price
    for c in contexts(small(tmp_path, rows, {"AAA": price}, date(2025, 1, 10)), "Mine", "fifo|Mine"):
        # sold out, the whole cost goes; otherwise only the cost of the shares sold
        assert c["F253"]["row=AAA"] == pytest.approx(proceeds - (cost if left is None else float(sold) * price), rel=1e-12)
        assert c.get("F029", {}) == ({} if left is None else {"row=AAA": pytest.approx(left)})
        assert c["F209"]["row=AAA|2025-01-01 part=left"] == pytest.approx(left or 0)
        assert c["F214"]["row=AAA|2025-01-01"] == (4 if left is None else 9)


def test_selling_out_closes_every_lot(tmp_path):
    rows = ["2025-01-01,AAA,Buy,5,100", "2025-01-02,AAA,Buy,4.99999995,100", "2025-01-03,AAA,Buy,0.00000005,100",
            "2025-01-06,AAA,Sell,9.99999995,100"]
    for c in contexts(small(tmp_path, rows, {"AAA": 100}, date(2025, 1, 10)), "Mine", "fifo|Mine"):
        assert c["F214"] == {"row=AAA|2025-01-01": 5, "row=AAA|2025-01-02": 4, "row=AAA|2025-01-03": 3}
        assert "F258" not in c and c["F117"] == {"row=AAA": 5}


def test_a_very_small_purchase_is_a_holding(tmp_path):
    mine, = contexts(small(tmp_path, ["2025-01-01,AAA,Buy,0.0000000005,1000000"], {"AAA": {"2025-01-01": 1000000, "2025-01-05": 1100000}},
                           date(2025, 1, 10)), "Mine")
    assert mine["F029"]["row=AAA"] == pytest.approx(0.0000000005, abs=0)
    assert mine["F005"][""] == pytest.approx(0.00055)                    # 0.0000000005 x 1,100,000
    for method in ("simple", "time", "money"):
        assert mine["F154"][f"period=ALL method={method}"] == pytest.approx(0.1)


def test_what_is_held_is_counted_after_splits(tmp_path):
    # One share became four, so three can be sold: 4 x 100 paid, 3 x (110 - 100) made, and one is left.
    rows = ["2025-01-01,AAA,Buy,1,400", "2025-01-06,AAA,Sell,3,110"]
    mine, = contexts(small(tmp_path, rows, {"AAA": 100}, date(2025, 1, 10), symbols={"AAA": {"splits": [["2025-01-05", 4, 1]]}}), "Mine")
    assert (mine["F029"]["row=AAA"], mine["F033"]["row=AAA"]) == pytest.approx((1, 30))
    assert mine["F237"] == {"row=2025-01-01|AAA|BUY|USD": 1, "row=2025-01-06|AAA|SELL|USD": 3}


def test_a_day_never_loses_more_than_everything(tmp_path):
    # Sold for 1 with a commission of 300, against 100 held: -399%, counted as -100%. A later month knows nothing of that.
    rows = ["2025-01-01,AAA,Buy,1,100", "2025-01-02,AAA,Sell,1,1,300", "2025-06-01,AAA,Buy,1,100"]
    closes = {"AAA": {"2025-01-01": 100, "2026-02-15": 110}}
    for c in contexts(small(tmp_path, rows, closes, date(2026, 3, 1)), "Mine", "Total"):
        assert c["F197"][""] == c["F154"]["period=ALL method=time"] == c["F155"]["method=time"] == -1
        assert c["F154"]["period=1M method=time"] == pytest.approx(0.1)


def test_interest_and_account_fees_count_only_in_the_time_weighted_return_with_cash(tmp_path):
    # 1,000 in, 5 at 100 bought, which go to 110: +10% on the holdings. With 50 of interest and a fee of 20 the account made 80 on 1,000.
    rows = ["2025-01-01,,Deposit,,1000", "2025-01-01,AAA,Buy,5,100", "2025-01-02,,Interest,,50", "2025-01-03,,Fee,,20"]
    total, = contexts(small(tmp_path, rows, {"AAA": {"2025-01-01": 100, "2025-01-05": 110}}, date(2025, 1, 10)), "Total")
    assert total["F154"]["period=ALL method=time"] == pytest.approx(1050 / 1000 * 1030 / 1050 * 1080 / 1030 - 1)       # with cash
    assert total["F154"]["period=ALL method=simple"] == pytest.approx(0.08)
    assert total["F055"][""] == pytest.approx(0.1)                                               # the holdings alone


def test_free_shares(tmp_path):
    # 2 January: 5 of 10 sold at 120, one share given. 1,000 became 5 x 120 + 6 x 100 = 1,200.
    rows = ["2025-01-01,AAA,Buy,10,100", "2025-01-02,AAA,Sell,5,120", "2025-01-02,AAA,Buy,1,0"]
    mine, = contexts(small(tmp_path, rows, {"AAA": 100}, date(2025, 1, 10)), "Mine")
    assert mine["F073"]["row=2025-01-10 view=week"] == pytest.approx(0) and mine["F154"]["period=ALL method=time"] == pytest.approx(0.2)
    assert mine["F212"]["row=AAA|2025-01-02"] is None                    # nothing to divide by

    # Only free shares: the first day has no return, and no money ever went in.
    mine, = contexts(small(tmp_path, ["2025-01-01,AAA,Buy,1,0"], {"AAA": {"2025-01-01": 100, "2025-01-05": 110}}, date(2025, 1, 10)), "Mine")
    assert [mine["F154"][f"period=ALL method={m}"] for m in ("simple", "time", "money")] == [None, pytest.approx(0.1), None]


def test_money_weighted_after_a_total_loss(tmp_path):
    rows = ["2025-01-01,AAA,Buy,10,100", "2025-01-05,AAA,Sell,10,0"]
    mine, = contexts(small(tmp_path, rows, {"AAA": 100}, date(2026, 3, 1)), "Mine")
    for method in ("simple", "time", "money"):
        assert mine["F154"][f"period=ALL method={method}"] == mine["F155"][f"method={method}"] == -1
    assert mine["F056"] == {"part=whole": -1, "part=year": -1}
    assert mine["F154"]["period=1M method=money"] is None                # nothing there, nothing went in


def test_money_weighted_limit(tmp_path):
    for close, rate in ((1000001, 1000000), (1000002, None)):            # 1 became 1 + rate
        mine, = contexts(small(tmp_path, ["2025-01-01,AAA,Buy,1,1"], {"AAA": {"2025-01-01": 1, "2025-01-05": close}}, date(2025, 1, 10)), "Mine")
        assert mine["F154"]["period=ALL method=money"] == (rate and pytest.approx(rate))
        assert mine["F154"]["period=ALL method=simple"] == pytest.approx(close - 1)


def test_money_weighted_takes_the_solution_nearest_zero(tmp_path):
    # 100 in on the first day, 190 out half-way, 170 in on the last day for a share worth 100. With s = the square
    # root of 1+r: 100 s2 - 190 s + 170 = 100, so s = (190 +- 90) / 200 = 1.4 or 0.5, and r = 0.96 or -0.75.
    rows = ["2025-01-01,AAA,Buy,1,100", "2025-01-11,AAA,Sell,1,190", "2025-01-21,AAA,Buy,1,170"]
    mine, = contexts(small(tmp_path, rows, {"AAA": 100}, date(2025, 1, 21)), "Mine")
    assert mine["F154"]["period=ALL method=money"] == pytest.approx(-0.75)


def test_beta_and_alpha_need_four_days(tmp_path):
    moves = {"2025-01-01": 100, "2025-01-02": 110, "2025-01-03": 99, "2025-01-04": 120, "2025-01-05": 150, "2025-01-06": 100}
    for sold, beta, alpha in (("2025-01-04", None, None), ("2025-01-05", 1, 0)):     # held over 3 nights, then over 4
        rows = ["2025-01-01,AAA,Buy,1,100", f"2025-01-{sold[-2:]},AAA,Sell,1,{moves[sold]}"]
        mine, = contexts(small(tmp_path, rows, {"AAA": moves, "SPY": moves}, date(2025, 9, 1)), "Mine")
        assert mine["F181"]["period=ALL"] == (beta and pytest.approx(beta))      # the same moves as SPY
        assert mine["F182"]["period=ALL"] == (alpha if alpha is None else pytest.approx(alpha, abs=1e-9))
        assert mine["F180"]["period=ALL"] > 0


def test_webull_cash_and_rows_after_the_last_day(tmp_path):
    rows = ["2025-01-02,AAA,Buy,1,100", "2025-01-05,,Balance,,40,,THB,Dime", "2025-01-20,AAA,Buy,1,100"]
    answers = small(tmp_path, rows, {"AAA": 100}, date(2025, 1, 10), webull={"cash": {"USD": 500}},
                    webull_cash={"2025-01-01": {"USD": 700}, "2025-01-20": {"USD": 900}})
    total, = contexts(answers, "Total")
    # 700 in on the 1st, 100 spent on the 2nd, 40 baht found on the 5th (30 to the dollar), and 500 left on the 10th.
    assert total["F240"] == pytest.approx({"row=2025-01-01||DEPOSIT|USD": 700, "row=2025-01-02|AAA|BUY|USD": 100,
                                           "row=2025-01-05||DEPOSIT|THB": 40 / 30, "row=2025-01-10||WITHDRAW|USD": 100})
    assert total["F125"][""] == pytest.approx(500 + 40 / 30)
    assert total["F042"][""] == pytest.approx(700 + 40 / 30 - 100)
