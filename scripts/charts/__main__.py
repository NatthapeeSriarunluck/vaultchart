"""Vaultchart: a local charting and portfolio app.

Usage (from the repo root):
  scripts/py -m scripts.charts              serve on http://127.0.0.1:8765
  scripts/py -m scripts.charts --port 9000

This file is the server: it serves the built React app from scripts/charts/dist and answers /api/*.
The app's source is in scripts/charts/web (React, TypeScript, Tailwind). After changing it, rebuild with
  cd scripts/charts/web && npm install && npm run build
(`npm run dev` gives hot reload while this server is running.)

Prices come from Yahoo Finance's public chart endpoint (unofficial, delayed for most exchanges) and Thai
fund NAVs from Finnomena. The server only listens on this machine.
"""
import argparse
import json
import os
import re
import sys
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import replace
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from . import answers, contract, decisions, health, holding, journal, lists, look, measures, memos, plan, portfolios, reviews, year
from . import details as company
from . import holdings as ledger_reader
from . import levels as level_maths
from . import outside
from . import portfolio as engine
from . import turns
from . import webull as webull_check
from .holdings import env, sheet_url, today
from ..thesis import HERE as MEMOS, buy_models, load as load_memos
from ..valuation import load as load_models, value as model_value

DIST = Path(__file__).parent / "dist"          # the built React app (scripts/charts/web, `npm run build`)
NOT_A_PAGE = re.compile(r"^/(api|auth|assets)(/|$)")          # any other address that is no file gives the app, whose router reads it
ASSET = re.compile(r"^/assets/[A-Za-z0-9._-]+$")
ROOT_FILES = {"/icon.svg": "image/svg+xml", "/manifest.webmanifest": "application/manifest+json"}
TYPES = {".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2",
         ".woff": "font/woff", ".svg": "image/svg+xml", ".png": "image/png"}
SYMBOL = re.compile(r"^[A-Za-z0-9.\-=^]{1,24}$")
# our interval -> (Yahoo interval, days of history to ask for; None = everything)
INTERVALS = {
    "1m": ("1m", 7), "5m": ("5m", 59), "15m": ("15m", 59), "30m": ("30m", 59),
    "1h": ("60m", 729), "4h": ("60m", 729),
    "1d": ("1d", 365 * 25), "1w": ("1wk", None), "1M": ("1mo", None),
}
# days to ask for when the page only wants the newest bars (live updates)
RECENT = {"1m": 1, "5m": 5, "15m": 5, "30m": 5, "1h": 7, "4h": 7, "1d": 10, "1w": 30, "1M": 100}
TRADES = ledger_reader.TRADES
PORTFOLIO_ROUTES = set(contract.ANSWERS)
FUND = ".BKFUND"                 # our suffix for Thai mutual funds, priced from Finnomena instead of Yahoo
FUNDS = ("Thai mutual funds", "ETFs", "Funds")      # the asset types that hold other companies
_cache = {}
_periods = {}                    # symbol -> the sessions Yahoo listed when ext_quote last read it; none after a failed read
_asking = {}                     # key -> the Future of a lookup that is on its way
_asking_lock = threading.Lock()
LOCAL_HOSTS = {"localhost", "127.0.0.1", "[::1]"}
SYNC_EVERY = 300                 # seconds between automatic re-reads of the Sheet
_histories = {}                 # symbol -> the last price history that was read, for when a later reading fails
_sync = {"at": 0.0, "read": 0.0, "ok": None, "error": "", "trades": 0, "changed_at": 0.0}      # at: when it was last tried; read: when that last worked
_tab = {"listed": None, "warnings": [], "error": "", "at": 0.0}         # the last good reading of the Sheet's portfolios tab
_sync_lock = threading.Lock()
DESK_EVERY = 20                  # seconds before the data behind the portfolio answers is read again
BESIDE = 360                     # the oldest main answer on screen, in seconds, that another answer may be as old as: the page reads that one again after five minutes, give or take
NEWEST = {"/api/attention"}      # this never is: it says how things stand now. A main answer only is when it takes the place of another
# at: when the last reading began; 0 when the Sheet was read after that. error: why it failed. The others are of the last one that worked, and change
# all at once, as requests look at them without the lock. read: when it began; 0 after one that failed. sheet: the _sheet it was made from.
_desk = {"at": 0.0, "read": 0.0, "sheet": None, "desk": None, "indexes": tuple(answers.INDEXES), "error": ""}
_sheet = object()                # another one as soon as the Sheet has other trades or portfolios
_desk_lock = threading.RLock()
MOST_REMEMBERED, MOST_REMEMBERED_NAMES = 2000, 150      # characters and tickers of what a browser may say it saw last. Vercel refuses a header of 32 kB
MOST_INDEXES = 6                 # benchmarks kept loaded; asking for more drops the oldest that the request does not name


def sync_sheet(force=False, meanwhile=lambda: None):
    """Re-read the trades Sheet and rebuild the local copy. Keeps the last good copy if the Sheet can't be read.
    `meanwhile` is called once it is certain that the Sheet will be read."""
    if force:
        outside.ask_again()
        for key in [key for key, (_, found) in list(_cache.items()) if not found]:       # what could not be read a moment ago is asked for again too
            _cache.pop(key, None)
    global _sheet
    with _sync_lock:
        if not force and outside.now() - _sync["at"] < SYNC_EVERY:
            return dict(_sync)
        meanwhile()
        pool = ThreadPoolExecutor(1)
        listed, tab = _tab["listed"], pool.submit(sync_portfolios)          # the two tabs are read at the same time
        pool.shutdown(wait=False)
        try:
            req = urllib.request.Request(sheet_url(), headers={"User-Agent": "Mozilla/5.0"})
            with outside.open_url(req, timeout=20) as resp:
                text = resp.read().decode("utf-8-sig")
            if not text.lstrip().startswith("Date,"):
                raise ValueError("the Sheet did not return trade rows (is link sharing still on?)")
            data, ledger = ledger_reader.build_text(text)
            if not ledger:
                raise ValueError("the Sheet returned no trades")
            if ledger_reader.save(data, ledger):
                _sync["changed_at"], _sheet = outside.now(), object()
            _sync.update(at=outside.now(), read=outside.now(), ok=True, error="", trades=len(ledger))
        except Exception as e:
            _sync.update(at=outside.now(), ok=False, error=str(e))
        tab.result()
        if _tab["listed"] != listed:
            _sheet = object()
        _desk["at"] = 0.0                           # the next answer is made from what was just read
        return dict(_sync)


def sync_beside_prices(force=False, known=""):
    """sync_sheet() for an answer that needs the prices as well: when the Sheet is read again, the prices of the tickers known so far are read at
    the same time. A server that has just started knows none and goes by `known`, what the browser saw last (`remembered`). Both have ended when
    this returns, so nothing is left running after an answer."""
    ahead = threading.Thread(target=read_ahead, args=(_sync["changed_at"], remembered(known)), daemon=True)
    try:
        return sync_sheet(force, meanwhile=ahead.start)
    finally:
        if ahead.ident is not None:                 # it was started
            ahead.join()


def remembered(text):
    """Trades that name the same tickers as a page the browser still has, `first day;held,held;sold,sold` (X-Known in client.ts), so that a server
    without any trades can begin with their prices. Anyone may write anything there: these trades only ever say which prices to read ahead, and no
    figure is made from them. None when there is nothing to go by, or when the server has trades of its own."""
    if not text or len(text) > MOST_REMEMBERED or TRADES.exists():
        return None
    first, *lists = text.split(";")
    if len(lists) != 2 or not ledger_reader.is_day(first) or not "1970" < first <= today().isoformat():
        return None
    held, sold = (names.split(",") if names else [] for names in lists)
    held, sold = held[:MOST_REMEMBERED_NAMES], sold[:max(0, MOST_REMEMBERED_NAMES - len(held))]
    if not held + sold or not all(SYMBOL.match(t) for t in held + sold):
        return None
    row = lambda ticker, action: {"date": today().isoformat(), "ticker": ticker, "action": action, "qty": 1.0, "price": 0.0, "fee": 0.0, "currency": "USD", "broker": "", "time": ""}
    return [{**row("", "BALANCE"), "date": first}, *(row(t, "BUY") for t in held + sold), *(row(t, "SELL") for t in sold)]


def of_use(known):
    """Whether the trades now read from the Sheet need the prices that are read for `known`: the same tickers, or more, from the same day."""
    trades, names = json.loads(TRADES.read_text(encoding="utf-8"))["trades"], lambda rows: {t["ticker"] for t in rows if t["action"] in ("BUY", "SELL")}
    return first_day(trades) == first_day(known) and names(known) <= names(trades)


