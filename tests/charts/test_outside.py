"""Checks what happens when a site stops answering: nobody waits for it again and again, and no figure is made without what was not asked for."""
import io
import json
import socket
import threading
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from urllib.error import HTTPError, URLError

import pytest

import scripts.charts.__main__ as server
from scripts.charts import outside

from .test_server import live, stamp  # noqa: F401  (live is a fixture)

fetch = server.fetch            # the real one: `live` puts its own in its place


class Net:
    """The web as urlopen sees it, on a clock of its own. `hung`: words in an address that make it wait for nothing."""

    def __init__(self, monkeypatch, answer=lambda url: b"{}"):
        self.outside, self.clock, self.hung, self.asked, self.answer = outside, 1000.0, set(), [], answer
        self.lock = threading.Lock()
        monkeypatch.setattr(outside, "fixture", None)
        monkeypatch.setattr(outside, "_sites", {})
        monkeypatch.setattr(outside.time, "monotonic", lambda: self.clock)
        monkeypatch.setattr(outside.time, "sleep", lambda seconds: None)
        monkeypatch.setattr(outside.urllib.request, "urlopen", self.urlopen)

    def urlopen(self, request, timeout):
        url = getattr(request, "full_url", request)
        with self.lock:
            self.asked.append((url, timeout))
        if any(word in url for word in self.hung):
            with self.lock:
                self.clock += timeout
            raise TimeoutError("timed out")
        return io.BytesIO(self.answer(url))

    def get(self, url):
        """What asking gives: "answer", or the name of the error; and whether the site was asked at all."""
        before = len(self.asked)
        try:
            self.outside.open_url(url, 20)
            said = "answer"
        except OSError as e:
            said = type(e).__name__
        return said, len(self.asked) > before


def test_a_site_that_stops_answering_is_left_alone_for_longer_each_time(monkeypatch):
    net = Net(monkeypatch)
    net.hung = {"a.invented"}
    assert [net.get(f"https://a.invented/{i}") for i in range(4)] == [("TimeoutError", True), ("NoAnswer", True), ("NoAnswer", False), ("NoAnswer", False)]
    assert net.get("https://b.invented/1") == ("answer", True)                    # another site has nothing to do with it
    for rest in (60, 120, 120):
        net.clock += rest - 1
        assert net.get("https://a.invented/1") == ("NoAnswer", False)
        net.clock += 1
        assert [net.get(f"https://a.invented/{i}") for i in range(3)] == [("NoAnswer", True), ("NoAnswer", False), ("NoAnswer", False)]
    net.hung.clear()
    net.clock += 300
    assert [net.get(f"https://a.invented/{i}") for i in range(3)] == [("answer", True)] * 3
    net.clock += 1
    net.hung = {"a.invented"}                                                     # and from the start when it stops again
    assert [net.get(f"https://a.invented/{i}")[1] for i in range(3)] == [True, True, False]
    net.clock += 60
    assert net.get("https://a.invented/1")[1] is True
    assert {timeout for url, timeout in net.asked} == {20}                        # so a slow site is never cut off sooner than it was


def test_one_symbol_does_not_speak_for_yahoo_but_one_address_does_for_a_site_with_no_other(monkeypatch):
    net = Net(monkeypatch)
    net.hung = {"/AAA", "one-fund"}
    assert [net.get(f"https://query2.finance.yahoo.com/v8/finance/chart/AAA?range={i}")[0] for i in range(4)] == ["TimeoutError"] * 4
    assert [net.get("https://finnomena.invented/one-fund") for i in range(3)] == [("TimeoutError", True), ("NoAnswer", True), ("NoAnswer", False)]


