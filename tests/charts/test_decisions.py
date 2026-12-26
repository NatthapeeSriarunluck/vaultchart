"""/api/decisions (docs/vaultchart/spec.md 8.5): purchases and sales beside what the journal says, and which purchases it has no memo for. Everything here is invented."""
from dataclasses import replace

import pytest

from scripts.charts import contract, decisions

from .test_memos import entry, source
from .test_portfolio import cash_row, desk, prices, trade, value

FLAT = {"2026-01-01": 100, "2026-12-01": 100}


def written(day, kind, ticker="", **more):
    return {"date": day, "type": kind, "ticker": ticker, **more}


def ask(trades, journal, stocks=None, kinds=None, base="USD"):
    """`journal`: its entries, or None when it could not be read. `kinds`: {ticker: what its price source says it is}."""
    d = desk(trades, {t["ticker"]: {**prices(FLAT), "kind": (kinds or {}).get(t["ticker"], "EQUITY")} for t in trades if t["ticker"]})
    d.health["memos"] = replace(source(stocks or {}), journal=journal)
    a = decisions.answer(d.view(base, "average"))
    assert contract.problems(a, contract.DecisionsAnswer) == []
    return a


def lanes(a):
    return [(x["date"], x["lane"], x["ticker"]) for x in a["items"]]


def marked(a):
    return [x["date"] for x in a["items"] if x["no_memo"]]


def test_purchases_sales_and_the_entries_of_the_journal_come_newest_first():
    trades = [trade("2026-02-01", "AAA", "BUY", 2, 100, fee=1), trade("2026-04-01", "AAA", "SELL", 1, 100), cash_row("2026-03-01", "DIVIDEND", 5, "AAA"), cash_row("2026-01-15", "DEPOSIT", 500)]
    journal = [written("2026-03-05", "breaker_fired", "AAA", breaker="Margin below 5%", note="Read in the report."), written("2026-02-20", "review"), written("2026-01-20", "memo_written", "AAA")]
    a = ask(trades, journal)
    assert lanes(a) == [("2026-04-01", "sale", "AAA"), ("2026-03-05", "breaker_fired", "AAA"), ("2026-02-20", "review", ""), ("2026-02-01", "buy", "AAA"), ("2026-01-20", "memo_written", "AAA")]
    sale, fired, review, bought, memo = a["items"]
    assert (value(sale["amount"]), value(bought["amount"]), fired["amount"]) == (100, 201, None)
    assert (fired["breaker"], fired["note"], fired["opens"], review["opens"]) == ("Margin below 5%", "Read in the report.", "AAA", "")
    assert (a["available"], a["reason"], a["first"], a["portfolio"]) == (True, "", "2026-01-20", "Total")
    assert len({x["id"] for x in a["items"]}) == 5


@pytest.mark.parametrize("bought, kind, is_marked", [
    ("2026-06-30", "memo_written", False),       # 90 days after the memo
    ("2026-07-01", "memo_written", True),        # 91
    ("2026-04-01", "memo_written", False),       # on the same day
    ("2026-03-31", "memo_written", True),        # the memo came a day later
    ("2026-05-01", "memo_reviewed", False),
    ("2026-05-01", "breaker_fired", True),       # no memo was written or reviewed
    ("2026-05-01", "acted", True),
])
def test_a_purchase_needs_a_memo_written_or_reviewed_in_the_ninety_days_up_to_it(bought, kind, is_marked):
    a = ask([trade(bought, "AAA", "BUY", 1, 100)], [written("2026-01-01", "review"), written("2026-04-01", kind, "AAA")])
    assert marked(a) == [bought] * is_marked


def test_nothing_is_said_about_a_purchase_before_the_journal_begins():
    trades = [trade(day, "AAA", "BUY", 1, 100) for day in ("2026-02-28", "2026-03-01", "2026-03-02")]
    assert marked(ask(trades, [written("2026-03-01", "review")])) == ["2026-03-02", "2026-03-01"]
    assert marked(ask(trades, [])) == [] and ask(trades, [])["first"] is None


@pytest.mark.parametrize("journal, reason", [
    (None, "the journal could not be read"),
    ([written("2026-01-01", "review"), written("2026-01-02", "sold", "AAA")], "entry 2 of the journal could not be read"),
])
def test_a_journal_that_cannot_be_read_marks_nothing_and_says_so(journal, reason):
    a = ask([trade("2026-03-02", "AAA", "BUY", 1, 100)], journal)
    assert (a["available"], a["reason"], a["first"], marked(a), lanes(a)) == (False, reason, None, [], [("2026-03-02", "buy", "AAA")])


def test_a_receipt_shares_the_memo_of_the_company_behind_it():
    journal = [written("2026-01-01", "review"), written("2026-02-01", "memo_written", "AAA")]
    assert marked(ask([trade("2026-02-10", "AAA80.BK", "BUY", 1, 100)], journal, {"AAA": entry()})) == []
    assert marked(ask([trade("2026-02-10", "AAA80.BK", "BUY", 1, 100)], journal)) == []                                  # nor does it take a memo file
    assert marked(ask([trade("2026-02-10", "CCC", "BUY", 1, 100)], journal, {"AAA": entry(held_as="AAA and CCC")})) == []       # two classes of one company
    assert marked(ask([trade("2026-02-10", "CCC", "BUY", 1, 100)], journal, {"AAA": entry()})) == ["2026-02-10"]


def test_an_entry_about_the_company_opens_what_is_held_of_it():
    journal = [written("2026-02-01", "memo_written", "AAA"), written("2026-02-02", "memo_written", "ZZZ")]
    trades = [trade("2026-01-05", "AAA", "BUY", 1, 100), trade("2026-01-06", "AAA", "SELL", 1, 100), trade("2026-01-07", "AAA80.BK", "BUY", 1, 100)]
    opens = lambda t: {x["ticker"]: x["opens"] for x in ask(t, journal)["items"] if x["lane"] == "memo_written"}
    assert opens(trades) == {"AAA": "AAA", "ZZZ": ""}                # its own view, though it was sold; the other was never held
    assert opens(trades[2:]) == {"AAA": "AAA80.BK", "ZZZ": ""}


@pytest.mark.parametrize("ticker, kind", [("NEWETF", "ETF"), ("BTC-USD", "CRYPTOCURRENCY"), ("ANY.BKFUND", "")])
def test_a_fund_or_bitcoin_needs_no_memo(ticker, kind):
    assert marked(ask([trade("2026-03-02", ticker, "BUY", 1, 100)], [written("2026-01-01", "review")], kinds={ticker: kind})) == []


def test_amounts_follow_the_currency():
    trades = [trade("2026-03-02", "AAA", "BUY", 1, 100)]
    assert [value(ask(trades, [], base=base)["items"][0]["amount"]) for base in ("USD", "THB")] == [100, 3000]


def test_a_sale_of_nothing_held_is_no_decision():
    a = ask([trade("2026-03-02", "AAA", "BUY", 1, 100), trade("2026-03-03", "BBB", "SELL", 1, 100)], [])
    assert lanes(a) == [("2026-03-02", "buy", "AAA")]
