"""The Data health list: everything that makes a figure wrong, old or absent, in plain words. Pure, no network."""
from datetime import date

FUND = ".BKFUND"


def answer(desk, sources, error=""):
    """desk.health holds what loading found: `skipped` (Sheet rows left out), `tab` (the portfolios tab), `not_assigned`,
    `late` (holdings whose prices are from an earlier reading), `webull`.
    `error`: why the last reading failed, when the desk is from the one before."""
    view, found = desk.view("THB", "average"), desk.health
    book, items = view.book, []
    short = lambda ticker: ticker.replace(FUND, "")

    def add(id, level, title, lines):
        if lines:
            items.append({"id": id, "level": level, "title": title, "lines": lines})

    add("stale", "problem", "The newest prices and trades could not be read", [f"{error.rstrip('.')}. The figures are from the last reading that worked."] if error else [])
    if desk.sheet.get("ok") is False:
        add("sheet", "problem", "The Google Sheet could not be read", [f"{desk.sheet['error']}. The figures use the copy read before, with trades up to {desk.sheet['latest_trade']}."])
    unpriced = [h.ticker for h in view.open if book.price(h.ticker, book.last)[1]]
    add("no_price", "problem", "Holdings with no price", [f"{short(t)}: {desk.unpriced.get(t, 'no price was found for it.')} It is valued at your last trade price and shows no daily move." for t in unpriced])
    add("late", "note", "Prices that could not be read just now", [f"{short(t)}: its figures use the prices read before. It is tried again every minute." for t in found.get("late", [])])
    old = [(h.ticker, book.market.closes[h.ticker].day_of(book.last)) for h in view.open if h.ticker not in unpriced]
    add("old_price", "note", "Prices more than four days old", [f"{short(t)}: the newest price is from {day}." for t, day in old if (date.fromisoformat(book.last) - date.fromisoformat(day)).days > 4])
    add("unmatched", "problem", "Sales with no purchase on record", [f"{short(t)}: {n:g} units were sold with no matching purchase. They are left out of every figure." for t, n in sorted(book.unmatched.items())])
    add("skipped", "problem", "Sheet rows that were left out", found.get("skipped", []))
    add("currencies", "problem", "Currencies that are not converted", [f"{c}: only USD and THB are converted, so its amounts are counted as they are." for c in sorted(book.market.unknown)])
    tab = found.get("tab", {})
    add("portfolios", "note", "Portfolios are grouped by type" if tab.get("listed") is None else "The portfolios tab could not be read", [tab["error"]] if tab.get("error") else [])
    add("portfolio_rows", "note", "Rows of the portfolios tab", tab.get("warnings", []))
    add("not_assigned", "note", "Holdings not yet assigned to a portfolio", [f"{short(t)} is counted in {desk.placed[t]}, by its type." for t in found.get("not_assigned", [])])
    if not found.get("webull", {}).get("live"):
        add("webull", "note", "Webull's cash could not be read", ["Cash uses the last balance on record, so it can differ from the real total."])
    return {"as_of": book.last, "items": items, "sources": sources, "not_assigned": found.get("not_assigned", [])}
