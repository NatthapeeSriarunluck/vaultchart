"""The memos and "Needs attention" (docs/vaultchart/spec.md 8.2 and 9.3). Pure: no network, no files, no clock.

__main__.py reads the memo file, the valuation models and the last closes into a Source. Found joins them to what a Desk
holds, and every answer about memos is made from it, that of reviews.py too, so they cannot disagree. A verdict comes from scripts/thesis and is never changed
here. A share price can open a purchase; it never causes a sale, an exit or a review.
"""
import re
from collections import defaultdict
from copy import copy
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import NamedTuple

from . import health
from .answers import MONTHS, fair_gap, fig, long_day, missing, share
from .classify import COMPANIES
from .portfolio import underlying
from .portfolios import STOCKS, TOTAL, portfolio_by_type
from ..thesis import MEMO_DAYS, fired, prices, questions, verdict
from ..valuation import value as model_value

FAR = 0.30                      # this far above or below its fair value a holding is listed, for information (spec Q2)
OLD_FILE = 100                  # days after which the memo file is too old for an all-clear
SETTLED = 20 * 60               # seconds after a session ends before its close counts: some quotes arrive 15 minutes late
MOST_ROWS = 3
VERDICTS = {"SELL": "sell", "EXIT-BY": "exit", "REVIEW": "review", "BUY": "buy", "HOLD": "hold"}
RANK = {"sell": 1, "exit": 2, "review": 3, "buy": 4, "due": 5}
POWERS = ("Shown", "Unproven", "None", "Contradicted", "", None)
QUESTIONS = ("why", "how long", "proof", "price misses", "wrong if")
WORDS = ("no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten")
SELL, NO_MEMO, OUTSIDE = "Your rule says sell.", "No memo", "Outside your circle"
BROKEN = (KeyError, TypeError, ValueError, AttributeError)          # what a mistake in the hand-written memo file raises
# Why a verdict is not known, for a list of companies. A mistake in an entry of what is no longer held ("sold") has no words here: it hides no verdict.
DOUBTS = {"models": "the valuation models could not be read", "price": "the last close of {} could not be read",
          "entry": "the entry of {} in the memo file could not be read",
          "twice": "a ticker of {} is named by two entries of the memo file",
          "kind": "the price source of {} did not answer, so it is not known whether a memo is needed"}
# The Data health items that change a figure on Home: a price, the cash, or trades that are not in it. The other items are about
# which portfolio a holding is counted in; the Total is the same whatever they say, and each portfolio is named for what is in it.
ON_HOME = {"stale", "sheet", "no_price", "old_price", "late", "unmatched", "skipped", "currencies", "webull"}


# ---------- what the answers are made from ----------
@dataclass(frozen=True)
class Source:
    """One reading of everything besides the Desk. Two are equal when their answers would be."""
    file: dict | None = None                        # theses.json; None when it could not be read
    reason: str = "the memo file was not read"      # why not
    models: dict | None = None                      # company -> the valuation model its buy price comes from
    fair: dict | None = None                        # assumptions.json: the models behind fair values, and their date
    closes: dict = field(default_factory=dict)      # company -> (its own share in dollars, the date) at the last completed close
    journal: list | None = field(default_factory=list)      # journal.json; no entries when there is no such file yet, None when it could not be read


def completed(result, now):
    """(close, its date) of the last session that is over, from Yahoo's daily chart. None when there is none.

    Never the session that is open now, and never a price from before or after trading hours."""
    meta, quote = result["meta"], result["indicators"]["quote"][0]
    day = lambda t: datetime.fromtimestamp(t + (meta.get("gmtoffset") or 0), timezone.utc).date().isoformat()       # the exchange's own date
    end, today = ((meta.get("currentTradingPeriod") or {}).get("regular") or {}).get("end"), day(now)
    over = bool(end) and day(end) == today and now >= end + SETTLED       # when Yahoo does not say when today ends, today is not over
    closes = {day(t): c for t, c in zip(result.get("timestamp") or [], quote.get("close") or []) if c is not None}
    last = max((d for d in closes if d < today or (over and d == today)), default=None)
    return (closes[last], last) if last else None


