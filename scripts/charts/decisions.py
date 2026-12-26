"""/api/decisions: every purchase and sale beside what the journal says was thought about it (docs/vaultchart/spec.md 8.5). Pure: no network, no files.

Only what is written down: nothing is guessed about the time before the journal's first entry."""
from datetime import date, timedelta

from . import journal
from .memos import claims, found, is_company, named_by
from .portfolio import underlying

MEMO_BEFORE = 90                    # days before a purchase in which a memo written or reviewed counts for it
TRADES = {"BUY": "buy", "SELL": "sale"}
MEMOS = ("memo_written", "memo_reviewed")


def answer(v):
    """`v`: the Total in the currency asked for. A decision is about a company, whichever portfolio it is in."""
    f = found(v.desk)
    log, stocks = journal.answer(f.source.journal), f.file["stocks"] if f.file is not None else {}
    named = named_by(stocks)
    company = lambda ticker: next(iter(claims(stocks, named, ticker)), underlying(ticker))
    entries = [e | {"company": company(e["ticker"])} for e in log["entries"]]
    thought = [(e["company"], date.fromisoformat(e["date"])) for e in entries if e["type"] in MEMOS]
    ever = {}                                                       # company -> the ticker to open for it, one held now before one that was sold
    for h in sorted((*v.open, *v.closed), key=lambda h: (not h.open, h.ticker)):
        ever.setdefault(company(h.ticker), h.ticker)

    def without_memo(t):
        """Whether the journal, already kept on that day, has no memo written or reviewed for this purchase. A fund or bitcoin needs none."""
        day = date.fromisoformat(t["date"])
        return t["action"] == "BUY" and log["first"] is not None and t["date"] >= log["first"] and is_company(v.desk, t["ticker"]) is True \
            and not any(code == company(t["ticker"]) and day - timedelta(days=MEMO_BEFORE) <= d <= day for code, d in thought)

    trades = [{"id": t["id"], "date": t["date"], "lane": TRADES[t["action"]], "ticker": t["ticker"], "opens": t["ticker"], "amount": t["amount"], "breaker": "", "note": "", "no_memo": without_memo(t)}
              for t in v.desk.answer("/api/trades", v)["rows"] if t["action"] in TRADES and t["amount"]["value"] is not None]
    written = [{"id": f"{e['date']}|{e['ticker']}|{e['type']}|{n}", "date": e["date"], "lane": e["type"], "ticker": e["ticker"], "opens": e["ticker"] if e["ticker"] in v.book.holdings else ever.get(e["company"], ""),
                "amount": None, "breaker": e["breaker"], "note": e["note"], "no_memo": False} for n, e in enumerate(entries)]
    return {**v.about(), "available": log["available"], "reason": log["reason"], "first": log["first"],
            "items": sorted(trades + written, key=lambda x: x["date"], reverse=True)}