def read_ahead(changed_at, known=None):
    """Leaves in the cache what load_desk() will ask for next. No figure is made from it here. It asks for nothing more once the Sheet turns out
    to have other trades than at `changed_at`, as those may need other prices (going by `known`: once they do), nor once a site has kept it waiting
    for so long that what it read first is about to expire."""
    began, useful = time.monotonic(), lru_cache(None)(lambda: of_use(known))

    def still():
        if time.monotonic() - began >= DESK_EVERY / 2:
            return False
        if _sync["changed_at"] != changed_at:
            return known is not None and useful()
        return known is None or _sync["ok"] is not False            # without a Sheet and without trades there will be no answer to read for

    with _desk_lock:                                # so nobody asks for the same prices meanwhile
        if outside.now() - _desk["at"] < DESK_EVERY:
            return                                  # they have just been read
        try:
            load_desk(_desk["indexes"], still, known)
        except Exception:                           # no trades yet, Enough, or a fault that the real reading meets too and tells of
            pass


def sync_portfolios():
    """Read the Sheet's second tab, which says which portfolio each ticker is in. A failed reading keeps the last good one."""
    url = env("SHEET_PORTFOLIOS_CSV_URL")
    if not url:
        _tab.update(listed=None, warnings=[], at=0.0, error="No portfolios tab is set up (SHEET_PORTFOLIOS_CSV_URL is empty).")
        return
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with outside.open_url(req, timeout=20) as resp:
            listed, warnings = portfolios.read(resp.read().decode("utf-8-sig"))
        _tab.update(listed=listed, warnings=warnings, at=outside.now(), error="")
    except Exception as e:
        _tab["error"] = f"The portfolios tab could not be read: {e}." + (" The names read before are still used." if _tab["listed"] is not None else "")


@turns.none_when_refused
def cached(key, ttl, fn):
    """fn(), kept for ttl seconds. Callers who miss while another is already asking take that answer, or its error."""
    with _asking_lock:
        hit = _cache.get(key)
        if hit and outside.now() - hit[0] < ttl:
            return hit[1]
        running = _asking.get(key)
        if running is None:
            mine = _asking[key] = Future()
    if running is not None:
        return running.result()
    try:
        value = fn()
        drop_expired()
        _cache[key] = (outside.now(), value)
        mine.set_result(value)
        return value
    except BaseException as e:
        mine.set_exception(e)
        raise
    finally:
        with _asking_lock:
            _asking.pop(key, None)


def cached_or_soon_again(key, ttl, fn):
    """cached(), but a lookup that found nothing is kept for one minute only, so a passing fault does not last as long as an answer."""
    value = cached(key, ttl, fn)
    if not value and key in _cache and outside.now() - _cache[key][0] < 1:         # just failed: let it expire in a minute
        _cache[key] = (outside.now() - ttl + 60, value)
    return value


BARS_KEPT = {"chart": 15, "bars": 900}      # the longest that cached() is asked to keep each kind of price bars, in seconds


def drop_expired():
    """Forget price bars as soon as they expire: a symbol's take megabytes, and only cached() reads them. The rest is small, and
    sources() and others read it after it expired, so it stays for a day at least."""
    now, longest = outside.now(), 86400 if len(_cache) > 600 else float("inf")
    for key, (at, _) in list(_cache.items()):
        if now - at > BARS_KEPT.get(key[0], longest):
            _cache.pop(key, None)


def fetch(path, params):
    url = f"https://query2.finance.yahoo.com{path}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with outside.open_url(req, timeout=20) as resp:
            return json.load(resp)
    except urllib.error.HTTPError as e:
        try:
            msg = json.load(e)["chart"]["error"]["description"]
        except Exception:
            msg = f"Yahoo returned HTTP {e.code}"
        error = LookupError(msg)
        error.code, wait = e.code, (e.headers or {}).get("Retry-After") or ""
        error.wait = int(wait) if wait.isdecimal() else 0
        raise error from None


yahoo = turns.Turns(lambda: outside.now())


def fetch_in_turn(path, params):
    """fetch(), for what the portfolio figures are read from: it waits its turn, and raises turns.Refused when Yahoo turns it away."""
    return yahoo.ask(lambda: fetch(path, params))


def fetch_now(path, params):
    """The same without waiting behind others, unless Yahoo turns it away: for a line that someone is looking at."""
    return yahoo.ask_now(lambda: fetch(path, params))


def fund_navs(ticker):
    """Daily NAV per unit for a Thai mutual fund (ticker CODE.BKFUND), from Finnomena's public fund data.

    Returns [(iso date, nav)] oldest first, or [] if Finnomena does not list the fund.
    """
    code = urllib.parse.quote(ticker[:-len(FUND)], safe="")
    req = urllib.request.Request(f"https://www.finnomena.com/fn3/api/fund/v2/public/funds/{code}/nav/q?range=MAX",
                                 headers={"User-Agent": "Mozilla/5.0"})
    try:
        with outside.open_url(req, timeout=20) as resp:
            navs = (json.load(resp).get("data") or {}).get("navs") or []
    except Exception as e:
        _nav_errors[ticker] = f"{type(e).__name__}: {e}"[:120]
        if isinstance(e, outside.NoAnswer):
            raise
        return []
    _nav_errors.pop(ticker, None) if navs else _nav_errors.update({ticker: "the fund is not listed"})
    return sorted((n["date"][:10], n["value"]) for n in navs if n.get("value"))


_last_navs = {}                 # fund ticker -> its prices when they were last read
_nav_errors = {}                # fund ticker -> why its last price lookup failed, shown on the page


def navs_of(ticker):
    """fund_navs, kept for half an hour. When it cannot be read, the prices read before: a day's price does not change, and without
    any the fund would be counted at what was paid for it. Data health says that the reading failed."""
    try:
        found = cached_or_soon_again(("navs", ticker), 1800, lambda: fund_navs(ticker))
    except outside.NoAnswer:
        found = []
    if found:
        _last_navs[ticker] = found
    return found or _last_navs.get(ticker, [])


def list_of(id):
    """A fund company's list, kept for half a day. The error of a failed reading is kept for a minute, so a page that asks again does not wait again."""
    def read():
        try:
            found = lists.fetch(id)
        except Exception as e:
            _list_errors[id] = f"{type(e).__name__}: {e}"[:120]
            return None
        _list_errors.pop(id, None)
        return found
    found = cached_or_soon_again(("list", id), 43200, read)
    if found is None:
        raise LookupError(f"The list of {lists.setup()['lists'][id]['name']} could not be read ({_list_errors.get(id, 'no data')}).")
    return found


_list_errors = {}               # id of a list -> why it could not be read


def fund_contents(ticker):
    """What a fund holds, or {"why": the reason that nobody can say}."""
    try:
        return lists.contents(ticker, list_of) or {"why": "No list of what it holds is set up."}
    except LookupError as e:
        return {"why": str(e)}


def fund_chart(ticker, recent):
    navs = navs_of(ticker)
    if not navs:
        raise LookupError(f"Finnomena has no prices for {ticker[:-len(FUND)]}")
    # one bar a day at 10:00 Bangkok time; a fund has a single price a day, so open = high = low = close
    bars = [{"t": int(time.mktime(time.strptime(d + " 03", "%Y-%m-%d %H"))) - time.timezone, "o": v, "h": v, "l": v, "c": v, "v": 0}
            for d, v in (navs[-10:] if recent else navs)]
    return {"bars": bars, "meta": {"symbol": ticker, "name": f"{ticker[:-len(FUND)]} · fund NAV, one price a day", "currency": "THB",
                                   "exchange": "Finnomena", "timezone": "Asia/Bangkok", "decimals": 4}}


LOGO_ALIASES = {"INTEL": "INTC"}     # depositary receipts whose name is not the US ticker


def logo_key():
    """logo.dev's image token. Images need the account's publishable token; the secret key in .env.local
    (LOGO_DEV_KEY) is only used here, server-side, to look that token up. Neither reaches the browser."""
    secret = env("LOGO_DEV_KEY")
    if not secret:
        return ""
    if secret.startswith("pk_"):
        return secret
    req = urllib.request.Request("https://api.logo.dev/search?q=apple", headers={"Authorization": f"Bearer {secret}", "User-Agent": "Mozilla/5.0"})
    with outside.open_url(req, timeout=20) as resp:
        found = re.search(r"token=(pk_[A-Za-z0-9_-]+)", resp.read().decode())
    return found.group(1) if found else ""


def logo(symbol):
    """PNG bytes of the company logo for a symbol, or None. Thai DRs (AMZN80.BK) use the underlying company."""
    if symbol.endswith(FUND) or "=" in symbol or "^" in symbol:
        return None
    crypto = re.match(r"^([A-Z0-9]+)-(USD|THB|EUR)$", symbol)
    base = re.sub(r"\d+\.BK$", "", symbol)
    path = f"crypto/{crypto.group(1).lower()}" if crypto else f"ticker/{urllib.parse.quote(LOGO_ALIASES.get(base, base), safe='')}"
    token = cached("logo-key", 86400, logo_key)
    if not token:
        return None
    req = urllib.request.Request(f"https://img.logo.dev/{path}?token={token}&size=64&format=png&retina=true&fallback=404",
                                 headers={"User-Agent": "Mozilla/5.0"})
    try:
        with outside.open_url(req, timeout=20) as resp:
            return resp.read()
    except outside.NoAnswer:                                # not kept: "no logo" is kept for a day
        raise
    except Exception:
        return None


