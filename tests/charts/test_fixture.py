"""Fixture mode answers every route from files and never goes online (scripts/charts/outside.py, fixtures/README.md)."""
import json
import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

import pytest

from scripts import thesis, valuation
from scripts.valuation.watchlist import targets

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = Path(__file__).parent / "fixtures"


def fixture_env(name):
    return {**os.environ, "VAULTCHART_FIXTURE": str(FIXTURES / name)}


class Site:
    def __init__(self, name):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        self.url = f"http://127.0.0.1:{port}"
        self.process = subprocess.Popen([sys.executable, "-m", "scripts.charts", "--port", str(port)], cwd=ROOT, env=fixture_env(name),
                                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try:
                self.get("/api/fixture")
                return
            except (urllib.error.URLError, ConnectionError):
                time.sleep(0.1)
        raise RuntimeError("the fixture server did not start")

    def raw(self, path):
        with urllib.request.urlopen(self.url + path, timeout=30) as r:
            return r.read()

    def get(self, path):
        return json.loads(self.raw(path))

    def status(self, path):
        try:
            self.raw(path)
            return 200
        except urllib.error.HTTPError as e:
            return e.code


def served(name):
    s = Site(name)
    yield s
    s.process.terminate()
    s.process.wait(10)


@pytest.fixture(scope="module")
def main_site():
    yield from served("main")


@pytest.fixture(scope="module")
def short_site():
    yield from served("short")


@pytest.mark.parametrize("name", ["main_site", "short_site"])
def test_every_route_is_answered_from_files(name, request):
    site = request.getfixturevalue(name)
    for base in ("THB", "USD"):
        for basis in ("average", "fifo"):
            assert site.get(f"/api/portfolio?base={base}&basis={basis}")["summary"]["value"]["value"] > 0
    lines = site.get("/api/portfolio")["portfolios"]
    assert lines[0]["id"] == "Total" and len(lines) > 1
    for line in lines:
        p = urllib.parse.quote(line["id"])
        assert site.get(f"/api/portfolio?p={p}")["portfolio"] == line["id"]
        assert "lots" in site.get(f"/api/lots?p={p}") and site.get(f"/api/trades?p={p}")["rows"] and site.get(f"/api/grid?p={p}")["months"]
        assert site.get(f"/api/series?kind=value&p={p}")["dates"]
        assert "rows" in site.get(f"/api/plan/rebalance?p={p}&new=1000") and site.get(f"/api/plan/goal?p={p}&monthly=1000&rate=5&years=2")["future"]
    assert all(site.status(f"{route}?p=Nobody") == 404 for route in ("/api/portfolio", "/api/lots", "/api/trades", "/api/grid", "/api/series", "/api/plan/goal"))
    assert site.status("/api/series?kind=nothing") == site.status("/api/series?kind=holding_gain") == site.status("/api/series?r=2W") == site.status("/api/series?m=other") == 404
    assert site.get("/api/health")["sources"] and site.get("/api/trades?symbol=KO")
    symbols = ["AAPL", "NVDA", "KO", "V", "AAPL80.BK", "DEMOEQ.BKFUND", "BTC-USD", "SPY", "GC=F", "EURUSD=X"]
    listed = ",".join(symbols)
    quotes, rows = site.get("/api/quotes?symbols=" + listed), site.get("/api/watch?symbols=" + listed)
    assert all(quotes[s]["price"] and quotes[s]["prev"] and quotes[s]["pct"] is not None for s in symbols)
    assert all(len(rows[s]["spark"]) == 30 and rows[s]["changes"]["1Y"] is not None and rows[s]["changes"]["1D"] is not None for s in symbols)
    for symbol in ("AAPL", "AAPL80.BK", "BTC-USD"):
        for interval in ("1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w", "1M"):
            for more in ("", "&recent=1", *["&ext=1"] * (interval in ("1m", "5m", "15m", "30m", "1h"))):      # longer bars have no extended hours
                bars = site.get(f"/api/chart?symbol={symbol}&interval={interval}{more}")["bars"]
                assert bars and all(b["l"] <= min(b["o"], b["c"]) and b["h"] >= max(b["o"], b["c"]) for b in bars), (symbol, interval, more)
                assert [b["t"] for b in bars] == sorted({b["t"] for b in bars}), (symbol, interval, more)
    assert site.get("/api/chart?symbol=DEMOEQ.BKFUND")["bars"]
    assert site.get("/api/ext?symbols=AAPL,KO,BTC-USD,AAPL80.BK") == {"AAPL": site.get("/api/ext?symbols=AAPL")["AAPL"], "KO": None, "BTC-USD": None, "AAPL80.BK": None}
    assert site.get("/api/ext?symbols=AAPL")["AAPL"]["session"] == "pre"
    details = site.get("/api/details?symbol=AAPL")
    assert "partial" not in details and len(details["valuation"]) == 2 and len(details["news"]) == 3 and details["earnings"]
    assert site.get("/api/levels?symbol=AAPL")["levels"] and site.get("/api/search?q=apple")[0]["symbol"] == "AAPL"
    assert site.get("/api/sync")["ok"] and site.get("/api/holdings")["positions"]
    assert site.status("/api/chart?symbol=NOSUCH") == 404
    assert site.get("/api/fixture")["refused"] == []


@pytest.mark.parametrize("symbol, hours", [("KO", (-5, -4)), ("AAPL80.BK", (7,)), ("BTC-USD", (0,))])          # New York in winter and in summer
def test_a_week_begins_on_its_monday_and_a_month_on_its_first_on_the_clock_of_the_exchange(main_site, symbol, hours):
    for interval, first in (("1w", lambda day: day.weekday() == 0), ("1M", lambda day: day.day == 1)):
        bars = main_site.get(f"/api/chart?symbol={symbol}&interval={interval}")["bars"]
        assert bars and all(first(datetime.fromtimestamp(b["t"] + h * 3600, timezone.utc)) for b in bars for h in hours), interval


def test_the_main_fixture_holds_every_case_the_checks_need(main_site):
    site = main_site
    d = site.get("/api/portfolio?base=THB&basis=fifo")
    trades = site.get("/api/trades?base=THB&basis=fifo")["rows"]
    health = {item["id"]: item["lines"] for item in site.get("/api/health")["items"]}
    held, s = {h["ticker"]: h for h in d["holdings"]}, d["summary"]
    actions = {(t["action"], bool(t["ticker"]), t["inferred"]) for t in trades}
    assert {h["currency"] for h in held.values()} == {"USD", "THB"} and {h["kind"] for h in held.values()} == {
        "US stocks", "ETFs", "Thai DRs on US stocks", "Thai mutual funds", "Crypto"}
    assert {c["ticker"] for c in d["closed"]} == {"MSFT", "DIS"} and held["TSLA"]["realized"]["value"] < 0    # TSLA: sold in full, then bought again
    assert held["NVDA"]["shares"]["value"] == pytest.approx(4.25 * 4 - 6.5)                                   # the 4-for-1 split
    assert {("DIVIDEND", True, False), ("DIVIDEND", False, False), ("INTEREST", False, False), ("FEE", False, False), ("DEPOSIT", False, False),
            ("WITHDRAW", False, False), ("WITHDRAW", False, True)} <= actions
    assert any(t["ticker"] == "GE" and t["amount"]["value"] is None for t in trades)                          # sold with no purchase on record
    assert any(line.startswith("GE:") for line in health["unmatched"]) and any("Transfer" in line for line in health["skipped"])
    assert d["cash"]["value"]["value"] > 0 and s["unrecorded_dividends"]["value"] > 0 and s["income"]["value"] > 0
    assert abs(s["cash_currency_gain"]["value"]) > 1
    assert all(change["pct"]["value"] is not None for h in held.values() for change in h["periods"].values()) and len(d["earnings"]) == 4
    assert d["correlation"] and d["income"]["annual"]["value"] > 0 and d["fair"]["coverage"]["value"] > 0
    w = site.get("/api/webull")
    assert {r["ticker"]: (r["match"], bool(r["unlabelled"])) for r in w["rows"]} == {     # NVDA agrees once its split is counted; GE differs by its missing purchase
        "AAPL": (True, False), "V": (True, False), "KO": (True, True), "TSLA": (False, False), "NVDA": (True, False), "GE": (False, False)}
    assert next(r["sheet"] for r in w["rows"] if r["ticker"] == "NVDA") == held["NVDA"]["shares"]["value"]
    assert site.raw("/api/logo?symbol=AAPL")[:4] == b"\x89PNG" and site.status("/api/logo?symbol=TSLA") == 404


def test_the_short_fixture_has_under_six_months_and_no_cash(short_site):
    d = short_site.get("/api/portfolio?base=THB")
    since_first = next(row for row in d["periods"] if row["id"] == "ALL")
    assert since_first["days"] < 182 and d["cash"] is None and len(d["holdings"]) == 4
    unpriced = next(item for item in short_site.get("/api/health")["items"] if item["id"] == "no_price")
    assert any("valued at your last trade price" in line for line in unpriced["lines"])


def test_a_ledger_younger_than_a_year_has_the_prices_and_dividends_of_the_whole_year(short_site):
    """The low, the high and the income of a year do not depend on when the first trade was: here they are those of the main fixture, which has the same prices."""
    d = short_site.get("/api/portfolio?base=THB")
    row = next(h for h in d["holdings"] if h["ticker"] == "AAPL80.BK")
    assert (row["low_52w"]["value"], row["high_52w"]["value"]) == (21.4, 29.22)
    assert {r["ticker"]: r["payments"] for r in d["income"]["rows"]}["KO"] == 4


def test_a_real_data_folder_is_left_alone(tmp_path):
    (tmp_path / "webull_cash.json").write_text('{"2026-05-19": {"USD": 999999}}', encoding="utf-8")
    code = ("from scripts.charts import __main__ as app, holdings\n"
            "app.sync_sheet(True); print(holdings.DATA); print(app.portfolio_route('/api/portfolio', {})['summary']['value']['value'] < 9e5)")
    out = subprocess.run([sys.executable, "-c", code], cwd=ROOT, env={**fixture_env("main"), "VAULTCHART_DATA": str(tmp_path)},
                         capture_output=True, text=True, check=True).stdout.split("\n")
    assert str(tmp_path) not in out[0] and out[1] == "True"
    assert [p.name for p in tmp_path.iterdir()] == ["webull_cash.json"] and "999999" in (tmp_path / "webull_cash.json").read_text(encoding="utf-8")


def test_only_folders_left_for_a_week_are_cleared(tmp_path):
    for name, days in (("vaultchart-fixture-old", 8), ("vaultchart-fixture-running", 2), ("something-else", 8)):
        (tmp_path / name).mkdir()
        os.utime(tmp_path / name, (time.time() - days * 86400,) * 2)
    subprocess.run([sys.executable, "-c", "import scripts.charts.holdings"], cwd=ROOT, check=True,
                   env={**fixture_env("main"), **dict.fromkeys(("TMPDIR", "TEMP", "TMP"), str(tmp_path))})
    left = {p.name for p in tmp_path.iterdir()}
    assert "vaultchart-fixture-old" not in left and {"vaultchart-fixture-running", "something-else"} < left


def test_a_request_with_no_saved_answer_is_refused_not_sent():
    code = ("import socket, urllib.request\n"
            "from scripts.charts import outside\n"
            "for go in (lambda: urllib.request.urlopen('https://example.com', timeout=5), lambda: socket.create_connection(('192.0.2.1', 80), 5),\n"
            "           lambda: outside.open_url('https://example.com/x', 5)):\n"
            "    try:\n        go(); print('sent')\n    except OSError as e: print('refused')\n"
            "print(outside.REFUSED)")
    out = subprocess.run([sys.executable, "-c", code], cwd=ROOT, env=fixture_env("main"), capture_output=True, text=True, check=True).stdout.split("\n")
    assert out[:4] == ["refused", "refused", "refused", "['example.com', '192.0.2.1']"]


def test_fixture_mode_uses_its_own_keys_folder_and_date():
    code = ("from scripts.charts import holdings, outside\n"
            "print(holdings.today(), holdings.env('LOGO_DEV_KEY'), holdings.env('GOOGLE_CLIENT_SECRET') == '', holdings.sheet_url())\n"
            "print(holdings.DATA != holdings.Path(holdings.__file__).parent)")
    out = subprocess.run([sys.executable, "-c", code], cwd=ROOT, env=fixture_env("main"), capture_output=True, text=True, check=True).stdout.split("\n")
    assert out[:2] == ["2026-05-20 pk_fixture True https://sheet.fixture/ledger.csv", "True"]


def test_the_fixture_memos_give_every_verdict():
    data, models = json.loads((FIXTURES / "main/theses.json").read_text(encoding="utf-8")), valuation.load(FIXTURES / "main/assumptions.json")["stocks"]
    price = {"AAPL": 285, "KO": 66, "TSLA": 362}
    buy = {t: targets(models[t])["buy"] for t in price}
    got = {t: thesis.verdict(s, data, price.get(t), buy.get(t), date(2026, 5, 20))[0] for t, s in data["stocks"].items()}
    assert got == {"AAPL": "BUY", "KO": "HOLD", "NVDA": "REVIEW", "TSLA": "SELL", "DEMOEQ": "EXIT-BY"}
