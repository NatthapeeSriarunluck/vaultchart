"""/api/look: the companies behind the holdings, with each fund replaced by what it holds (docs/vaultchart/spec.md 8.5, phase 8). Pure: no network, no files.

A fund is worth what it is worth now, divided as its latest list says, so everything that comes through a fund is an estimate."""
from collections import defaultdict

from .answers import fig, share
from .lists import SAME
from .portfolio import underlying

ROWS = 20                       # companies listed; the rest of what is only in funds is one line. What is held directly is always listed
NONE = "Nothing is held now."


def company(ticker):
    """The company behind a holding, as the lists of the funds name it: two classes of its shares are one."""
    return SAME.get(underlying(ticker), underlying(ticker))


def answer(v, contents):
    """`contents`: {ticker of each fund held: what lists.contents says, or {"why": the reason there is none}}."""
    worth = {h.ticker: h.worths[-1] for h in v.open}
    whole = sum(worth.values())
    direct, inside, names, tickers = defaultdict(float), defaultdict(float), {}, {}
    funds, unnamed = [], 0.0
    for ticker, value in sorted(worth.items(), key=lambda kv: (-kv[1], kv[0])):
        found = contents.get(ticker)
        rows = (found or {}).get("rows")
        if found is not None:
            named = sum(part for _, part in rows.values()) if rows else None
            funds.append({"ticker": ticker, "value": fig(value), "named": fig(named, found.get("why"), estimate=True), "count": len(rows or {}),
                          "sources": found.get("sources", []), "instead": found.get("instead", ""), "why": found.get("why", "")})
        if not rows:                                    # a company, or a fund that stays closed
            direct[company(ticker)] += value
            tickers.setdefault(company(ticker), ticker)
            continue
        for id, (name, part) in rows.items():
            inside[id] += value * part
            names.setdefault(id, name)
        unnamed += value * max(0.0, 1 - named)

    def line(own, through):
        note = {"estimate": True} if through else {}
        return {"direct": fig(own), "inside": fig(through, **note), "amount": fig(own + through, **note), "share": fig(share(own + through, whole), NONE, **note)}

    ids = sorted({*direct, *inside}, key=lambda id: (-direct[id] - inside[id], id))
    listed = [id for i, id in enumerate(ids) if i < ROWS or direct[id]]
    rest = [id for id in ids if id not in set(listed)]
    return {**v.about(), "whole": fig(whole), "funds": funds,
            "rows": [{"id": id, "name": v.name_of(tickers.get(id, id)) or names.get(id, ""), "ticker": tickers.get(id), **line(direct[id], inside[id])} for id in listed],
            "others": {"count": len(rest), **line(0.0, sum(inside[id] for id in rest))} if rest else None,
            "unnamed": line(0.0, unnamed) if unnamed > 1e-9 * whole else None}
