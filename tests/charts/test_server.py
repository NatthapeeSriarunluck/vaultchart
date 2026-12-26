"""Checks the ledger reader, the small pure helpers in the server, and what the server does with a Sheet and Yahoo."""
import gc
import io
import json
import os
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import weakref
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from pathlib import Path

import pytest

from scripts.charts import webull
from scripts.charts.__main__ import SYMBOL, four_hour
from scripts.charts.holdings import build
from scripts.charts.portfolio import kind_of, order_trades, underlying


def test_ledger_reader_nets_trades_and_puts_fees_into_cost(tmp_path):
    sheet = tmp_path / "sheet.csv"
    sheet.write_text(
        "Date,Ticker,Action,Shares,Price,Commission,Currency,Note\n"
        "2026-01-02,AAA,Buy,10,100,5,USD,Webull\n"
        "2026-01-03,AAA,Buy,10,\"1,20.00\",5,USD,Dime; fees shown\n"
        "2026-01-04,AAA,Sell,5,150,2,USD,Webull\n"
        "2026-01-05,BBB,Buy,1,10,,THB,Filled; no broker named\n"
        "2026-01-06,BBB,Sell,1,12,0,THB,\n"
        ",,,,,,,\n", encoding="utf-8")
    data, ledger = build(sheet)
    assert data["latest_trade"] == "2026-01-06" and len(ledger) == 5
    (aaa,) = data["positions"]                       # BBB is fully sold
    assert aaa["ticker"] == "AAA" and aaa["qty"] == 15
    assert aaa["avg_cost"] == (10 * 100 + 5 + 10 * 120 + 5) / 20      # fees are part of cost
    assert aaa["brokers"] == ["Dime", "Webull"]
    assert ledger[3]["broker"] == "Not recorded" and ledger[3]["fee"] == 0


def test_ledger_reader_flags_sales_with_no_buy(tmp_path):
    sheet = tmp_path / "sheet.csv"
    sheet.write_text("Date,Ticker,Action,Shares,Price,Commission,Currency,Note\n2026-01-02,ZZZ,Sell,3,10,0,THB,KTAM\n", encoding="utf-8")
    data, _ = build(sheet)
    assert data["positions"] == [] and "ZZZ" in data["warnings"][0]


def test_four_hour_bars_group_within_each_day():
    hour = lambda t, c: {"t": t, "o": c, "h": c + 1, "l": c - 1, "c": c, "v": 10}
    day1 = [hour(i * 3600, 100 + i) for i in range(6)]                 # six hourly bars on day one
    day2 = [hour(86400 + i * 3600, 200 + i) for i in range(2)]         # two on day two
    out = four_hour(day1 + day2, 0)
    assert [b["t"] for b in out] == [0, 4 * 3600, 86400]
    assert out[0] == {"t": 0, "o": 100, "h": 104, "l": 99, "c": 103, "v": 40}
    assert out[2]["c"] == 201 and out[2]["v"] == 20


def test_symbol_pattern_blocks_anything_that_is_not_a_ticker():
    for good in ("AAPL", "BTC-USD", "EURUSD=X", "^GSPC", "AMZN80.BK", "TLUS500-UH-X.BKFUND"):
        assert SYMBOL.match(good)
    for bad in ("", "../etc", "A B", "x" * 30, "AAPL?x=1", "a/b"):
        assert not SYMBOL.match(bad)


def test_names_and_types():
    assert underlying("AMZN80.BK") == "AMZN" and underlying("LHPHOTONICS.BKFUND") == "LHPHOTONICS" and underlying("MU") == "MU"
    assert kind_of("BTC-USD", None) == "Crypto" and kind_of("VOO", {"kind": "ETF"}) == "ETFs" and kind_of("MU", {"kind": "EQUITY"}) == "US stocks"


def test_trade_order_only_moves_a_same_day_sale_when_it_has_to():
    row = lambda day, ticker, action, qty: {"date": day, "ticker": ticker, "action": action, "qty": qty}
    kept = order_trades([row("d1", "A", "BUY", 5), row("d2", "A", "SELL", 5), row("d2", "A", "BUY", 3)])
    assert [t["action"] for t in kept] == ["BUY", "SELL", "BUY"]
    moved = order_trades([row("d1", "B", "BUY", 1), row("d2", "A", "SELL", 5), row("d2", "B", "SELL", 1), row("d2", "A", "BUY", 5)])
    assert [(t["ticker"], t["action"]) for t in moved] == [("B", "BUY"), ("B", "SELL"), ("A", "BUY"), ("A", "SELL")]      # the sale of B, held since the day before, stays


def test_sheet_sync_rebuilds_the_local_copy_and_survives_a_failure(tmp_path, monkeypatch):
    import scripts.charts.__main__ as server
    from scripts.charts import holdings

    monkeypatch.setattr(holdings, "OUT", tmp_path / "holdings.json")
    monkeypatch.setattr(holdings, "TRADES", tmp_path / "trades.json")
    monkeypatch.setenv("SHEET_CSV_URL", "https://sheet.invented/ledger.csv")
    monkeypatch.setitem(server._sync, "at", 0.0)
    sheet = "Date,Ticker,Action,Shares,Price,Commission,Currency,Note\n2026-01-02,AAA,Buy,10,100,5,USD,Webull\n"
    monkeypatch.setattr(server.urllib.request, "urlopen", lambda *a, **k: io.BytesIO(sheet.encode()))
    first = server.sync_sheet(force=True)
    assert first["ok"] and first["trades"] == 1 and (tmp_path / "trades.json").exists()
    assert server.sync_sheet()["at"] == first["at"]                    # not re-read again within five minutes

    def offline(*a, **k):
        raise OSError("no network")
    monkeypatch.setattr(server.urllib.request, "urlopen", offline)
    failed = server.sync_sheet(force=True)
    assert failed["ok"] is False and "no network" in failed["error"]
    assert '"AAA"' in (tmp_path / "trades.json").read_text()           # the last good copy is kept

    monkeypatch.setattr(server.urllib.request, "urlopen", lambda *a, **k: io.BytesIO(b"<html>Sign in</html>"))
    assert "link sharing" in server.sync_sheet(force=True)["error"]


def test_without_an_address_the_sync_says_which_setting_is_missing(monkeypatch):
    import scripts.charts.__main__ as server
    monkeypatch.setattr(server, "env", lambda name: "")
    monkeypatch.setattr("scripts.charts.holdings.env", lambda name: "")
    monkeypatch.setitem(server._sync, "at", 0.0)
    assert "SHEET_CSV_URL" in server.sync_sheet(force=True)["error"]


def two_tabs(live, monkeypatch, read):
    """A portfolios tab beside the trades Sheet. read(name, text) is what each address does when asked for name."""
    texts = {"ledger.csv": "Date,Ticker,Action,Shares,Price,Commission,Currency,Note\n2026-05-18,AAA.BK,Buy,10,10,0,THB,\n",
             "portfolios.csv": "Ticker,Portfolio\nAAA.BK,Growth\n"}

    def answer(request, *a, **k):
        name = request.full_url.rsplit("/", 1)[-1]
        return io.BytesIO(read(name, texts[name]).encode())

    monkeypatch.setattr(live.server, "env", lambda key: "https://sheet.invented/portfolios.csv")
    monkeypatch.setattr(live.server.urllib.request, "urlopen", answer)


def test_the_two_tabs_of_the_sheet_are_read_at_the_same_time(live, monkeypatch):
    both = threading.Barrier(2, timeout=5)               # neither read goes on until the other has started

    def read(name, text):
        both.wait()
        return text

    two_tabs(live, monkeypatch, read)
    assert live.server.sync_sheet(True)["ok"]
    assert live.server._tab["listed"] == {"AAA.BK": "Growth"} and live.server._tab["error"] == ""


@pytest.mark.parametrize("broken", ["ledger.csv", "portfolios.csv"])
def test_one_tab_that_fails_does_not_stop_the_other(live, monkeypatch, broken):
    def read(name, text):
        if name == broken:
            raise OSError("no network")
        return text

    two_tabs(live, monkeypatch, read)
    state, tab = live.server.sync_sheet(True), live.server._tab
    if broken == "ledger.csv":
        assert state["ok"] is False and "no network" in state["error"] and tab["listed"] == {"AAA.BK": "Growth"}
    else:
        assert state["ok"] and state["trades"] == 1 and "no network" in tab["error"]


def test_ledger_reader_understands_cash_rows_and_times(tmp_path):
    sheet = tmp_path / "sheet.csv"
    sheet.write_text(
        "Date,Ticker,Action,Shares,Price,Commission,Currency,Note\n"
        "2026-01-01,,Deposit,,50000,,THB,\n"
        "2026-01-02,AAA,Buy,10,100,5,USD,Webull; filled 2026-01-02 21:35:10 ICT\n"
        "2026-02-01,AAA,Dividend,10,0.5,0.75,USD,\n"
        "2026-02-02,,Withdrawal,,1000,,THB,\n"
        "2026-02-03,AAA,Split,,,,USD,ignored\n"
        "2026-03-01,,Balance,,5615.96,,THB,Dime cash on the app\n", encoding="utf-8")
    data, ledger = build(sheet)
    assert [t["action"] for t in ledger] == ["DEPOSIT", "BUY", "DIVIDEND", "WITHDRAW", "BALANCE"]
    assert (ledger[4]["amount"], ledger[4]["broker"], ledger[4]["currency"]) == (5615.96, "Dime", "THB")
    assert data["latest_trade"] == "2026-02-02"                          # a balance check is not a trade
    assert ledger[0]["amount"] == 50000 and ledger[0]["ticker"] == ""
    assert ledger[1]["time"] == "21:35:10"
    assert ledger[2]["amount"] == 10 * 0.5 - 0.75 and ledger[2]["ticker"] == "AAA"     # tax withheld comes off
    assert len(data["positions"]) == 1 and data["positions"][0]["qty"] == 10


def test_rows_the_tracker_cannot_use_are_reported_not_dropped(tmp_path):
    sheet = tmp_path / "sheet.csv"
    sheet.write_text(
        "Date,Ticker,Action,Shares,Price,Commission,Currency,Note\n"
        "2026-01-01,,Deposit,,1000,,USD,\n"
        "2026-01-02,,Interest income,,3,,USD,\n"           # Portseido's name for interest
        "2026-01-03,,Taxes,,1,,USD,\n"                      # money out, like a fee
        "2026-01-04,AAA,Transfer in,5,10,,USD,Webull\n"     # not understood: must be named, not lost
        "2026-01-05,,Buy,5,10,,USD,Webull\n"
        "2026-01-06,DEMO.BKFUND,Buy,,1000,5,THB,ktam\n"      # a fund order typed before its units are known
        "2026-01-07,VVV,,5,300,1,USD,Webull\n"              # an Action that was forgotten
        "2026-01-08,,,,,,USD,to look up\n", encoding="utf-8")                   # a remark, with the currency filled in for later: no trade is lost
    data, ledger = build(sheet)
    assert [t["action"] for t in ledger] == ["DEPOSIT", "INTEREST", "FEE"]
    assert len(data["skipped"]) == 4 and "Transfer in" in data["skipped"][0] and "needs a ticker" in data["skipped"][1]
    assert data["skipped"][2] == "Sheet row 2026-01-06 DEMO.BKFUND was left out: a Buy row needs a number of shares."
    assert data["skipped"][3] == "Sheet row 2026-01-07 VVV was left out: it has no Action."
    assert [u["row"] for u in data["unused"]] == [5, 6, 7, 8]
    assert data["unused"][2] == {"row": 7, "cells": {"Date": "2026-01-06", "Ticker": "DEMO.BKFUND", "Action": "Buy", "Price": "1000", "Commission": "5", "Currency": "THB", "Note": "ktam"},
                                 "why": "a Buy row needs a number of shares."}


@pytest.mark.parametrize("cells", [",VVV,,,,,,", ",,,5,,,,", ",,,,300,,,"], ids=["a ticker", "shares", "a price"])
def test_a_row_without_an_action_is_named_when_it_may_have_been_a_trade(tmp_path, cells):
    sheet = tmp_path / "sheet.csv"
    sheet.write_text(f"Date,Ticker,Action,Shares,Price,Commission,Currency,Note\n2026-01-02,AAA,Buy,10,100,,USD,\n2026-01-03{cells}\n", encoding="utf-8")
    data, ledger = build(sheet)
    assert len(ledger) == 1 and [(u["row"], u["why"]) for u in data["unused"]] == [(3, "it has no Action.")]


@pytest.mark.parametrize("cells, column", [("2.1 sh,300,1", "Shares"), ("2.1,300 USD,1", "Price"), ("2.1,300,#N/A", "Commission"), ("ten,300,none", "Shares"), ("nan,300,1", "Shares")])
def test_a_cell_that_is_no_number_leaves_out_its_row_alone(tmp_path, cells, column):
    """Its text is not in the reason: it may be an amount, and amounts can be hidden."""
    sheet = tmp_path / "sheet.csv"
    sheet.write_text(f'Date,Ticker,Action,Shares,Price,Commission,Currency,Note\n2026-01-02,AAA,Buy,10,100,,USD,\n2026-01-03,VVV,Buy,{cells},USD,\n2026-01-04,AAA,Buy,"1,000",100,,USD,\n', encoding="utf-8")
    data, ledger = build(sheet)
    assert [(t["ticker"], t["qty"]) for t in ledger] == [("AAA", 10), ("AAA", 1000)]
    assert data["skipped"] == [f"Sheet row 2026-01-03 VVV was left out: its {column} must be a number."]
    assert data["unused"][0]["row"] == 3 and data["latest_trade"] == "2026-01-04"


@pytest.mark.parametrize("action", ["Buy", "Sell"])
def test_a_row_with_shares_below_zero_is_left_out(tmp_path, action):
    sheet = tmp_path / "sheet.csv"
    sheet.write_text(f"Date,Ticker,Action,Shares,Price,Commission,Currency,Note\n2026-01-02,AAA,Buy,10,5,0,THB,\n2026-01-03,AAA,{action},-4,5,0,THB,\n", encoding="utf-8")
    data, ledger = build(sheet)
    assert (len(ledger), data["positions"][0]["qty"], data["latest_trade"]) == (1, 10, "2026-01-02")
    assert "must not be negative" in data["skipped"][0]


