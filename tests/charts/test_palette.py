"""The colours of the app can be read and told apart, and the committed report says what the script says now."""
import pytest

from scripts.charts import palette

CSS = palette.TOKENS.read_text(encoding="utf-8")
# From the test data of Sharma, Wu and Dalal 2005: pairs that catch the usual mistakes with hue and chroma.
PAIRS = [((50, 2.6772, -79.7751), (50, 0, -82.7485), 2.0425), ((50, 2.49, -.001), (50, -2.49, .0011), 7.2195), ((50, 2.5, 0), (73, 25, -18), 27.1492),
         ((50, 0, 0), (50, -1, 2), 2.3669), ((2.0776, .0795, -1.1350), (.9033, -.0636, -.5514), .9082)]


@pytest.mark.parametrize("one, two, expected", PAIRS)
def test_the_colour_difference_is_ciede2000(one, two, expected):
    assert palette.difference(one, two) == pytest.approx(expected, abs=1e-4) == palette.difference(two, one)


def test_contrast_is_that_of_wcag():
    assert palette.contrast("#000000", "#FFFFFF") == pytest.approx(21) and palette.contrast("#777777", "#FFFFFF") == pytest.approx(4.48, abs=.01)


@pytest.mark.parametrize("look", ["dark", "light"])
def test_every_colour_can_be_read_and_told_apart(look):
    assert palette.problems(palette.themes(CSS)[look]) == []


def test_colours_that_are_too_close_or_too_faint_are_named():
    colours = palette.themes(CSS)["dark"]
    assert any("up and c3" in p or "c3 and up" in p for p in palette.problems({**colours, "c3": colours["up"]}))
    assert any(p.startswith("dim on panel: contrast") for p in palette.problems({**colours, "dim": "#33363b"}))


def test_text_on_a_strong_tile_is_checked_as_the_browser_mixes_it():
    assert palette.mixed("#FF0000", "#0000FF", 25) == "#4000BF" and len(palette.strengths()) == 5
    colours = palette.themes(CSS)["dark"]
    assert any(p.startswith("ink on 52% up: contrast") for p in palette.problems({**colours, "up": "#FFFFFF"}))


def test_the_committed_report_is_up_to_date():
    assert palette.REPORT.read_text(encoding="utf-8") == palette.report(CSS), "run scripts/py -m scripts.charts.palette"
