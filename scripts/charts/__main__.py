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
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from . import answers, contract, decisions, health, holding, journal, lists, look, measures, memos, plan, portfolios, reviews, year
from . import details as company
from . import holdings as ledger_reader
from . import levels as level_maths
from . import outside
from . import portfolio as engine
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
_desk = {"at": 0.0, "desk": None, "indexes": tuple(answers.INDEXES), "error": ""}       # error: why the last reading failed
_desk_lock = threading.RLock()
MOST_INDEXES = 6                 # benchmarks kept loaded; asking for more drops the oldest that the request does not name


def sync_sheet(force=False):
    """Re-read the trades Sheet and rebuild the local copy. Keeps the last good copy if the Sheet can't be read."""
    with _sync_lock:
        if not force and outside.now() - _sync["at"] < SYNC_EVERY:
            return dict(_sync)
        pool = ThreadPoolExecutor(1)
        tab = pool.submit(sync_portfolios)          # the two tabs are read at the same time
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
                _sync["changed_at"] = outside.now()
            _sync.update(at=outside.now(), read=outside.now(), ok=True, error="", trades=len(ledger))
        except Exception as e:
            _sync.update(at=outside.now(), ok=False, error=str(e))
        tab.result()
        _desk["at"] = 0.0                           # the next answer is made from what was just read
        return dict(_sync)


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
        if len(_cache) > 600:                       # nothing is kept longer than a day, so older entries are dead weight
            for old in [k for k, (at, _) in list(_cache.items()) if outside.now() - at > 86400]:
                _cache.pop(old, None)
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
    if not value and outside.now() - _cache[key][0] < 1:         # just failed: let it expire in a minute
        _cache[key] = (outside.now() - ttl + 60, value)
    return value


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
        raise LookupError(msg) from None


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
        return []
    _nav_errors.pop(ticker, None) if navs else _nav_errors.update({ticker: "the fund is not listed"})
    return sorted((n["date"][:10], n["value"]) for n in navs if n.get("value"))


_nav_errors = {}                # fund ticker -> why its last price lookup failed, shown on the page


def navs_of(ticker):
    """fund_navs, kept for half an hour."""
    return cached_or_soon_again(("navs", ticker), 1800, lambda: fund_navs(ticker))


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


def ext_quote(symbol):
    """The latest pre-market or after-hours price, with its change from the regular-session price.

    None during the regular session, and for anything with no extended trading (funds, most non-US listings).
    """
    if symbol.endswith(FUND):
        return None
    try:
        res = fetch(chart_path(symbol), {"interval": "1m", "range": "1d", "includePrePost": "true"})["chart"]["result"][0]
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


def ext_now(symbol):
    """ext_quote(), shared by every caller for as long as ext_keeps() says."""
    hit = _cache.get(("ext", symbol))
    return cached(("ext", symbol), ext_keeps(_periods.get(symbol), *hit) if hit else 0, lambda: ext_quote(symbol))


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
        ahead = pool.submit(ext_now, symbol)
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
    return cached(("5d", symbol), 0, lambda: fetch(chart_path(symbol), {"range": "5d", "interval": "1d"})["chart"]["result"][0])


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
        res = fetch(chart_path(symbol), {"interval": "1d", "events": "div,splits", **params})["chart"]["result"][0]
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


def desk(indexes=()):
    """The data behind every portfolio answer. It is read again after 20 seconds; while none of it has changed the same Desk
    comes back, with every answer already worked out for it. When a reading fails the last good one stays, and Data health says so."""
    with _desk_lock:
        new, wanted = [t for t in indexes if t not in _desk["indexes"]], _desk["indexes"]
        if new:
            usual = tuple(answers.INDEXES)
            others = [t for t in wanted if t not in usual and t not in indexes]
            wanted = usual + tuple([*others, *(t for t in indexes if t not in usual)][-(MOST_INDEXES - len(usual)):])
        if new or _desk["desk"] is None or outside.now() - _desk["at"] >= DESK_EVERY:
            _desk["at"] = outside.now()             # set before reading: a Sheet read meanwhile puts it back to 0, and that must stand
            kept = _desk["desk"]
            try:
                fresh = load_desk(wanted)
            except Exception as e:
                if kept is None:
                    _desk["at"] = 0.0               # so the next request tries again
                    raise
                _desk["error"] = str(e)
                return kept
            _desk.update(indexes=wanted, error="")
            if kept is not None and fresh == kept:
                kept.sheet, kept.health = fresh.sheet, fresh.health
            else:
                _desk["desk"] = fresh
        return _desk["desk"]