def test_each_row_of_the_ledger_carries_the_row_it_was_made_from(tmp_path):
    """The Sheet need not be in the order of its dates, and what was typed is kept as it was typed."""
    sheet = tmp_path / "sheet.csv"
    sheet.write_text('Date,Ticker,Action,Shares,Price,Commission,Currency,Note\n2026-02-01,aaa,sell,"1,000",12.50,,USD,Webull 21:35\n2026-01-01,AAA,BUY,2000,10,1.5,,\n', encoding="utf-8")
    _, ledger = build(sheet)
    assert [(t["action"], t["sheet"]["row"]) for t in ledger] == [("BUY", 3), ("SELL", 2)]
    assert ledger[1]["sheet"]["cells"] == {"Date": "2026-02-01", "Ticker": "aaa", "Action": "sell", "Shares": "1,000", "Price": "12.50", "Currency": "USD", "Note": "Webull 21:35"}


@pytest.mark.parametrize("typed", ["", "5/18/2026", "2026-5-18", "20260518", "2026-02-30", "soon"])
def test_a_row_without_a_real_date_is_left_out_and_named(tmp_path, typed):
    sheet = tmp_path / "sheet.csv"
    sheet.write_text(f"Date,Ticker,Action,Shares,Price,Commission,Currency,Note\n2026-01-02,AAA,Buy,10,100,,USD,\n{typed},BBB,Buy,5,10,,USD,\n{typed},,Deposit,,5,,USD,\n,,,,,,,\n", encoding="utf-8")
    data, ledger = build(sheet)
    assert [t["ticker"] for t in ledger] == ["AAA"] and data["latest_trade"] == "2026-01-02"
    assert data["skipped"] == [f"Sheet row {typed} {who} was left out: its date must be written like 2026-05-18." for who in ("BBB", "")]


def yahoo(closes, price, at, stamps):
    return {"chart": {"result": [{"meta": {"regularMarketPrice": price, "regularMarketTime": at, "gmtoffset": 0, "currency": "THB"},
                                  "timestamp": stamps, "indicators": {"quote": [{"close": closes}]}}]}}


def test_the_latest_trade_stands_in_when_the_days_close_is_still_empty(monkeypatch):
    import scripts.charts.__main__ as server
    day = 86400
    # Thursday closed at 2.76; Friday's bar exists but its close is empty; the latest trade is 2.72 on Friday
    monkeypatch.setattr(server, "fetch", lambda *a, **k: yahoo([2.78, 2.76, None], 2.72, 3 * day + 100, [day, 2 * day, 3 * day]))
    assert server.quote("META80.BK") == {"price": 2.72, "prev": 2.76, "decimals": 2, "currency": "THB", "change": 2.72 - 2.76, "pct": 2.72 / 2.76 - 1}
    assert server.daily("META80.BK", {"range": "5d"})["closes"] == {"1970-01-02": 2.78, "1970-01-03": 2.76, "1970-01-04": 2.72}
    # a night-session trade on the next calendar day gets that day, and the day before stays as it closed
    monkeypatch.setattr(server, "fetch", lambda *a, **k: yahoo([2.76, 2.72], 2.92, 4 * day + 100, [2 * day, 3 * day]))
    assert server.quote("META80.BK")["prev"] == 2.72 and server.daily("META80.BK", {})["closes"]["1970-01-05"] == 2.92
    # a night-session trade just past midnight still belongs to the day that began that morning: Friday moved from 1.95 to 1.97
    monkeypatch.setattr(server, "fetch", lambda *a, **k: yahoo([1.95, 1.97], 1.97, 4 * day + 3600, [2 * day + 36000, 3 * day + 36000]))
    assert server.daily("MELI06.BK", {})["closes"] == {"1970-01-03": 1.95, "1970-01-04": 1.97} and server.quote("MELI06.BK")["prev"] == 1.95
    monkeypatch.setattr(server, "fetch", lambda *a, **k: yahoo([2.92, None], 3.0, 4 * day + 3600, [2 * day + 36000, 3 * day + 36000]))
    assert server.daily("META80.BK", {})["closes"] == {"1970-01-03": 2.92, "1970-01-04": 3.0}


def test_only_localhost_is_answered_when_run_locally(monkeypatch):
    import scripts.charts.__main__ as server
    monkeypatch.delenv("VERCEL", raising=False)

    class Fake(server.Handler):
        def __init__(self, host):
            self.path, self.headers, self.sent = "/api/nothing", {"Host": host}, None

        def reply(self, code, body, *a, **k):
            self.sent = code

    for host, code in (("evil.example:8765", 403), ("localhost:8765", 404), ("127.0.0.1:8765", 404)):
        h = Fake(host)
        h.do_GET()
        assert h.sent == code


def test_a_failed_fund_price_lookup_is_retried_soon_and_says_why(monkeypatch):
    import time
    import scripts.charts.__main__ as server
    server._cache.pop(("navs", "X.BKFUND"), None)

    def blocked(*a, **k):
        raise OSError("HTTP Error 403: Forbidden")
    monkeypatch.setattr(server.urllib.request, "urlopen", blocked)
    assert server.navs_of("X.BKFUND") == [] and "403" in server._nav_errors["X.BKFUND"]
    assert time.time() - server._cache[("navs", "X.BKFUND")][0] > 1700          # expires in about a minute, not half an hour
    monkeypatch.setattr(server.time, "time", lambda now=time.time(): now + 61)
    monkeypatch.setattr(server.urllib.request, "urlopen", lambda *a, **k: io.BytesIO(b'{"data": {"navs": [{"date": "2026-12-17T00:00:00", "value": 6.564}]}}'))
    assert server.navs_of("X.BKFUND") == [("2026-12-17", 6.564)] and "X.BKFUND" not in server._nav_errors


def test_price_bars_leave_the_memory_once_they_expire_and_nothing_else_does(monkeypatch):
    import scripts.charts.__main__ as server
    clock, asked, kept = [1_000_000.0], [], server.cached
    monkeypatch.setattr(server, "_cache", {})
    monkeypatch.setattr(server.outside, "now", lambda: clock[0])
    monkeypatch.setattr(server, "chart", lambda *a: {"bars": [{"c": 1}]})
    monkeypatch.setattr(server, "cached", lambda key, ttl, fn: asked.append((key[0], ttl)) or kept(key, ttl, fn))
    has = lambda: {key[0] for key in server._cache}

    def open_chart(query):
        h = object.__new__(server.Handler)
        h.path, h.headers, h.reply = "/api/chart?symbol=AAA" + query, {"Host": "localhost"}, lambda code, body: None
        h.do_GET()
    open_chart("")
    open_chart("&recent=1")
    server.price_bars("AAA", "1d")
    server.cached(("hist", "AAA"), 20, lambda: {"closes": {}})             # sources() asks when this was read, however long ago
    longest = {}
    for kind, ttl in asked:
        longest[kind] = max(ttl, longest.get(kind, 0))
    assert server.BARS_KEPT.items() <= longest.items()                     # never dropped while cached() would still give them
    for later, left in ((14, {"chart", "bars", "hist"}), (16, {"bars", "hist"}), (899, {"bars", "hist"}), (901, {"hist"})):
        clock[0] = 1_000_000 + later
        server.cached("something else", 0, lambda: 1)
        assert has() - {"s"} == left, later


def test_the_watchlist_measures_the_day_from_the_same_close_as_a_quote(monkeypatch):
    import scripts.charts.__main__ as server
    day = 86400
    said = yahoo([2.78, 2.76, None], 2.72, 3 * day + 100, [day, 2 * day, 3 * day])      # the newest close is still empty
    said["chart"]["result"][0]["indicators"]["quote"][0].update({name: [1.0, 1.0, None] for name in ("open", "high", "low", "volume")})
    monkeypatch.setattr(server, "_cache", {})
    monkeypatch.setattr(server, "ext_quote", lambda symbol, ask: None)
    monkeypatch.setattr(server, "fetch", lambda *a, **k: said)
    row = server.watch_row("META80.BK")
    assert (row["last"], row["prev"]) == (2.72, 2.76) == (server.quote("META80.BK")["price"], server.quote("META80.BK")["prev"])


def test_an_earnings_date_that_could_not_be_read_is_asked_for_again_in_a_minute(monkeypatch):
    import scripts.charts.__main__ as server
    clock, asked, says = [1_770_000_000.0], [], {}

    def finnhub(request, **k):
        symbol = urllib.parse.parse_qs(urllib.parse.urlparse(request.full_url).query)["symbol"][0]
        asked.append(symbol)
        if says[symbol] is None:
            raise TimeoutError("timed out")
        return io.BytesIO(json.dumps({"earningsCalendar": says[symbol]}).encode())

    for name, value in (("_cache", {}), ("_earnings_errors", {}), ("env", lambda key: "key")):
        monkeypatch.setattr(server, name, value)
    monkeypatch.setattr(server.outside, "now", lambda: clock[0])
    monkeypatch.setattr(server.outside, "open_url", finnhub)
    says.update(AAA=[{"date": "2026-03-02"}], BBB=None)
    found = lambda: [e["symbol"] for e in server.earnings_of(("AAA", "BBB"))]
    assert found() == ["AAA"] and "timed out" in server._earnings_errors["BBB"]
    clock[0] += 61
    says["BBB"] = []                                     # it was read, and there is no date
    assert found() == ["AAA"] and server._earnings_errors == {} and len(asked) == 4
    clock[0] += 3600
    assert found() == ["AAA"] and len(asked) == 4        # an answer without a date is kept as long as any other


def test_a_symbol_without_bars_has_no_entry_levels(monkeypatch):
    import scripts.charts.__main__ as server
    monkeypatch.setattr(server, "price_bars", lambda symbol, interval: [])
    assert server.entry_levels("AAA") == {"symbol": "AAA", "levels": []}


def test_a_quote_carries_its_change_as_money_and_as_a_fraction(monkeypatch):
    import scripts.charts.__main__ as server
    day = 86400
    monkeypatch.setattr(server, "fetch", lambda *a, **k: yahoo([100.0, 103.0], 103.0, 2 * day + 100, [day, 2 * day]))
    q = server.quote("AAA.BK")
    assert (q["change"], q["pct"]) == (3.0, pytest.approx(0.03))                  # 103 - 100, and 3 over 100
    monkeypatch.setattr(server, "fetch", lambda *a, **k: yahoo([103.0], 103.0, 2 * day + 100, [2 * day]))
    q = server.quote("AAA.BK")
    assert (q["prev"], q["change"], q["pct"]) == (None, None, None)               # no earlier close to measure from


def test_a_watchlist_line_carries_every_change_the_list_shows():
    import scripts.charts.__main__ as server
    row = {"last": 90.0, "prev": 88.0, "year_high": 120.0, "spark": [75.0, 80.0, 90.0], "changes": {"1W": 0.05}}
    out = server.watched(row)
    assert out["change"] == 2.0 and out["changes"] == {"1D": pytest.approx(2 / 88), "1W": 0.05}
    assert out["from_high"] == -0.25 and out["spark_change"] == pytest.approx(0.2)      # 90 / 120 - 1, and 90 / 75 - 1
    assert server.watched({**row, "last": 130.0})["from_high"] == 0.0                   # never above its own high
    assert server.watched(None) is None


def test_the_first_twelve_symbols_of_a_watchlist_are_read_side_by_side(live, monkeypatch):
    import threading
    met = threading.Barrier(12, timeout=5)              # opens only when twelve are waiting at the same time
    row = {"last": 90.0, "prev": 88.0, "year_high": 120.0, "spark": [], "changes": {}}
    monkeypatch.setattr(live.server, "_cache", {})
    monkeypatch.setattr(live.server, "watch_row", lambda symbol: met.wait() is not None and {**row, "symbol": symbol})
    symbols = [f"S{i}" for i in range(12)]
    assert [r["symbol"] for r in live.get("/api/watch?symbols=" + ",".join(symbols)).values()] == symbols


def test_a_watchlist_line_asks_for_its_history_and_its_price_outside_regular_hours_at_once(monkeypatch):
    import scripts.charts.__main__ as server
    both = threading.Barrier(2, timeout=5)              # opens only when the two requests are waiting at the same time
    bars = {name: [10.0, 11.0] for name in ("open", "high", "low", "close", "volume")}
    history = {"chart": {"result": [{"meta": {}, "timestamp": [86400, 2 * 86400], "indicators": {"quote": [bars]}}]}}
    monkeypatch.setattr(server, "_cache", {})
    monkeypatch.setattr(server, "fetch", lambda *a, **k: both.wait() is not None and history)
    monkeypatch.setattr(server, "ext_quote", lambda symbol, ask: both.wait() is not None and {"price": 12.0})
    row = server.watch_row("AAA")
    assert row and (row["last"], row["ext"]) == (11.0, {"price": 12.0})


def stamp(day):
    return int(datetime.fromisoformat(day).replace(tzinfo=timezone.utc).timestamp())


