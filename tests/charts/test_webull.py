"""Checks the comparison of the Sheet's Webull trades with Webull's own list of positions."""
import logging
import sys
from types import ModuleType, SimpleNamespace

from scripts.charts import webull
from scripts.charts.portfolio import restated
from scripts.charts.webull import balance_rows, cash_rows, check, compare, sheet_symbol


def trade(ticker, action, qty, broker="Webull"):
    return {"ticker": ticker, "action": action, "qty": qty, "broker": broker}


def held(symbol, qty, currency="USD"):
    return {"symbol": symbol, "currency": currency, "quantity": str(qty), "cost_price": "10.0", "last_price": "11.0"}


def test_thai_listed_holdings_carry_the_bangkok_suffix():
    assert sheet_symbol("PLTR06", "THB") == "PLTR06.BK" and sheet_symbol("ANT", "USD") == "ANT"


def test_disagreements_come_first_and_other_brokers_are_left_out():
    trades = [trade("AAA", "BUY", 10), trade("AAA", "SELL", 4), trade("BBB06.BK", "BUY", 100),
              trade("CCC", "BUY", 5), trade("CCC", "SELL", 5),            # sold in full: not listed
              trade("DDD", "BUY", 7, broker="Dime"),                      # another broker: not Webull's to confirm
              trade("EEE", "BUY", 3)]                                     # in the Sheet, gone at Webull
    rows = compare(trades, [held("AAA", 6), held("BBB06", 90, "THB"), held("FFF", 2)])
    assert [(r["ticker"], r["sheet"], r["webull"], r["match"]) for r in rows] == [
        ("BBB06.BK", 100, 90.0, False), ("EEE", 3, 0.0, False), ("FFF", 0.0, 2.0, False), ("AAA", 6, 6.0, True)]
    assert rows[0]["diff"] == 10 and rows[0]["cost"] == 10.0 and rows[1]["last"] is None


def test_rows_with_no_broker_named_can_explain_a_gap_but_only_in_full():
    trades = [trade("AAA", "BUY", 10), trade("AAA", "BUY", 5, broker="Not recorded"),
              trade("BBB", "BUY", 10), trade("BBB", "BUY", 5, broker="Not recorded")]
    aaa, bbb = sorted(compare(trades, [held("AAA", 15), held("BBB", 12)]), key=lambda r: r["ticker"])
    assert aaa["match"] and aaa["unlabelled"] == 5 and aaa["diff"] == -5
    assert not bbb["match"]


def test_shares_bought_before_a_split_count_as_the_shares_of_today(monkeypatch):
    """4.25 bought, a 4-for-1 split, 6.5 sold: 10.5 are left, and that is what Webull has."""
    monkeypatch.setattr(webull, "fetch", lambda *a: {"account": "", "positions": [held("AAA", 10.5)], "cash": {}, "total_value": 0.0, "total_currency": "USD"})
    trades = [{**trade("AAA", "BUY", 4.25), "date": "2025-03-10", "price": 110.4}, {**trade("AAA", "SELL", 6.5), "date": "2026-01-20", "price": 47.0}]
    found = check("key", "secret", lambda: restated(trades, {"AAA": {"splits": [("2025-06-09", 4.0)]}}))
    assert found["mismatches"] == 0 and [(r["sheet"], r["webull"], r["diff"], r["match"]) for r in found["rows"]] == [(10.5, 10.5, 0.0, True)]


def test_cash_log_becomes_balance_rows_one_per_day_and_currency():
    rows = balance_rows({"2026-01-02": {"USD": 5.5, "THB": 0.0}, "2026-01-01": {"THB": 100.0}})
    assert [(r["date"], r["currency"], r["amount"], r["action"], r["broker"]) for r in rows] == [
        ("2026-01-01", "THB", 100.0, "BALANCE", "Webull"), ("2026-01-02", "THB", 0.0, "BALANCE", "Webull"), ("2026-01-02", "USD", 5.5, "BALANCE", "Webull")]


def test_cash_rows_log_today_and_fall_back_to_the_log_when_webull_is_unreachable(tmp_path, monkeypatch):
    monkeypatch.setattr(webull, "CASH_LOG", tmp_path / "webull_cash.json")
    monkeypatch.setattr(webull, "fetch", lambda *a, **k: {"cash": {"USD": 848.55}})
    rows, live = cash_rows("key", "secret", "2026-01-01")
    assert live and [(r["currency"], r["amount"]) for r in rows] == [("THB", 0.0), ("USD", 848.55)]     # no baht is recorded as zero

    def offline(*a, **k):
        raise LookupError("Webull is not set up.")
    monkeypatch.setattr(webull, "fetch", offline)
    rows, live = cash_rows("key", "secret", "2026-01-02")
    assert not live and [r["date"] for r in rows] == ["2026-01-01", "2026-01-01"]                        # yesterday's reading still stands


def test_a_damaged_cash_log_is_kept_aside_and_a_new_one_begins(tmp_path, monkeypatch):
    log = tmp_path / "webull_cash.json"
    monkeypatch.setattr(webull, "CASH_LOG", log)
    monkeypatch.setattr(webull, "fetch", lambda *a, **k: {"cash": {"USD": 5.5}})
    log.write_text('{"2026-01-01": {"USD"', encoding="utf-8")
    rows, live = cash_rows("key", "secret", "2026-01-02")
    assert live and {r["date"] for r in rows} == {"2026-01-02"}
    assert (tmp_path / "webull_cash.damaged.json").read_text(encoding="utf-8") == '{"2026-01-01": {"USD"' and "2026-01-02" in log.read_text(encoding="utf-8")
    assert sorted(p.name for p in tmp_path.iterdir()) == ["webull_cash.damaged.json", "webull_cash.json"]


def test_reading_again_adds_no_more_sdk_log_handlers(tmp_path, monkeypatch):
    """The SDK is faked: its TradeClient sets up logging the way webull-openapi-python-sdk 3.1.3 does."""
    log = logging.getLogger("webull.core")
    monkeypatch.setattr(log, "handlers", [logging.NullHandler()])          # as importing the SDK leaves it

    class ApiClient:
        def __init__(self, *a, **k):
            self._stream_logger_set = self._file_logger_set = None

        def add_endpoint(self, *a):
            pass

        set_token_dir = add_endpoint

    def answer(body):
        return lambda *a: SimpleNamespace(status_code=200, json=lambda: body)

    def trade_client(client):
        if not client._stream_logger_set and not client._file_logger_set:
            log.addHandler(logging.StreamHandler())
            log.addHandler(logging.FileHandler(tmp_path / "sdk.log", delay=True))
        return SimpleNamespace(account_v2=SimpleNamespace(get_account_list=answer([{"account_id": "1"}]),
                                                          get_account_balance=answer({}), get_account_position=answer([])))

    for name, attrs in {"webull": {}, "webull.core": {}, "webull.core.client": {"ApiClient": ApiClient},
                        "webull.trade": {}, "webull.trade.trade_client": {"TradeClient": trade_client}}.items():
        module = ModuleType(name)
        module.__dict__.update(attrs)
        monkeypatch.setitem(sys.modules, name, module)
    monkeypatch.setattr(webull.outside, "fixture", None)
    monkeypatch.setattr(webull, "TOKEN_DIR", tmp_path / "token")

    counts = []
    for _ in range(3):
        webull.fetch("key", "secret")
        counts.append(len(log.handlers))
    assert counts == [3, 3, 3]                                              # the first read still sets both up