def chart_path(symbol):
    return f"/v8/finance/chart/{urllib.parse.quote(symbol, safe='')}"


def four_hour(bars, gmtoffset):
    """Group hourly bars into blocks of four within each exchange-local day."""
    out, day, count = [], None, 0
    for b in bars:
        d = (b["t"] + gmtoffset) // 86400
        if d != day:
            day, count = d, 0
        if count % 4 == 0:
            out.append(dict(b))
        else:
            cur = out[-1]
            cur["h"], cur["l"] = max(cur["h"], b["h"]), min(cur["l"], b["l"])
            cur["c"], cur["v"] = b["c"], cur["v"] + b["v"]
        count += 1
    return out


EXTENDED = {"1m", "5m", "15m", "30m", "1h"}        # intervals that can include pre-market and after-hours bars


def regular_hours(meta):
    """[(start, end)] of the regular sessions Yahoo lists for the bars it returned, or [] if it lists none."""
    periods = meta.get("tradingPeriods") or []
    days = periods.get("regular", []) if isinstance(periods, dict) else periods
    return [(x["start"], x["end"]) for day in days for x in (day if isinstance(day, list) else [day]) if isinstance(x, dict) and "start" in x]


def ext_quote(symbol, ask=fetch_in_turn):
    """The latest pre-market or after-hours price, with its change from the regular-session price.

    None during the regular session, and for anything with no extended trading (funds, most non-US listings).
    """
    if symbol.endswith(FUND):
        return None
    try:
        res = ask(chart_path(symbol), {"interval": "1m", "range": "1d", "includePrePost": "true"})["chart"]["result"][0]
    except turns.Refused:
        raise
    except Exception:
        _periods.pop(symbol, None)
        return None
    meta = res["meta"]
    _periods[symbol] = meta.get("currentTradingPeriod")
    hours, ref, offset = (meta.get("currentTradingPeriod") or {}).get("regular"), meta.get("regularMarketPrice"), meta.get("gmtoffset") or 0
    stamps, closes = res.get("timestamp") or [], res["indicators"]["quote"][0].get("close") or []
    last = next(((t, c) for t, c in zip(reversed(stamps), reversed(closes)) if c is not None), None)
    if not last or not ref or not hours:
        return None
    clock = lambda t: (t + offset) % 86400                  # time of day on the exchange's own clock
    if clock(hours["start"]) <= clock(last[0]) < clock(hours["end"]):
        return None
    session = "pre" if clock(last[0]) < clock(hours["start"]) else "post"
    window = (meta.get("currentTradingPeriod") or {}).get(session) or {}
    if window.get("end", 0) <= window.get("start", 0):      # this exchange has no such session; the bar is a closing print
        return None
    # The exchange's own date this price belongs to. Once pre-market has begun the new day is open, even before the first trade.
    opened = ((meta.get("currentTradingPeriod") or {}).get("pre") or {}).get("start") or 0
    return {"price": last[1], "pct": last[1] / ref - 1, "session": session, "t": last[0],
            "day": time.strftime("%Y-%m-%d", time.gmtime((opened if last[0] < opened <= outside.now() else last[0]) + offset))}


def ext_keeps(periods, at, value):
    """Seconds an ext_quote answer read at `at` is kept: 30 while it can change, else until a session next starts or ends, at most 600.

    Only times of day are compared, as Yahoo's dates can be stale.
    """
    windows = [(periods or {}).get(k) or {} for k in ("pre", "regular", "post")]
    if not all("start" in w and "end" in w for w in windows):
        return 30
    pre, regular, post = (w["end"] > w["start"] and (at - w["start"]) % 86400 < w["end"] - w["start"] + late for w, late in zip(windows, (0, 0, 120)))
    if pre or post or regular and value is not None:        # post runs two minutes over, for its last trades to arrive
        return 30
    return min([600, *((edge - at) % 86400 or 86400 for w in windows if w["end"] > w["start"] for edge in (w["start"], w["end"]))])


def ext_now(symbol, ask=fetch_in_turn):
    """ext_quote(), shared by every caller for as long as ext_keeps() says."""
    hit = _cache.get(("ext", symbol))
    return cached(("ext", symbol), ext_keeps(_periods.get(symbol), *hit) if hit else 0, lambda: ext_quote(symbol, ask))


def period_changes(days, last):
    """Change to `last` over each period, from [(date, close)] oldest first. None where history is too short."""
    out = {}
    for name in ("1W", "1M", "3M", "6M", "1Y"):
        start = measures.start_date(name, days[-1][0])
        before = next((c for day, c in reversed(days) if day <= start), None)
        out[name] = last / before - 1 if before else None
    return out


def watch_row(symbol):
    """One watchlist line: the latest day's bar, average volume, a month of closes, the 52-week range and period changes."""
    if symbol.endswith(FUND):
        navs = navs_of(symbol)
        if len(navs) < 2:
            return None
        since = measures.start_date("1Y", navs[-1][0])
        year = [v for d, v in navs if d > since]
        return {"symbol": symbol, "year_low": min(year), "year_high": max(year), "changes": period_changes(navs, navs[-1][1]), "name": "Mutual fund", "currency": "THB", "decimals": 4, "last": navs[-1][1], "prev": navs[-2][1],
                "open": None, "high": None, "low": None, "volume": None, "avg_volume": None, "spark": [v for _, v in navs[-30:]], "ext": None}
    with ThreadPoolExecutor(1) as pool:                        # the price outside regular hours is asked for while the history is read
        ahead = pool.submit(ext_now, symbol, fetch_now)
        try:
            res = fetch(chart_path(symbol), {"interval": "1d", "range": "2y"})["chart"]["result"][0]
        except Exception:
            return None
        meta, q = res["meta"], res["indicators"]["quote"][0]
        days = [d for d in zip(q.get("open") or [], q.get("high") or [], q.get("low") or [], q.get("close") or [], q.get("volume") or []) if d[3] is not None]
        if len(days) < 2:
            return None
        o, h, l, c, v = days[-1]
        volumes = [d[4] or 0 for d in days[-64:-1]]                 # about three months
        dated = [(t, c) for t, c in zip(res.get("timestamp") or [], q.get("close") or []) if c is not None]
        last = meta.get("regularMarketPrice") or c
        prev = close_before(meta, res.get("timestamp") or [], q.get("close") or []) if meta.get("regularMarketPrice") and meta.get("regularMarketTime") else days[-2][3]
        since = dated[-1][0] - 365 * 86400
        local = lambda t: time.strftime("%Y-%m-%d", time.gmtime(t + (meta.get("gmtoffset") or 0)))        # the exchange's own date
        year = [(d[1], d[2]) for d, (t, _) in zip(days, dated) if t > since and d[1] and d[2]] or [(last, last)]
        return {"symbol": symbol, "name": meta.get("longName") or meta.get("shortName") or "", "currency": meta.get("currency") or "",
                "decimals": meta.get("priceHint", 2), "last": last, "prev": prev,
                "year_low": min(x[1] for x in year), "year_high": max(x[0] for x in year), "changes": period_changes([(local(t), c) for t, c in dated], last),
                "open": o, "high": h, "low": l, "volume": v or 0, "avg_volume": sum(volumes) / len(volumes),
                "spark": [d[3] for d in days[-30:]], "ext": ahead.result()}


def chart(symbol, interval, recent=False, ext=False):
    if symbol.endswith(FUND):
        return fund_chart(symbol, recent)
    ext = ext and interval in EXTENDED
    yahoo_interval, days = INTERVALS[interval]
    if recent:
        days = RECENT[interval]
    now = int(outside.now())
    res = fetch(chart_path(symbol), {
        "interval": yahoo_interval, "includePrePost": "true" if ext else "false",
        "period1": now - days * 86400 if days else 0, "period2": now + 86400,
    })["chart"]["result"][0]
    meta, q = res["meta"], res["indicators"]["quote"][0]
    bars = []
    for t, o, h, l, c, v in zip(res.get("timestamp") or [], q.get("open") or [], q.get("high") or [],
                                q.get("low") or [], q.get("close") or [], q.get("volume") or []):
        if None in (o, h, l, c):
            continue
        bars.append({"t": t, "o": o, "h": h, "l": l, "c": c, "v": v or 0})
    regular = regular_hours(meta) if ext else []
    if regular:                                             # mark the bars outside the regular session
        for b in bars:
            if not any(a <= b["t"] < z for a, z in regular):
                b["x"] = 1
    if interval == "4h":
        bars = four_hour(bars, meta.get("gmtoffset") or 0)
    return {"bars": bars, "meta": {
        "symbol": meta.get("symbol", symbol),
        "name": meta.get("longName") or meta.get("shortName") or "",
        "currency": meta.get("currency") or "",
        "exchange": meta.get("fullExchangeName") or meta.get("exchangeName") or "",
        "timezone": meta.get("exchangeTimezoneName") or "UTC",
        "decimals": meta.get("priceHint", 2),
    }}