class NoRate(LookupError):
    """There is no exchange rate. `desk` has everything else, with a dollar at one baht: only good for what is not converted."""

    def __init__(self, desk):
        super().__init__("Could not load the USD/THB exchange rate from Yahoo Finance.")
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


def load_desk(indexes):
    """One reading of everything the portfolio figures are made from: the ledger, prices, portfolio names and valuation models."""
    if not TRADES.exists():
        raise NoTrades
    ledger = json.loads(TRADES.read_text(encoding="utf-8"))
    # Webull's real cash, read from its API, joins the ledger as Balance rows: today's and every day logged before.
    webull_rows, webull_live = cached(("webull_cash",), 300, lambda: webull_check.cash_rows(env("WEBULL_APP_KEY"), env("WEBULL_APP_SECRET"), today().isoformat()))
    trades = ledger["trades"] + webull_rows
    # Of at least a year, however young the ledger is: the low and the high of a holding, and the income it is expected to bring, are of the last year.
    start = min(int(time.mktime(time.strptime(min(t["date"] for t in trades), "%Y-%m-%d"))) - 10 * 86400, int(time.mktime(today().timetuple())) - 375 * 86400)
    traded = sorted({t["ticker"] for t in trades if t["action"] in ("BUY", "SELL")})

    late = set()                                              # whose history could not be read this time

    def history(symbol):
        """Its prices, splits and dividends, or those read before when they cannot be read now: without its splits a holding has the wrong shares.
        A failed rate is not replaced here: desk() then keeps the whole last reading, and says so."""
        found = read_history(symbol)
        if found:
            _histories[symbol] = found
        elif symbol in _histories and symbol != "THB=X":
            late.add(symbol)
            return _histories[symbol]
        return found

    def read_history(symbol):
        if symbol.endswith(FUND):
            navs = navs_of(symbol)
            return {"currency": "THB", "closes": dict(navs), "splits": [], "divs": []} if navs else None
        key, ttl = ("hist", symbol, start), 900
        hit = _cache.get(key)
        # A ticker sold out keeps its history for an hour. Past the hour ttl stays 900: a failed reading is back-dated by it.
        if hit and hit[1] and outside.now() - hit[0] < 3600 and symbol not in (*indexes, "THB=X"):
            own = [t for t in trades if t["ticker"] == symbol]
            if engine.open_shares(own, {symbol: hit[1]}).get(symbol, 1) <= 1e-6:
                ttl = 3600
        return cached_or_soon_again(key, ttl, lambda: daily(symbol, {"period1": start, "period2": int(outside.now()) + 86400}))

    def newest(symbol, hist):
        """The same history with today's price in it, for what is held now, without reading all of it again."""
        if not hist or symbol.endswith(FUND):
            return hist
        read_at = _cache.get(("hist", symbol, start), (0,))[0]     # a whole history just read has these days already
        fresh = cached(("hist5", symbol), 20, lambda: daily(symbol, {"range": "5d"})) if symbol == "THB=X" or outside.now() - read_at >= DESK_EVERY else None
        if fresh:
            hist = {**hist, "closes": {**hist["closes"], **fresh["closes"]}}
        # A US share's day starts with pre-market: that price opens the new day, and after-hours carries the day just closed.
        if hist["currency"] == "USD" and hist["closes"]:
            ext = spy.result() if symbol == "SPY" else ext_now(symbol)
            last, us_day = max(hist["closes"]), (spy.result() or {}).get("day", "")       # the US day now open outside regular hours, if any
            day = max(ext["day"] if ext else "", us_day)      # nothing traded in it yet: the day is open all the same, flat so far
            if day >= last:
                hist = {**hist, "closes": {**hist["closes"], day: ext["price"] if ext else hist["closes"][last]}, "session": ext["session"] if ext else None}
        return hist

    with ThreadPoolExecutor(8) as pool:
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
    no_rate = not hist.get("THB=X")
    if no_rate:
        hist["THB=X"] = {"currency": "THB", "closes": {min(t["date"] for t in trades): 1.0}, "splits": [], "divs": []}
    owned = sorted({t["ticker"] for t in trades if t["action"] == "BUY"})        # a sale of something never bought is no holding, so it makes no portfolio
    placed, order, not_assigned = portfolios.place(owned, hist, _tab["listed"])
    fair, models = valued.result()
    names = {t: "Mutual fund" if t.endswith(FUND) else (models["stocks"].get(engine.underlying(t)) or {}).get("name")
             or (hist.get(engine.underlying(t)) or hist.get(t) or {}).get("name", "") for t in (*traded, *indexes)}
    names |= {engine.underlying(t): names[t] for t in traded if engine.underlying(t) not in names}
    made = answers.Desk(
        trades=trades, hist=hist, today=today().isoformat(), placed=placed, order=order, names=names, fair=fair, fair_as_of=models.get("as_of"),
        earnings=[{**e, "name": names.get(e["symbol"], "")} for e in due.result() if e["date"] >= in_new_york().isoformat()],      # the list may be hours old
        unpriced={t: f"Finnomena did not return its price ({_nav_errors.get(t, 'no data')})." if t.endswith(FUND) else "No price history was found." for t in held if not hist.get(t)},
        unused=ledger.get("unused", []),
        sheet={"ok": _sync["ok"], "at": _sync["read"], "error": _sync["error"], "latest_trade": ledger["latest_trade"], "read_on": ledger["generated"]},
        health={"skipped": ledger.get("skipped", []), "tab": dict(_tab), "not_assigned": [t for t in not_assigned if t in held], "late": sorted(late & set(held)), "webull": {"live": webull_live, "days": len({t["date"] for t in webull_rows})}, "memos": written.result()})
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
    d, name = desk(indexes), q.get("p") or portfolios.TOTAL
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
        return memos.answer(path, desk(), _desk["error"])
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
        return journal.answer(memos.found(desk()).source.journal)
    if path == "/api/health":
        return health.answer(desk(), sources(), _desk["error"])
    return None