class Live:
    """The server with an invented Sheet and an invented Yahoo, both of which a test can change. Everything is in baht."""

    def __init__(self, monkeypatch, tmp_path):
        import scripts.charts.__main__ as server
        from scripts.charts import holdings
        self.server, self.rows = server, []
        self.closes, self.newer, self.splits = {"THB=X": {"2021-01-04": 33.0}}, {}, {}       # newer: only in the last five days
        for module in (holdings, server):
            monkeypatch.setattr(module, "TRADES", tmp_path / "trades.json")
        monkeypatch.setattr(holdings, "OUT", tmp_path / "holdings.json")
        for name, value in (("_cache", {}), ("_histories", {}), ("_earnings_errors", {}), ("_desk", {"at": 0.0, "desk": None, "indexes": ("SPY", "QQQ"), "error": ""}),
                            ("_sync", {"at": 0.0, "read": 0.0, "ok": None, "error": "", "trades": 0, "changed_at": 0.0}),
                            ("_tab", {"listed": None, "warnings": [], "error": "", "at": 0.0})):
            monkeypatch.setattr(server, name, value)
        monkeypatch.setattr(server, "yahoo", server.turns.Turns(server.outside.now))
        monkeypatch.setattr(server, "env", lambda key: "")
        monkeypatch.setattr(server, "sheet_url", lambda: "https://sheet.invented/ledger.csv")
        monkeypatch.setattr(server, "today", lambda: date(2026, 5, 20))
        monkeypatch.setattr(server.webull_check, "CASH_LOG", tmp_path / "webull_cash.json")
        monkeypatch.setattr(server.webull_check, "cash_rows", lambda *a: ([], False))
        monkeypatch.setattr(server.urllib.request, "urlopen", lambda *a, **k: io.BytesIO(self.sheet().encode()))
        monkeypatch.setattr(server, "fetch", self.yahoo)

    def sheet(self):
        return "\n".join(["Date,Ticker,Action,Shares,Price,Commission,Currency,Note", *self.rows]) + "\n"

    def yahoo(self, path, params):
        symbol = urllib.parse.unquote(path.rsplit("/", 1)[-1])
        if symbol not in self.closes:
            raise LookupError("No data found")
        closes = self.closes[symbol] | self.newer.get(symbol, {})
        days = sorted(closes)
        splits = {day: {"date": stamp(day), "numerator": ratio, "denominator": 1} for day, ratio in self.splits.get(symbol, [])}
        return {"chart": {"result": [{"meta": {"currency": "THB", "gmtoffset": 0, "regularMarketPrice": closes[days[-1]], "regularMarketTime": stamp(days[-1])},
                                      "timestamp": [stamp(day) for day in days], "events": {"splits": splits},
                                      "indicators": {"quote": [{"close": [closes[day] for day in days]}]}}]}}

    def get(self, path, beside=None, **headers):
        """What the server replies to a browser asking for this address. `beside`: how many seconds ago the main answer on its screen came."""
        live = self

        class Request(live.server.Handler):
            def __init__(self):
                self.path, self.headers = path, {"Host": "localhost"} | ({} if beside is None else {"X-Beside": str(beside)}) | {k.replace("_", "-"): v for k, v in headers.items()}

            def reply(self, code, body, *a, **k):
                self.sent = code, body

        request = Request()
        request.do_GET()
        code, body = request.sent
        assert code == 200, body
        return body


@pytest.fixture
def live(monkeypatch, tmp_path):
    monkeypatch.delenv("VERCEL", raising=False)
    return Live(monkeypatch, tmp_path)


def test_the_trades_of_one_symbol_include_a_row_just_added_to_the_sheet(live):
    live.closes["AAA.BK"] = {"2026-05-18": 10.0}
    live.rows = ["2026-05-18,AAA.BK,Buy,10,10,0,THB,"]
    assert [t["qty"] for t in live.get("/api/trades?symbol=AAA.BK")] == [10]
    live.rows.append("2026-05-19,AAA.BK,Buy,5,11,0,THB,")
    live.server._sync["at"] = 0.0                        # the last reading of the Sheet is old; the prices and the Desk are seconds old
    assert [t["qty"] for t in live.get("/api/trades?symbol=AAA.BK")] == [10, 5]


def test_the_trades_of_one_symbol_apply_a_split_older_than_two_years(live):
    live.closes["AAA.BK"] = {"2021-01-04": 100.0, "2022-06-01": 12.0}
    live.splits["AAA.BK"] = [("2022-06-01", 10)]
    live.rows = ["2021-01-04,AAA.BK,Buy,3,100,0,THB,"]
    (trade,) = live.get("/api/trades?symbol=AAA.BK")
    assert (trade["qty"], trade["price"]) == (30, 10)                             # 3 x 10 shares at 100 / 10


def test_the_marks_of_one_symbol_wait_for_no_other_price(live, monkeypatch):
    live.closes |= {"AAA.BK": {"2021-01-04": 100.0}, "BBB.BK": {"2021-01-04": 5.0}}
    live.splits["AAA.BK"] = [("2022-06-01", 10)]
    live.rows = ["2021-01-04,AAA.BK,Buy,3,100,0,THB,", "2021-01-05,BBB.BK,Buy,1,5,0,THB,", "2021-01-06,X.BKFUND,Buy,7,9,0,THB,"]
    asked = []
    monkeypatch.setattr(live.server, "fetch", lambda path, params: asked.append(path.rsplit("/", 1)[-1]) or live.yahoo(path, params))
    monkeypatch.setattr(live.server, "navs_of", lambda ticker: asked.append(ticker))
    marks = lambda symbol: [(t["qty"], t["price"]) for t in live.get("/api/trades?symbol=" + symbol)]
    assert (marks("CCC.BK"), marks("X.BKFUND"), asked) == ([], [(7, 9)], [])      # never traded, and a fund, which has no splits: nothing to ask
    assert marks("AAA.BK") == marks("AAA.BK") == [(30, 10)] and asked == ["AAA.BK"]


def test_marks_whose_splits_cannot_be_read_are_not_shown_at_the_old_prices(live, monkeypatch):
    clock = [1_000_000.0]
    monkeypatch.setattr(live.server.outside, "now", lambda: clock[0])
    live.rows = ["2021-01-04,AAA.BK,Buy,3,100,0,THB,"]
    live.splits["AAA.BK"] = [("2022-06-01", 10)]
    said, h = [], object.__new__(live.server.Handler)
    h.path, h.headers, h.reply = "/api/trades?symbol=AAA.BK", {"Host": "localhost"}, lambda code, body: said.append((code, body))
    h.do_GET()
    ((code, body),) = said
    assert code == 503 and "splits of AAA.BK" in body["error"]
    live.closes["AAA.BK"] = {"2021-01-04": 100.0}
    clock[0] += 61                                       # a passing fault lasts a minute
    assert [(t["qty"], t["price"]) for t in live.get("/api/trades?symbol=AAA.BK")] == [(30, 10)]


def test_marks_asked_for_beside_the_whole_portfolio_do_not_read_the_history_twice(live, monkeypatch):
    server, asked, begun, go = one_holding(live), [], threading.Event(), threading.Event()

    def slow(path, params):
        if path.endswith("AAA.BK") and "period1" in params:
            asked.append(path)
            begun.set()
            go.wait(10)
        return live.yahoo(path, params)

    monkeypatch.setattr(server, "fetch", slow)
    with ThreadPoolExecutor(3) as pool:
        whole = pool.submit(server.desk)
        assert begun.wait(10)
        marks = [pool.submit(server.symbol_trades, "AAA.BK") for _ in range(2)]
        time.sleep(0.1)                                  # time enough to ask, if they were going to
        go.set()
        assert [[t["qty"] for t in m.result()] for m in marks] == [[10], [10]] and whole.result().hist["AAA.BK"]
    assert len(asked) == 1


def test_the_marks_of_every_symbol_agree_with_the_ledger_of_the_whole_portfolio():
    """On the main fixture: with a split, funds, crypto, Thai shares, what was sold, and what was never traded."""
    code = ("import json\nfrom scripts.charts import __main__ as app\n"
            "app.sync_sheet(True)\nrows = json.loads(app.TRADES.read_text(encoding='utf-8'))['trades']\n"
            "symbols = [*sorted({t['ticker'] for t in rows if t['ticker']}), 'ZZZ']\nmarks = {s: app.symbol_trades(s) for s in symbols}\n"
            "whole = app.trades_of_today()\nkeys = ('date', 'action', 'qty', 'price', 'currency')\n"
            "same = {s: [{k: t[k] for k in keys} for t in whole if t['ticker'] == s and t['action'] in ('BUY', 'SELL')] for s in symbols}\n"
            "print(json.dumps([marks == same, len(symbols), sum(map(len, marks.values())), marks['NVDA'][0]['qty']]))")
    env = {**os.environ, "VAULTCHART_FIXTURE": str(Path(__file__).parent / "fixtures/main")}
    out = subprocess.run([sys.executable, "-c", code], cwd=Path(__file__).resolve().parents[2], env=env, capture_output=True, text=True, check=True).stdout
    same, symbols, marks, bought = json.loads(out)
    assert same and symbols > 8 and marks > 20 and bought == 4.25 * 4


def without_gains(whole):
    return {**whole, "warnings": [], "positions": [{k: v for k, v in p.items() if k != "gain"} for p in whole["positions"]]}


def test_shares_and_costs_wait_for_no_newest_price_and_are_those_of_the_whole_answer(live, monkeypatch):
    days = {"2021-01-04": 100.0, "2023-01-04": 9.0}
    live.closes |= {name: dict(days) for name in ("AAA.BK", "BBB.BK", "CCC.BK", "SOLD.BK", "THB=X")}
    live.splits |= {"AAA.BK": [("2020-06-01", 3), ("2022-06-01", 10)], "BBB.BK": [("2022-06-01", 0.1)]}
    live.rows = ["2021-01-04,AAA.BK,Buy,3,100,1.5,THB,Dime", "2023-01-04,AAA.BK,Buy,7,9.13,0.7,THB,Webull", "2023-01-05,AAA.BK,Sell,11,9,0.3,THB,Dime",       # a split before the first purchase, and one between two
                 "2021-01-04,BBB.BK,Buy,10,5,0,THB,", "2023-01-04,BBB.BK,Sell,1,60,0,THB,", "2023-02-01,BBB.BK,Buy,2,55,1,THB,",                              # all sold in the shares of after the split, and bought again
                 "2021-01-04,CCC.BK,Buy,3,7.1,0.1,USD,Dime", "2021-02-04,X.BKFUND,Buy,7,9,0,THB,", "2021-02-04,SOLD.BK,Buy,1,9,0,THB,", "2021-02-05,SOLD.BK,Sell,1,9,0,THB,"]
    asked = []
    monkeypatch.setattr(live.server, "fetch", lambda path, params: asked.append((path.rsplit("/", 1)[-1], "period1" in params)) or live.yahoo(path, params))
    monkeypatch.setattr(live.server, "navs_of", lambda ticker: asked.append((ticker, False)) or [("2023-01-04", 10.0)])
    first = live.get("/api/holdings?gain=0")
    assert sorted(asked) == [(name, True) for name in ("AAA.BK", "BBB.BK", "CCC.BK", "SOLD.BK")]             # the histories that carry the splits, and nothing else
    assert first == without_gains(live.get("/api/holdings"))
    assert [(p["ticker"], p["qty"], p["currency"]) for p in first["positions"]] == [("AAA.BK", 26, "THB"), ("BBB.BK", 2, "THB"), ("CCC.BK", 3, "USD"), ("X.BKFUND", 7, "THB")]
    asked.clear()
    assert live.get("/api/holdings?gain=0") == first and asked == []


def test_shares_and_costs_wait_for_no_newest_price_when_the_sheet_is_read_again(live, monkeypatch):
    clock, asked = [1_000_000.0], []
    monkeypatch.setattr(live.server.outside, "now", lambda: clock[0])
    live.closes["AAA.BK"] = {"2021-01-04": 100.0}
    live.rows = ["2021-01-04,AAA.BK,Buy,3,100,0,THB,"]
    first = live.get("/api/holdings?gain=0")
    clock[0] += live.server.SYNC_EVERY + 1
    monkeypatch.setattr(live.server, "fetch", lambda path, params: asked.append(path) or live.yahoo(path, params))
    assert live.get("/api/holdings?gain=0") == first and live.server._sync["at"] == clock[0] and asked == []


def test_there_is_no_cost_when_the_splits_of_something_held_cannot_be_read(live):
    def get():
        said, h = [], object.__new__(live.server.Handler)
        h.path, h.headers, h.reply = "/api/holdings?gain=0", {"Host": "localhost"}, lambda code, body: said.append((code, body))
        h.do_GET()
        return said[0]

    live.closes["AAA.BK"] = {"2021-01-04": 100.0}
    live.rows = ["2021-01-04,AAA.BK,Buy,3,100,0,THB,", "2021-01-04,GONE.BK,Buy,3,100,0,THB,", "2021-01-05,GONE.BK,Sell,3,100,0,THB,"]
    code, body = get()
    assert code == 200 and [p["ticker"] for p in body["positions"]] == ["AAA.BK"]                             # what was sold long ago needs no history
    live.rows.append("2021-01-06,NEW.BK,Buy,1,100,0,THB,")
    live.server.sync_sheet(True)
    code, body = get()
    assert code == 503 and "splits of NEW.BK" in body["error"]


def test_shares_and_costs_agree_with_the_whole_answer_on_the_main_fixture():
    """With a split, funds, crypto, Thai shares and what was sold."""
    code = ("import json\nfrom scripts.charts import __main__ as app\napp.sync_sheet(True)\n"
            "print(json.dumps([app.holdings_at_cost(), app.holdings_list()]))")
    env = {**os.environ, "VAULTCHART_FIXTURE": str(Path(__file__).parent / "fixtures/main")}
    first, whole = json.loads(subprocess.run([sys.executable, "-c", code], cwd=Path(__file__).resolve().parents[2], env=env, capture_output=True, text=True, check=True).stdout)
    assert first == without_gains(whole) and len(first["positions"]) > 8


def move_on(monkeypatch, server, seconds):
    now = server.outside.now() + seconds
    monkeypatch.setattr(server.outside, "now", lambda: now)


