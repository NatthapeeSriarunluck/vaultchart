import copy
from datetime import date

import pytest

from scripts.thesis import buy_models, fired, load, prices, verdict

DATA = {"exit_by": "2027-01-30", "legacy_deadline": "2027-12-01"}
TODAY = date(2026, 12, 1)


def b(kind="hard", values=(), op="<", value=5, periods=1):
    return {"type": kind, "measure": "m", "op": op, "value": value, "periods": periods,
            "readings": [{"value": v} for v in values]}


def stock(**k):
    s = {"thesis": "x", "circle": True, "power": "Shown", "lasting": True, "difference": True,
         "memo_date": "2026-11-20", "breakers": [b(values=[6])]}
    return {**s, **k}


def act(s, price=50, buy=52, today=TODAY):
    return verdict(s, DATA, price, buy, today)[0]


@pytest.mark.parametrize("values,periods,expect", [([], 1, None), ([4], 1, True), ([5], 1, False), ([4], 2, None),
                                                   ([4, 4], 2, True), ([4, 6], 2, False), ([6, 4], 2, False), ([4, 6, 4, 4], 2, True)])
def test_fired_needs_consecutive_breaches(values, periods, expect):
    assert fired(b(values=values, periods=periods)) is expect


def test_above_breaker():
    assert fired(b(values=[6], op=">")) is True and fired(b(values=[5], op=">")) is False


def test_buy_only_when_all_five_questions_are_answered():
    assert act(stock()) == "BUY"
    for k, v in dict(power="Unproven", lasting=False, difference=False, memo_date="2026-08-01", breakers=[]).items():
        assert act(stock(**{k: v})) == "HOLD", k
    assert act(stock(), price=53) == "HOLD"
    assert act(stock(), price=None) == "HOLD"


def test_sell_rules():
    assert act(stock(breakers=[b(values=[4])])) == "SELL"
    assert act(stock(power="Contradicted")) == "SELL"
    one, two = [b("soft", [4])], [b("soft", [4]), b("soft", [4])]
    assert act(stock(breakers=one)) == "REVIEW" and act(stock(breakers=two)) == "SELL"
    assert act(stock(thesis="")) == "EXIT-BY" and act(stock(thesis=""), today=date(2027, 1, 31)) == "SELL"
    assert act(stock(circle=False)) == "EXIT-BY"
    assert act(stock(power="Unproven"), today=date(2027, 12, 1)) == "SELL"


@pytest.mark.parametrize("price", [0.01, 10, 52.01, 1e6])
def test_price_never_causes_a_sale(price):
    assert act(stock(), price=price) in ("BUY", "HOLD")


def test_no_breaker_is_a_share_price():
    for t, s in load()["stocks"].items():
        for x in s["breakers"]:
            assert "share price" not in x["measure"].lower() and "stock price" not in x["measure"].lower(), t
            if x["op"] == "event":
                assert all(isinstance(r["value"], bool) and r["source"] for r in x["readings"]), t
            else:
                assert x["op"] in "<>" and x["periods"] >= 1


def event(values=(), kind="hard", **k):
    return {"type": kind, "measure": "It happened", "op": "event", "readings": [{"value": v} for v in values], **k}


@pytest.mark.parametrize("values,expect", [([], None), ([False], False), ([False, True], True), ([True, False], True)])
def test_event_fires_once_and_stays_fired(values, expect):
    assert fired(event(values)) is expect


def test_event_drives_the_verdict_only_after_it_is_accepted():
    assert act(stock(breakers=[event([True])])) == "SELL"
    assert act(stock(breakers=[event([True], "soft")])) == "REVIEW"
    assert act(stock(breakers=[b(values=[6]), event([True], draft=True)])) == "BUY"


# ---------- the price beside the buy price ----------
SEGMENT = {"base": 100.0, "growth": [0.1] * 5, "margin": 0.2}
MODEL = {"method": "eps_multiple", "r": 0.1, "shares": 10.0, "share_growth": 0.0,
         "scenarios": [{"segments": [SEGMENT], "multiple": m, "net_cash": 0.0} for m in (10, 20, 30)]}


def test_the_caller_chooses_the_price_and_the_model_gives_the_buy_price():
    # year-5 earnings 100 x 1.1^5 x 0.2 = 32.21; base case 32.21 x 20 / 10 = 64.42 a share, worth paying 64.42 / 1.15^5 = 32.03 for 15% a year;
    # 2:1 price: (bull 96.63 + 2 x bear 32.21) / 1.1^5 / 3 = 33.33. The lower one counts.
    got = prices("X", {"X": MODEL}, lambda t: {"X": 25.0}[t])
    assert got[:3] == (25.0, pytest.approx(32.03, abs=0.005), "ok") and got.why == ""


def test_no_model_or_a_midcycle_one_is_normal_and_asks_for_no_price():
    def asked(t):
        raise AssertionError("no price is needed")
    assert prices("Y", {"X": MODEL}, asked) == prices("X", {"X": {**MODEL, "method": "midcycle"}}, asked) == (None, None, "no_model", "")


def nothing(t):
    raise LookupError("Yahoo has no answer")


@pytest.mark.parametrize("price_of, why", [(nothing, "Yahoo has no answer"), (lambda t: None, "no price")])
def test_a_price_that_cannot_be_read_is_failed_and_never_a_pass(price_of, why):
    got = prices("X", {"X": MODEL}, price_of)
    assert got == (None, None, "failed", why) and act(stock(), got.price, got.buy) == "HOLD"


@pytest.mark.parametrize("model", [{"method": "eps_multiple"}, {"name": "X"}])
def test_a_broken_model_is_failed_too(model):
    assert prices("X", {"X": model}, lambda t: 25.0).status == "failed"


def test_buy_models_are_those_of_the_holdings_and_of_the_watchlist():
    from scripts import valuation
    held, watched = (set(valuation.load(valuation.HERE / f)["stocks"]) for f in ("assumptions.json", "watchlist.json"))
    assert set(buy_models()) == held | watched


def test_the_command_line_keeps_the_live_price(monkeypatch, capsys):
    from scripts.thesis import __main__ as line
    monkeypatch.setattr(line, "live_price", lambda t: 123.45)
    monkeypatch.setattr(line.sys, "argv", ["thesis", "AAPL"])
    line.main()
    assert "Price 123.45, buy price " in capsys.readouterr().out
    monkeypatch.setattr(line, "live_price", nothing)
    line.main()
    out, err = capsys.readouterr()
    assert "Price" not in out and err == "AAPL: no price (Yahoo has no answer)\n"
