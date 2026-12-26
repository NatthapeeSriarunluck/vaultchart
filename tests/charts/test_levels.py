from scripts.charts.levels import candidates, pick


def test_pick_merges_close_levels_and_keeps_three_that_are_spaced_out():
    found = [(98, "a"), (96, "b"), (95.5, "c"), (90, "d"), (80, "e"), (70, "f"), (40, "too deep"), (120, "above the price")]
    got = pick(100, found)
    assert [round(g["price"], 1) for g in got] == [98, 90, 80]
    assert got[0]["reasons"] == ["a", "b", "c"]          # 96 and 95.5 are within 3% of the level above them
    assert all(g["price"] < 100 for g in got)


def test_pick_skips_a_level_that_is_too_close_to_the_one_before():
    got = pick(100, [(99, "a"), (95.5, "b"), (90, "c")])
    assert [g["price"] for g in got] == [99, 90]         # 95.5 is its own level but under 5% below 99


def test_candidates_include_model_prices_and_averages_below_the_price_only():
    daily = [{"h": 101, "l": 99, "c": 100}] * 260
    weekly = [{"h": 81, "l": 79, "c": 80}] * 210
    found = dict((why, lv) for lv, why in candidates(100.5, daily, weekly, model=[(90, "model fair value"), (150, "model bull case")]))
    assert found["model fair value"] == 90 and "model bull case" not in found
    assert found["200-day average"] == 100 and found["200-week average"] == 80 and found["50-week average"] == 80