def test_refresh_asks_a_silent_site_at_once(monkeypatch):
    net = Net(monkeypatch)
    net.hung = {"a.invented"}
    assert [net.get(f"https://a.invented/{i}")[1] for i in range(3)] == [True, True, False]
    net.hung.clear()
    monkeypatch.setattr(server, "_sync", dict(server._sync))
    monkeypatch.setattr(server, "_tab", dict(server._tab))
    monkeypatch.setattr(server, "sheet_url", lambda: "https://sheet.invented/ledger.csv")
    monkeypatch.setattr(server, "env", lambda key: "")
    server.sync_sheet(force=True)
    assert net.get("https://a.invented/3") == ("answer", True)


def test_what_does_not_make_a_site_silent(monkeypatch):
    net = Net(monkeypatch)
    chart = "https://query2.finance.yahoo.com/v8/finance/chart/"
    net.hung = {"/AAA?"}
    assert [net.get(f"{chart}AAA?range={r}")[0] for r in range(4)] == ["TimeoutError"] * 4       # one symbol, however often
    assert net.get(chart + "BBB?range=5d") == ("answer", True)
    net.hung = {"/AAA?", "/CCC?"}
    assert [net.get(chart + s)[0] for s in ("AAA?", "BBB?", "CCC?", "BBB?") * 2] == ["TimeoutError", "answer"] * 4       # answers in between

    def fails(error):
        def urlopen(request, timeout):
            raise error
        return urlopen
    for error, slow in ((HTTPError("", 404, "", {}, None), 30), (HTTPError("", 429, "", {}, None), 30), (ConnectionRefusedError(), 0), (URLError(OSError(101, "Network is unreachable")), 0)):
        monkeypatch.setattr(net, "urlopen", fails(error))
        monkeypatch.setattr(net.outside.urllib.request, "urlopen", lambda *a, **k: (setattr(net, "clock", net.clock + slow), net.urlopen(*a, **k)))
        assert [net.get(f"{chart}{i}")[0] for i in range(5)] == [type(error).__name__] * 5


def test_an_answer_to_another_request_meanwhile_shows_that_the_site_is_well(monkeypatch):
    net, waiting, go = Net(monkeypatch), threading.Barrier(3), threading.Event()

    def urlopen(request, timeout):
        if "hangs" not in request:
            return io.BytesIO(b"")
        waiting.wait(5)
        go.wait(5)
        raise TimeoutError("timed out")
    monkeypatch.setattr(net.outside.urllib.request, "urlopen", urlopen)
    with ThreadPoolExecutor(2) as pool:
        both = [pool.submit(net.get, f"https://a.invented/hangs{i}") for i in range(2)]
        waiting.wait(5)
        net.clock += 1
        assert net.get("https://a.invented/works")[0] == "answer"
        net.clock += 19
        go.set()
        assert [f.result()[0] for f in both] == ["TimeoutError"] * 2
    assert net.get("https://a.invented/works")[0] == "answer"


def test_when_a_silent_site_is_back_nobody_is_turned_away_and_one_that_never_ends_holds_up_nobody(monkeypatch):
    net = Net(monkeypatch)
    net.hung = {"a.invented"}
    [net.get(f"https://a.invented/{i}") for i in range(2)]
    net.clock += 60
    all_there, stuck, go = threading.Barrier(8), threading.Event(), threading.Event()

    def urlopen(request, timeout):
        if "stuck" in request:
            stuck.set()
            assert go.wait(5)
        else:
            all_there.wait(5)
        return io.BytesIO(b"")
    monkeypatch.setattr(net.outside.urllib.request, "urlopen", urlopen)
    with ThreadPoolExecutor(9) as pool:
        never = pool.submit(net.get, "https://a.invented/stuck")
        assert stuck.wait(5)
        assert [said for said, _ in pool.map(net.get, [f"https://a.invented/{i}" for i in range(8)])] == ["answer"] * 8
        go.set()
        assert never.result()[0] == "answer"