def traded_at(meta, stamps):
    """When the latest trade counts as having happened. A Thai DR's night session runs past midnight, and Yahoo keeps
    those trades in the bar of the day that began that morning, so a trade within 20 hours of the newest bar's start
    belongs to that bar's day, not to the next calendar day (which would make the day's move read zero)."""
    at = meta.get("regularMarketTime")
    return stamps[-1] if at and stamps and 0 <= at - stamps[-1] < 20 * 3600 else at


def close_before(meta, stamps, closes):
    """The last close before the day of the latest trade. Yahoo has that trade before it fills in the day's close. None without a trade or an earlier close."""
    day, now = lambda ts: (ts + (meta.get("gmtoffset") or 0)) // 86400, traded_at(meta, stamps)
    before = [c for t, c in zip(stamps, closes) if c is not None and day(t) < day(now)] if now else []
    return before[-1] if before else None


def five_days(symbol):
    """The last five daily bars. Never kept: quote() and last_close() ask for the same, so those who ask at once share one request."""
    got = cached(("5d", symbol), 0, lambda: fetch_in_turn(chart_path(symbol), {"range": "5d", "interval": "1d"})["chart"]["result"][0])
    if got is None:                                 # cached() gives that for what was refused; the callers have to know
        raise turns.Refused
    return got


def quote(symbol):
    try:
        if symbol.endswith(FUND):
            navs = navs_of(symbol)
            return moved({"price": navs[-1][1], "prev": navs[-2][1] if len(navs) > 1 else None, "decimals": 4, "currency": "THB"})
        res = five_days(symbol)
        meta, stamps, closes = res["meta"], res.get("timestamp") or [], res["indicators"]["quote"][0].get("close") or []
        live = meta.get("regularMarketPrice")
        if live and traded_at(meta, stamps):
            price, prev = live, close_before(meta, stamps, closes)
        else:
            known = [c for _, c in zip(stamps, closes) if c is not None]
            price, prev = known[-1], known[-2] if len(known) > 1 else None
        return moved({"price": price, "prev": prev, "decimals": meta.get("priceHint", 2), "currency": meta.get("currency") or ""})
    except turns.Refused:
        raise
    except Exception:
        return None


def moved(row, now="price"):
    """A quote with its change from the close before, as an amount and as a fraction; None where there is no earlier close."""
    price, prev = row[now], row["prev"]
    known = price is not None and bool(prev)
    return {**row, "change": price - prev if known else None, "pct": price / prev - 1 if known else None}


def watched(row):
    """A watchlist line with every figure the list shows: the day's change, how far below the year's high it is, and the month's move."""
    if not row:
        return row
    row, spark = moved(row, "last"), row["spark"]
    return {**row, "changes": {"1D": row["pct"], **row["changes"]}, "from_high": min(0.0, row["last"] / row["year_high"] - 1) if row["last"] is not None and row["year_high"] else None,
            "spark_change": spark[-1] / spark[0] - 1 if len(spark) > 1 and spark[0] else None}


def daily(symbol, params):
    """Daily closes keyed by exchange-local date, plus split and dividend events. None if Yahoo has nothing."""
    try:
        res = fetch_in_turn(chart_path(symbol), {"interval": "1d", "events": "div,splits", **params})["chart"]["result"][0]
    except (outside.NoAnswer, turns.Refused):                                # then there is no desk: a total without them would be wrong, and so would the shares, as splits come with the prices
        raise
    except Exception:
        return None
    meta, events = res["meta"], res.get("events") or {}
    offset = meta.get("gmtoffset") or 0

    def day(ts):
        return time.strftime("%Y-%m-%d", time.gmtime(ts + offset))

    closes = {day(t): c for t, c in zip(res.get("timestamp") or [], res["indicators"]["quote"][0].get("close") or []) if c is not None}
    # Yahoo leaves the newest day's close empty for a while (and never makes a bar for a Thai night session),
    # so the latest trade stands in for that day until a close arrives.
    if meta.get("regularMarketPrice") and meta.get("regularMarketTime"):
        closes.setdefault(day(traded_at(meta, res.get("timestamp") or [])), meta["regularMarketPrice"])
    return {
        "currency": meta.get("currency") or "USD", "name": meta.get("longName") or meta.get("shortName") or "",
        "kind": meta.get("instrumentType") or "", "closes": closes,
        "splits": sorted((day(s["date"]), s["numerator"] / s["denominator"])
                         for s in (events.get("splits") or {}).values() if s.get("denominator")),
        "divs": sorted((day(d["date"]), d["amount"]) for d in (events.get("dividends") or {}).values()),
    }


def index_names(text):
    """The benchmarks a request asks for; the usual two when it names none."""
    asked = [t for t in dict.fromkeys((text or "").upper().split(",")) if SYMBOL.match(t)][:MOST_INDEXES - len(answers.INDEXES)]
    return tuple(asked) or tuple(answers.INDEXES)


def agrees(beside, indexes=()):
    """The Desk of the last reading, if it will do for an answer that is shown next to a main answer that came `beside` seconds ago, or takes its place
    in another currency. That one was made from it too: a newer one would keep the page waiting for prices that differ from those on screen.
    So it is while a newer one is being read; once that is there, the page asks again. None when it will not do."""
    if beside <= 0:
        return None
    last = dict(_desk)                              # as it is at one moment
    fits = outside.now() - last["read"] < DESK_EVERY + min(beside, BESIDE) and last["sheet"] is _sheet and all(t in last["indexes"] for t in indexes)
    return last["desk"] if fits else None


def desk(indexes=(), beside=0.0):
    """The data behind every portfolio answer. It is read again after 20 seconds; while none of it has changed the same Desk
    comes back, with every answer already worked out for it. When a reading fails the last good one stays, and Data health says so.
    A benchmark that is not loaded yet joins the last reading, while that will do, instead of having all of it read again.
    `beside`: see agrees()."""
    there = agrees(beside, indexes)
    if there is not None:
        return there
    with _desk_lock:
        new, wanted = [t for t in indexes if t not in _desk["indexes"]], _desk["indexes"]
        if new:
            usual = tuple(answers.INDEXES)
            others = [t for t in wanted if t not in usual and t not in indexes]
            wanted = usual + tuple([*others, *(t for t in indexes if t not in usual)][-(MOST_INDEXES - len(usual)):])
        there = agrees(beside)                      # another request may have had it read while this one waited
        if there is None and _desk["at"] == _desk.get("read") and outside.now() - _desk["at"] < DESK_EVERY:
            there = _desk["desk"]                   # new enough for any answer
        if there is not None and not new:
            return there
        if there is not None:
            try:
                found = with_indexes(there, _desk["indexes"], wanted)
            except Exception:
                pass                                # then everything is read, which also says what went wrong
            else:
                _desk.update(desk=found, indexes=wanted)       # as old as it was: "at" and "read" stay
                return found
        if new or _desk["desk"] is None or outside.now() - _desk["at"] >= DESK_EVERY:
            _desk["at"] = began = outside.now()     # set before reading: a Sheet read meanwhile puts it back to 0, and that must stand
            kept, sheet = _desk["desk"], _sheet
            try:
                fresh = load_desk(wanted)
            except Exception as e:
                if kept is None:
                    _desk["at"] = 0.0               # so the next request tries again
                    raise
                _desk.update(read=0.0, error=str(e))
                return kept
            if kept is not None and fresh == kept:
                kept.sheet, kept.health = fresh.sheet, fresh.health
                fresh = kept
            _desk.update(desk=fresh, indexes=wanted, read=began, sheet=sheet, error="")
        return _desk["desk"]


class NoRate(LookupError):
    """There is no exchange rate, or Yahoo was not asked for every price. `desk` has everything else, with a dollar at one baht: only good for what is not converted."""

    def __init__(self, desk, why="Could not load the USD/THB exchange rate from Yahoo Finance."):
        super().__init__(why)
        self.desk = desk


class NoTrades(LookupError):
    def __init__(self):
        super().__init__("No trades loaded yet. Export the holdings Sheet as CSV and run: scripts/py -m scripts.charts.holdings <file.csv>")


def desk_in_own_currency():
    """The desk for shares, and for costs in the holding's own currency. These do without an exchange rate."""
    try:
        return desk()
    except NoRate as e:
        return e.desk


class NoSplits(LookupError):
    def __init__(self, symbol):
        super().__init__(f"The splits of {symbol} could not be read, so your trades would stand at the wrong prices.")