def test_a_holding_that_looks_sold_out_before_its_split_still_gets_todays_price(live, monkeypatch):
    live.closes["AAA.BK"] = {"2026-01-05": 100.0, "2026-05-19": 24.0}
    live.newer["AAA.BK"] = {"2026-05-20": 25.0}
    live.splits["AAA.BK"] = [("2026-03-02", 4)]
    live.rows = ["2026-01-05,AAA.BK,Buy,10,100,0,THB,", "2026-04-01,AAA.BK,Sell,10,30,0,THB,"]     # 10 bought, 10 sold, 30 still held
    assert live.server.sync_sheet(True)["ok"]
    live.server.portfolio_route("/api/portfolio", {})
    move_on(monkeypatch, live.server, 21)                  # the last five days are read once the whole history is not new
    answer = live.server.portfolio_route("/api/portfolio", {})
    (held,) = answer["holdings"]
    assert held["shares"]["value"] == 30 and held["price"]["value"] == 25 and held["value"]["value"] == 750


def test_the_last_five_days_are_not_read_right_after_the_whole_history(live, monkeypatch):
    live.closes.update({symbol: {"2026-05-18": 10.0} for symbol in ("SPY", "QQQ")})
    server, asked, real = one_holding(live), [], live.server.fetch

    def count(path, params):
        symbol = urllib.parse.unquote(path.rsplit("/", 1)[-1])
        if params.get("range") == "5d" and symbol in live.closes:     # not what valuing the models asks for
            asked.append(symbol)
        return real(path, params)

    monkeypatch.setattr(server, "fetch", count)
    server.portfolio_route("/api/portfolio", {})
    assert asked == ["THB=X"]                            # every baht figure depends on it
    asked.clear()
    move_on(monkeypatch, server, 21)
    server.portfolio_route("/api/portfolio", {})
    assert sorted(asked) == ["AAA.BK", "QQQ", "SPY", "THB=X"]


def test_the_list_of_holdings_has_shares_after_a_split():
    """On the main fixture: 4.25 NVDA bought, a 4-for-1 split, then 6.5 sold."""
    code = ("import json\nfrom scripts.charts import __main__ as app\n"
            "app.sync_sheet(True)\nprint(json.dumps(app.holdings_list()['positions']))")
    env = {**os.environ, "VAULTCHART_FIXTURE": str(Path(__file__).parent / "fixtures/main")}
    out = subprocess.run([sys.executable, "-c", code], cwd=Path(__file__).resolve().parents[2], env=env, capture_output=True, text=True, check=True).stdout
    nvda = next(p for p in json.loads(out) if p["ticker"] == "NVDA")
    assert nvda["qty"] == pytest.approx(4.25 * 4 - 6.5) and nvda["symbol"] == "NVDA" and nvda["currency"] == "USD"
    assert nvda["gain"] == pytest.approx(56.00 / nvda["avg_cost"] - 1)               # at the quote: the last close, not the early price


def one_holding(live):
    live.closes["AAA.BK"] = {"2026-05-18": 10.0}
    live.rows = ["2026-05-18,AAA.BK,Buy,10,10,0,THB,"]
    assert live.server.sync_sheet(True)["ok"]
    return live.server


def history_reads(live, monkeypatch, *rows, symbol="AAA.BK"):
    """A ledger of one symbol whose figures have been made once. Gives (server, clock, reads): `reads(seconds)` moves the clock
    on, makes the figures again and says how often the symbol's whole history has been asked for."""
    server, clock, asked = live.server, [1_000_000.0], []
    live.closes[symbol] = {"2026-01-05": 100.0, "2026-05-19": 24.0}
    live.rows = list(rows)

    def yahoo(path, params):
        if path.endswith("/" + symbol) and "period1" in params:
            asked.append(clock[0])
        return live.yahoo(path, params)

    def reads(seconds=0):
        clock[0] += seconds
        server.load_desk(("SPY", "QQQ"))
        return len(asked)

    monkeypatch.setattr(server.outside, "now", lambda: clock[0])
    monkeypatch.setattr(server, "fetch", yahoo)
    assert server.sync_sheet(True)["ok"] and reads() == 1
    return server, clock, reads


SOLD = ("2026-01-05,AAA.BK,Buy,10,100,0,THB,", "2026-04-01,AAA.BK,Sell,10,30,0,THB,")


def test_the_history_of_a_sold_ticker_is_kept_for_an_hour(live, monkeypatch):
    _, _, reads = history_reads(live, monkeypatch, *SOLD)
    assert [reads(16 * 60), reads(45 * 60)] == [1, 2]


def test_buying_a_sold_ticker_again_reads_its_history_at_once(live, monkeypatch):
    server, _, reads = history_reads(live, monkeypatch, *SOLD)
    assert reads(16 * 60) == 1
    live.rows.append("2026-05-19,AAA.BK,Buy,5,24,0,THB,")
    server.sync_sheet(True)
    assert reads() == 2


@pytest.mark.parametrize("symbol, split", [("AAA.BK", [("2026-03-02", 4)]), ("SPY", [])], ids=["held after its split", "a benchmark"])
def test_a_history_that_is_still_needed_is_read_every_quarter_hour(live, monkeypatch, symbol, split):
    live.splits[symbol] = split                          # 10 bought and 10 sold: with the split, 30 are still held
    _, _, reads = history_reads(live, monkeypatch, *(row.replace("AAA.BK", symbol) for row in SOLD), symbol=symbol)
    assert reads(16 * 60) == 2


def test_a_failed_reading_of_a_sold_tickers_history_is_retried_after_a_minute(live, monkeypatch):
    _, _, reads = history_reads(live, monkeypatch, *SOLD)
    del live.closes["AAA.BK"]                            # Yahoo has nothing for it now
    assert [reads(61 * 60), reads(30), reads(31)] == [2, 2, 3]


def test_a_sheet_read_while_the_figures_are_being_made_is_in_the_next_answer(live, monkeypatch):
    """Refresh reads the Sheet while a poll is half way through the old one: the poll's answer must not count as new."""
    server, real = one_holding(live), None
    real = server.load_desk

    def read_meanwhile(indexes):
        found = real(indexes)
        monkeypatch.setattr(server, "load_desk", real)
        live.rows.append("2026-05-19,AAA.BK,Buy,5,11,0,THB,")
        server.sync_sheet(True)
        return found

    monkeypatch.setattr(server, "load_desk", read_meanwhile)
    shares = lambda: server.portfolio_route("/api/portfolio", {})["holdings"][0]["shares"]["value"]
    assert [shares(), shares()] == [10, 15]


@pytest.fixture
def later(live, monkeypatch):
    """The server six minutes after its last answer, on a clock that moves: the Sheet is read again, with every price. `asked` has the requests
    to Yahoo as (symbol, start or range)."""
    server, ahead = one_holding(live), [0]
    monkeypatch.setattr(server.outside, "now", lambda: time.time() + ahead[0])
    server._cache.clear()
    live.get("/api/portfolio")
    server._cache.clear()
    ahead[0], live.asked, real = 360, [], live.yahoo

    def fetch(path, params):
        live.asked.append((path.rsplit("/", 1)[-1], params.get("period1") or params["range"]))
        return real(path, params)
    monkeypatch.setattr(server, "fetch", fetch)
    return live


def reading_the_sheet(live, monkeypatch, before):
    monkeypatch.setattr(live.server.urllib.request, "urlopen", lambda *a, **k: before() or io.BytesIO(live.sheet().encode()))


def test_the_prices_are_read_while_the_sheet_is_and_none_is_asked_for_twice(later, monkeypatch):
    seen = []
    until = time.time() + 5

    def slow_sheet():
        while time.time() < until and ("THB%3DX", "5d") not in later.asked:
            time.sleep(0.01)
        seen.extend(later.asked)
    reading_the_sheet(later, monkeypatch, slow_sheet)
    with ThreadPoolExecutor(3) as pool:                  # a page asks for several answers at once
        answers = list(pool.map(later.get, ["/api/portfolio", "/api/attention", "/api/holdings"]))
    assert ("THB%3DX", "5d") in seen and answers[0]["holdings"][0]["shares"]["value"] == 10
    prices = [a for a in later.asked if a[1] == "5d" or isinstance(a[1], int)]
    assert len({a for a in prices if a[0] == "THB%3DX"}) == 2 and len([a for a in prices if a[0] == "THB%3DX"]) == 2


def test_refresh_reads_the_prices_while_the_sheet_is_read(later, monkeypatch):
    server, seen, until = later.server, [], time.time() + 5
    server._sync["at"] = server.outside.now()                                  # it was read just now, and is read again all the same

    def slow_sheet():
        while time.time() < until and ("THB%3DX", "5d") not in later.asked:
            time.sleep(0.01)
        seen.extend(later.asked)
    reading_the_sheet(later, monkeypatch, slow_sheet)
    later.rows.append("2026-05-19,AAA.BK,Buy,5,11,0,THB,")
    assert later.get("/api/sync")["ok"] and ("THB%3DX", "5d") in seen
    assert later.get("/api/portfolio")["holdings"][0]["shares"]["value"] == 15          # the figures are of the new Sheet
    assert later.asked.count(("THB%3DX", "5d")) == 1


@pytest.mark.parametrize("sheet", ["read", "failed", "changed"])
@pytest.mark.parametrize("prices", ["read", "failed"])
def test_nothing_is_still_being_read_after_an_answer(later, monkeypatch, sheet, prices):
    """On Vercel a process sleeps between answers: what it was reading then would fail, and count as no price."""
    running, real, before = [], later.server.fetch, set(threading.enumerate())

    def slow(path, params):
        running.append(path)
        try:
            time.sleep(0.05)
            if prices == "failed":
                raise OSError("no network")
            return real(path, params)
        finally:
            running.remove(path)
    monkeypatch.setattr(later.server, "fetch", slow)
    if sheet == "failed":
        monkeypatch.setattr(later, "sheet", lambda: "<html>Sign in</html>")
    if sheet == "changed":
        later.rows.append("2026-05-19,AAA.BK,Buy,5,11,0,THB,")
    answer = later.get("/api/portfolio")
    assert not running and set(threading.enumerate()) <= before
    assert answer["holdings"][0]["shares"]["value"] == (15 if sheet == "changed" and prices == "read" else 10)


def test_a_sheet_with_other_trades_ends_the_reading_for_the_trades_before(later, monkeypatch):
    """A first trade that is earlier than any before needs every history from an earlier day."""
    server = later.server
    later.closes |= {f"T{i}.BK": {"2024-01-02": 8.0, "2026-05-18": 10.0} for i in range(40)}
    later.rows += [f"2026-05-18,T{i}.BK,Buy,10,10,0,THB," for i in range(40)]
    server.sync_sheet(True)
    server._sync["at"], server._desk["at"], before, real = 0.0, 0.0, server._sync["changed_at"], server.fetch
    later.rows.append("2024-01-02,T0.BK,Buy,1,8,0,THB,")
    until = time.time() + 5
    histories = lambda: [start for symbol, start in later.asked if isinstance(start, int)]

    def fetch(path, params):                             # no history arrives before the Sheet, which arrives once some are asked for
        found = real(path, params)
        while "period1" in params and time.time() < until and server._sync["changed_at"] == before:
            time.sleep(0.01)
        return found
    monkeypatch.setattr(server, "fetch", fetch)

    def slow_sheet():
        while time.time() < until and not histories():
            time.sleep(0.01)
    reading_the_sheet(later, monkeypatch, slow_sheet)
    held = {h["ticker"]: h["shares"]["value"] for h in later.get("/api/portfolio")["holdings"]}
    starts = sorted(set(histories()))
    assert len(held) == 41 and held["T0.BK"] == 11 and len(starts) == 2
    assert histories().count(starts[1]) < 20                                  # only those begun before the Sheet had been read, of 44


def test_reading_ahead_stops_once_it_was_kept_waiting(later, monkeypatch):
    """What it read first expires after 20 seconds, so anything asked for after a long wait would be asked for twice."""
    server = later.server
    server._desk["at"] = 0.0
    monkeypatch.setattr(server, "DESK_EVERY", 0)                               # so it has waited too long already
    server.read_ahead(server._sync["changed_at"])
    assert [a for a in later.asked if a[0] != "SPY"] == []


def test_webulls_cash_is_read_beside_the_prices(later, monkeypatch):
    server, until = later.server, time.time() + 5

    def cash(*a):
        while time.time() < until and ("THB%3DX", "5d") not in later.asked:
            time.sleep(0.01)
        return webull.balance_rows({"2026-05-20": {"THB": 500.0}}), ("THB%3DX", "5d") in later.asked
    monkeypatch.setattr(server.webull_check, "cash_rows", cash)
    server._sync["at"] = server.outside.now()                                  # the Sheet needs no reading
    assert later.get("/api/portfolio")["cash"]["value"]["value"] == 500 and server.desk().health["webull"] == {"live": True, "days": 1}


def test_the_webull_check_waits_for_no_price_before_it_asks_webull(later, monkeypatch):
    monkeypatch.setattr(later.server.webull_check, "check", lambda *a, **k: {"asked before": list(later.asked)})
    assert later.get("/api/webull") == {"asked before": []}


KNOWN = "2026-05-18;AAA.BK,BBB.BK;CCC.BK"


@pytest.fixture
def cold(live, monkeypatch):
    """A server that has just started and has no trades yet. `asked` has the symbols asked of Yahoo, `ahead` those asked before the Sheet had come."""
    live.closes |= {f"{t}.BK": {"2026-05-18": 10.0, "2026-05-19": 11.0} for t in ("AAA", "BBB", "CCC", "DDD")}
    live.rows = ["2026-05-18,AAA.BK,Buy,10,10,0,THB,", "2026-05-18,BBB.BK,Buy,5,10,0,THB,", "2026-05-18,CCC.BK,Buy,3,10,0,THB,", "2026-05-19,CCC.BK,Sell,3,11,0,THB,"]
    live.asked, live.ahead, real = [], [], live.yahoo

    def fetch(path, params):
        live.asked.append(urllib.parse.unquote(path.rsplit("/", 1)[-1]))
        return real(path, params)
    monkeypatch.setattr(live.server, "fetch", fetch)

    def slow_sheet():
        until = time.time() + 0.3
        while time.time() < until and len(set(live.asked)) < 7:
            time.sleep(0.01)
        live.ahead = list(live.asked)
    reading_the_sheet(live, monkeypatch, slow_sheet)
    return live


