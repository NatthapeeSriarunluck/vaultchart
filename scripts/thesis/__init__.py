"""The five questions and sell rules of wiki/playbook.md Part 1, applied to theses.json. A share price can open a buy; it can never cause a sale."""
import json
from datetime import date
from pathlib import Path
from typing import NamedTuple

from .. import valuation
from ..valuation.watchlist import targets

HERE = Path(__file__).resolve().parent
MEMO_DAYS = 90


def load(path=None):
    return json.loads(Path(path or HERE / "theses.json").read_text(encoding="utf-8"))


class Priced(NamedTuple):
    price: float | None
    buy: float | None
    status: str                 # "ok", "no_model" (none, or a mid-cycle one, which gives no buy price) or "failed"
    why: str = ""               # why it failed


def buy_models(held=None, watched=None):
    """{ticker: valuation model} of the holdings and of the watchlist, from which buy prices come."""
    return {**valuation.load(held)["stocks"], **valuation.load(watched or valuation.HERE / "watchlist.json")["stocks"]}


def prices(t, models, price_of):
    """-> Priced. The caller chooses the price: `price_of(ticker)` gives the live one, or that of the last close."""
    s = models.get(t)
    try:
        if not s or s["method"] == "midcycle":
            return Priced(None, None, "no_model")
        price, buy = price_of(t), targets(s)["buy"]
    except Exception as e:  # a missing price must not read as a pass
        return Priced(None, None, "failed", str(e))
    return Priced(None, None, "failed", "no price") if price is None else Priced(price, buy, "ok")


def fired(b):
    """True when the last `periods` readings all breach; None when there are too few readings to say.

    An event breaker (op "event") is a yes-or-no sentence with true/false readings: once it has happened it stays fired.
    A breaker marked "draft" waits for the owner to accept it and never fires.
    """
    if b.get("draft"):
        return None
    if b["op"] == "event":
        return any(r["value"] for r in b["readings"]) if b["readings"] else None
    hit = [r["value"] < b["value"] if b["op"] == "<" else r["value"] > b["value"] for r in b["readings"]]
    if hit and not hit[-1]:
        return False
    return all(hit[-b["periods"]:]) if len(hit) >= b["periods"] else None


def questions(s, price=None, buy=None, today=None):
    """Playbook Part 1: is each of the five questions answered from evidence?"""
    today = today or date.today()
    age = (today - date.fromisoformat(s["memo_date"])).days if s["memo_date"] else None
    return {
        "why": s["circle"] and bool(s["thesis"]),
        "how long": s["lasting"],
        "proof": s["power"] == "Shown",
        "price misses": s["difference"] and price is not None and buy is not None and price <= buy,
        "wrong if": age is not None and 0 <= age < MEMO_DAYS and bool(s["breakers"]) and not any(fired(b) for b in s["breakers"]),
    }


def verdict(s, data, price=None, buy=None, today=None):
    """-> (action, reason)"""
    today = today or date.today()
    hard = [b["measure"] for b in s["breakers"] if b["type"] == "hard" and fired(b)]
    soft = [b["measure"] for b in s["breakers"] if b["type"] == "soft" and fired(b)]
    if hard:
        return "SELL", "hard breaker: " + "; ".join(hard)
    if s["power"] == "Contradicted":
        return "SELL", "Power contradicted"
    if len(soft) >= 2:
        return "SELL", "two soft breakers: " + "; ".join(soft)
    if not s["thesis"] or not s["circle"]:
        late = today > date.fromisoformat(data["exit_by"])
        return ("SELL" if late else "EXIT-BY"), ("outside the circle" if not s["circle"] else "no thesis") + f"; deadline {data['exit_by']}"
    if today >= date.fromisoformat(data["legacy_deadline"]) and s["power"] != "Shown":
        return "SELL", f"Power not shown by {data['legacy_deadline']}"
    if soft:
        return "REVIEW", "soft breaker: " + soft[0]
    missing = [k for k, ok in questions(s, price, buy, today).items() if not ok]
    return ("BUY", "all five questions answered") if not missing else ("HOLD", "no add; unanswered: " + ", ".join(missing))