def first_day(trades):
    """From when prices are read, in seconds since 1970."""
    # Of at least a year, however young the ledger is: the low and the high of a holding, and the income it is expected to bring, are of the last year.
    return min(int(time.mktime(time.strptime(min(t["date"] for t in trades), "%Y-%m-%d"))) - 10 * 86400, int(time.mktime(today().timetuple())) - 375 * 86400)


_reading = {}                   # symbol -> the lock of whoever reads its history


def history_of(symbol, start, ttl=900):
    """Its daily prices since `start`, with its splits and dividends, kept for 15 minutes, or `ttl` seconds. The chart page wants one beside the whole
    portfolio, so whoever comes second waits for the first instead of asking Yahoo again."""
    with _reading.setdefault(symbol, threading.Lock()):
        return cached_or_soon_again(("hist", symbol, start), ttl, lambda: daily(symbol, {"period1": start, "period2": int(outside.now()) + 86400}))


def traded_in(trades):
    return sorted({t["ticker"] for t in trades if t["action"] in ("BUY", "SELL")})


def prices_since(symbol, start, ttl=900):
    if symbol.endswith(FUND):
        navs = navs_of(symbol)
        return {"currency": "THB", "closes": dict(navs), "splits": [], "divs": []} if navs else None
    return history_of(symbol, start, ttl)


def sold_out(symbol, start, trades):
    """Whether its history of at most an hour ago says that nothing of it is held any more."""
    at, hist = _cache.get(("hist", symbol, start), (0.0, None))
    if not hist or outside.now() - at >= 3600:
        return False
    return engine.open_shares([t for t in trades if t["ticker"] == symbol], {symbol: hist}).get(symbol, 1) <= 1e-6


def last_days(symbol, start):
    """Its last five days, or None when the whole history was just read: that has these days already. Every baht figure depends on the rate, so that is always read."""
    if symbol != "THB=X" and outside.now() - _cache.get(("hist", symbol, start), (0.0,))[0] < DESK_EVERY:
        return None
    return cached(("hist5", symbol), 20, lambda: daily(symbol, {"range": "5d"}))


def split_since(symbol, start, hist, fresh):
    """The history read again when its last days tell of a split that it does not have: today's price is one after the split, and beside the shares of before
    it the total would be wrong until the 15 minutes are over. Once a reading at most, should Yahoo list the split in one of the two only."""
    at = _cache.get(("hist", symbol, start), (0.0,))[0]
    if all(split in hist["splits"] for split in fresh["splits"]) or outside.now() - at < DESK_EVERY:
        return hist
    _cache.pop(("hist", symbol, start), None)
    return history_of(symbol, start)


def with_today(symbol, hist, spy, start, go_on=lambda: None):
    """The same history with today's price in it, for what is held now, without reading all of it again. `spy` gives what
    ext_now() says of SPY, which tells which US day is open. `go_on` is called between its two requests."""
    if not hist or symbol.endswith(FUND):
        return hist
    fresh = last_days(symbol, start)
    if fresh:
        hist = split_since(symbol, start, hist, fresh)
        if not hist:
            return hist
        hist = {**hist, "closes": {**hist["closes"], **fresh["closes"]}}
    go_on()
    # A US share's day starts with pre-market: that price opens the new day, and after-hours carries the day just closed.
    if hist["currency"] == "USD" and hist["closes"]:
        ext = spy() if symbol == "SPY" else ext_now(symbol)
        last, us_day = max(hist["closes"]), (spy() or {}).get("day", "")       # the US day now open outside regular hours, if any
        day = max(ext["day"] if ext else "", us_day)      # nothing traded in it yet: the day is open all the same, flat so far
        if day >= last:
            hist = {**hist, "closes": {**hist["closes"], day: ext["price"] if ext else hist["closes"][last]}, "session": ext["session"] if ext else None}
    return hist


def names_of(traded, indexes, hist, models):
    names = {t: "Mutual fund" if t.endswith(FUND) else (models["stocks"].get(engine.underlying(t)) or {}).get("name")
             or (hist.get(engine.underlying(t)) or hist.get(t) or {}).get("name", "") for t in (*traded, *indexes)}
    return names | {engine.underlying(t): names[t] for t in traded if engine.underlying(t) not in names}


def with_indexes(d, loaded, indexes):
    """The Desk `d`, which has the benchmarks `loaded`, with `indexes` in their place. Only the prices of a new one are read, so every other figure stays what it was.
    `d` itself does not change: another request may be at work with it."""
    refused = yahoo.refused
    traded, start = traded_in(d.trades), first_day(d.trades)
    live = {"THB=X", *loaded, *(t for t, shares in engine.open_shares(d.trades, d.hist).items() if shares > 1e-6)}       # these have today's price
    new = [t for t in indexes if t not in live]
    with ThreadPoolExecutor(8) as pool:
        if new:
            pool.submit(ext_now, "SPY")
        for t in (t for t in new if not t.endswith(FUND)):    # with_today() asks for these one after another, and then finds them here
            if ("hist", t, start) in _cache:
                pool.submit(last_days, t, start)
            pool.submit(ext_now, t)
        found = dict(zip(new, pool.map(lambda t: prices_since(t, start), new)))
    hist = {t: h for t, h in d.hist.items() if t in traded or t in ("THB=X", *indexes)} | {t: with_today(t, h, lambda: ext_now("SPY"), start) for t, h in found.items()}
    if yahoo.refused != refused:
        raise turns.Refused
    names = names_of(traded, indexes, hist, fair_values([])[1])
    return replace(d, hist=hist, names=names, earnings=[{**e, "name": names.get(e["symbol"], "")} for e in d.earnings], kept={}, busy=threading.RLock())


class Enough(Exception):
    """Reading prices ahead is of no use any more."""


def load_desk(indexes, still=None, known=None):
    """One reading of everything the portfolio figures are made from: the ledger, prices, portfolio names and valuation models.
    With `still` it only leaves the prices in the cache, for as long as still() says so. `known` then takes the place of the ledger."""
    if known is None and not TRADES.exists():
        raise NoTrades
    refused = yahoo.refused
    ledger = {"trades": known} if known is not None else json.loads(TRADES.read_text(encoding="utf-8"))
    # Webull's real cash, read from its API, joins the ledger as Balance rows: today's and every day logged before.
    # That is several requests one after another, so they run beside the prices. Which prices to read does not depend on today's: a Balance row
    # has no ticker, and today is never the day that the history starts from.
    webull_cash = lambda: cached(("webull_cash",), 300, lambda: webull_check.cash_rows(env("WEBULL_APP_KEY"), env("WEBULL_APP_SECRET"), today().isoformat()))
    trades = ledger["trades"] + webull_check.logged_rows()
    start = first_day(trades)
    traded = traded_in(trades)

    def go_on():
        if still and not still():
            raise Enough

    late = set()                                              # whose history could not be read this time

    def history(symbol):
        """Its prices, splits and dividends, or those read before when they cannot be read now: without its splits a holding has the wrong shares.
        A failed rate is not replaced here: desk() then keeps the whole last reading, and says so."""
        go_on()
        # A ticker sold out keeps its history for an hour. Past the hour it stays 15 minutes: a failed reading is back-dated by that.
        kept = symbol not in (*indexes, "THB=X") and sold_out(symbol, start, trades)
        found = prices_since(symbol, start, 3600 if kept else 900)
        if found:
            _histories[symbol] = found
        elif symbol in _histories and symbol != "THB=X":
            late.add(symbol)
            return _histories[symbol]
        return found

    def newest(symbol, hist):
        go_on()
        return with_today(symbol, hist, spy.result, start, go_on)

    with ThreadPoolExecutor(1) as apart, ThreadPoolExecutor(16) as pool:            # turns.py says how many of these ask Yahoo at once
        webull = apart.submit(webull_cash)
        spy = pool.submit(ext_now, "SPY")       # queued before all that waits for it, so it cannot deadlock
        symbols = [*traded, "THB=X", *indexes]
        hist = dict(zip(symbols, pool.map(history, symbols)))
        held = [t for t, shares in engine.open_shares(trades, hist).items() if shares > 1e-6]     # after splits, which the histories carry
        live = [*held, "THB=X", *indexes]
        companies = sorted({engine.underlying(t) for t in held if engine.kind_of(t, hist.get(t)) in ("US stocks", "Thai DRs on US stocks")})
        valued = pool.submit(fair_values, held)               # these three wait for other sites, so they run beside the prices
        written = pool.submit(memo_source, held)
        due = pool.submit(lambda: earnings_of(tuple(companies)))
        hist.update(zip(live, pool.map(lambda s: newest(s, hist[s]), live)))
    if still:
        return None
    webull_rows, webull_live = webull.result()
    trades = ledger["trades"] + webull_rows
    no_rate = not hist.get("THB=X")
    if no_rate:
        hist["THB=X"] = {"currency": "THB", "closes": {min(t["date"] for t in trades): 1.0}, "splits": [], "divs": []}
    owned = sorted({t["ticker"] for t in trades if t["action"] == "BUY"})        # a sale of something never bought is no holding, so it makes no portfolio
    placed, order, not_assigned = portfolios.place(owned, hist, _tab["listed"])
    fair, models = valued.result()
    names = names_of(traded, indexes, hist, models)
    made = answers.Desk(
        trades=trades, hist=hist, today=today().isoformat(), placed=placed, order=order, names=names, fair=fair, fair_as_of=models.get("as_of"),
        earnings=[{**e, "name": names.get(e["symbol"], "")} for e in due.result() if e["date"] >= in_new_york().isoformat()],      # the list may be hours old
        unpriced={t: f"Finnomena did not return its price ({_nav_errors.get(t, 'no data')})." if t.endswith(FUND) else "No price history was found." for t in held if not hist.get(t)},
        unused=ledger.get("unused", []),
        sheet={"ok": _sync["ok"], "at": _sync["read"], "error": _sync["error"], "latest_trade": ledger["latest_trade"], "read_on": ledger["generated"]},
        health={"skipped": ledger.get("skipped", []), "tab": dict(_tab), "not_assigned": [t for t in not_assigned if t in held], "late": sorted(late & set(held)), "webull": {"live": webull_live, "days": len({t["date"] for t in webull_rows})}, "memos": written.result()})
    if yahoo.refused != refused:                    # a total without those prices would be wrong, so the last good one stays
        raise NoRate(made, str(turns.Refused()))
    if no_rate:
        raise NoRate(made)
    return made