def test_what_the_browser_saw_last_lets_a_new_server_read_the_prices_beside_the_sheet(cold):
    before = set(threading.enumerate())
    with ThreadPoolExecutor(2) as pool:                  # a page asks for two at once
        answer, _ = pool.map(lambda path: cold.get(path, X_Known=KNOWN), ["/api/portfolio", "/api/attention"])
    assert {"AAA.BK", "BBB.BK", "CCC.BK", "THB=X", "SPY", "QQQ"} <= set(cold.ahead)
    assert cold.asked.count("CCC.BK") == 1 and cold.asked.count("AAA.BK") == 1          # the history of each, and none twice
    assert set(threading.enumerate()) <= before and {h["ticker"]: h["shares"]["value"] for h in answer["holdings"]} == {"AAA.BK": 10, "BBB.BK": 5}


HINTS = {"right": KNOWN, "in another order": "2026-05-18;BBB.BK,AAA.BK;CCC.BK", "one was sold since": "2026-05-18;AAA.BK,BBB.BK,CCC.BK;", "one was bought since": "2026-05-18;AAA.BK;CCC.BK",
         "one is held no more": "2026-05-18;AAA.BK,BBB.BK,DDD.BK;CCC.BK", "another first day": "2020-01-02;AAA.BK,BBB.BK;CCC.BK", "forged": "2026-05-18;ZZZ.BK,DDD.BK;SPY,THB=X",
         "far too old": "0001-01-01;AAA.BK;", "still to come": "2026-05-21;AAA.BK;", "no day": "2026-02-30;AAA.BK;", "no names": "2026-05-18;;", "two parts": "2026-05-18;AAA.BK", "not a ticker": "2026-05-18;../etc;",
         "rubbish": "<a>;%00;\u00e9", "too long": "2026-05-18;" + ",".join(["AAA.BK"] * 400) + ";"}
UNREAD = ("far too old", "still to come", "no day", "no names", "two parts", "not a ticker", "rubbish", "too long")


@pytest.mark.parametrize("name", HINTS)
def test_no_figure_depends_on_what_the_browser_says_it_saw(cold, monkeypatch, name):
    monkeypatch.setattr(cold.server.outside, "now", lambda: 1779280200.0)
    pages = ["/api/portfolio", "/api/attention", "/api/lots", "/api/trades"]
    said = [cold.get(path, X_Known=HINTS[name]) for path in pages]
    if name in UNREAD:
        assert cold.ahead == []
    for path in (cold.server.TRADES, cold.server.ledger_reader.OUT):
        path.unlink()
    cold.server._cache.clear()
    cold.server._sync.update(at=0.0, read=0.0, ok=None, trades=0, changed_at=0.0)
    cold.server._desk.update(at=0.0, desk=None)
    before = list(cold.asked)
    assert [cold.get(path) for path in pages] == said
    assert cold.ahead == before                          # without a word from the browser nothing is asked for before the Sheet has come


def test_a_server_that_has_trades_goes_by_them_alone(cold):
    cold.get("/api/portfolio")
    cold.server._cache.clear()
    cold.server._sync["at"], cold.server._desk["at"] = 0.0, 0.0
    cold.asked.clear()
    cold.get("/api/portfolio", X_Known="2026-05-18;DDD.BK;")
    assert "DDD.BK" not in cold.asked and "AAA.BK" in cold.ahead


def test_what_is_read_for_the_browsers_tickers_has_a_limit_and_ends_when_the_sheet_has_others(cold, monkeypatch):
    server = cold.server
    names = [f"Z{i}.BK" for i in range(300)]
    assert {t["ticker"] for t in server.remembered(f"2026-05-18;{','.join(names[:140])};{','.join(names[140:180])}")} - {""} == set(names[:150])
    until, real = time.time() + 5, server.fetch

    def fetch(path, params):                             # none comes before the Sheet
        while time.time() < until and server._sync["changed_at"] == 0:
            time.sleep(0.01)
        return real(path, params)
    monkeypatch.setattr(server, "fetch", fetch)
    cold.get("/api/portfolio", X_Known=f"2026-05-18;{','.join(names[:140])};")
    assert len([s for s in cold.asked if s.startswith("Z")]) < 20


def test_without_a_sheet_a_new_server_does_not_go_on_reading_for_the_browsers_tickers(cold, monkeypatch):
    server, names = cold.server, ",".join(f"Z{i}.BK" for i in range(140))
    until, real, before = time.time() + 5, server.fetch, set(threading.enumerate())

    def fetch(path, params):
        while time.time() < until and server._sync["ok"] is None:
            time.sleep(0.01)
        return real(path, params)
    monkeypatch.setattr(server, "fetch", fetch)
    monkeypatch.setattr(cold, "sheet", lambda: "<html>Sign in</html>")
    server.sync_beside_prices(known=f"2026-05-18;{names};")
    assert len(cold.asked) < 20 and server._desk["desk"] is None and not server.TRADES.exists() and set(threading.enumerate()) <= before


def test_a_report_that_is_over_in_new_york_leaves_the_calendar_although_the_list_is_hours_old(live, monkeypatch):
    server, asked = one_holding(live), []
    report = {"symbol": "AAA", "date": "2026-05-19", "days": 0, "when": "", "eps_estimate": None, "revenue_estimate": None}
    monkeypatch.setattr(server, "earnings_dates", lambda symbols: asked.append(symbols) or [report])
    left = []
    for hour in (3, 6):                                  # 22:00 there on the 19th, and 1:00 on the 20th
        monkeypatch.setattr(server.outside, "now", lambda hour=hour: stamp("2026-05-20") + hour * 3600)
        left.append(len(server.load_desk(("SPY", "QQQ")).earnings))
    assert (left, len(asked)) == ([1, 0], 1)


def test_the_last_figures_stay_when_the_exchange_rate_cannot_be_read(live, monkeypatch):
    server, clock = one_holding(live), [1_000_000.0]
    monkeypatch.setattr(server.outside, "now", lambda: clock[0])
    server._cache.clear()
    first = server.portfolio_route("/api/portfolio", {})
    rate = live.closes.pop("THB=X")
    clock[0] += 901                                      # everything kept has expired, and Yahoo has no rate now
    assert server.portfolio_route("/api/portfolio", {}) == first and server.holdings_list()["positions"]
    stale = next(item for item in server.portfolio_route("/api/health", {})["items"] if item["id"] == "stale")
    assert stale["level"] == "problem" and "exchange rate" in stale["lines"][0]
    live.closes["THB=X"] = {"2021-01-04": 34.0} if rate else {}
    clock[0] += 61                                       # a passing fault lasts a minute, not a quarter of an hour
    server.portfolio_route("/api/portfolio", {})
    assert server.desk().hist["THB=X"]["closes"]["2021-01-04"] == 34.0
    assert not [item for item in server.portfolio_route("/api/health", {})["items"] if item["id"] == "stale"]


# ----- the answer of a page beside a main answer that is on screen -----
PARTS = ["/api/lots?", "/api/trades?p=Total", "/api/grid?", "/api/series?", "/api/holding?ticker=AAA.BK", "/api/memos?", "/api/reviews?", "/api/journal?", "/api/decisions?", "/api/look?", "/api/year?y=2026",
         "/api/plan/rebalance?", "/api/plan/goal?", "/api/health?"]


class Clock:
    """The server with one holding, a clock that a test moves, and a count of how often everything was read."""

    def __init__(self, live, monkeypatch):
        self.live, self.now, self.reads = live, stamp("2026-05-20") + 36000.0, []
        monkeypatch.setattr(live.server.outside, "now", lambda: self.now)
        self.server, real = one_holding(live), live.server.load_desk
        self.load = real
        monkeypatch.setattr(live.server, "load_desk", lambda indexes: self.reads.append(indexes) or self.load(indexes))

    def price(self, price):
        self.live.newer["AAA.BK"] = {"2026-05-20": price}
        self.live.server._cache.clear()                  # whatever is read from now on has the new price

    def main(self, more=""):
        return self.live.get("/api/portfolio?" + more)["summary"]["value"]["value"]

    def holding(self, beside=None):
        return self.live.get("/api/holding?ticker=AAA.BK", beside)["now"]["value"]["value"]


@pytest.fixture
def clock(live, monkeypatch):
    return Clock(live, monkeypatch)


def test_a_page_beside_the_main_answer_is_made_from_the_same_reading_and_waits_for_no_price(clock):
    assert clock.main() == 100
    clock.price(20.0)
    clock.now += 40
    for part in PARTS:
        clock.live.get(part, beside=40)
    assert clock.holding(beside=40) == 100 and len(clock.reads) == 1             # as on the screen it opens over
    clock.now += 255
    for part in PARTS:
        clock.live.get(part, beside=295)
    assert clock.holding(beside=295) == 100 and len(clock.reads) == 1            # also when that is nearly due to be read again
    assert clock.main() == 200 and clock.holding(beside=0) == 200 and len(clock.reads) == 2      # a main answer that takes no other's place is never that old


def test_a_split_between_two_readings_never_leaves_the_old_shares_beside_the_new_price(clock, monkeypatch):
    """The price of today is read every 20 seconds, the history that lists the splits every 15 minutes."""
    live, whole, real = clock.live, [], clock.live.server.fetch
    monkeypatch.setattr(live.server, "fetch", lambda path, params: ("period1" in params and "AAA.BK" in path and whole.append(clock.now), real(path, params))[1])
    assert clock.main() == 100 and len(whole) == 1
    live.closes["AAA.BK"], live.newer["AAA.BK"], live.splits["AAA.BK"] = {"2026-05-18": 1.0}, {"2026-05-20": 1.1}, [("2026-05-20", 10)]
    for wait in (30, 30, 300, 300):
        clock.now += wait
        assert clock.main() == pytest.approx(110)                                # 100 at 1.1, never 10 at 1.1
    assert len(whole) == 2                                                       # it was read once more, not at every price


def test_a_split_that_only_the_last_days_list_does_not_keep_the_page_from_answering(clock, monkeypatch):
    live, real = clock.live, clock.live.server.fetch

    def fetch(path, params):
        answer = real(path, params)
        if "period1" in params:
            answer["chart"]["result"][0]["events"] = {}
        return answer
    monkeypatch.setattr(live.server, "fetch", fetch)
    clock.main()
    live.splits["AAA.BK"] = [("2026-05-20", 10)]
    clock.now += 30
    assert clock.main() == 100


@pytest.mark.parametrize("beside", [None, "", 0, -5, "nan", "abc", "1e400"])
def test_without_a_main_answer_on_screen_a_page_gets_a_new_reading(clock, beside):
    clock.main()
    clock.price(20.0)
    clock.now += 40
    assert clock.holding(beside) == 200


def test_a_page_is_never_made_from_a_much_older_reading_than_the_main_answer_beside_it(clock):
    """That may have come from another process, whose reading is newer. And nothing is made from one much over six minutes old."""
    clock.main()
    clock.price(20.0)
    clock.now += 40
    assert clock.holding(beside=10) == 200
    clock.price(30.0)
    clock.now += clock.server.DESK_EVERY + clock.server.BESIDE
    assert clock.holding(beside=9999) == 300


def test_attention_is_not_read_from_an_older_reading_whatever_is_asked_nor_is_an_address_heard_that_asks_for_one(clock):
    clock.main()
    for n, (path, beside) in enumerate((("/api/portfolio?beside=60", None), ("/api/attention?beside=60", 60), ("/api/health?beside=60", None)), 2):
        clock.now += 30
        clock.live.get(path, beside=beside)
        assert len(clock.reads) == n


# ----- the main answer to another choice, which takes the place of the one on screen -----
def worth(answer):
    return answer["summary"]["value"]["value"]


def test_another_currency_cost_basis_or_portfolio_is_the_same_moment_and_waits_for_no_price(clock):
    """Also one that was never opened, and one after another. Its figures are those that a reading made when the first one was would have given."""
    ways = ["base=USD", "basis=fifo", "base=USD&basis=fifo&p=Total", *("p=" + urllib.parse.quote(line["id"]) for line in clock.live.get("/api/portfolio?")["portfolios"])]
    then = [clock.live.get("/api/portfolio?" + way) for way in ways]
    clock.server._desk.update(at=0.0, read=0.0, desk=None)
    clock.main()
    reads = len(clock.reads)
    clock.price(20.0)
    for age, way, was in zip((25, 40, 59, 59, 59, 59), ways, then):
        clock.now = clock.server._desk["at"] + age
        assert clock.live.get("/api/portfolio?" + way, beside=age)["summary"] == was["summary"], way
    assert len(clock.reads) == reads
    assert clock.main() == 200                           # what is asked for without one on screen: Refresh, the renewal, a tab one comes back to


def test_the_renewal_after_a_page_made_from_older_prices_brings_new_ones_and_the_rows_of_the_sheet_to_all_of_it(clock):
    clock.main()
    clock.price(20.0)
    clock.live.rows.append("2026-05-20,AAA.BK,Buy,5,10,0,THB,")
    clock.now += clock.server.SYNC_EVERY - 1
    assert clock.holding(beside=299) == 100
    clock.now += 1
    assert clock.main() == 300 and clock.holding() == 300 and len(clock.reads) == 2


def test_a_main_answer_from_a_process_with_a_much_older_reading_or_none_is_read_anew(clock):
    """Vercel may send the next request to another one."""
    clock.main()
    clock.price(20.0)
    clock.now += 45
    assert worth(clock.live.get("/api/portfolio?basis=fifo", beside=25)) == 200          # the one on screen came 20 s after this reading, so it is not of it
    clock.price(30.0)
    clock.server._desk.update(at=0.0, read=0.0, desk=None)
    assert worth(clock.live.get("/api/portfolio?basis=fifo", beside=1)) == 300
    clock.price(40.0)
    clock.now += clock.server.DESK_EVERY + clock.server.BESIDE
    assert worth(clock.live.get("/api/portfolio?basis=fifo", beside=9999)) == 400


