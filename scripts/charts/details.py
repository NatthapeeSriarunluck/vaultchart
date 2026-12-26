"""Company details for the watchlist's side panel: key figures, five-year multiples, next earnings and headlines.

Only the ticker symbol is sent out. Key figures come from Yahoo's quoteSummary (unofficial: it needs a cookie
and a crumb), the five-year multiples from stockanalysis.com's quarterly ratios page, which lists US stocks only.
"""
import html
import http.cookiejar
import json
import re
import threading
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from . import outside

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36"}
_lock, _session = threading.Lock(), {}


def _get(opener, url):
    with outside.open_url(urllib.request.Request(url, headers=UA), timeout=20, opener=opener) as resp:
        return resp.read().decode("utf-8", "replace")


def _open_session():
    with _lock:
        if outside.now() - _session.get("at", 0) > 3600:
            opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
            try:
                _get(opener, "https://fc.yahoo.com")            # answers 404, but sets the cookie
            except Exception:
                pass
            _session.update(opener=opener, crumb=_get(opener, "https://query1.finance.yahoo.com/v1/test/getcrumb"), at=outside.now())
        return _session["opener"], _session["crumb"]


def number(text):
    """A multiple from the ratios page. None for blanks and for negative figures, which are not meaningful."""
    try:
        v = float(text.replace(",", ""))
    except ValueError:
        return None
    return v if v > 0 else None


def standing(cells):
    """cells: the current multiple, then up to 20 quarter ends. Where today sits among those quarters, or None."""
    now, past = number(cells[0]) if cells else None, [v for v in map(number, cells[1:21]) if v]
    if now is None or len(past) < 8:
        return None
    share = sum(v < now for v in past) / len(past)
    return {"now": now, "low": min(past), "high": max(past), "quarters": len(past),
            "label": "Low" if share <= 0.25 else "High" if share >= 0.75 else "Typical"}


def ratio_rows(page):
    rows = {}
    for tr in re.findall(r"<tr.*?</tr>", " ".join(re.findall(r"<table.*?</table>", page, re.S)), re.S):
        cells = [re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", c))).strip() for c in re.findall(r"<t[hd].*?</t[hd]>", tr, re.S)]
        if cells:
            rows.setdefault(cells[0], cells[1:])
    return rows


def valuation(symbol):
    """Where its multiples stand among those of five years. None: they could not be read."""
    if not re.fullmatch(r"[A-Z]{1,5}", symbol):
        return []
    try:
        rows = ratio_rows(_get(urllib.request.build_opener(), f"https://stockanalysis.com/stocks/{symbol.lower()}/financials/ratios/?p=quarterly"))
    except Exception as e:
        return [] if getattr(e, "code", None) == 404 else None       # no such page: it is no US stock
    named = [("Price to earnings", "PE Ratio"), ("Price to free cash flow", "P/FCF Ratio")]
    return [{"name": name, **s} for name, row in named if (s := standing(rows.get(row) or []))]


def headlines(symbol):
    """Its newest headlines. None: they could not be read."""
    try:
        q = urllib.parse.urlencode({"q": symbol, "quotesCount": 0, "newsCount": 8})
        news = json.loads(_get(urllib.request.build_opener(), f"https://query2.finance.yahoo.com/v1/finance/search?{q}")).get("news") or []
    except Exception:
        return None
    ours = [n for n in news if symbol in (n.get("relatedTickers") or []) and str(n.get("link", "")).startswith("https://")]
    return [{"title": n.get("title", ""), "publisher": n.get("publisher", ""), "link": n["link"], "t": n.get("providerPublishTime")} for n in ours[:4]]


def summary(result):
    """The fields the panel shows, from one quoteSummary result. Anything Yahoo leaves out is None."""
    part = lambda name: result.get(name) or {}
    raw = lambda block, key: (block.get(key) or {}).get("raw") if isinstance(block.get(key), dict) else None
    price, detail, stats, fin = part("price"), part("summaryDetail"), part("defaultKeyStatistics"), part("financialData")
    cal = part("calendarEvents").get("earnings") or {}
    days = [d["raw"] for d in cal.get("earningsDate") or [] if isinstance(d, dict) and d.get("raw")]
    return {"name": price.get("longName") or price.get("shortName") or "", "exchange": price.get("exchangeName") or "",
            "market_cap": raw(price, "marketCap"), "currency": price.get("currency") or "", "reports_in": fin.get("financialCurrency") or "", "pe": raw(detail, "trailingPE"), "forward_pe": raw(detail, "forwardPE"),
            "ev_ebitda": raw(stats, "enterpriseToEbitda"), "growth": raw(fin, "revenueGrowth"),
            "consensus": (fin.get("recommendationKey") or "").replace("_", " ").replace("none", ""),
            "earnings": {"t": min(days), "eps": raw(cal, "earningsAverage"), "revenue": raw(cal, "revenueAverage")}
            if days and max(days) > outside.now() - 86400 else None}


def figures(symbol):
    """Yahoo's key figures: {} when it knows no such symbol, {"partial": True} when it could not be read."""
    try:
        opener, crumb = _open_session()
        q = urllib.parse.urlencode({"modules": "price,summaryDetail,defaultKeyStatistics,financialData,calendarEvents", "crumb": crumb})
        return summary(json.loads(_get(opener, f"https://query2.finance.yahoo.com/v10/finance/quoteSummary/{urllib.parse.quote(symbol)}?{q}"))["quoteSummary"]["result"][0])
    except Exception as e:
        if getattr(e, "code", None) != 404:                          # Yahoo was read, and knows no such symbol
            with _lock:
                _session.clear()                                     # fetch a fresh crumb next time
            return {"partial": True}
        return {}


def details(symbol):
    """Everything the panel shows. `unread`: what could not be read just now, so the answer is not kept. (`partial` is about the figures alone:
    the page then keeps an earlier whole answer.)"""
    with ThreadPoolExecutor(2) as pool:                              # neither needs the crumb, so neither waits for it
        multiples, news = pool.submit(valuation, symbol), pool.submit(headlines, symbol)
        out = {"symbol": symbol, **figures(symbol)}
    also = {"valuation": multiples.result(), "news": news.result()}
    unread = [name for name, found in also.items() if found is None]
    return {**out, **{name: found or [] for name, found in also.items()}, **({"unread": unread} if unread else {})}