def to_price(source, held):
    """The companies whose last close is needed: held or in the memo file, and with a model to set it beside."""
    entries = source.file.get("stocks") if isinstance(source.file, dict) else None          # a file in another form is dealt with later
    modelled = {*(source.models or {}), *((source.fair or {}).get("stocks") or {})}
    return sorted({*(entries if isinstance(entries, dict) else {}), *map(underlying, held)} & modelled)


# ---------- words ----------
def number(n):
    return WORDS[n] if n < len(WORDS) else str(n)


def together(parts):
    return " and ".join(filter(None, (", ".join(parts[:-1]), *parts[-1:])))


def some(n, one, many):
    return f"{n} {one if n == 1 else many}"


def level(value, unit):
    """A breaker's level as it is said: "5%", "−$2B", "5 points"; and zero is zero in any unit."""
    if value == 0:
        return "zero"
    if unit[:1] == "$":
        return f"{'−' if value < 0 else ''}${abs(value):,.10g}{unit[1:]}"
    text = f"{value:,.10g}".replace("-", "−", 1) if value < 0 else f"{value:,.10g}"
    return f"{text}{unit}" if unit[:1] == "%" else f"{text} {unit}".strip()


def measured(b):
    """(name, unit) of what a breaker measures. The file writes the unit last: "Operating margin, %"."""
    name, _, unit = b["measure"].rpartition(", ")
    return (name, unit) if name and (unit[:1] in ("%", "$") or unit == "points") else (b["measure"], "")


def crossed(b):
    """When a breaker fires: "below 5% for two quarters"."""
    last = b["readings"][-b["periods"]:]
    quarters = bool(last) and all(re.search(r"\bQ[1-4]\b", str(r.get("period"))) for r in last)
    span = "" if b["periods"] == 1 else f" for {number(b['periods'])} {'quarters' if quarters else 'readings in a row'}"
    return f"{'below' if b['op'] == '<' else 'above'} {level(b['value'], measured(b)[1])}{span}"


def said(b):
    """What a fired breaker saw: "Operating margin below 5% for two quarters"."""
    return f"{b['measure']}: this has happened" if b["op"] == "event" else f"{measured(b)[0]} {crossed(b)}"


def past_deadline(what, day):
    return f"{what}, and the deadline of {long_day(day)} has passed. {SELL}"


def before_deadline(what, day):
    return f"{what}. {'Write one or exit' if what == NO_MEMO else 'Exit'} by {long_day(day)}."


def reason(act, why, s, exit_by, legacy):
    """The verdict's reason as a sentence. `why` is the one scripts/thesis gives: its own words say which rule spoke."""
    seen = lambda kind: [said(b) for b in s["breakers"] if b["type"] == kind and fired(b)]
    if act == "review":
        return "A soft breaker fired. Re-read the memo."
    if act == "buy":
        return "All five questions answered and the price is at or below your buy price."
    if act == "hold":
        return f"No add: {why.partition('unanswered: ')[2].replace('price misses', 'price').replace('wrong if', '“wrong if”')} not yet answered."
    if "; deadline " in why:
        return (past_deadline if act == "sell" else before_deadline)(OUTSIDE if why.startswith("outside") else NO_MEMO, exit_by)
    if why.startswith("hard breaker"):
        return f"{'. '.join(seen('hard'))}. {SELL}"
    if why.startswith("two soft breakers"):
        return f"{number(len(seen('soft'))).capitalize()} soft breakers fired: {'; '.join(seen('soft'))}. {SELL}"
    return f"{'The evidence contradicts its Power' if why == 'Power contradicted' else f'Its Power was not shown by {long_day(legacy)}'}. {SELL}"


# ---------- one entry of the memo file ----------
def first_of_month(text):
    """The day a check falls due: "2027-02" and "2027-02-18" both mean 1 Feb 2027."""
    if not text:
        return None
    year, month = text.split("-")[:2]
    return date(int(year), int(month), 1)