def test_requests_asked_together_are_all_told_that_the_site_is_silent_and_none_follows_them(monkeypatch):
    """Eight workers and twenty prices: the worker that gives up first would otherwise begin another whole wait."""
    monkeypatch.setattr(outside, "fixture", None)
    monkeypatch.setattr(outside, "_sites", {})
    monkeypatch.setattr(outside, "QUICK", 0.05)
    asked, together = [], threading.Barrier(8)

    def urlopen(request, timeout):
        asked.append(request)
        turn = together.wait(5)
        time.sleep(0.1 + turn / 100)
        raise TimeoutError("timed out")
    monkeypatch.setattr(outside.urllib.request, "urlopen", urlopen)

    def get(i):
        with pytest.raises(OSError) as e:
            outside.open_url(f"https://a.invented/{i}", 20)
        return e.type.__name__
    with ThreadPoolExecutor(8) as pool:
        assert list(pool.map(get, range(20))) == ["NoAnswer"] * 20
    assert len(asked) == 8


def yahoo_and_sheet(live, monkeypatch):
    """The server of `live`, asking the invented Yahoo through the one door."""
    monkeypatch.setattr(live.server, "fetch", fetch)

    def answer(url):
        at = urllib.parse.urlsplit(url)
        if at.hostname == "sheet.invented":
            return live.sheet().encode()
        return json.dumps(live.yahoo(at.path, dict(urllib.parse.parse_qsl(at.query)))).encode()
    return Net(monkeypatch, answer)


def test_no_total_is_made_without_the_prices_that_were_not_asked_for(live, monkeypatch):
    """The exchange rate and one price were read a little later than the rest, and are still good when Yahoo falls silent."""
    server, start, clock = live.server, stamp("2026-05-20"), [0]
    net = yahoo_and_sheet(live, monkeypatch)
    monkeypatch.setattr(server.outside, "now", lambda: start + clock[0])
    total = lambda: sum(h["value"]["value"] for h in server.portfolio_route("/api/portfolio", {})["holdings"])
    names = [f"S{i:02d}.BK" for i in range(12)]
    live.closes |= {name: {"2026-05-18": 10.0, "2026-05-19": 20.0} for name in names} | {"SPY": {"2026-05-19": 1.0}, "QQQ": {"2026-05-19": 1.0}}
    live.rows = [f"2026-05-18,{name},Buy,1,10,0,THB," for name in names]
    server.sync_sheet()
    assert total() == 240
    clock[0] = 950
    net.clock += 950
    server._sync["at"] = start + clock[0]                                         # the Sheet is not due
    for key in [k for k in server._cache if k[0] == "hist" and k[1] in ("THB=X", names[0])]:
        server._cache[key] = (start + 100, server._cache[key][1])
    net.hung = {"yahoo"}
    before = len(net.asked)
    assert total() == 240
    assert len(net.asked) - before <= 2 * 8                                       # not once for every price
    stale = next(item for item in server.portfolio_route("/api/health", {})["items"] if item["id"] == "stale")
    assert "query2.finance.yahoo.com did not answer. It is asked again within 2 minutes, or at once with Refresh. The figures" in stale["lines"][0]
    net.hung.clear()
    net.clock += 61
    clock[0] += 61
    assert total() == 240
    assert not [item for item in server.portfolio_route("/api/health", {})["items"] if item["id"] in ("stale", "no_price")]


def test_old_prices_are_not_shown_as_new_when_only_the_latest_were_not_asked_for(live, monkeypatch):
    """The histories were read ten minutes ago and are still good, but Yahoo is silent when today's prices are due."""
    server, start, clock = live.server, stamp("2026-05-20"), [0]
    net = yahoo_and_sheet(live, monkeypatch)
    monkeypatch.setattr(server.outside, "now", lambda: start + clock[0])
    live.closes |= {"AAA.BK": {"2026-05-19": 5.0}, "SPY": {"2026-05-19": 1.0}, "QQQ": {"2026-05-19": 1.0}}
    live.rows = ["2026-05-18,AAA.BK,Buy,10,10,0,THB,"]
    server.sync_sheet()
    server.portfolio_route("/api/portfolio", {})
    clock[0] = 600
    server._sync["at"] = start + clock[0]
    net.clock += 600
    net.hung = {"yahoo"}
    server.portfolio_route("/api/portfolio", {})
    assert "did not answer" in next(item for item in server.portfolio_route("/api/health", {})["items"] if item["id"] == "stale")["lines"][0]


