"""/api/reviews: what is new since the last review, what the Total rests on, and the calendar (docs/vaultchart/spec.md 8.5). Pure: no network, no files, no clock."""
from datetime import date, timedelta

from . import journal
from .answers import INDEXES, fig, missing, share
from .measures import Span
from .memos import NO_MEMO, found, long_day, number, state_of, together, tokens
from .portfolio import underlying
from ..thesis import MEMO_DAYS

AHEAD = 90                      # days in the calendar
WEEK = 7                        # days looked back while the journal has no review
KINDS = ("shown", "unproven", "contradicted", "no_memo", "unread", "unneeded", "cash")


def answer(v):
    """`v`: the Total in the currency asked for."""
    f = found(v.desk)
    log = journal.answer(f.source.journal)
    return {"base": v.book.base, "today": v.desk.today, "until": (f.today + timedelta(days=AHEAD)).isoformat(), "available": f.file is not None,
            "unread": list(dict.fromkeys(c.memo["tickers"][0] for c in f.cases if c.doubt in ("entry", "twice") and c.memo["tickers"])),
            "since": since(v, f, log), "fund": fund(f), "resting": resting(f), "calendar": calendar(v, f)}


# ---------- since the last review ----------
def since(v, f, log):
    last = next((e["date"] for e in log["entries"] if e["type"] == "review" and e["date"] <= v.desk.today), None)      # they stand newest first
    day = last or (f.today - timedelta(days=WEEK)).isoformat()
    start = (date.fromisoformat(day) - date.fromisoformat(v.book.dates[0])).days
    s = Span("ALL", min(max(start, -1), v.end), v.end)
    before, added = v.me.at(s.start), v.me.added(s)
    now = [c.memo for c in f.cases if c.memo["tickers"]]
    read = [(m, b, r, n) for m in now for b in m["breakers"] for n, r in enumerate(b["readings"], 1)]
    then = lambda b, n: state_of({**b, "readings": b["readings"][:n], "draft": b["state"] == "draft"})          # what the breaker said when this was its newest reading
    readings = [{"name": m["id"], "tickers": m["tickers"], "measure": b["name"], "period": r["period"], "text": r["text"] or ("happened" if r["value"] else "has not happened"), "recorded": r["recorded"], "state": then(b, n)}
                for m, b, r, n in read if r.get("recorded", "") > day]
    return {"date": day, "reviewed": last is not None, "note": "" if last else f"{'The journal has no review yet' if log['available'] else log['reason'][:1].upper() + log['reason'][1:]}, so this is the last seven days.",
            "change": fig(v.me.at(s.end) - before), "added": fig(added), "gain": fig(v.me.gain(s)),
            "trades": [t for t in v.desk.answer("/api/trades", v)["rows"] if t["action"] in ("BUY", "SELL") and t["date"] > day],
            "readings": sorted(readings, key=lambda r: r["recorded"], reverse=True), "undated": sum("recorded" not in r for _, _, r, _ in read),
            "memos": sorted(({"name": m["id"], "tickers": m["tickers"], "date": m["date"]} for m in now if m["written"] and m["date"] and m["date"] > day), key=lambda m: m["date"], reverse=True)}


# ---------- standing conditions ----------
def fund(f):
    entry = f.file.get("index_default") if f.file is not None else None
    if not isinstance(entry, dict) or not tokens(entry):
        return None
    held = [t for tickers in f.held.values() for t in tickers if {t, underlying(t)} & set(tokens(entry))]
    return {"ticker": held[0] if held else tokens(entry)[0], "share": f.share(held), "target": str(entry.get("target") or "")}


def kind(case):
    m = case.memo
    if case.doubt in ("entry", "twice") or case.doubt and not m["written"]:           # with only its price missing, what the case rests on is still known
        return "unread"
    return "no_memo" if not m["written"] else {"Shown": "shown", "Contradicted": "contradicted"}.get(m["power"], "unproven")


def resting(f):
    """How much of the Total rests on each kind of case. Together they are all of it."""
    if f.file is None:
        return []
    groups = {name: [] for name in KINDS}               # name -> [(the company or the holding, its tickers)]
    for c in f.cases:
        if c.memo["tickers"]:
            groups[kind(c)].append((c.memo["id"], c.memo["tickers"]))
    groups["unneeded"] = [(t, [t]) for t in f.unneeded()]
    out = [{"id": name, "share": f.share([t for _, tickers in group for t in tickers]), "names": [n for n, _ in group]} for name, group in groups.items() if group]
    cash = f.v.book.cash_day[-1] if f.v.book.cash is not None else 0.0
    return out + ([{"id": "cash", "share": fig(share(cash, f.v.book.value[-1]), "The Total is worth nothing."), "names": []}] if cash > 0 else [])


# ---------- the calendar ----------
def calendar(v, f):
    """The next 90 days: earnings, expected dividends, readings and memos that fall due, and deadlines. What is overdue is in the queue."""
    end, rows = f.today + timedelta(days=AHEAD), []

    def add(what, day, name, tickers, text, **own):
        day = date.fromisoformat(day) if isinstance(day, str) else day
        # The list of reports names none that is over in New York, where it can still be yesterday.
        if f.today - timedelta(days=what == "earnings") <= day <= end:
            rows.append({"id": "|".join((what, name, day.isoformat())), "date": day.isoformat(), "week": (day - timedelta(days=day.weekday())).isoformat(), "kind": what, "name": name, "tickers": tickers,
                         "text": text, "days": max(0, (day - f.today).days), "eps": None, "revenue": None, "amount": None, **own})

    held = [t for tickers in f.held.values() for t in tickers]
    given = lambda x: missing("No estimate was given.") if x is None else fig(x, estimate=True)
    for e in v.desk.earnings:
        add("earnings", e["date"], e["symbol"], [t for t in held if underlying(t) == e["symbol"]], f"Earnings{', ' if e['when'] else ''}{e['when']}", eps=given(e["eps_estimate"]), revenue=given(e["revenue_estimate"]))
    for p in v.desk.answer("/api/portfolio", v, tuple(INDEXES))["income"]["calendar"]:
        add("dividend", p["date"], p["ticker"], [p["ticker"]], "Expected dividend", amount=p["amount"])
    for c in f.cases:
        m = c.memo
        if not m["tickers"]:
            continue
        for day in sorted({b["next_check"] for b in m["breakers"] if b["next_check"] and b["state"] != "draft"}):
            due = [b["name"] for b in m["breakers"] if b["next_check"] == day and b["state"] != "draft"]
            add("breaker", day, m["id"], m["tickers"], f"{number(len(due)).capitalize()} breaker{' is' if len(due) == 1 else 's are'} due for a reading: {'; '.join(due)}")
        if m["written"] and m["date"]:
            add("memo", date.fromisoformat(m["date"]) + timedelta(days=MEMO_DAYS), m["id"], m["tickers"], f"The memo of {long_day(date.fromisoformat(m['date']))} is due for review")
        if m["verdict"] == "exit":
            add("deadline", c.until, m["id"], m["tickers"], "Write a memo by this day, or exit" if m["reason"].startswith(NO_MEMO) else "Exit by this day: it is outside your circle")
    if f.file is not None:
        late = [c.memo for c in f.cases if c.memo["tickers"] and c.memo["written"] and c.memo["power"] != "Shown" and c.memo["verdict"] not in ("sell", "exit")]
        if late:
            add("deadline", f.legacy, "", [t for m in late for t in m["tickers"]], f"From this day the rule says sell, unless its Power is shown: {together([m['id'] for m in late])}")
    return sorted(rows, key=lambda r: (r["date"], r["name"]))
