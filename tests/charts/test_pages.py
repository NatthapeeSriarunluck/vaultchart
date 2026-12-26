"""Every address of the app gives the same page, on the Python server and on Vercel (docs/vaultchart/spec.md, 5.1).

The third server, Vite's, is checked in scripts/charts/web/tests/unit/server.test.ts.
"""
import json
import re
from pathlib import Path

import pytest

import scripts.charts.__main__ as server

ROOT = Path(__file__).resolve().parents[2]
PAGE = b"<!doctype html><title>Vaultchart</title>"
# Tickers contain dots, digits, "=", "^" and "-".
PAGES = ["/", "/holdings", "/holdings/allocation?p=Quality&view=bars", "/performance/risk", "/ledger/health", "/markets/chart", "/markets/chart/META80.BK",
         "/markets/chart/EURUSD=X", "/markets/chart/EURUSD%3DX", "/markets/chart/^GSPC", "/markets/chart/%5EGSPC", "/markets/chart/BTC-USD", "/markets/chart/DEMOEQ.BKFUND",
         "/h/BRK-B", "/h/META80.BK", "/h/EURUSD=X", "/h/%5EGSPC", "/reviews", "/year/2026", "/no/such/page", "/apiary", "/authors", "/assetsandmore",
         "/?symbol=AAPL", "/watchlist", "/portfolio", "/stats"]                          # the old addresses: the app sends them on
NOT_PAGES = ["/api/nothing", "/api/", "/api", "/auth/me", "/auth/", "/auth", "/assets/gone.js", "/assets/", "/assets", "/assets/../index.html"]


@pytest.fixture
def ask(tmp_path, monkeypatch):
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.setattr(server, "DIST", tmp_path)
    monkeypatch.setattr(server, "sync_sheet", lambda *a, **k: {})          # nothing here is about the Sheet, and nothing may be asked of it
    (tmp_path / "index.html").write_bytes(PAGE)
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets/app.js").write_bytes(b"let app")
    (tmp_path / "icon.svg").write_bytes(b"<svg/>")

    def get(path):
        class Request(server.Handler):
            def __init__(self):
                self.path, self.headers = path, {"Host": "127.0.0.1"}

            def reply(self, code, body, ctype="application/json", **k):
                self.sent = code, body, ctype

        request = Request()
        request.do_GET()
        return request.sent
    return get


@pytest.mark.parametrize("path", PAGES)
def test_every_page_address_gives_the_app(ask, path):
    assert ask(path) == (200, PAGE, "text/html; charset=utf-8")


@pytest.mark.parametrize("path", NOT_PAGES)
def test_an_unknown_answer_or_file_is_not_found(ask, path):
    assert ask(path) == (404, {"error": "Not found"}, "application/json")


@pytest.mark.parametrize("error, code", [(server.NoRate(None), 503), (server.NoTrades(), 503), (LookupError("AAA was never held."), 404)])
def test_only_what_does_not_exist_is_not_found(ask, monkeypatch, error, code):
    """The app takes a 404 for "there is no such portfolio or holding", and then has nothing to try again."""
    def fails(path, q):
        raise error
    monkeypatch.setattr(server, "portfolio_route", fails)
    assert ask("/api/holding?ticker=AAA") == (code, {"error": str(error)}, "application/json")


def test_a_holding_is_looked_up_by_its_whole_ticker(monkeypatch):
    asked = []
    monkeypatch.setattr(server, "view_of", lambda q: None)
    monkeypatch.setattr(server.holding, "answer", lambda v, ticker: asked.append(ticker))
    server.portfolio_route("/api/holding", {"ticker": "Demoglobaltech-ssf-x.bkfund"})
    assert asked == ["DEMOGLOBALTECH-SSF-X.BKFUND"]


def test_files_are_still_files(ask):
    assert ask("/assets/app.js")[:2] == (200, b"let app") and ask("/icon.svg") == (200, b"<svg/>", "image/svg+xml")


def test_an_app_that_was_not_built_says_how_to_build_it(ask, tmp_path):
    (tmp_path / "index.html").unlink()
    code, body, _ = ask("/holdings")
    assert code == 503 and b"npm run build" in body


def vercel(path):
    """Where vercel.json sends a path that is no file. Each source is a regular expression here, as Vercel reads a source without :names."""
    rules = json.loads((ROOT / "vercel.json").read_text(encoding="utf-8"))["rewrites"]
    return next((r["destination"] for r in rules if re.fullmatch(r["source"], path.split("?")[0])), None)


@pytest.mark.parametrize("path", PAGES)
def test_vercel_gives_the_app_at_every_page_address(path):
    assert vercel(path) == "/index.html"


def test_vercel_sends_answers_to_the_server_and_leaves_the_rest_alone():
    assert vercel("/api/portfolio") == vercel("/api/nothing") == "/api/index"
    assert [vercel(p) for p in ("/auth/me", "/auth/login", "/auth", "/assets/gone.js", "/assets")] == [None] * 5