def test_a_main_answer_to_another_choice_has_the_new_rows_of_the_sheet(clock):
    clock.main()
    clock.live.rows.append("2026-05-20,AAA.BK,Buy,5,10,0,THB,")
    assert clock.live.get("/api/sync")["ok"]
    assert worth(clock.live.get("/api/portfolio?basis=fifo", beside=1)) == 150


def test_after_a_failed_reading_a_main_answer_to_another_choice_tries_again(clock):
    clock.main()
    real = clock.load

    def fails(indexes):
        raise OSError("no network")

    clock.load = fails
    clock.now += 25
    assert clock.main() == 100 and len(clock.reads) == 2
    clock.load = real
    clock.price(20.0)
    clock.now += 21
    assert worth(clock.live.get("/api/portfolio?basis=fifo", beside=46)) == 200 and len(clock.reads) == 3


def test_a_main_answer_with_a_newly_chosen_index_gets_its_prices(clock):
    clock.live.closes["NEW"] = {"2026-05-18": 5.0, "2026-05-19": 6.0}
    clock.main()
    clock.price(20.0)
    clock.now += 40
    answer = clock.live.get("/api/portfolio?basis=fifo&bm=NEW", beside=40)
    assert worth(answer) == 100 and answer["same_money"]["NEW"]["session"]["value"] is not None and len(clock.reads) == 1      # the moment of the figures on screen
    clock.now += 21
    assert worth(clock.live.get("/api/portfolio?basis=fifo&bm=NEW")) == 200 and "NEW" in clock.reads[-1] and len(clock.reads) == 2


def test_a_page_after_refresh_has_the_new_rows_of_the_sheet(clock):
    clock.main()
    clock.live.rows.append("2026-05-20,AAA.BK,Buy,5,10,0,THB,")
    assert clock.live.get("/api/sync")["ok"]
    assert clock.holding(beside=1) == 150


def test_a_page_beside_the_main_answer_leaves_the_next_reading_of_the_sheet_to_that_one(clock):
    clock.main()
    clock.live.rows.append("2026-05-20,AAA.BK,Buy,5,10,0,THB,")
    clock.now += clock.server.SYNC_EVERY - 20
    assert clock.main() == 100                           # the Sheet is not five minutes old yet
    clock.now += 40
    assert clock.holding(beside=40) == 100
    assert clock.main() == 150 and clock.holding(beside=1) == 150


def test_a_page_that_comes_to_a_new_process_reads_the_sheet_itself(clock):
    clock.main()
    clock.server._desk.update(at=0.0, read=0.0, desk=None)
    clock.server._sync.update(at=0.0)
    clock.live.rows.append("2026-05-20,AAA.BK,Buy,5,10,0,THB,")
    assert clock.holding(beside=40) == 150


def test_a_page_has_the_rows_of_a_sheet_that_was_read_while_the_prices_were(clock, monkeypatch):
    real = clock.load

    def read_meanwhile(indexes):
        found, clock.load = real(indexes), real
        clock.live.rows.append("2026-05-20,AAA.BK,Buy,5,10,0,THB,")
        clock.server.sync_sheet(True)
        return found

    clock.load = read_meanwhile
    assert clock.main() == 100 and clock.holding(beside=1) == 150


def test_after_a_failed_reading_a_page_tries_again_as_soon_as_ever(clock):
    clock.main()
    real = clock.load

    def fails(indexes):
        raise OSError("no network")

    clock.load = fails
    clock.now += 25
    assert clock.main() == 100 and len(clock.reads) == 2
    assert clock.holding(beside=1) == 100 and len(clock.reads) == 2                                  # the failure counts for twenty seconds
    clock.load = real
    clock.price(20.0)
    clock.now += 25
    assert clock.holding(beside=25) == 200 and len(clock.reads) == 3
    assert not [item for item in clock.live.get("/api/health")["items"] if item["id"] == "stale"]


def test_a_page_with_a_newly_chosen_index_gets_its_prices(clock):
    clock.live.closes["NEW"] = {"2026-05-18": 5.0, "2026-05-19": 6.0}
    clock.main()
    clock.now += 40
    answer = clock.live.get("/api/grid?bm=NEW", beside=40)
    assert [index["id"] for index in answer["indexes"]][-1] == "NEW" and len(clock.reads) == 1


# ----- a benchmark that is not loaded yet -----
def asked_of_yahoo(clock, monkeypatch):
    """The symbols that daily() is asked for from now on."""
    asked, real = [], clock.server.daily
    monkeypatch.setattr(clock.server, "daily", lambda symbol, params: asked.append(symbol) or real(symbol, params))
    return asked


def test_a_new_benchmark_has_only_its_own_prices_read_and_gives_what_a_whole_reading_would(clock, monkeypatch):
    clock.live.closes |= {"NEW": {"2026-05-18": 5.0, "2026-05-19": 6.0}, "SOLD.BK": {"2026-05-18": 3.0, "2026-05-19": 4.0}}
    clock.live.newer |= {"NEW": {"2026-05-20": 7.0}, "SOLD.BK": {"2026-05-20": 5.0}}
    clock.live.rows += ["2026-05-18,SOLD.BK,Buy,10,3,0,THB,", "2026-05-19,SOLD.BK,Sell,10,4,0,THB,"]
    assert clock.live.server.sync_sheet(True)["ok"]
    clock.main()
    before, figures, asked = clock.server.desk(), clock.live.get("/api/portfolio?"), asked_of_yahoo(clock, monkeypatch)
    hist = dict(before.hist)
    clock.now += 25                                      # the whole histories are no longer new, so what gets today's price reads its last days
    for bm, reads in (("NEW", {"NEW"}), ("SOLD.BK", {"SOLD.BK"}), ("AAA.BK", set()), ("NONE", {"NONE"})):        # new, sold: without today's price until now, held, unknown
        asked.clear()
        clock.live.get("/api/portfolio?bm=" + bm, beside=25)
        assert set(asked) == reads and len(clock.reads) == 1, bm
        made = clock.server._desk["desk"]
        assert made == clock.load(clock.server._desk["indexes"]), bm                                              # with every price and name
        assert clock.live.get("/api/portfolio?", beside=25) == figures
    assert before.hist == hist and before is not made                                                             # a request may still be at work with it


def test_prices_too_old_for_the_page_are_all_read_again_with_a_new_benchmark(clock):
    clock.live.closes["NEW"] = {"2026-05-18": 5.0}
    clock.main()
    clock.price(20.0)
    clock.now += 21
    assert clock.main("bm=NEW") == 200 and len(clock.reads) == 2


def test_a_new_benchmark_does_not_make_the_other_prices_count_as_new(clock):
    clock.live.closes["NEW"] = {"2026-05-18": 5.0}
    clock.main()
    clock.price(20.0)
    clock.now += 15
    assert clock.main("bm=NEW") == 100
    clock.now += 6
    assert clock.main("bm=NEW") == 200


def test_a_new_benchmark_that_cannot_be_read_leaves_the_last_figures_and_is_tried_again(clock, monkeypatch):
    clock.live.closes["NEW"] = {"2026-05-18": 5.0, "2026-05-19": 6.0}
    clock.main()
    real = clock.server.daily

    def fails(symbol, params):
        if symbol == "NEW":
            raise OSError("no network")
        return real(symbol, params)

    monkeypatch.setattr(clock.server, "daily", fails)
    answer = clock.live.get("/api/portfolio?bm=NEW")
    assert worth(answer) == 100 and answer["same_money"]["NEW"]["value"]["value"] is None
    assert [item for item in clock.live.get("/api/health")["items"] if item["id"] == "stale"]
    monkeypatch.setattr(clock.server, "daily", real)
    assert clock.live.get("/api/portfolio?bm=NEW")["same_money"]["NEW"]["value"]["value"] is not None
    assert not [item for item in clock.live.get("/api/health")["items"] if item["id"] == "stale"]


def test_a_sheet_read_while_a_new_benchmark_is_read_is_in_the_next_answer(clock, monkeypatch):
    clock.live.closes["NEW"] = {"2026-05-18": 5.0}
    clock.main()
    real = clock.server.with_indexes

    def read_meanwhile(*a):
        found = real(*a)
        clock.live.rows.append("2026-05-20,AAA.BK,Buy,5,10,0,THB,")
        clock.server.sync_sheet(True)
        return found

    monkeypatch.setattr(clock.server, "with_indexes", read_meanwhile)
    assert clock.main("bm=NEW") == 100 and clock.main("bm=NEW") == 150


def test_parts_that_ask_for_the_same_new_benchmark_at_once_have_it_read_once(clock, monkeypatch):
    clock.live.closes["NEW"] = {"2026-05-18": 5.0, "2026-05-19": 6.0}
    clock.main()
    clock.now += 40
    asked, got, real = asked_of_yahoo(clock, monkeypatch), [], clock.server.with_indexes
    monkeypatch.setattr(clock.server, "with_indexes", lambda *a: time.sleep(0.2) or real(*a))                    # long enough for the others to arrive
    threads = [threading.Thread(target=lambda path=path: got.append(clock.live.get(path + "bm=NEW", beside=40))) for path in ("/api/portfolio?", "/api/grid?", "/api/series?kind=return&")]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(10)
    assert len(got) == 3 and asked == ["NEW"] and len(clock.reads) == 1                            # its history, which has its last days


class Slowly:
    """A reading that has begun and goes on until this is left, with the main answer that waits for it. `got` is what came of that."""

    def __init__(self, clock, ends=lambda: None):
        self.clock, self.ends, self.begun, self.go, self.got, self.others = clock, ends, threading.Event(), threading.Event(), {}, []

    def __enter__(self):
        clock, real = self.clock, self.clock.load

        def load(indexes):
            self.begun.set()
            assert self.go.wait(10)
            clock.load = real
            self.ends()
            return real(indexes)

        clock.load = load
        self.main = threading.Thread(target=lambda: self.got.update(main=clock.main()))
        self.main.start()
        assert self.begun.wait(10)
        return self

    def __exit__(self, *_):
        self.go.set()
        [thread.join(10) for thread in (self.main, *self.others)]

    def waits(self, does):
        """Whether what is done now has to wait for the reading."""
        done = threading.Event()
        self.others.append(threading.Thread(target=lambda: (does(), done.set())))
        self.others[-1].start()
        return not done.wait(0.3)


def test_while_a_reading_is_under_way_a_page_beside_the_older_figures_agrees_with_those_and_does_not_wait(clock):
    clock.main()
    clock.price(20.0)
    clock.now += 80
    with Slowly(clock) as reading:
        got = []
        assert not reading.waits(lambda: got.append(clock.holding(beside=80)))
        for part in [*PARTS, "/api/portfolio?base=USD", "/api/portfolio?basis=fifo"]:
            assert not reading.waits(lambda: clock.live.get(part, beside=80)), part
        assert got == [100] and len(clock.reads) == 2
    assert reading.got == {"main": 200} and clock.holding(beside=1) == 200 and len(clock.reads) == 2        # from then on everything is of the new one


def test_while_a_reading_is_under_way_what_wants_new_figures_waits_for_it(clock):
    clock.main()
    clock.price(20.0)
    clock.now += 80
    got = []
    with Slowly(clock) as reading:
        for path, beside in (("/api/holding?ticker=AAA.BK", None), ("/api/holding?ticker=AAA.BK", 30), ("/api/attention?", 80), ("/api/health?", None), ("/api/grid?bm=NEW", 80)):
            assert reading.waits(lambda: got.append(clock.live.get(path, beside))), (path, beside)
    assert reading.got == {"main": 200}


def test_a_sheet_with_other_rows_or_portfolios_is_in_every_page_from_the_moment_it_was_read(clock, monkeypatch):
    clock.main()
    clock.now += clock.server.SYNC_EVERY
    clock.live.rows.append("2026-05-20,AAA.BK,Buy,5,10,0,THB,")
    with Slowly(clock) as reading:                       # the main answer has read the Sheet, and now reads the prices
        got = []
        assert reading.waits(lambda: got.append(clock.holding(beside=299)))
    assert reading.got == {"main": 150}
    clock.now += clock.server.SYNC_EVERY
    monkeypatch.setattr(clock.server, "sync_portfolios", lambda: clock.server._tab.update(listed={"AAA.BK": "Growth"}))
    with Slowly(clock) as reading:
        assert reading.waits(lambda: clock.holding(beside=299))


def test_a_sheet_that_was_read_again_and_is_the_same_keeps_no_page_waiting(clock):
    clock.main()
    clock.price(20.0)
    clock.now += clock.server.SYNC_EVERY + 25
    with Slowly(clock) as reading:
        got = []
        assert not reading.waits(lambda: got.append(clock.holding(beside=325)))
        assert got == [100]
    assert reading.got == {"main": 200}


def health_says(clock, beside=None):
    said = clock.live.get("/api/health?", beside)
    return {item["id"]: item["lines"] for item in said["items"]}, {s["id"]: (s["ok"], s["at"]) for s in said["sources"]}


def test_data_health_beside_the_main_answer_is_that_of_its_reading_with_the_times_of_that_one(clock):
    began = clock.now
    clock.main()
    before = health_says(clock)
    clock.live.newer.clear()
    clock.live.closes.pop("AAA.BK")
    clock.live.server._cache.pop(next(key for key in clock.live.server._cache if key[:2] == ("hist", "AAA.BK")))        # from now on its price cannot be read
    clock.now += 80
    with Slowly(clock) as reading:
        got = []
        assert not reading.waits(lambda: got.append(health_says(clock, beside=80)))
        assert got == [before] and before[1]["memos"][1] == began                   # not the time of the reading that is under way
    found, _ = health_says(clock, beside=1)
    assert "late" in found and "late" not in before[0] and len(clock.reads) == 2        # with the new figures comes what is wrong with them