def fair_values(tickers):
    """({company: {"fair", "price"}}, the models): the repo's own scenario fair values (scripts/valuation), in dollars a share. No price: it could not be read.

    A model values the US-listed share; a Thai DR uses the model of the company behind it."""
    try:
        models = load_models(outside.file("assumptions.json"))
    except Exception:
        return {}, {"stocks": {}, "as_of": None}
    codes = sorted({engine.underlying(t) for t in tickers} & set(models["stocks"]))
    with ThreadPoolExecutor(8) as pool:
        quotes = dict(zip(codes, pool.map(lambda c: cached(("quote", c), 10, lambda: quote(c)), codes)))
    return {c: {"fair": model_value(models["stocks"][c], models["horizon"], models["hurdle"])["fair"], "price": (q or {}).get("price") or None}
            for c, q in quotes.items()}, models


def last_close(code):
    """(price, date) of a company's own share when its last session ended, or None. Unlike quote(), it does not move while the market is open."""
    try:
        return memos.completed(five_days(code), outside.now())
    except turns.Refused:
        raise
    except Exception:
        return None


def journal_file():
    """The entries of journal.json; none while there is no such file, None when it cannot be read."""
    try:
        path = outside.file("journal.json") or MEMOS / "journal.json"
        return json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
    except (OSError, ValueError):
        return None


def memo_source(held):
    """What the memo answers are made from: the memo file, the valuation models, and the last closes to set beside them."""
    try:
        file, why = load_memos(outside.file("theses.json")), ""
    except (OSError, ValueError) as e:
        file, why = None, "the memo file is not here" if isinstance(e, FileNotFoundError) else "the memo file could not be read"
    try:
        models, fair = buy_models(outside.file("assumptions.json"), outside.file("watchlist.json")), load_models(outside.file("assumptions.json"))
    except (OSError, ValueError, KeyError, TypeError):
        models = fair = None
    source = memos.Source(file, why, models, fair, journal=journal_file())
    codes = memos.to_price(source, held)
    with ThreadPoolExecutor(8) as pool:
        closes = dict(zip(codes, pool.map(lambda c: cached_or_soon_again(("close", c), 900, lambda: last_close(c)), codes)))
    return replace(source, closes=closes)


def view_of(q, indexes=()):
    """The View a request asks for with base, basis and p."""
    d, name = desk(indexes, number(q, "beside", 0.0)), q.get("p") or portfolios.TOTAL
    if name != portfolios.TOTAL and name not in d.order:
        raise LookupError(f"There is no portfolio called {name[:40]}.")
    return d.view("USD" if q.get("base") == "USD" else "THB", "fifo" if q.get("basis") == "fifo" else "average", name)


def number(q, name, default):
    """A typed amount from the address: never below zero, and the default when it is not a number."""
    try:
        value = float(q.get(name, default))
    except ValueError:
        return default
    return max(0.0, value) if abs(value) < 1e15 else default


def portfolio_route(path, q):
    """The answer of one of the portfolio routes, or None for another path."""
    if path == "/api/portfolio":
        indexes = index_names(q.get("bm"))
        v = view_of(q, indexes)
        return {**v.desk.answer(path, v, indexes), "sheet": v.desk.sheet}       # the time of the last reading moves on while nothing else does
    if path == "/api/grid":
        indexes = index_names(q.get("bm"))
        v = view_of(q, indexes)
        return v.desk.answer(path, v, indexes)
    if path in ("/api/lots", "/api/trades"):
        v = view_of(q)
        return v.desk.answer(path, v)
    if path == "/api/series":
        kind, period, method, indexes = q.get("kind", "value"), q.get("r", "ALL"), q.get("m", "simple"), index_names(q.get("bm"))
        if kind not in SERIES_KINDS or period not in measures.PERIODS or method not in measures.METHODS:
            raise LookupError("Unknown chart, period or method.")
        v, ticker = view_of(q, indexes), q.get("ticker", "")[:24].upper()
        if ticker and (kind not in ("index", "index_fall") or ticker not in v.book.holdings):
            raise LookupError(f"{ticker} was never held here, or this chart is not one of a price.")
        return v.desk.answer(path, v, kind, period, method, indexes, ticker)
    if path == "/api/plan/rebalance":
        try:
            typed = {str(k): min(100.0, max(0.0, float(x))) for k, x in json.loads(q.get("targets") or "{}").items()}
        except (ValueError, TypeError, AttributeError, OverflowError, RecursionError):
            typed = {}
        return plan.rebalance(view_of(q), typed, number(q, "new", 0.0), q.get("buy") == "1")
    if path == "/api/plan/goal":
        return plan.goal(view_of(q), number(q, "monthly", 0.0), number(q, "rate", 0.0), number(q, "years", 0.0))
    if path in ("/api/memos", "/api/attention"):
        return memos.answer(path, desk(beside=number(q, "beside", 0.0)), _desk["error"])
    if path == "/api/look":
        v = view_of(q)
        held = [h.ticker for h in v.open if engine.kind_of(h.ticker, v.desk.hist.get(h.ticker)) in FUNDS]
        with ThreadPoolExecutor(4) as pool:
            return look.answer(v, dict(zip(held, pool.map(fund_contents, held))))
    if path == "/api/holding":
        return holding.answer(view_of({**q, "p": portfolios.TOTAL}), q.get("ticker", "").upper())
    if path == "/api/reviews":
        return reviews.answer(view_of({**q, "p": portfolios.TOTAL}))
    if path == "/api/decisions":
        return decisions.answer(view_of({**q, "p": portfolios.TOTAL}))
    if path == "/api/year":
        return year.answer(view_of({**q, "p": portfolios.TOTAL}), q.get("y", ""))
    if path == "/api/journal":
        return journal.answer(memos.found(desk(beside=number(q, "beside", 0.0))).source.journal)
    if path == "/api/health":
        d = desk(beside=number(q, "beside", 0.0))
        if [d.sheet[k] for k in ("at", "ok", "error")] != [_sync[k] for k in ("read", "ok", "error")] or d.health["tab"] != _tab:
            d = desk()                              # the Sheet was read after that, or could not be: this page is where one looks for what is wrong with it
        return health.answer(d, sources(d), _desk["error"])
    return None


SERIES_KINDS = contract.SERIES_KINDS