def reading(r, happens):
    """One reading as the file has it. Raises for a value or a day that is none: a comparison with NaN is false, which would say that all is well."""
    kept = {"source": "", "period": "", **{k: r[k] for k in ("period", "value", "source") if k in r}}
    if not all(isinstance(kept[k], str) for k in ("period", "source")) or isinstance(r["value"], bool) != happens or not happens and not -1e300 < r["value"] < 1e300:
        raise ValueError("a reading that is none")
    return kept | ({"recorded": date.fromisoformat(r["recorded"]).isoformat()} if r.get("recorded") else {})


def state_of(b):
    """The BreakerState that the readings of a breaker give."""
    if b.get("draft"):
        return "draft"
    if not b["readings"]:
        return "no_reading"
    return "fired" if fired(b) else "watch" if fired({**b, "periods": 1}) else "ok"           # watch: the last reading breaches, whatever came before it


def answered(s, price, buy, today, priced=True):
    """The Questions of the contract. `priced`: False when the price is not known: then neither is what turns on it, unless nothing was written that it could bear out."""
    known = questions(s, price, buy, today)
    return [{"id": q, "answered": None if q == "price misses" and s["difference"] and not priced else bool(known[q])} for q in QUESTIONS]


def breaker(b, today):
    """A Breaker of the contract. The file leaves out the level and the number of readings of something that happens or does not.

    Raises ValueError for a word that the rules do not know: they would pass over it, and say that all is well."""
    happens, draft, due = b["op"] == "event", bool(b.get("draft")), first_of_month(b.get("next_check"))
    readings = [r for r in b["readings"] if r["value"] is not None] if draft else b["readings"]           # a draft may wait for its first one
    if b["type"] not in ("hard", "soft") or b["op"] not in ("<", ">", "event") or not happens and not -1e300 < b["value"] < 1e300:
        raise ValueError(f"{b['measure']}: unknown type, op or level")
    read = [reading(r, happens) for r in readings]
    (name, unit), text = (b["measure"], "") if happens else measured(b), lambda r: "" if happens else level(r["value"], unit)
    return {"kind": b["type"], "measure": b["measure"], "name": name, "rule": "Fires once it has happened" if happens else f"Fires {crossed(b)}", "limit": "" if happens else level(b["value"], unit),
            "op": b["op"], "value": True if happens else b["value"], "periods": 1 if happens else b["periods"],
            "readings": [r | {"text": text(r)} for r in read],
            "state": state_of(b), "next_check": due and due.isoformat(), "due": bool(due) and due <= today and not draft, "note": b.get("note") or ""}


def due_words(breakers, age):
    """Why a memo is due for review."""
    n = sum(b["due"] for b in breakers)
    readings = f"{number(n)} breaker{' is' if n == 1 else 's are'} due for a reading"
    if age is None or age < MEMO_DAYS:
        return f"{readings.capitalize()}."
    return f"The memo is {age} days old and " + (f"{readings}." if n else "due for review.")


class Case(NamedTuple):
    """One company: its Memo as the contract has it, and what Needs attention asks besides."""
    memo: dict
    doubt: str = ""                     # a key of DOUBTS when its verdict is not known, or a worse one may be hidden
    until: date | None = None           # the deadline behind an exit, or behind a sale once it has passed
    since: date | None = None           # since when a reading, or the memo itself, is due
    comes: date | None = None           # when the next one will be
    why_due: str = ""

    @property
    def listed(self):
        """Whether Needs attention has a row for it, or one that it shares."""
        return self.memo["verdict"] in RANK or bool(self.since and self.memo["tickers"])


# ---------- the memo file joined to what is held ----------
def tokens(entry):
    """What stands in the `held_as` of an entry of the memo file, word by word."""
    return [t for t in dict.fromkeys(re.split(r"[\s,;&+]+", str(entry.get("held_as") or ""))) if t]


def named_by(stocks):
    """{ticker: the entries of the memo file that name it in `held_as`}. There should be one."""
    out = defaultdict(list)
    for code, s in stocks.items():
        for ticker in tokens(s):
            out[ticker].append(code)
    return out


def claims(stocks, named, ticker):
    """The entries that a ticker belongs to: those that name it, and that of its company when it names nothing itself. There should be one."""
    own = next((code for code in (ticker, underlying(ticker)) if code in stocks and not stocks[code].get("held_as")), None)
    return list(dict.fromkeys(filter(None, (own, *named.get(ticker, ())))))


