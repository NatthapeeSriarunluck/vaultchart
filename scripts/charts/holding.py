"""/api/holding: one holding with its lots, its trades and two charts (docs/vaultchart/spec.md 8.3 and 9.1). Pure: no network, no files.

Its rows are those of /api/portfolio, /api/lots and /api/trades, so no figure here can differ from the one in a table."""
from . import measures
from .answers import INDEXES, SPY, fig, index_name
from .portfolio import kind_of


def answer(v, ticker):
    """`v`: the Total, whichever portfolio is chosen. Raises LookupError for what was never held."""
    h = v.book.holdings.get(ticker)
    if h is None or not h.first:
        raise LookupError(f"{ticker[:40]} was never held.")
    return v.desk.keep(("/api/holding", v.book.base, v.book.basis, ticker), lambda: made(v, h))


def made(v, h):
    desk, whole = v.desk, v.desk.answer("/api/portfolio", v, tuple(INDEXES))
    row = lambda rows: next((r for r in rows if r["ticker"] == h.ticker), None)
    now, sold = row(whole["holdings"]), row(whole["closed"])
    return {**v.about(), "ticker": h.ticker, "name": desk.names.get(h.ticker, ""), "of": desk.placed.get(h.ticker, ""), "currency": h.currency, "kind": kind_of(h.ticker, desk.hist.get(h.ticker)),
            "brokers": now["brokers"] if now else [], "now": now, "sold": sold, "fees": fig(h.fees), "split": any(h.first < day <= v.book.last for day, _ in (desk.hist.get(h.ticker) or {}).get("splits", ())), "fair_as_of": desk.fair_as_of, "lots": lots(v, h.ticker),
            "trades": [t for t in desk.answer("/api/trades", v)["rows"] if t["ticker"] == h.ticker], "against": against(v, h), "price": price(v, h)}


def lots(v, ticker):
    """The purchases with shares left, oldest first, each with its own price and its result against the index."""
    answer = v.desk.answer("/api/lots", v)
    whole = {lot["id"]: lot for lot in answer["lots"]}
    return [{k: lot[k] for k in ("id", "open", "shares", "cost", "gain", "held")} | {k: whole[lot["id"]][k] for k in ("price", "index")}
            for lot in sorted(answer["held"], key=lambda lot: lot["open"]) if lot["ticker"] == ticker]


def chart(v, h, kind):
    """What both charts have in common: every day since the first purchase, and the trades."""
    since = v.book.dates.index(h.first)
    return since, {**v.about(), "kind": kind, "period": "ALL", "method": None, "dates": v.book.dates[since:], "lines": [],
                   "marks": [{"date": t["date"], "action": t["action"]} for t in v.book.trades if t["ticker"] == h.ticker and t["action"] in ("BUY", "SELL") and t["amount"] is not None]}


def against(v, h):
    """The holding's total gain, and that of the same money in the S&P 500. On the last day they are as far apart as the gap in the figures."""
    since, out = chart(v, h, "holding_gain")
    out["lines"].append({"id": "me", "name": "Total gain", "values": [h.close(i)[0] for i in range(since, v.end + 1)]})
    track = measures.same_money([h.flows.get(i, 0.0) for i in range(since, v.end + 1)], v.book.prices(SPY)[since:]) if SPY in v.book.market.closes else None
    if track:
        put_in, values = 0.0, []
        for worth, moved in zip(track.value, track.flow):
            put_in += moved
            values.append(worth - put_in)
        out["lines"].append({"id": SPY, "name": f"Same money in the {index_name(v.desk, SPY)}", "values": values})
    return out


def price(v, h):
    since, out = chart(v, h, "holding_price")
    closes = v.book.market.closes.get(h.ticker)
    if not closes:
        return {**out, "dates": [], "withheld": "No price history was found for it."}
    out["lines"].append({"id": "me", "name": "Price", "values": [closes.at(day) for day in out["dates"]]})
    return out