def sources(d):
    """When each outside source was last read. `d`: the Desk that the rest of the answer is made from."""
    at = lambda *kinds: max((when for key, (when, value) in list(_cache.items()) if isinstance(key, tuple) and key[0] in kinds and value), default=None)
    webull, memo = d.health["webull"], memos.found(d).source
    fund_errors = [f"{t.replace(FUND, '')}: {why}" for t, why in list(_nav_errors.items())]
    late_dates = [f"{symbol}: {why}" for symbol, why in sorted(_earnings_errors.items())]
    asked = any(key[0] == "earnings" for key in list(_cache) if isinstance(key, tuple))      # an answer without any date is an answer too
    list_errors = [f"{id}: {why}" for id, why in list(_list_errors.items())]
    return [
        {"id": "sheet", "name": "Google Sheet, trades", "ok": _sync["ok"], "at": _sync["read"] or None, "detail": _sync["error"]},
        {"id": "portfolios", "name": "Google Sheet, portfolios", "ok": None if not env("SHEET_PORTFOLIOS_CSV_URL") else not _tab["error"], "at": _tab["at"] or None, "detail": _tab["error"]},
        {"id": "prices", "name": "Yahoo Finance, prices", "ok": bool(at("hist", "hist5")), "at": at("hist", "hist5"), "detail": ""},
        {"id": "funds", "name": "Finnomena, fund prices", "ok": not fund_errors if at("navs") or fund_errors else None, "at": at("navs"), "detail": "; ".join(fund_errors)},
        {"id": "lists", "name": "Fund companies, what funds hold", "ok": not list_errors if at("list") or list_errors else None, "at": at("list"),
         "detail": "; ".join(list_errors) or ("" if at("list") else "Read when Allocation is opened.")},
        {"id": "webull", "name": "Webull, cash", "ok": webull["live"], "at": at("webull_cash") if webull["live"] else None, "detail": f"{webull['days']} days on record"},
        {"id": "earnings", "name": "Finnhub, earnings dates", "ok": asked and not late_dates if env("FINNHUB_API_KEY") else None, "at": None if late_dates else at("earnings"), "detail": "; ".join(late_dates) if env("FINNHUB_API_KEY") else "No key is set up."},
        {"id": "memos", "name": "Memo file", "ok": memo.file is not None, "at": _desk["read"] or _desk["at"] or None if memo.file is not None else None, "detail": "" if memo.file is not None else f"{memo.reason[0].upper()}{memo.reason[1:]}."},
        {"id": "models", "name": "Valuation models", "ok": bool(d.fair_as_of), "at": None, "detail": f"as of {d.fair_as_of}" if d.fair_as_of else "They could not be read."}]


def open_in(d):
    return sorted(d.view("THB", "average").open, key=lambda h: h.ticker)


def at_cost(h):
    return {"ticker": h.ticker, "symbol": h.ticker, "qty": h.shares, "avg_cost": h.cost_own / h.shares, "currency": h.currency,
            "brokers": sorted(b for b in h.kept_at if b != "Not recorded")}


def holdings_at_cost():
    """holdings_list() without the gains and the warnings. Shares and costs take the ledger and the splits alone, so this does not wait for
    the newest prices. When the splits of something held cannot be read there is no answer, as its cost would be wrong."""
    if not TRADES.exists():
        raise NoTrades
    ledger = json.loads(TRADES.read_text(encoding="utf-8"))
    trades = ledger["trades"]
    start, split = first_day(trades), sorted({t["ticker"] for t in trades if t["action"] in ("BUY", "SELL") and not t["ticker"].endswith(FUND)})       # a fund has no splits
    with ThreadPoolExecutor(8) as pool:
        hist = dict(zip(split, pool.map(lambda symbol: history_of(symbol, start), split)))
    for ticker, shares in engine.open_shares(trades, hist).items():
        if shares > 1e-6 and ticker in hist and not hist[ticker]:
            raise NoSplits(ticker)
    hist["THB=X"] = {"currency": "THB", "closes": {min(t["date"] for t in trades): 1.0}, "splits": [], "divs": []}          # nothing here is converted
    d = answers.Desk(trades=trades, hist=hist, today=today().isoformat(), placed={}, order=[])
    return {"latest_trade": ledger["latest_trade"], "generated": ledger["generated"], "positions": [at_cost(h) for h in open_in(d)], "warnings": []}


def holdings_list():
    """What is held now, for the chart page and the watchlist: shares after splits, the average cost in the holding's own currency, and the
    gain on it at the latest quote (None when the quote is in another currency)."""
    d = desk_in_own_currency()
    held = open_in(d)
    with ThreadPoolExecutor(8) as pool:
        quotes = dict(zip([h.ticker for h in held], pool.map(lambda h: cached(("quote", h.ticker), 10, lambda: quote(h.ticker)), held)))
    gain = lambda h, q: q["price"] / (h.cost_own / h.shares) - 1 if q and q["price"] is not None and q["currency"] == h.currency and h.cost_own > 0 else None
    return {"latest_trade": d.sheet["latest_trade"], "generated": d.sheet["read_on"],
            "positions": [{**at_cost(h), "gain": gain(h, quotes[h.ticker])} for h in held],
            "warnings": [line for item in health.answer(d, [], _desk["error"])["items"] if item["level"] == "problem" for line in item["lines"]]}


def trades_of_today():
    """Every row of the ledger in the shares and prices of today, so after each later split."""
    d = desk_in_own_currency()
    return engine.restated(d.trades, d.hist)


def symbol_trades(symbol):
    """Your buys and sells of one symbol, restated for every later split so they line up with the chart. This takes the ledger and the
    splits of that symbol alone, so it does not wait for the rest of the portfolio."""
    if not TRADES.exists():
        raise NoTrades
    trades = json.loads(TRADES.read_text(encoding="utf-8"))["trades"]
    own, hist = [t for t in trades if t["ticker"] == symbol and t["action"] in ("BUY", "SELL")], {}
    if own and not symbol.endswith(FUND):           # a fund has no splits
        hist[symbol] = history_of(symbol, first_day(trades))
        if not hist[symbol]:
            raise NoSplits(symbol)
    return [{"date": t["date"], "action": t["action"], "qty": t["qty"], "price": t["price"], "currency": t["currency"]} for t in engine.restated(own, hist)]


def price_bars(symbol, interval):
    """Price bars for the level and zone maths, kept for 15 minutes."""
    return cached(("bars", symbol, interval), 900, lambda: chart(symbol, interval)["bars"])


def entry_levels(symbol):
    """Up to three planned entry prices for a symbol, on that symbol's own price scale (see levels.py for the rule).

    A Thai DR is worked out on the US share behind it, where the price history and the valuation model live,
    then scaled by today's DR price over today's share price.
    """
    if symbol.endswith(FUND) or "=" in symbol or "^" in symbol:
        return {"symbol": symbol, "levels": []}
    code = engine.underlying(symbol)
    daily_bars, weekly_bars = price_bars(code, "1d"), price_bars(code, "1w")
    if not daily_bars:
        return {"symbol": symbol, "levels": []}
    price, model_levels, future = daily_bars[-1]["c"], [], None
    try:
        models = load_models(outside.file("assumptions.json"))
        model = models["stocks"].get(code)
    except Exception:
        model = None
    if model:
        v = model_value({**model, "price": price}, models["horizon"], models["hurdle"])
        model_levels.append((v["fair"], "model fair value"))
        if v["hurdle_price"]:
            future = v["hurdle_price"] * (1 + models["hurdle"]) ** models["horizon"]      # the weighted value in five years
            model_levels += [(future / 1.12 ** models["horizon"], "model price for 12% a year"),
                             (v["hurdle_price"], f"model price for {models['hurdle']:.0%} a year")]
    scale = 1.0
    if code != symbol:
        own = cached(("quote", symbol), 10, lambda: quote(symbol))
        if not own or not own.get("price"):
            return {"symbol": symbol, "levels": []}
        scale = own["price"] / price
    picks = level_maths.pick(price, level_maths.candidates(price, daily_bars, weekly_bars, model_levels))
    return {"symbol": symbol, "underlying": code, "levels": [
        {"price": p["price"] * scale, "underlying_price": p["price"], "gap": p["price"] / price - 1, "reasons": p["reasons"],
         "model_return": (future / p["price"]) ** (1 / models["horizon"]) - 1 if future else None} for p in picks]}


def in_new_york():
    """The date there, where a day ends hours later: a report after the market closes is still to come."""
    return datetime.fromtimestamp(outside.now(), timezone(timedelta(hours=-5))).date()


def earnings_dates(symbols):
    """Next earnings date for each US-listed symbol, from Finnhub (needs FINNHUB_API_KEY in .env.local)."""
    key = env("FINNHUB_API_KEY")
    if not key or not symbols:
        return []
    now = today()
    first = in_new_york().isoformat()
    window = {"from": first, "to": date.fromordinal(now.toordinal() + 120).isoformat(), "token": key}

    def one(symbol):
        _earnings_errors.pop(symbol, None)
        url = "https://finnhub.io/api/v1/calendar/earnings?" + urllib.parse.urlencode({**window, "symbol": symbol})
        try:
            with outside.open_url(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=15) as resp:
                rows = json.load(resp).get("earningsCalendar") or []
        except Exception as e:
            _earnings_errors[symbol] = f"{type(e).__name__}: {e}"[:120]
            return None
        rows = sorted(r for r in ((r.get("date") or "", r) for r in rows) if r[0] >= first)
        if not rows:
            return None
        day, r = rows[0]
        return {"symbol": symbol, "date": day, "days": max(0, (date.fromisoformat(day) - now).days),
                "when": {"bmo": "before the market opens", "amc": "after the market closes"}.get(r.get("hour") or "", ""),
                "eps_estimate": r.get("epsEstimate"), "revenue_estimate": r.get("revenueEstimate")}

    with ThreadPoolExecutor(6) as pool:
        return sorted((r for r in pool.map(one, symbols) if r), key=lambda r: r["date"])


