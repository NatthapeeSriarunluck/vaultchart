"""/api/journal: what the owner wrote down in scripts/thesis/journal.json (docs/vaultchart/spec.md 9.3). It is the only source of history:
nothing before its first entry is guessed. Pure: __main__.py reads the file."""
from datetime import date

from .memos import BROKEN, POWERS, answered, breaker

TYPES = ("memo_written", "memo_reviewed", "breaker_fired", "acted", "review")


def kept(memo, day):
    """The copy of a sold holding's memo, in the form of an entry of theses.json, as it stood on the day of the journal's entry."""
    if memo["power"] not in POWERS:
        raise ValueError("unknown power")
    return {"claim": memo["thesis"] or "", "power": memo["power"] or "", "date": date.fromisoformat(memo["memo_date"]).isoformat() if memo["memo_date"] else None,
            "questions": answered(memo, None, None, day, priced=False), "breakers": [breaker(b, day) for b in memo["breakers"]]}


def entry(e):
    day, words = date.fromisoformat(e["date"]), {k: e.get(k) or "" for k in ("ticker", "breaker", "note")}
    if e["type"] not in TYPES or not all(isinstance(w, str) for w in words.values()):
        raise ValueError(f"unknown type {e['type']}, or words that are not text")
    return {"date": day.isoformat(), "type": e["type"], **words,
            "memo": kept(e["memo"], day) if e.get("memo") else None}


def answer(entries):
    """`entries`: the file as it was read; None when it could not be. A mistake in one entry is not passed over: then the history is not known."""
    out, nothing = [], {"available": False, "first": None, "entries": []}
    if not isinstance(entries, list):
        return {**nothing, "reason": "the journal could not be read"}
    for n, e in enumerate(entries, 1):
        try:
            out.append(entry(e))
        except BROKEN:
            return {**nothing, "reason": f"entry {n} of the journal could not be read"}
    out.sort(key=lambda e: e["date"], reverse=True)
    return {"available": True, "reason": "", "first": out[-1]["date"] if out else None, "entries": out}