SERIES_KINDS = contract.SERIES_KINDS


def sources():
    """When each outside source was last read."""
    at = lambda *kinds: max((when for key, (when, value) in list(_cache.items()) if isinstance(key, tuple) and key[0] in kinds and value), default=None)
    webull, memo = desk().health["webull"], memos.found(desk()).source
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
        {"id": "memos", "name": "Memo file", "ok": memo.file is not None, "at": _desk["at"] or None if memo.file is not None else None, "detail": "" if memo.file is not None else f"{memo.reason[0].upper()}{memo.reason[1:]}."},
        {"id": "models", "name": "Valuation models", "ok": bool(desk().fair_as_of), "at": None, "detail": f"as of {desk().fair_as_of}" if desk().fair_as_of else "They could not be read."}]


def holdings_list():
    """What is held now, for the chart page and the watchlist: shares after splits, the average cost in the holding's own currency, and the
    gain on it at the latest quote (None when the quote is in another currency)."""
    d = desk_in_own_currency()
    v = d.view("THB", "average")
    held = sorted(v.open, key=lambda h: h.ticker)
    with ThreadPoolExecutor(8) as pool:
        quotes = dict(zip([h.ticker for h in held], pool.map(lambda h: cached(("quote", h.ticker), 10, lambda: quote(h.ticker)), held)))
    gain = lambda h, q: q["price"] / (h.cost_own / h.shares) - 1 if q and q["price"] is not None and q["currency"] == h.currency and h.cost_own > 0 else None
    return {"latest_trade": d.sheet["latest_trade"], "generated": d.sheet["read_on"],
            "positions": [{"ticker": h.ticker, "symbol": h.ticker, "qty": h.shares, "avg_cost": h.cost_own / h.shares, "currency": h.currency,
                           "gain": gain(h, quotes[h.ticker]), "brokers": sorted(b for b in h.kept_at if b != "Not recorded")} for h in held],
            "warnings": [line for item in health.answer(d, [], _desk["error"])["items"] if item["level"] == "problem" for line in item["lines"]]}


def trades_of_today():
    """Every row of the ledger in the shares and prices of today, so after each later split."""
    d = desk_in_own_currency()
    return engine.restated(d.trades, d.hist)


def symbol_trades(symbol):
    """Your buys and sells of one symbol, restated for every later split so they line up with the chart."""
    return [{"date": t["date"], "action": t["action"], "qty": t["qty"], "price": t["price"], "currency": t["currency"]}
            for t in trades_of_today() if t["ticker"] == symbol and t["action"] in ("BUY", "SELL")]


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
            if url.path in PORTFOLIO_ROUTES or url.path in ("/api/holdings", "/api/webull"):
                sync_sheet()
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
                one = (ext_now if url.path == "/api/ext"
                       else (lambda s: watched(cached(("watch", s), 15, lambda: watch_row(s)))))
                with ThreadPoolExecutor(8) as pool:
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
                return self.reply(200, sync_sheet(force=True))
            if url.path == "/api/webull":              # short wait: the first approval is done from the command line
                return self.reply(200, cached(("webull",), 60, lambda: webull_check.check(env("WEBULL_APP_KEY"), env("WEBULL_APP_SECRET"), trades_of_today, wait=5)))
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
        except (NoRate, NoTrades) as e:                  # it is there, and may be read a moment later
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
    sync_sheet()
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