def test_a_first_reading_without_all_prices_gives_neither_a_total_nor_shares(live, monkeypatch):
    """Splits come with the prices: without them the shares would be those of the day they were bought."""
    net = yahoo_and_sheet(live, monkeypatch)
    live.closes |= {"AAA.BK": {"2026-05-19": 5.0}, "BBB.BK": {"2026-05-19": 10.0}, "SPY": {"2026-05-19": 1.0}, "QQQ": {"2026-05-19": 1.0}}
    live.splits["AAA.BK"] = [("2026-05-19", 2)]
    live.rows = ["2026-05-18,AAA.BK,Buy,10,10,0,THB,", "2026-05-18,BBB.BK,Buy,10,10,0,THB,"]
    net.hung = {"yahoo"}
    for path in ("/api/holdings", "/api/trades?symbol=AAA.BK", "/api/portfolio?"):
        with pytest.raises(AssertionError, match="did not answer.*\\n.*502 == 200"):
            live.get(path)
    net.hung.clear()
    live.server.sync_sheet(force=True)
    assert [p["qty"] for p in live.get("/api/holdings")["positions"]] == [20, 10]


def test_a_fund_keeps_the_prices_read_before_when_finnomena_does_not_answer(monkeypatch):
    navs = json.dumps({"data": {"navs": [{"date": "2026-05-19T00:00:00", "value": 12.5}]}}).encode()
    net, now = Net(monkeypatch, lambda url: navs), [1_000_000.0]
    monkeypatch.setattr(server.outside, "now", lambda: now[0])
    monkeypatch.setattr(server, "_cache", {})
    monkeypatch.setattr(server, "_nav_errors", {})
    monkeypatch.setattr(server, "_last_navs", {})
    funds = [f"F{i}.BKFUND" for i in range(3)]
    assert [server.navs_of(f) for f in funds] == [[("2026-05-19", 12.5)]] * 3
    now[0] += 1801
    net.clock += 1801
    net.hung = {"finnomena"}
    assert [server.navs_of(f) for f in funds] == [[("2026-05-19", 12.5)]] * 3 and "did not answer" in server._nav_errors[funds[2]]
    assert len(net.asked) == 3 + 2 and server.navs_of("NEW.BKFUND") == []


def test_a_logo_that_was_not_asked_for_is_not_kept_as_missing(monkeypatch):
    net = Net(monkeypatch, lambda url: b"png")
    monkeypatch.setattr(server, "_cache", {"logo-key": (server.outside.now(), "pk_x")})
    net.hung = {"logo.dev"}
    assert server.logo("AAA") is None
    for symbol in ("BBB", "CCC"):
        with pytest.raises(OSError, match="did not answer"):
            server.logo(symbol)


def test_a_real_socket_that_accepts_and_says_nothing_counts(monkeypatch):
    monkeypatch.setattr(outside, "fixture", None)
    monkeypatch.setattr(outside, "_sites", {})
    monkeypatch.setattr(outside, "QUICK", 0.05)
    monkeypatch.setattr(outside, "TOGETHER", 0)
    monkeypatch.setenv("no_proxy", "127.0.0.1")
    with socket.create_server(("127.0.0.1", 0)) as silent:
        errors = []
        for i in range(3):
            with pytest.raises(OSError) as e:
                outside.open_url(f"http://127.0.0.1:{silent.getsockname()[1]}/{i}", 0.1)
            errors.append(e.type.__name__)
    assert errors == ["TimeoutError", "NoAnswer", "NoAnswer"]