def test_a_sheet_that_could_not_be_read_a_moment_ago_is_in_data_health_beside_an_older_reading_too(clock, monkeypatch):
    clock.main()
    sheet = clock.live.sheet
    for said, wrong in (("<html>Sign in</html>", True), ("<html>Sign in</html>", True), (None, False)):
        clock.now += 40
        monkeypatch.setattr(clock.live, "sheet", (lambda: said) if said else sheet)
        clock.server.sync_sheet(force=True)
        items, sources = health_says(clock, beside=40)
        assert ("sheet" in items, sources["sheet"][0]) == (wrong, not wrong)


def test_rows_of_the_portfolios_tab_that_were_just_read_are_in_data_health_beside_an_older_reading_too(clock, monkeypatch):
    clock.main()
    clock.now += 40
    monkeypatch.setattr(clock.server, "sync_portfolios", lambda: clock.server._tab.update(warnings=["Row 3 has no ticker."]))
    clock.server.sync_sheet(force=True)
    assert health_says(clock, beside=40)[0]["portfolio_rows"] == ["Row 3 has no ticker."]


def test_after_a_reading_that_fails_data_health_says_so_beside_an_older_main_answer(clock):
    def fails(indexes):
        raise OSError("no network")

    clock.main()
    clock.load = fails
    clock.now += 40
    clock.main("bm=NEW")
    assert "stale" in health_says(clock, beside=40)[0]


def test_after_a_reading_that_fails_the_one_before_it_is_leaned_on_no_more(clock):
    def fails():
        raise OSError("no network")

    clock.main()
    clock.price(20.0)
    clock.now += 80
    with Slowly(clock, fails) as reading:
        assert not reading.waits(lambda: clock.holding(beside=80))
    assert reading.got == {"main": 100}
    clock.now += 21
    assert clock.holding(beside=101) == 200 and len(clock.reads) == 3


def test_pages_of_the_last_reading_and_a_new_reading_at_once_give_whole_answers(clock):
    """Many readings one after another, each with another price, while pages are made from whatever is there: each is of one reading, and a replaced Desk goes."""
    clock.main()
    seen, wrong, stop = set(), [], threading.Event()

    def pages():
        while not stop.wait(0.005):
            try:
                seen.update((clock.holding(beside=80), worth(clock.live.get("/api/portfolio?basis=fifo", beside=80))))
            except Exception as e:
                wrong.append(repr(e))

    threads = [threading.Thread(target=pages) for _ in range(4)]
    [t.start() for t in threads]
    gone = []
    for n in range(2, 14):
        gone.append(weakref.ref(clock.server._desk["desk"]))
        clock.price(float(n))
        clock.now += 21
        assert clock.main() == n * 10
    stop.set()
    [t.join(10) for t in threads]
    gc.collect()
    assert not wrong and len(seen) > 3 and seen <= {n * 10 for n in range(1, 14)} and not [desk for desk in gone if desk()]


def test_a_failed_reading_of_a_history_keeps_the_one_before_with_its_splits(live, monkeypatch):
    """Without its history a holding has no splits, so it would show too few shares and another value until the next reading works."""
    server, clock = live.server, [1_000_000.0]
    monkeypatch.setattr(server.outside, "now", lambda: clock[0])
    live.closes["AAA.BK"], live.splits["AAA.BK"] = {"2026-05-04": 40.0, "2026-05-18": 10.0}, [("2026-05-11", 4)]
    live.rows = ["2026-05-04,AAA.BK,Buy,5,40,0,THB,"]
    assert server.sync_sheet(True)["ok"]
    held = lambda: [(h["shares"]["value"], h["value"]["value"]) for h in server.portfolio_route("/api/portfolio", {})["holdings"]]
    late = lambda: [line for item in server.portfolio_route("/api/health", {})["items"] if item["id"] == "late" for line in item["lines"]]
    assert (held(), late()) == ([(20, 200)], [])
    kept = live.closes.pop("AAA.BK")
    clock[0] += 901                                      # everything kept has expired, and Yahoo does not answer for it now
    assert held() == [(20, 200)] and late()[0].startswith("AAA.BK: ")
    live.closes["AAA.BK"] = {**kept, "2026-05-19": 11.0}
    clock[0] += 61
    assert (held(), late()) == ([(20, 220)], [])


def test_the_chart_page_does_without_an_exchange_rate(live):
    live.closes.pop("THB=X")
    live.closes["AAA.BK"] = {"2026-05-18": 10.0}
    live.rows = ["2026-05-18,AAA.BK,Buy,10,10,0,THB,"]
    (held,) = live.get("/api/holdings")["positions"]
    assert (held["qty"], held["avg_cost"]) == (10, 10) and [t["qty"] for t in live.get("/api/trades?symbol=AAA.BK")] == [10]
    with pytest.raises(LookupError, match="exchange rate"):
        live.server.portfolio_route("/api/portfolio", {})      # these figures are converted, so there are none


def test_a_benchmark_without_prices_breaks_nothing_after_it(live, monkeypatch):
    server = one_holding(live)
    real = server.daily
    monkeypatch.setattr(server, "daily", lambda symbol, params: {"currency": "USD", "closes": {}, "splits": [], "divs": []} if symbol == "DEAD" else real(symbol, params))
    for asked in ({"bm": "DEAD"}, {}):
        server._desk["at"] = 0.0
        assert server.portfolio_route("/api/portfolio", asked)["holdings"]


def test_no_more_benchmarks_are_answered_than_are_kept_loaded(live, monkeypatch):
    server, loads = one_holding(live), []
    for name in ("load_desk", "with_indexes"):
        monkeypatch.setattr(server, name, lambda *a, real=getattr(server, name): loads.append(a[-1]) or real(*a))
    for _ in range(3):
        server.portfolio_route("/api/portfolio", {"bm": "AAA,BBB,CCC,DDD,EEE"})
    assert len(loads) == 1
    for asked in ("FFF", "GGG", "FFF"):
        server.portfolio_route("/api/portfolio", {"bm": asked})
    assert len(loads) == 3                              # the second FFF was still loaded


@pytest.mark.parametrize("typed", ["abc", "[1]", '{"Cash": null}', '{"Cash": 1' + "0" * 400 + "}", "[" * 5000], ids=["words", "a list", "nothing", "a huge number", "a deep list"])
def test_targets_that_are_not_numbers_are_ignored(live, typed):
    server = one_holding(live)
    assert server.portfolio_route("/api/plan/rebalance", {"targets": typed}) == server.portfolio_route("/api/plan/rebalance", {})


def test_a_failed_reading_of_the_portfolios_tab_says_which_names_are_used(live):
    server = one_holding(live)
    title = lambda: next(item["title"] for item in server.portfolio_route("/api/health", {})["items"] if item["id"] == "portfolios")
    server._tab.update(listed=None, error="The portfolios tab could not be read: timed out.")
    server._desk["at"] = 0.0
    assert title() == "Portfolios are grouped by type"
    server._tab.update(listed={"AAA.BK": "Growth"})
    server._desk["at"] = 0.0
    assert title() == "The portfolios tab could not be read"


@pytest.mark.parametrize("quote, gain", [({"price": 12.0, "currency": "THB"}, 0.2), ({"price": 12.0, "currency": "USD"}, None), ({"price": None, "currency": "THB"}, None), (None, None)])
def test_a_holdings_gain_needs_a_quote_in_the_currency_of_its_cost(live, monkeypatch, quote, gain):
    server = one_holding(live)
    monkeypatch.setattr(server, "quote", lambda symbol: quote)
    assert server.holdings_list()["positions"][0]["gain"] == (None if gain is None else pytest.approx(gain))


@pytest.mark.parametrize("typed", ["-500", "nan", "inf", "-inf", "1e400", "abc", ""])
def test_a_typed_amount_that_is_not_a_plain_number_counts_as_nothing(live, typed):
    server = one_holding(live)
    ask = lambda route, **q: server.portfolio_route(route, q)
    assert ask("/api/plan/rebalance", new=typed) == ask("/api/plan/rebalance")
    assert ask("/api/plan/goal", monthly=typed, rate="5", years="10") == ask("/api/plan/goal", rate="5", years="10")
    assert ask("/api/plan/rebalance", new="500") != ask("/api/plan/rebalance") and ask("/api/plan/goal", monthly="500", years="10") != ask("/api/plan/goal", years="10")


def test_the_price_after_hours_replaces_the_close_of_the_day_it_belongs_to(live, monkeypatch):
    server = one_holding(live)
    live.rows = ["2026-05-18,AAA,Buy,10,10,0,USD,"]
    real = server.daily
    monkeypatch.setattr(server, "daily", lambda symbol, params: {"currency": "USD", "closes": {"2026-05-18": 10.0, "2026-05-19": 11.0}, "splits": [], "divs": []} if symbol == "AAA" else real(symbol, params))
    monkeypatch.setattr(server, "ext_quote", lambda symbol, ask: {"price": 12.0, "day": "2026-05-19", "session": "post"} if symbol == "AAA" else None)
    assert server.sync_sheet(True)["ok"]
    row = server.portfolio_route("/api/portfolio", {})["holdings"][0]
    assert (row["price"]["value"], row["session"]) == (12.0, "post")


def test_spys_session_is_asked_for_once_a_load_and_no_history_waits_for_it(live, monkeypatch):
    server, asked, read = one_holding(live), [], threading.Event()
    real = server.cached
    monkeypatch.setattr(server, "cached", lambda key, ttl, fn: fn() if key == ("ext", "SPY") else real(key, ttl, fn))       # so a second ask would be seen
    monkeypatch.setattr(server, "daily", lambda symbol, params: read.set() or {"currency": "USD", "closes": {"2026-05-18": 10.0}, "splits": [], "divs": []})
    monkeypatch.setattr(server, "ext_quote", lambda symbol, ask: asked.append((symbol, read.wait(5))) if symbol == "SPY" else None)
    assert server.sync_sheet(True)["ok"]
    server.load_desk(("SPY", "QQQ"))
    assert asked == [("SPY", True)]                     # True: a history was read while SPY's answer was still out


def test_a_failed_reading_of_the_sheet_shows_although_no_figure_changed(live, monkeypatch):
    server = one_holding(live)
    before = server.portfolio_route("/api/portfolio", {})
    monkeypatch.setattr(live, "sheet", lambda: "<html>Sign in</html>")
    server.sync_sheet(True)
    after = server.portfolio_route("/api/portfolio", {})
    assert (before["sheet"]["ok"], after["sheet"]["ok"]) == (True, False) and after["holdings"] is before["holdings"]
    assert any(item["id"] == "sheet" for item in server.portfolio_route("/api/health", {})["items"])


def test_a_typing_mistake_in_one_row_is_listed_and_the_rest_of_the_sheet_is_read(live):
    server = one_holding(live)
    live.rows += ["2026-05-19,AAA.BK,Buy,2.1 sh,11,0,THB,", "2026-05-19,AAA.BK,Buy,5,11,0,THB,"]
    assert server.sync_sheet(True)["ok"]
    items = {item["id"]: item["lines"] for item in server.portfolio_route("/api/health", {})["items"]}
    assert "sheet" not in items and items["skipped"] == ["Sheet row 2026-05-19 AAA.BK was left out: its Shares must be a number."]
    assert server.portfolio_route("/api/portfolio", {})["holdings"][0]["shares"]["value"] == 15
    assert [(row["row"], row["why"]) for row in server.portfolio_route("/api/trades", {})["others"]] == [(3, "its Shares must be a number.")]


def test_last_read_is_when_a_source_was_read_and_not_when_it_was_last_tried(live, monkeypatch):
    server, start, clock = one_holding(live), stamp("2026-05-20"), [0]
    monkeypatch.setattr(server.outside, "now", lambda: start + clock[0] * 3600)
    server._cache.clear()
    assert server.sync_sheet(True)["ok"]
    source = lambda id: next((s["ok"], s["at"]) for s in server.portfolio_route("/api/health", {})["sources"] if s["id"] == id)
    assert (source("sheet"), server.desk().sheet["at"]) == ((True, start), start)
    sheet = live.sheet
    monkeypatch.setattr(live, "sheet", lambda: "<html>Sign in</html>")
    for hour in (4, 29):
        clock[0] = hour
        assert server.sync_sheet()["ok"] is False                        # tried again, as the last try is long ago
        assert (source("sheet"), server.desk().sheet["at"]) == ((False, start), start)
    monkeypatch.setattr(live, "sheet", sheet)
    clock[0] = 30
    server.sync_sheet()
    assert source("sheet") == (True, start + 30 * 3600)


def test_a_memo_file_that_is_not_there_has_no_time(live, monkeypatch):
    server = one_holding(live)
    source = lambda: next(s for s in server.portfolio_route("/api/health", {})["sources"] if s["id"] == "memos")

    def absent(*a):
        raise FileNotFoundError
    monkeypatch.setattr(server, "load_memos", absent)
    server._desk["at"] = 0.0
    assert (source()["ok"], source()["at"], source()["detail"]) == (False, None, "The memo file is not here.")
    monkeypatch.setattr(server, "load_memos", lambda path: {"as_of": "2026-05-18", "stocks": {}})
    server._desk["at"] = 0.0
    assert source()["ok"] and source()["at"] == server._desk["at"] > 0


class Yahoo:
    """An invented Yahoo with its own clock, that turns away whoever comes while `most` others are being answered, and counts who is there."""

    def __init__(self, monkeypatch, most, code=429, headers=()):
        import scripts.charts.__main__ as server
        self.most, self.code, self.headers, self.lock, self.there, self.peak, self.answers, self.now = most, code, dict(headers), threading.Lock(), 0, 0, [], 1000.0
        self.turns = server.turns.Turns(lambda: self.now)
        monkeypatch.setattr(server, "yahoo", self.turns)
        monkeypatch.setattr(server.outside, "open_url", self.answer)
        self.ask = lambda: server.fetch_in_turn("/x", {})

    def answer(self, request, timeout):
        with self.lock:
            self.there += 1
            self.peak, code = max(self.peak, self.there), self.code if self.there > self.most else 200
            self.answers.append(code)
        time.sleep(.01)
        with self.lock:
            self.there -= 1
        if code != 200:
            raise urllib.error.HTTPError(request.full_url, code, "No", self.headers, io.BytesIO(b"Edge: Too Many Requests"))
        return io.BytesIO(b"{}")

    def ask_many(self, many):
        """How many of them got an answer; `peak` and `answers` are of these alone."""
        def one(i):
            try:
                return self.ask() == {}
            except LookupError:
                return False
        self.peak, self.answers = 0, []
        with ThreadPoolExecutor(40) as pool:
            return sum(pool.map(one, range(many)))


