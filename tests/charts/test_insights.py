"""Checks concentration, correlation and expected dividends on small hand-worked cases."""
from datetime import date, timedelta

import pytest

from tests.charts.test_portfolio import answer, prices, trade
from scripts.charts.insights import a_year_on, concentration, correlation, next_months, payers


def test_concentration():
    even = concentration({"A": 25, "B": 25, "C": 25, "D": 25})
    assert even["effective"] == pytest.approx(4) and even["top1"] == pytest.approx(0.25) and even["top3"] == pytest.approx(0.75)
    lopsided = concentration({"A": 90, "B": 10, "C": 0})
    assert lopsided["holdings"] == 2 and lopsided["largest"] == "A" and lopsided["effective"] == pytest.approx(1 / (0.81 + 0.01))
    assert concentration({}) is None


def test_correlation_of_identical_opposite_and_too_short_series():
    days = [(date(2026, 1, 1) + timedelta(days=i)).isoformat() for i in range(60)]
    up = {d: 100 * (1.01 if i % 2 else 0.99) ** 1 * (1 + i / 100) for i, d in enumerate(days)}
    same = {d: v * 3 for d, v in up.items()}                     # same returns, different price level
    r = correlation({"A": up, "B": same})
    assert r["matrix"][0][1] == pytest.approx(1.0) and r["average"] == pytest.approx(1.0) and r["days"] == 59
    wobble = {d: 100 + (5 if i % 2 else -5) for i, d in enumerate(days)}
    mirror = {d: 100 - (5 if i % 2 else -5) for i, d in enumerate(days)}
    assert correlation({"A": wobble, "B": mirror})["matrix"][0][1] < -0.9
    assert correlation({"A": dict(list(up.items())[:10]), "B": same}) is None
    assert correlation({"A": up}) is None
    assert correlation({"A": {**wobble, days[20]: 0}, "B": mirror})["days"] == 58                 # a price of 0 is no price to measure a change from


def test_a_company_held_as_a_share_and_as_a_receipt_is_measured_on_the_larger_of_the_two():
    days = [(date(2025, 6, 1) + timedelta(days=i)).isoformat() for i in range(300)]
    up, down = ({d: 100 + sign * (5 if i % 2 else -5) for i, d in enumerate(days)} for sign in (1, -1))
    hist = {"AAPL": prices(up), "KO": prices(up), "AAPL80.BK": prices(down, "THB")}
    a = answer([trade(days[0], "AAPL", "BUY", 10, 95), trade(days[0], "KO", "BUY", 5, 95), trade(days[0], "AAPL80.BK", "BUY", 1, 105, currency="THB")], hist, fx={days[0]: 30.0})
    assert sorted(a["correlation"]["labels"]) == ["AAPL", "KO"]
    assert a["correlation"]["matrix"][0][1] == pytest.approx(1.0)


def test_expected_dividends_repeat_the_last_twelve_months():
    hist = {"AAA": {"currency": "USD", "divs": [("2025-01-10", 9.0), ("2026-03-01", 0.5), ("2026-09-01", 0.5)]}, "BBB": {"currency": "USD", "divs": []}}
    (row,) = payers({"AAA": 10, "BBB": 5}, hist, "2026-11-25", lambda currency: 30.0)     # BBB pays nothing; the old 9.00 is ignored
    assert row["per_share"] == pytest.approx(1.0) and len(row["due"]) == 2 and row["last_paid"] == "2026-09-01"
    assert row["annual"] == pytest.approx(10 * 1.0 * 30)
    assert row["due"] == [("2027-03-01", pytest.approx(150)), ("2027-09-01", pytest.approx(150))]


def test_a_payment_on_29_february_is_due_on_the_28th():
    assert a_year_on("2024-02-29") == "2025-02-28" and a_year_on("2024-03-05") == "2025-03-05"


def test_the_twelve_months_start_with_this_one():
    months = next_months("2026-12-22")
    assert len(months) == 12 and (months[0], months[1], months[-1]) == ("2026-12", "2027-01", "2027-11")
