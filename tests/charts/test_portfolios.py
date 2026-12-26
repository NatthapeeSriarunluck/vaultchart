"""Named portfolios (docs/vaultchart/spec.md 9.2): the Sheet's second tab, and what happens without it."""
import io

import pytest

from scripts.charts import portfolios

HEADER = "Ticker,Portfolio\n"
# what a price lookup says about each: a company, a fund and a coin
HIST = {"AAA": {"kind": "EQUITY"}, "BBB": {"kind": "EQUITY"}, "FFF": {"kind": "ETF"}, "BTC-USD": None}


def test_each_row_puts_a_ticker_in_a_portfolio():
    listed, warnings = portfolios.read(HEADER + "AAA,Quality\n bbb , Growth \n")
    assert listed == {"AAA": "Quality", "BBB": "Growth"} and warnings == []          # spaces go, tickers in capitals


def test_a_byte_order_mark_and_empty_rows_are_ignored():
    assert portfolios.read("\ufeff" + HEADER + "\n,\nAAA,Quality\n") == ({"AAA": "Quality"}, [])


@pytest.mark.parametrize("text", ["", "Ticker,Group\nAAA,Quality\n", "Portfolio,Ticker\n", "Ticker,Portfolio,Note\n", "ticker,portfolio\n", "<html>Sign in</html>"])
def test_only_the_exact_header_is_accepted(text):
    with pytest.raises(ValueError, match="Ticker and Portfolio"):
        portfolios.read(text)


def test_the_last_row_wins_and_says_so():
    listed, warnings = portfolios.read(HEADER + "AAA,Quality\nBBB,Quality\nAAA,Growth\n")
    assert listed["AAA"] == "Growth" and len(warnings) == 1 and "two portfolios, Quality and Growth" in warnings[0]


def test_the_same_row_twice_is_no_warning():
    assert portfolios.read(HEADER + "AAA,Quality\nAAA,Quality\n") == ({"AAA": "Quality"}, [])


@pytest.mark.parametrize("row, said", [("AAA,", "AAA has no portfolio"), ("AAA", "AAA has no portfolio"), (",Quality", "Quality has no ticker")])
def test_a_row_with_half_missing_is_left_out_with_a_warning(row, said):
    listed, warnings = portfolios.read(HEADER + row + "\n")
    assert listed == {} and len(warnings) == 1 and said in warnings[0]


@pytest.mark.parametrize("name", ["Total", "total", "TOTAL"])
def test_no_portfolio_can_be_called_total(name):
    listed, warnings = portfolios.read(HEADER + f"AAA,{name}\n")
    assert listed == {} and len(warnings) == 1 and "cannot be called Total" in warnings[0]


def test_portfolios_are_shown_in_the_order_of_the_rows_that_count():
    listed, _ = portfolios.read(HEADER + "AAA,Zulu\nBBB,Alpha\nAAA,Mike\n")           # AAA's last row comes after BBB's
    _, order, _ = portfolios.place(["AAA", "BBB"], HIST, listed)
    assert order == ["Alpha", "Mike"]


def test_a_portfolio_with_none_of_your_tickers_is_not_shown():
    _, order, _ = portfolios.place(["AAA"], HIST, {"AAA": "Quality", "ZZZ": "Someday"})
    assert order == ["Quality"]


def test_a_holding_that_is_not_listed_goes_by_type_and_is_reported():
    placed, order, missed = portfolios.place(["AAA", "BBB", "FFF", "BTC-USD"], HIST, {"AAA": "Quality"})
    assert placed == {"AAA": "Quality", "BBB": "Stocks", "FFF": "ETFs & funds", "BTC-USD": "Bitcoin"}
    assert order == ["Quality", "Stocks", "ETFs & funds", "Bitcoin"]                  # the listed ones first, then by type
    assert missed == ["BBB", "BTC-USD", "FFF"]


def test_with_no_tab_everything_goes_by_type_and_nothing_is_reported():
    placed, order, missed = portfolios.place(["BTC-USD", "FFF", "AAA"], HIST, None)
    assert placed == {"AAA": "Stocks", "FFF": "ETFs & funds", "BTC-USD": "Bitcoin"}
    assert order == ["Stocks", "ETFs & funds", "Bitcoin"] and missed == []


def test_a_known_fund_stays_a_fund_when_its_price_lookup_fails():
    assert portfolios.portfolio_by_type("VOO", None) == "ETFs & funds"
    assert portfolios.portfolio_by_type("LHPHOTONICS.BKFUND", None) == "ETFs & funds"


# ---------- reading the tab ----------
@pytest.fixture
def tab(monkeypatch):
    """The server's reading of the tab. tab.text is what the address answers, or an error to raise."""
    from scripts.charts import __main__ as server

    class Tab:
        url, text = "https://sheet.invented/portfolios.csv", HEADER + "AAA,Quality\n"

        def read(self):
            server.sync_portfolios()
            return server._tab

    t = Tab()

    def answer(*a, **k):
        if isinstance(t.text, Exception):
            raise t.text
        return io.BytesIO(t.text.encode("utf-8"))

    monkeypatch.setattr(server, "_tab", {"listed": None, "warnings": [], "error": "", "at": 0.0})
    monkeypatch.setattr(server, "env", lambda key: t.url)
    monkeypatch.setattr(server.urllib.request, "urlopen", answer)
    return t


def test_the_tab_is_read_from_its_address(tab):
    found = tab.read()
    assert found["listed"] == {"AAA": "Quality"} and found["error"] == "" and found["at"] > 0


def test_with_no_address_there_are_no_names_and_data_health_says_why(tab):
    tab.read()
    tab.url = ""
    found = tab.read()
    assert found["listed"] is None and "SHEET_PORTFOLIOS_CSV_URL is empty" in found["error"]


def test_an_unreadable_tab_keeps_the_last_good_names_and_says_so(tab):
    tab.read()
    tab.text = OSError("no network")
    found = tab.read()
    assert found["listed"] == {"AAA": "Quality"}
    assert "no network" in found["error"] and "The names read before are still used." in found["error"]


def test_a_tab_never_read_claims_no_earlier_names(tab):
    tab.text = OSError("no network")
    found = tab.read()
    assert found["listed"] is None and "no network" in found["error"] and "read before" not in found["error"]


def test_a_wrong_header_is_not_accepted(tab):
    tab.read()
    tab.text = "Date,Ticker,Action\n"                                               # the trades tab, say
    found = tab.read()
    assert found["listed"] == {"AAA": "Quality"} and "Ticker and Portfolio" in found["error"]


def test_a_good_reading_clears_the_error(tab):
    tab.text = OSError("no network")
    tab.read()
    tab.text = HEADER + "AAA,Growth\n"
    found = tab.read()
    assert found["listed"] == {"AAA": "Growth"} and found["error"] == ""