def test_a_watchlist_line_does_not_wait_behind_the_prices_of_the_portfolio(monkeypatch):
    import scripts.charts.__main__ as server
    yahoo, go_on = Yahoo(monkeypatch, most=99), threading.Event()
    monkeypatch.setattr(server, "_cache", {})
    with ThreadPoolExecutor(8) as pool:
        for _ in range(8):                          # as many as may ask, none of them answered yet
            pool.submit(yahoo.turns.ask, lambda: go_on.wait(5))
        while yahoo.turns.asking < 8:
            time.sleep(.001)
        try:
            with ThreadPoolExecutor(1) as line:     # Yahoo has no such symbol here; what counts is that it was asked
                line.submit(server.watch_row, "AAA").result(2)
        finally:
            go_on.set()
    assert yahoo.answers == [200, 200]


def test_what_goes_ahead_of_the_queue_takes_its_turn_once_yahoo_refuses_it(monkeypatch):
    import scripts.charts.__main__ as server
    yahoo = Yahoo(monkeypatch, most=0)
    refused = iter([True])
    monkeypatch.setattr(server, "fetch", lambda path, params: yahoo.answer(urllib.request.Request("https://yahoo.invented"), 1) if next(refused, False) else {"asking": yahoo.turns.asking})
    assert server.fetch_now("/x", {}) == {"asking": 1} and yahoo.answers == [429]           # so an answer that others share is not lost
    yahoo.turns.shut_until = yahoo.now + 20
    with pytest.raises(server.turns.Refused):
        server.fetch_now("/x", {})
    assert yahoo.answers == [429]                                                           # and while Yahoo refuses everything it is not asked


def test_yahoo_is_asked_for_eight_things_at_once_and_for_more_only_while_it_answers(monkeypatch):
    yahoo = Yahoo(monkeypatch, most=99)
    assert yahoo.ask_many(8) == 8 and yahoo.peak <= 8
    assert yahoo.ask_many(80) == 80 and yahoo.peak == 12 and yahoo.turns.asking == 0


@pytest.mark.parametrize("most", [3, 5, 7, 10])
def test_what_yahoo_turns_away_is_asked_again_with_fewer_at_once(monkeypatch, most):
    yahoo = Yahoo(monkeypatch, most)
    assert yahoo.ask_many(80) == 80 and yahoo.answers.count(429) <= 20                      # nobody goes without an answer
    assert yahoo.ask_many(80) == 80 and yahoo.peak <= most and set(yahoo.answers) == {200}  # and it stays that way
    yahoo.most, yahoo.now = 99, yahoo.now + 3600
    assert yahoo.ask_many(80) == 80 and yahoo.peak == 12                                    # until a while has gone well


@pytest.mark.parametrize("code", [429, 999, 403])
def test_a_yahoo_that_refuses_everything_is_left_alone_but_for_one_request_now_and_then(monkeypatch, code):
    yahoo = Yahoo(monkeypatch, 0, code)
    assert yahoo.ask_many(80) == 0 and len(yahoo.answers) <= 20
    assert yahoo.ask_many(80) == 0 and not yahoo.answers
    yahoo.now += 21
    assert yahoo.ask_many(80) == 0 and len(yahoo.answers) == 1
    yahoo.most, yahoo.now = 99, yahoo.now + 21
    assert yahoo.ask_many(80) == 80 and yahoo.peak <= 8


def test_one_symbol_that_yahoo_forbids_does_not_hold_up_the_others(monkeypatch):
    import scripts.charts.__main__ as server
    yahoo = Yahoo(monkeypatch, 99)

    def forbidden():
        error = LookupError("Yahoo returned HTTP 403")
        error.code = 403
        raise error

    def one(i):
        try:
            return yahoo.turns.ask(forbidden) if i == 20 else yahoo.ask()
        except LookupError as e:
            return e
    with ThreadPoolExecutor(40) as pool:
        found = list(pool.map(one, range(80)))
    assert found.count({}) == 79 and "403" in str(found[20]) and not isinstance(found[20], server.turns.Refused)


def test_yahoo_is_left_alone_for_as_long_as_it_says(monkeypatch):
    yahoo = Yahoo(monkeypatch, 0, headers={"Retry-After": "120"})
    assert yahoo.ask_many(80) == 0 and len(yahoo.answers) <= 8
    yahoo.now += 119
    assert yahoo.ask_many(80) == 0 and not yahoo.answers


def test_a_chart_does_not_wait_for_the_histories(monkeypatch):
    import scripts.charts.__main__ as server
    yahoo = Yahoo(monkeypatch, 99)
    yahoo.turns.limit = yahoo.turns.asking = 8                                              # every place is taken, and none comes free
    assert server.fetch("/x", {}) == {}


def test_a_refused_reading_changes_no_figure_and_says_so(live, monkeypatch):
    server, clock = one_holding(live), [1_779_235_200.0]
    monkeypatch.setattr(server.outside, "now", lambda: clock[0])
    monkeypatch.setattr(server, "yahoo", server.turns.Turns(lambda: clock[0]))
    figures = lambda: server.portfolio_route("/api/portfolio", {})["holdings"][0]["value"]["value"]
    live.closes["AAA.BK"] = {"2026-05-18": 10.0}
    live.newer["AAA.BK"] = {"2026-05-20": 12.0}
    refuse = [True]

    def yahoo(path, params):
        if refuse[0]:
            raise refusal()
        return live.yahoo(path, params)

    def refusal():
        error = LookupError("Yahoo returned HTTP 429")
        error.code = 429
        return error

    monkeypatch.setattr(server, "fetch", yahoo)
    with pytest.raises(server.NoRate, match="turning requests away"):                       # nothing was read yet: no figure rather than a wrong one
        figures()
    refuse[0], clock[0] = False, clock[0] + 21
    assert figures() == 120
    refuse[0], clock[0] = True, clock[0] + 901                                              # every price is old, and none can be read
    assert figures() == 120 and "turning requests away" in server._desk["error"]
    refuse[0], clock[0] = False, clock[0] + 21
    live.newer["AAA.BK"] = {"2026-05-20": 13.0}
    assert figures() == 130 and not server._desk["error"]


def test_the_histories_of_many_sold_tickers_are_read_more_than_eight_at_once(live, monkeypatch):
    server, together = one_holding(live), threading.Barrier(12)
    for i in range(24):
        live.closes[f"S{i:02}.BK"] = {"2026-05-18": 10.0}
        live.rows += [f"2026-05-18,S{i:02}.BK,Buy,1,10,0,THB,", f"2026-05-19,S{i:02}.BK,Sell,1,10,0,THB,"]
    assert server.sync_sheet(True)["ok"]

    def yahoo(path, params):
        if path.endswith(".BK") and "S12.BK" <= path[-6:] <= "S23.BK":
            together.wait(5)                                                # nobody goes on until twelve are here
        return live.yahoo(path, params)
    monkeypatch.setattr(server, "fetch", yahoo)
    hist = server.load_desk(("SPY", "QQQ")).hist
    assert all(hist[f"S{i:02}.BK"] for i in range(24))


class Sessions:
    """A Yahoo that lists a New York day's sessions, and a clock in New York time that a test sets. Counts the reads."""

    US = {"pre": ("04:00", "09:30"), "regular": ("09:30", "16:00"), "post": ("16:00", "20:00")}

    def __init__(self, monkeypatch, windows=US, listed="2026-05-20"):
        import scripts.charts.__main__ as server
        self.server, self.reads, self.trade, self.down, self.clock = server, 0, "09:29", False, 0
        self.periods = {name: {"start": self.at(a, listed), "end": self.at(b, listed)} for name, (a, b) in windows.items()}
        monkeypatch.setattr(server, "_cache", {})
        monkeypatch.setattr(server, "_periods", {})
        monkeypatch.setattr(server, "fetch", self.yahoo)
        monkeypatch.setattr(server.outside, "now", lambda: self.clock)

    def at(self, hhmm, day="2026-05-20"):
        return int(datetime.fromisoformat(f"{day}T{hhmm}:00-04:00").timestamp())

    def yahoo(self, path, params):
        self.reads += 1
        if self.down:
            raise OSError("no answer")
        return {"chart": {"result": [{"meta": {"currentTradingPeriod": self.periods, "regularMarketPrice": 10, "gmtoffset": -4 * 3600},
                                      "timestamp": [self.at(self.trade)], "indicators": {"quote": [{"close": [11]}]}}]}}

    def read(self, hhmm):
        """Whether asking at this time went to Yahoo."""
        self.clock, before = self.at(hhmm[:5]) + int(hhmm[6:] or 0), self.reads
        self.server.ext_now("AAA")
        return self.reads > before


@pytest.mark.parametrize("trade, asked, kept_until, read_again", [
    ("03:00", "03:59", "03:59:59", "04:00"),       # pre-market opens the new day
    ("09:29", "09:29", "09:29:29", "09:29:30"),    # pre-market, with a price
    ("09:29", "15:58", "15:58:29", "15:58:30"),    # a price kept from before the open, in regular hours
    ("10:00", "09:30", "09:39:59", "09:40"),       # regular hours, nothing to say: ten minutes at most
    ("10:00", "15:58", "15:59:59", "16:00"),       # and never past the close
    ("16:00", "16:00", "16:00:29", "16:00:30"),    # after hours
    ("19:59", "20:00", "20:00:29", "20:00:30"),    # its last trades may still be arriving
    ("19:59", "20:02", "20:11:59", "20:12"),       # night
])
def test_a_price_outside_regular_hours_is_kept_only_while_it_cannot_change(monkeypatch, trade, asked, kept_until, read_again):
    yahoo = Sessions(monkeypatch)
    yahoo.trade = trade
    assert [yahoo.read(t) for t in (asked, kept_until, read_again)] == [True, False, True]


def test_the_open_is_noticed_although_pre_market_said_nothing(monkeypatch):
    yahoo = Sessions(monkeypatch)
    yahoo.trade = "09:30"                          # a bar of the regular session, so the answer is None
    assert [yahoo.read(t) for t in ("09:29", "09:29:30", "09:30")] == [True, True, True]


def test_sessions_listed_for_an_earlier_day_still_set_the_times(monkeypatch):
    yahoo = Sessions(monkeypatch, listed="2026-05-15")
    yahoo.trade = "03:00"
    assert [yahoo.read(t) for t in ("03:55", "03:59:59", "04:00", "04:00:30")] == [True, False, True, True]


def test_a_failed_read_after_hours_is_tried_again_in_half_a_minute(monkeypatch):
    yahoo = Sessions(monkeypatch)
    assert yahoo.read("22:00")
    yahoo.down = True
    assert [yahoo.read(t) for t in ("22:10", "22:10:29", "22:10:30")] == [True, False, True]


@pytest.mark.parametrize("windows", [
    {"pre": ("10:00", "10:00"), "regular": ("10:00", "16:30"), "post": ("16:30", "16:30")},        # Bangkok and the like
    {"pre": ("00:00", "00:00"), "regular": ("00:00", "23:59"), "post": ("23:59", "23:59")},        # FX and crypto
    {name: ("00:00", "00:00") for name in ("pre", "regular", "post")},
])
def test_an_exchange_without_extended_sessions_is_not_asked_every_half_minute(monkeypatch, windows):
    yahoo = Sessions(monkeypatch, windows)
    yahoo.trade = "12:00"                          # within regular hours, or nowhere: no price either way
    assert [yahoo.read(t) for t in ("12:00", "12:09:59", "12:10")] == [True, False, True]


def test_every_caller_shares_one_reading_of_the_price_after_hours(monkeypatch):
    yahoo = Sessions(monkeypatch)
    assert yahoo.read("21:00")
    handler = object.__new__(yahoo.server.Handler)
    handler.path, handler.headers, sent = "/api/ext?symbols=AAA", {"Host": "localhost"}, []
    handler.reply = lambda code, body, *a, **k: sent.append(body)
    yahoo.clock = yahoo.at("21:09")
    handler.do_GET()
    assert sent == [{"AAA": yahoo.server.ext_now("AAA")}] and sent[0]["AAA"]["price"] == 11 and yahoo.reads == 1


def at_once(*asks):
    """Run each ask on its own thread; what each got, or the error it raised."""
    got = [None] * len(asks)

    def run(i):
        try:
            got[i] = asks[i]()
        except Exception as e:
            got[i] = e
    threads = [threading.Thread(target=run, args=(i,), daemon=True) for i in range(len(asks))]
    for t in threads:
        t.start()
    for t in threads:
        t.join(5)
    return got


def test_threads_that_miss_together_share_one_lookup_and_its_error(monkeypatch):
    import scripts.charts.__main__ as server
    monkeypatch.setattr(server, "_cache", {})
    calls = []

    def slow(answer):
        calls.append(answer)
        time.sleep(0.2)
        if isinstance(answer, Exception):
            raise answer
        return answer
    assert at_once(*[lambda: server.cached("k", 10, lambda: slow(7))] * 8) == [7] * 8 and calls == [7]
    failed = OSError("no network")
    assert at_once(*[lambda: server.cached("e", 10, lambda: slow(failed))] * 8) == [failed] * 8 and calls == [7, failed]
    assert server.cached("e", 10, lambda: slow(8)) == 8                # the error is not kept


def test_different_keys_do_not_wait_on_each_other(monkeypatch):
    import scripts.charts.__main__ as server
    monkeypatch.setattr(server, "_cache", {})
    both = threading.Barrier(2, timeout=2)                             # passes only while both lookups are running
    assert sorted(at_once(*(lambda k=k: server.cached(k, 10, lambda: both.wait()) for k in "ab"))) == [0, 1]