def companies(v, stocks):
    """{company: its tickers as held, largest first}, the largest company first.

    A ticker belongs to the entry that names it in `held_as` ("AAPL and AAPL80.BK"), else to the company behind it."""
    named = {ticker: codes[-1] for ticker, codes in named_by(stocks).items()}
    held, worth = defaultdict(list), defaultdict(float)
    for h in sorted(v.open, key=lambda h: (-h.worths[-1], h.ticker)):
        code = named.get(h.ticker) or underlying(h.ticker)
        held[code].append(h.ticker)
        worth[code] += h.worths[-1]
    return {code: held[code] for code in sorted(held, key=lambda code: -worth[code])}


def is_company(desk, ticker):
    """Whether a ticker is a single company, which needs a memo; funds, ETFs and bitcoin do not. None when its price source,
    which also says what it is, did not answer."""
    info = desk.hist.get(ticker)
    if portfolio_by_type(ticker, info) != STOCKS:
        return False
    return True if info or underlying(ticker) in COMPANIES or re.search(r"\d\.BK$", ticker) else None


class Found:
    """What the memo file says about every company held, or that it could not be read."""

    def __init__(self, desk, source):
        self.desk, self.source, self.v, self.today = desk, source, desk.view("THB", "average"), date.fromisoformat(desk.today)
        self.file, self.why_not, self.old, self.cases = source.file, source.reason, False, []
        try:
            if self.file is not None:
                self.as_of, self.exit_by, self.legacy = (date.fromisoformat(self.file[k]) for k in ("as_of", "exit_by", "legacy_deadline"))
                self.held = companies(self.v, self.file["stocks"])
        except BROKEN:
            self.file, self.why_not = None, "the memo file is not in the form it should have"
        if self.file is None:
            self.held = companies(self.v, {})
        else:
            self.old = (self.today - self.as_of).days > OLD_FILE
            self.cases = self.join()

    def join(self):
        """A Case for every company held that is in the file or needs a memo, the largest first, then for the entries no longer held."""
        stocks, out = self.file["stocks"], []
        named, twice = named_by(stocks), {}                             # ticker -> the entries that claim it, when there are several
        for t in (t for tickers in self.held.values() for t in tickers):
            if len(codes := claims(stocks, named, t)) > 1:
                twice[t] = codes
        for code, tickers in self.held.items():
            needs = [is_company(self.desk, t) for t in tickers]
            if any(t in twice for t in tickers):
                out.append(self.unknown(code, tickers, "twice"))         # which of the two rules holds is not known
            elif code in stocks:
                out.append(self.listed(code, tickers))
            elif any(needs):
                act, words = ("sell", past_deadline) if self.today > self.exit_by else ("exit", before_deadline)
                out.append(Case(self.memo(code, tickers, verdict=act, reason=words(NO_MEMO, self.exit_by)), until=self.exit_by))
            elif None in needs:
                out.append(self.unknown(code, tickers, "kind"))
        lost = {code for codes in twice.values() for code in codes}      # these are not sold: another entry has their ticker
        return out + [self.unknown(code, [], "twice", weight=missing("Another entry of the memo file names its ticker.")) if code in lost else self.listed(code, [])
                      for code in stocks if code not in self.held]

    def priced(self, code):
        """A MemoPrice. With no models to be read, it is not known that there is none for this company."""
        closes, models = self.source.closes, self.source.models
        got = prices(code, models, lambda c: closes[c][0]) if models is not None else None
        ok = got is not None and got.status == "ok"
        return {"status": got.status if got else "failed", "price": got.price if ok else None, "buy": got.buy if ok else None, "as_of": closes[code][1] if ok else None}

    def share(self, tickers):
        """What some holdings are worth over the Total."""
        return fig(share(sum(self.v.book.holdings[t].worths[-1] for t in tickers), self.v.book.value[-1]), "The Total is worth nothing.")

    def memo(self, code, tickers, **own):
        """A Memo of the contract, but for the three fields that memos() adds. The weight is the ledger's: every ticker of the company over the Total."""
        placed, names = self.desk.placed, self.desk.names
        return {"id": code, "name": names.get(code) or next((names[t] for t in tickers if names.get(t)), "") or (self.source.models or {}).get(code, {}).get("name", ""),
                "tickers": tickers, "portfolios": list(dict.fromkeys(placed[t] for t in tickers if t in placed)),
                "weight": self.share(tickers) if tickers else fig(None, "No longer held."), "fair_gap": fair_gap(self.desk.fair.get(code)),
                "written": False, "draft": False, "claim": "", "power": "", "date": None, "age": None, "questions": [{"id": q, "answered": False} for q in QUESTIONS],
                "breakers": [], "price": self.priced(code), **own}

    def unknown(self, code, tickers, doubt, **own):
        words = DOUBTS[doubt].format(code)
        return Case(self.memo(code, tickers, **{"verdict": None, "reason": f"{words[0].upper()}{words[1:]}.", **own}), doubt)

    def listed(self, code, tickers):
        """An entry of the memo file, held or not. A mistake in it costs only its own verdict, and not a row that the rest of it asks for."""
        s = self.file["stocks"][code]
        try:
            return self.judged(code, s, tickers)
        except BROKEN:
            if not tickers:
                return Case(self.memo(code, tickers, verdict=None, reason="No longer held."), "sold")
        try:
            case = self.judged(code, self.readable(s), tickers)
        except BROKEN:
            return self.unknown(code, tickers, "entry")
        # What could not be read can add a reason to sell, but never take one away. It can always be why not to hold or to buy.
        return case._replace(memo=case.memo | {"power": str(s.get("power") or "")}, doubt="entry") if case.memo["verdict"] in ("sell", "exit", "review") else self.unknown(code, tickers, "entry")

    def readable(self, s):
        """An entry without the breakers and the date that cannot be read. A Power in a word that the rules do not know is not shown."""
        def reads(read, x):
            try:
                read(x)
                return True
            except BROKEN:
                return False
        return {**s, "power": s["power"] if s.get("power") in POWERS else "Unproven", "memo_date": s.get("memo_date") if reads(date.fromisoformat, s.get("memo_date")) else None,
                "breakers": [b for b in s["breakers"] if reads(lambda b: breaker(b, self.today), b)]}

    def judged(self, code, s, tickers):
        if s["power"] not in POWERS:
            raise ValueError(f"{code}: unknown power")
        price = self.priced(code)
        act, why = verdict(s, self.file, price["price"], price["buy"], self.today)
        act, known = VERDICTS[act], price["status"] != "failed"
        written, breakers = date.fromisoformat(s["memo_date"]) if s["memo_date"] else None, [breaker(b, self.today) for b in s["breakers"]]
        age = (self.today - written).days if written else None
        own = {"written": bool(s["thesis"]), "draft": bool(s.get("draft") or self.file.get("draft")) or any(b["state"] == "draft" for b in breakers), "claim": s["thesis"] or "", "power": s["power"] or "",
               "date": written and written.isoformat(), "age": age, "questions": answered(s, price["price"], price["buy"], self.today, known), "breakers": breakers, "price": price}
        if not tickers:
            return Case(self.memo(code, tickers, **own, verdict=None, reason="No longer held."))
        checks = [date.fromisoformat(b["next_check"]) for b in breakers if b["next_check"] and b["state"] != "draft"] + ([written + timedelta(days=MEMO_DAYS)] if written and s["thesis"] else [])
        due = {"since": min((d for d in checks if d <= self.today), default=None), "comes": min((d for d in checks if d > self.today), default=None), "why_due": due_words(breakers, age)}
        if not known and act in ("buy", "hold"):         # only these two could be different with the price known
            return self.unknown(code, tickers, "models" if self.source.models is None or self.source.closes.get(code) else "price", **own)._replace(**due)
        until = self.exit_by if "; deadline " in why else self.legacy if why.startswith("Power not shown") else None
        return Case(self.memo(code, tickers, **own, verdict=act, reason=reason(act, why, s, self.exit_by, self.legacy)), until=until, **due)

    # ----- /api/memos -----
    def memos(self):
        given = lambda day: day().isoformat() if self.file is not None else None
        day = lambda c: (c.since or c.comes).isoformat() if c.since or c.comes else None
        return {"today": self.desk.today, "available": self.file is not None, "reason": "" if self.file is not None else self.why_not, "as_of": given(lambda: self.as_of), "old": self.old,
                "exit_by": given(lambda: self.exit_by), "legacy_deadline": given(lambda: self.legacy),
                "memos": [c.memo | {"unsure": bool(c.doubt), "attention": c.listed, "next": day(c)} for c in self.cases],
                "unneeded": [{"ticker": t, "name": self.desk.names.get(t, ""), "portfolio": self.desk.placed.get(t, ""), "weight": self.share([t])} for t in self.unneeded()]}

    def unneeded(self):
        """The holdings that need no memo and are not in the file, largest first. None are named while the file cannot be read."""
        inside = {t for c in self.cases for t in c.memo["tickers"]}
        return [t for tickers in self.held.values() for t in tickers if t not in inside] if self.file is not None else []

    # ----- /api/attention -----
    def attention(self, items, error=""):
        """`items`: the Data health list. `error`: why everything here is from an earlier reading; a rule may have fired since."""
        rows, doubt, unread = self.rows(), together([w for w in ("the newest prices and memos could not be read" if error else "", self.doubt()) if w]), self.breakers("no_reading")
        state = "unknown" if self.file is None else "attention" if rows else "unknown" if doubt else "calm_with_gaps" if unread else "calm"
        text = {"unknown": f"Memos could not be checked ({doubt}), so this is not an all-clear.", "attention": "",
                "calm_with_gaps": f"No rule has fired, but {some(len(unread), 'breaker has', 'breakers have')} no reading.", "calm": self.all_clear()}[state]
        inside = [t for row in rows for t in row["tickers"]]
        count = lambda name: sum(name == TOTAL or self.desk.placed.get(t) == name for t in inside)
        return {"today": self.desk.today, "state": state, "text": text, "rows": rows, "first": MOST_ROWS, "more": max(0, len(rows) - MOST_ROWS), "count": len(rows), "unsure": bool(doubt),
                "warning": f"Some memos could not be checked ({doubt}), so this list may be incomplete." if rows and doubt else "",
                "lines": [*self.unread_lines([] if state == "calm_with_gaps" else unread), *self.fair_lines(), *self.data_lines(items)],        # that state says it itself
                "portfolios": {name: None if state == "unknown" else count(name) for name in (TOTAL, *self.desk.order)}}

    def all_clear(self):
        now = [c for c in self.cases if c.memo["tickers"]]                  # each of them has a claim, or it would have a row
        comes = min((c.comes for c in now if c.comes), default=None)
        return "Nothing needs doing. " + (f"{some(len(now), 'memo', 'memos')} checked, no breaker fired." if now else "No holding needs a memo.") \
            + (f" Next check: {MONTHS[comes.month - 1]} {comes.year}." if comes else "")

    def doubt(self):
        """What could not be checked, in words; "" when everything was."""
        if self.file is None:
            return self.why_not
        out = [f"the memo file is from {long_day(self.as_of)}, more than {OLD_FILE} days ago"] if self.old else []
        for kind, words in DOUBTS.items():
            codes = [c.memo["id"] for c in self.cases if c.doubt == kind]
            if codes:
                out.append(words.format(together(codes) if len(codes) <= 3 else f"{len(codes)} holdings"))
        return together(out)

    def rows(self):
        """Every row, the soonest first and the heaviest first within a rank. Memos due on one date share a row."""
        out, due = [], defaultdict(list)
        weight = lambda c: c.memo["weight"]["value"] or 0.0
        row = lambda act, tickers, day, **own: {"rank": RANK[act], "verdict": act, "tickers": tickers, "date": day and day.isoformat(), "days": None, **own}
        for c in self.cases:
            m = c.memo
            if m["verdict"] in RANK:
                left = {"reason": m["reason"].rstrip("."), "days": (c.until - self.today).days} if m["verdict"] == "exit" else {"reason": m["reason"]}       # the days are said after it
                out.append((weight(c), row(m["verdict"], m["tickers"], c.until, name=m["id"], weight=m["weight"], **left)))
            elif c.since and m["tickers"]:
                due[c.since].append(c)
        for day, same in due.items():
            alone = {"name": same[0].memo["id"], "weight": same[0].memo["weight"], "reason": same[0].why_due}
            out.append((sum(map(weight, same)), row("due", [t for c in same for t in c.memo["tickers"]], day,
                                                    **(alone if len(same) == 1 else {"name": "", "weight": None, "reason": f"{len(same)} memos are due for review."}))))
        return [r for _, r in sorted(out, key=lambda x: (x[1]["rank"], -x[0]))]

    def breakers(self, state):
        """[tickers of the memo] for every breaker of that state, of what is held."""
        return [c.memo["tickers"] for c in self.cases if c.memo["tickers"] for b in c.memo["breakers"] if b["state"] == state]

    def unread_lines(self, unread):
        drafts, line = self.breakers("draft"), lambda kind, text, of: {"kind": kind, "text": text, "tickers": list(dict.fromkeys(t for tickers in of for t in tickers))}
        out = [line("not_read", f"{some(len(unread), 'breaker has', 'breakers have')} no reading. {'It is' if len(unread) == 1 else 'They are'} not counted as passed.", unread)] if unread else []
        return out + ([line("draft", f"{some(len(drafts), 'breaker is a draft', 'breakers are drafts')}, not in force until you accept {'it' if len(drafts) == 1 else 'them'}.", drafts)] if drafts else [])

    def fair_lines(self):
        """Holdings far from what their model says they are worth, at the last completed close. For information only: see the spec's Q1."""
        fair, far, lost = self.source.fair, {}, []
        doubted = {c.memo["id"] for c in self.cases if c.doubt}
        for code in self.held:
            model, close = fair["stocks"].get(code) if fair else None, self.source.closes.get(code)
            worth = model_value(model, fair["horizon"], fair["hurdle"])["fair"] if model else None
            gap = round(close[0] / worth - 1, 4) if close and worth and worth > 0 else 0.0
            if abs(gap) >= FAR:
                far[code] = gap
            elif model and not close and code not in doubted:           # the others are named already
                lost.append(code)
        out, line = [], lambda text, codes: {"kind": "price", "text": text, "tickers": [t for code in codes for t in self.held[code]]}
        if far:
            made = f" (model of {long_day(date.fromisoformat(fair['as_of'])).removesuffix(f' {self.today.year}')})" if fair.get("as_of") else ""
            parts = [f"{code}{'' if n else ' is'} {abs(gap):.0%} {'above' if gap > 0 else 'below'}{'' if n else ' its fair value'}" for n, (code, gap) in enumerate(far.items())]
            out.append(line(f"{together(parts)}{made}. Judge {'it' if len(far) == 1 else 'them'}; a price alone says nothing about the business.", far))
        return out + ([line(f"The last close of {together(lost)} could not be read, so it is not set beside the fair value.", lost)] if lost else [])

    def data_lines(self, items):
        """One line for all that Data health says about the figures on Home. The broker's cash matters only where there is cash."""
        titles = [i["title"] for i in items if i["id"] in ON_HOME and (i["id"] != "webull" or self.v.book.cash is not None)]
        return [{"kind": "data", "text": f"Data health, for figures on this page: {'; '.join(titles)}.", "tickers": []}] if titles else []


def found(desk):
    """The join of a Desk, kept with it until the memo file, the journal, a model or a close changes."""
    source = desk.health.get("memos") or Source()                 # a Desk that __main__.py did not load has none
    with desk.busy:
        kept = desk.kept.get("memos")
        written = repr(source)                                      # and not the source itself: to Python 0 and False are equal, and one of them is a mistake
        if kept is None or kept[0] != written:
            desk.kept["memos"] = kept = (written, Found(desk, source))
            kept[1].desk = kept[1].v = None                         # the copy below has them: see Desk.view()
    join = copy(kept[1])
    join.desk, join.v = desk, desk.view("THB", "average")
    return join


def answer(route, desk, error=""):
    """The answer of /api/memos or /api/attention.

    `error`: why the last reading of the data failed. What there is then is from before, so it is no all-clear."""
    return found(desk).memos() if route == "/api/memos" else found(desk).attention(health.answer(desk, [], error)["items"], error)