_earnings_errors = {}           # symbol -> why its next earnings date could not be read, shown under Data health


def earnings_of(companies):
    """earnings_dates, kept for six hours, or for a minute when one of them could not be read."""
    key = ("earnings", companies)
    for sold in _earnings_errors.keys() - set(companies):
        _earnings_errors.pop(sold, None)
    found = cached(key, 6 * 3600, lambda: earnings_dates(companies))
    if any(symbol in _earnings_errors for symbol in companies) and outside.now() - _cache[key][0] < 1:        # just failed
        _cache[key] = (outside.now() - 6 * 3600 + 60, found)
    return found


def search(text):
    data = fetch("/v1/finance/search", {"q": text, "quotesCount": 8, "newsCount": 0})
    return [{"symbol": x["symbol"], "name": x.get("shortname") or x.get("longname") or "",
             "exchange": x.get("exchDisp") or "", "type": x.get("typeDisp") or ""}
            for x in data.get("quotes", []) if x.get("symbol")]


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, body, ctype="application/json", cache="no-store"):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        q = dict(urllib.parse.parse_qsl(url.query))
        # Run locally there is no password, so only answer when the browser asked for this machine by name. That stops
        # another website from pointing its own address here to read the holdings. Vercel has its own password gate.
        if not os.environ.get("VERCEL") and re.sub(r":\d+$", "", self.headers.get("Host", "")) not in LOCAL_HOSTS:
            return self.reply(403, {"error": "Vaultchart only answers on localhost."})
        try:
            if url.path in ROOT_FILES and (DIST / url.path[1:]).is_file():     # app icon + manifest (web/public)
                return self.reply(200, (DIST / url.path[1:]).read_bytes(), ROOT_FILES[url.path], cache="max-age=86400")
            if ASSET.match(url.path) and (DIST / url.path[1:]).is_file():
                asset = DIST / url.path[1:]
                return self.reply(200, asset.read_bytes(), TYPES.get(asset.suffix, "application/octet-stream"), cache="max-age=31536000, immutable")
            if not NOT_A_PAGE.match(url.path):
                if not (DIST / "index.html").exists():
                    return self.reply(503, b"The app has not been built yet. Run: npm install && npm run build in scripts/charts/web", "text/plain")
                return self.reply(200, (DIST / "index.html").read_bytes(), "text/html; charset=utf-8")
            q["beside"] = "" if url.path in NEWEST else self.headers.get("X-Beside", "")
            beside = number(q, "beside", 0.0)
            if agrees(beside) is not None:
                pass                                                # what the figures on screen were made from will do
            elif url.path == "/api/webull" or url.path == "/api/trades" and "symbol" in q or url.path == "/api/holdings" and q.get("gain") == "0":      # these need not wait for the price of everything else
                sync_sheet()
            elif url.path in PORTFOLIO_ROUTES or url.path == "/api/holdings":
                sync_beside_prices(known=self.headers.get("X-Known", ""))
            if url.path == "/api/trades" and "symbol" in q:         # the marks on one symbol's chart
                symbol = q["symbol"].upper()
                return self.reply(200, symbol_trades(symbol) if SYMBOL.match(symbol) else [])
            if url.path in PORTFOLIO_ROUTES:
                return self.reply(200, portfolio_route(url.path, q))
            if url.path == "/api/levels":
                symbol = q.get("symbol", "").upper()
                if not SYMBOL.match(symbol):
                    return self.reply(200, {"symbol": symbol, "levels": []})
                return self.reply(200, cached(("levels", symbol), 300, lambda: entry_levels(symbol)))
            if url.path == "/api/chart":
                symbol, interval = q.get("symbol", "").upper(), q.get("interval", "1d")
                if not SYMBOL.match(symbol) or interval not in INTERVALS:
                    return self.reply(400, {"error": "Unknown symbol or interval"})
                recent, ext = q.get("recent") == "1", q.get("ext") == "1"
                return self.reply(200, cached(("chart", symbol, interval, recent, ext), 4 if recent else 15,
                                              lambda: chart(symbol, interval, recent, ext)))
            if url.path in ("/api/ext", "/api/watch"):
                symbols = [s for s in q.get("symbols", "").upper().split(",") if SYMBOL.match(s)][:60]
                one = ((lambda s: ext_now(s, fetch_now)) if url.path == "/api/ext"
                       else (lambda s: watched(cached(("watch", s), 15, lambda: watch_row(s)))))
                with ThreadPoolExecutor(12 if url.path == "/api/watch" and len(symbols) <= 12 else 8) as pool:       # 12: FIRST in web/src/pages/markets/quotes.ts
                    return self.reply(200, dict(zip(symbols, pool.map(one, symbols))))
            if url.path == "/api/details":
                symbol = q.get("symbol", "").upper()
                if not SYMBOL.match(symbol) or symbol.endswith(FUND):
                    return self.reply(200, {"symbol": symbol, "valuation": [], "news": []})
                code = engine.underlying(symbol)                # a Thai DR shows the company behind it
                info = cached(("details", code), 1800, lambda: company.details(code))
                if info.get("partial") or info.get("unread"):
                    _cache.pop(("details", code), None)         # do not keep a failed read for half an hour
                return self.reply(200, info)
            if url.path == "/api/logo":
                symbol = q.get("symbol", "").upper()
                image = cached(("logo", symbol), 86400, lambda: logo(symbol)) if SYMBOL.match(symbol) else None
                if not image:
                    return self.reply(404, {"error": "No logo"}, cache="max-age=3600")
                return self.reply(200, image, "image/png", cache="max-age=86400")
            if url.path == "/api/sync":
                return self.reply(200, sync_beside_prices(force=True))       # Refresh: the page asks for its figures next
            if url.path == "/api/webull":              # short wait: the first approval is done from the command line
                return self.reply(200, cached(("webull",), 60, lambda: webull_check.check(env("WEBULL_APP_KEY"), env("WEBULL_APP_SECRET"), trades_of_today, wait=5)))
            if url.path == "/api/holdings" and q.get("gain") == "0":
                return self.reply(200, holdings_at_cost())
            if url.path == "/api/holdings":
                return self.reply(200, holdings_list() if TRADES.exists() else {"positions": [], "warnings": []})
            if url.path == "/api/quotes":
                symbols = [s for s in q.get("symbols", "").upper().split(",") if SYMBOL.match(s)][:60]
                with ThreadPoolExecutor(8) as pool:
                    quotes = pool.map(lambda s: cached(("quote", s), 10, lambda: quote(s)), symbols)
                return self.reply(200, dict(zip(symbols, quotes)))
            if url.path == "/api/search":
                text = q.get("q", "").strip()[:40]
                return self.reply(200, cached(("search", text.lower()), 300, lambda: search(text)) if text else [])
            if url.path == "/api/fixture" and outside.fixture:      # tests read the fixture's clock here, and check nothing tried to go online
                return self.reply(200, {"now": outside.now(), "today": outside.fixture.today, "refused": outside.REFUSED})
            return self.reply(404, {"error": "Not found"})
        except (KeyError, IndexError) as e:             # these are LookupErrors too, but they mean a bug, not "nothing found"
            traceback.print_exc()
            self.reply(500, {"error": f"Vaultchart hit a bug ({type(e).__name__}: {e}). The details are in the server's terminal."})
        except (NoRate, NoTrades, NoSplits, turns.Refused) as e:        # it is there, and may be read a moment later
            self.reply(503, {"error": str(e)})
        except LookupError as e:
            self.reply(404, {"error": str(e)})
        except OSError as e:                             # network trouble: timeouts, refused connections, bad HTTP answers
            self.reply(502, {"error": f"Could not reach Yahoo Finance ({e})"})
        except Exception as e:
            traceback.print_exc()
            self.reply(500, {"error": f"Vaultchart hit a bug ({type(e).__name__}: {e}). The details are in the server's terminal."})


class Server(ThreadingHTTPServer):
    # On Windows SO_REUSEADDR lets a second server bind a port already in use, and requests then go to either one.
    # Without it a second Vaultchart fails to start, which is what we want.
    allow_reuse_address = sys.platform != "win32"
    request_queue_size = 128        # Python's 5 overflows when several pages load at once, and Windows then refuses connections


def warm():
    """The first read of the Sheet and the prices, begun before anyone asks and without delaying startup."""
    sync_beside_prices()
    try:
        desk()
    except Exception as e:                          # a page that opens will say it properly
        print(f"The first read did not finish: {e}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    server = Server(("127.0.0.1", args.port), Handler)
    threading.Thread(target=warm, daemon=True).start()
    print(f"Vaultchart running at http://127.0.0.1:{args.port}  (Ctrl+C to stop)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
