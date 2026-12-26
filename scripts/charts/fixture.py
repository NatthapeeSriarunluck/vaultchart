"""The saved answers behind fixture mode (see outside.py). Each one has the shape its real source sends, so the
server's own reading code runs unchanged. The folder's files are described in tests/charts/fixtures/README.md.
"""
import csv
import io
import json
import re
import urllib.error
import urllib.parse
from datetime import date, datetime, timedelta, timezone

DAY = 86400
# trading hours in seconds after midnight UTC: (before-hours start, open, close, after-hours end). Equal pairs mean no such session.
HOURS = {"us": (8 * 3600, 48600, 72000, DAY), "weekday": (10800, 10800, 34200, 34200), "daily": (0, 0, DAY - 60, DAY - 60), "fx": (0, 0, DAY - 60, DAY - 60)}
MINUTES = {"1m": 1, "5m": 5, "15m": 15, "30m": 30, "60m": 60}


def stamp(day):
    return int(datetime.fromisoformat(day).replace(tzinfo=timezone.utc).timestamp())


class Saved(io.BytesIO):
    """A saved answer. `headers`: those that the app reads."""
    headers = {}


class Fixture:
    def __init__(self, folder):
        self.folders = [folder.resolve()]
        self.about = json.loads((folder / "fixture.json").read_text(encoding="utf-8"))
        if self.about.get("base"):                  # a small fixture borrows whatever it does not have from a bigger one
            self.folders.append((folder / self.about["base"]).resolve())
        self.now = int(datetime.fromisoformat(self.about["now"]).timestamp())
        self.today = datetime.fromtimestamp(self.now, timezone.utc).date().isoformat()
        self.symbols, self.companies = self.read("symbols.json"), self.read("companies.json")
        self.prices = {}

    # ---------- files ----------
    def path(self, name):
        return next((f / name for f in self.folders if (f / name).is_file()), None)

    def read(self, name):
        path = self.path(name)
        return json.loads(path.read_text(encoding="utf-8")) if path else {}

    def key(self, name):
        """Stand-ins for the secrets in .env.local, so the code behind each key still runs."""
        return self.about.get("keys", {}).get(name, "")

    def seed(self, folder):
        """Put the days of Webull cash already on record where the server looks for them."""
        log = self.path("webull_cash.json")
        if log:
            (folder / log.name).write_text(log.read_text(encoding="utf-8"), encoding="utf-8", newline="\n")

    def webull(self):
        account = self.read("webull.json")
        if not account:
            raise LookupError("Webull is not set up.")
        return account

    # ---------- web addresses ----------
    def open(self, request):
        url = request if isinstance(request, str) else request.full_url
        parts = urllib.parse.urlsplit(url)
        q, path = dict(urllib.parse.parse_qsl(parts.query)), urllib.parse.unquote(parts.path)
        body = self.answer(parts.hostname, path, q)
        if isinstance(body, tuple):                 # (status, body) for an answer that is an error
            raise urllib.error.HTTPError(url, body[0], "saved error", None, io.BytesIO(body[1].encode()))
        saved = Saved(body if isinstance(body, bytes) else (body if isinstance(body, str) else json.dumps(body)).encode())
        saved.headers = {"Last-Modified": self.about["published"][name]} if (name := path.rsplit("/", 1)[-1]) in self.about.get("published", {}) else {}
        return saved

    def answer(self, host, path, q):
        last = path.rsplit("/", 1)[-1]
        if host == "sheet.fixture":
            return self.path(last).read_bytes()
        if host.endswith("finance.yahoo.com"):
            if path.startswith("/v8/finance/chart/"):
                return self.chart(last, q)
            if path.startswith("/v10/finance/quoteSummary/"):
                return self.summary(last)
            if path == "/v1/finance/search":
                return self.search(q)
            if path.endswith("getcrumb"):
                return "fixture"
        if host == "fc.yahoo.com":
            return 404, ""
        if host == "www.finnomena.com":
            rows = self.rows(path.split("/")[-3] + ".BKFUND")
            return {"data": {"navs": [{"date": r[0] + "T00:00:00", "value": r[4]} for r in rows]}}
        if host == "lists.fixture":
            return self.path(f"lists/{last}").read_bytes()
        if host == "stockanalysis.com":
            return self.ratios(path.split("/")[2].upper())
        if host == "finnhub.io":
            return self.earnings(q)
        if host == "img.logo.dev":
            return self.path("logo.png").read_bytes() if last in self.about.get("logos", []) else (404, "")
        raise OSError(f"the fixture has no answer for {host}{path}")

    # ---------- prices ----------
    def rows(self, symbol):
        """[(date, open, high, low, close, volume)] oldest first, up to the fixture's own today; [] for an unknown symbol."""
        if symbol not in self.prices:
            path = self.path(f"prices/{symbol}.csv")
            text = path.read_text(encoding="utf-8") if path else ""
            self.prices[symbol] = [(r[0], *map(float, r[1:5]), int(r[5])) for r in list(csv.reader(io.StringIO(text)))[1:] if r[0] <= self.today]
        return self.prices[symbol]

    def chart(self, symbol, q):
        rows, about = self.rows(symbol), self.symbols.get(symbol)
        if not rows or not about:
            return 404, json.dumps({"chart": {"result": None, "error": {"code": "Not Found", "description": "No data found, symbol may be delisted"}}})
        market, interval = about["market"], q.get("interval", "1d")
        pre, opens, closes, post = HOURS[market]
        today, extended = stamp(self.today), q.get("includePrePost") == "true"
        end = int(q.get("period2", self.now))
        start = int(q["period1"]) if "period1" in q else {"1d": stamp(rows[-1][0]), "5d": stamp(rows[-5:][0][0])}.get(q["range"], self.now - 730 * DAY)
        inside = [r for r in rows if start <= stamp(r[0]) + opens <= end]
        early = about.get("pre") if extended and self.now < today + opens else None       # today's trades before the market opens
        if interval in MINUTES:
            bars = [b for r in inside for b in self.minutes(r, MINUTES[interval] * 60, opens, closes)]
            if early:
                if q.get("range") == "1d":          # the day that has begun is the one asked for, and only its early trades exist
                    bars = []
                bars += self.early(rows[-1][4], early, today + pre, MINUTES[interval] * 60)
        elif interval == "1d":
            bars = [(stamp(r[0]) + opens, *r[1:]) for r in inside]
        else:
            bars = self.grouped(inside, interval, opens)
        last = rows[-1]
        traded = min(self.now, stamp(last[0]) + closes)
        session = lambda a, b: {"timezone": about["timezone"], "start": today + a, "end": today + b, "gmtoffset": about["offset"]}
        meta = {"symbol": symbol, "longName": about["name"], "shortName": about["name"], "currency": about["currency"], "exchangeName": about["exchange"],
                "fullExchangeName": about["exchange"], "instrumentType": about["kind"], "exchangeTimezoneName": about["timezone"], "gmtoffset": about["offset"],
                "priceHint": about["decimals"], "regularMarketPrice": last[4], "regularMarketTime": traded,
                "currentTradingPeriod": {"pre": session(pre, opens), "regular": session(opens, closes), "post": session(closes, post)}}
        if extended and interval in MINUTES:
            meta["tradingPeriods"] = {"regular": [[{"start": stamp(r[0]) + opens, "end": stamp(r[0]) + closes}] for r in inside]}
        columns = list(zip(*bars)) or [()] * 6
        result = {"meta": meta, "timestamp": list(columns[0]),
                  "indicators": {"quote": [dict(zip(("open", "high", "low", "close", "volume"), map(list, columns[1:])))]}}
        if "events" in q:
            at = lambda d: stamp(d) + opens
            result["events"] = {
                "splits": {str(at(d)): {"date": at(d), "numerator": n, "denominator": m} for d, n, m in about.get("splits", []) if start <= at(d) <= end},
                "dividends": {str(at(d)): {"date": at(d), "amount": a} for d, a in about.get("dividends", []) if start <= at(d) <= min(end, self.now)}}
        return {"chart": {"result": [result], "error": None}}

    def minutes(self, row, step, opens, closes):
        """A day's bar drawn as shorter bars: a straight line from its open to its high, its low and its close."""
        day, o, h, l, c, volume = row
        n = max(1, (closes - opens) // step)
        corners = [o, h, l, c] if c < o else [o, l, h, c]

        def at(x):
            k = min(2, int(x * 3))
            return corners[k] + (corners[k + 1] - corners[k]) * (x * 3 - k)

        out = []
        for i in range(n):
            t = stamp(day) + opens + i * step
            if t > self.now:
                break
            a, b = at(i / n), at((i + 1) / n)
            turns = [corners[k] for k in (1, 2) if i / n < k / 3 < (i + 1) / n]
            out.append((t, a, max(a, b, *turns), min(a, b, *turns), b, volume // n))
        return out

    def early(self, close, price, start, step):
        """Bars from the start of early trading until now, moving evenly from the last close to `price`."""
        n = max(1, (self.now - start) // step)
        path = [close + (price - close) * i / n for i in range(n + 1)]
        return [(start + i * step, a, max(a, b), min(a, b), b, 1000) for i, (a, b) in enumerate(zip(path, path[1:]))]

    def grouped(self, rows, interval, opens):
        """Weekly or monthly bars, each dated by its first day, at the opening as the daily ones: midnight UTC is still the day before in New York."""
        out = {}
        for d, o, h, l, c, v in rows:
            day = date.fromisoformat(d)
            first = (day - timedelta(days=day.weekday()) if interval == "1wk" else day.replace(day=1)).isoformat()
            b = out.setdefault(first, [stamp(first) + opens, o, h, l, c, 0])
            b[2], b[3], b[4], b[5] = max(b[2], h), min(b[3], l), c, b[5] + v
        return [tuple(b) for b in out.values()]

    # ---------- companies ----------
    def summary(self, symbol):
        c = self.companies.get(symbol)
        if not c:
            return 404, json.dumps({"quoteSummary": {"result": None, "error": {"code": "Not Found"}}})
        raw = lambda key: {"raw": c[key]} if c.get(key) is not None else {}
        e = c.get("earnings")
        calendar = {"earningsDate": [{"raw": stamp(e["date"]) + 72000}], "earningsAverage": {"raw": e["eps"]}, "revenueAverage": {"raw": e["revenue"]}} if e else {}
        return {"quoteSummary": {"error": None, "result": [{
            "price": {"longName": self.symbols[symbol]["name"], "exchangeName": self.symbols[symbol]["exchange"], "marketCap": raw("market_cap"), "currency": c.get("currency", "USD")},
            "summaryDetail": {"trailingPE": raw("pe"), "forwardPE": raw("forward_pe")}, "defaultKeyStatistics": {"enterpriseToEbitda": raw("ev_ebitda")},
            "financialData": {"financialCurrency": c.get("currency", "USD"), "revenueGrowth": raw("growth"), "recommendationKey": c.get("consensus", "none")}, "calendarEvents": {"earnings": calendar}}]}}

    def ratios(self, symbol):
        c = self.companies.get(symbol, {})
        line = lambda name, cells: f"<tr><td>{name}</td>" + "".join(f"<td>{v}</td>" for v in cells) + "</tr>"
        return "<table>" + line("PE Ratio", c.get("pe_quarters", [])) + line("P/FCF Ratio", c.get("fcf_quarters", [])) + "</table>"

    def earnings(self, q):
        e = (self.companies.get(q["symbol"]) or {}).get("earnings")
        inside = e and q["from"] <= e["date"] <= q["to"]
        return {"earningsCalendar": [{"date": e["date"], "symbol": q["symbol"], "hour": e["hour"], "epsEstimate": e["eps"], "revenueEstimate": e["revenue"]}] if inside else []}

    def search(self, q):
        text = q["q"].lower()
        if int(q.get("newsCount", 0)):
            news = (self.companies.get(q["q"]) or {}).get("news", [])
            return {"quotes": [], "news": [{"title": n["title"], "publisher": n["publisher"], "link": n["link"], "relatedTickers": [q["q"]],
                                            "providerPublishTime": self.now - n["hours_ago"] * 3600} for n in news]}
        found = [(s, a) for s, a in self.symbols.items() if text in s.lower() or text in a["name"].lower()]
        return {"news": [], "quotes": [{"symbol": s, "shortname": a["name"], "exchDisp": a["exchange"], "typeDisp": a["kind"].title()} for s, a in found[:8]]}
