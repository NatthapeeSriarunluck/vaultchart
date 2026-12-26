import pytest

from scripts.charts.zones import atr, zones


def bars(closes, spread=1.0):
    """Daily bars around a list of closes: high and low sit `spread` either side."""
    return [c + spread for c in closes], [c - spread for c in closes], list(closes)


def vee(low, start=100, n=12):
    """A fall to `low` and a climb back, so the bar at the bottom is a clear swing low."""
    step = (start - low) / n
    return [start - step * i for i in range(n + 1)] + [low + step * i for i in range(1, n + 1)]


def test_atr_is_seeded_with_a_simple_average_then_smoothed():
    h, l, c = bars([10] * 5, spread=1)                   # every true range is 2
    assert atr(h, l, c, n=3) == [None, None, 2, 2, 2]


def test_a_swing_low_makes_a_demand_zone_above_it():
    h, l, c = bars([100] * 60 + vee(80))
    demand, supply = zones(h, l, c, swing=5)
    assert len(demand) == 1 and demand[0]["bottom"] == 79            # the low of the bottom bar
    assert demand[0]["top"] > demand[0]["bottom"]
    assert demand[0]["poi"] == pytest.approx((demand[0]["top"] + demand[0]["bottom"]) / 2)


def test_a_close_below_a_demand_zone_breaks_it():
    closes = [100] * 60 + vee(80)
    h, l, c = bars(closes + [95, 90, 85, 78, 77])       # falls back through the zone and closes under 79
    assert zones(h, l, c, swing=5)[0] == []
