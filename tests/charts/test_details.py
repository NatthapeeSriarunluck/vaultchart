"""/api/details: what Yahoo says of a company, and the difference between what it does not know and what could not be read. Everything here is invented."""
import io
import json
import threading
import urllib.error

import pytest

from scripts.charts import details

FULL = {"price": {"longName": "Invented Inc.", "exchangeName": "NMS", "marketCap": {"raw": 5e9}, "currency": "USD"}, "summaryDetail": {"trailingPE": {"raw": 20.0}, "forwardPE": {"raw": 18.0}},
        "financialData": {"revenueGrowth": {"raw": 0.1}, "recommendationKey": "strong_buy", "financialCurrency": "DKK"}}


@pytest.fixture
def yahoo(monkeypatch):
    """Set `yahoo["says"]` to quoteSummary's answer, or to what goes wrong when it is asked."""
    said = {}

    def get(opener, url):
        if "quoteSummary" not in url:
            return "{}"
        if isinstance(said["says"], Exception):
            raise said["says"]
        return json.dumps({"quoteSummary": {"result": [said["says"]], "error": None}})

    monkeypatch.setattr(details, "_get", get)
    monkeypatch.setattr(details, "_open_session", lambda: (None, "crumb"))
    return said


def test_the_currency_of_the_market_value_and_that_of_the_accounts_are_given(yahoo):
    yahoo["says"] = FULL
    a = details.details("AAA")
    assert (a["market_cap"], a["currency"], a["reports_in"], a["pe"], a["forward_pe"], a["growth"], a["consensus"]) == (5e9, "USD", "DKK", 20.0, 18.0, 0.1, "strong buy")
    assert "partial" not in a


def test_what_yahoo_leaves_out_is_not_known(yahoo):
    yahoo["says"] = {"price": {"longName": "Invented coin"}}
    a = details.details("AAA-USD")
    assert (a["name"], a["currency"], a["reports_in"], a["market_cap"], a["earnings"]) == ("Invented coin", "", "", None, None)


def test_a_symbol_that_yahoo_does_not_know_was_read_and_has_nothing(yahoo):
    yahoo["says"] = urllib.error.HTTPError("https://invented", 404, "Not Found", None, io.BytesIO(b""))
    assert details.details("AAA.BKFUND") == {"symbol": "AAA.BKFUND", "valuation": [], "news": []}


@pytest.mark.parametrize("wrong", [urllib.error.HTTPError("https://invented", 401, "Unauthorized", None, io.BytesIO(b"")), TimeoutError()])
def test_an_answer_that_did_not_come_is_said_to_be_partial(yahoo, wrong):
    yahoo["says"] = wrong
    assert details.details("AAA")["partial"] is True


def test_the_three_sources_are_read_side_by_side(monkeypatch):
    together = threading.Barrier(3, timeout=5)      # no answer is given until all three have been asked
    ratios = "<table><tr><td>PE Ratio</td>" + "<td>10</td>" * 9 + "</tr></table>"
    news = {"news": [{"title": "Invented news", "link": "https://invented", "relatedTickers": ["AAA"]}]}

    def get(opener, url):
        together.wait()
        if "quoteSummary" in url:
            return json.dumps({"quoteSummary": {"result": [FULL], "error": None}})
        return ratios if "stockanalysis" in url else json.dumps(news)

    monkeypatch.setattr(details, "_get", get)
    monkeypatch.setattr(details, "_open_session", lambda: (None, "crumb"))
    a = details.details("AAA")
    assert "partial" not in a
    assert (a["name"], [v["now"] for v in a["valuation"]], [n["title"] for n in a["news"]]) == ("Invented Inc.", [10.0], ["Invented news"])


@pytest.mark.parametrize("site, name", [("stockanalysis", "valuation"), ("/v1/finance/search", "news")])
def test_multiples_and_headlines_that_could_not_be_read_are_named_and_a_company_without_them_is_not(yahoo, monkeypatch, site, name):
    yahoo["says"], real = FULL, details._get

    def get(error):
        def ask(opener, url):
            if site in url:
                raise error
            return real(opener, url)
        return ask

    monkeypatch.setattr(details, "_get", get(TimeoutError()))
    a = details.details("AAA")
    assert (a["unread"], a[name]) == ([name], []) and "partial" not in a
    if name == "valuation":
        monkeypatch.setattr(details, "_get", get(urllib.error.HTTPError("https://invented", 404, "Not Found", None, io.BytesIO(b""))))      # it lists no such share
        assert "unread" not in details.details("AAA")
