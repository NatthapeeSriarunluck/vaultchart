"""What the browser tests run beside: the timings need a quiet machine."""
import pytest

from scripts.charts.browser import parts


@pytest.mark.parametrize("extra", [[], ["speed.spec.ts"], ["--shard", "2/6"]])
def test_the_timings_run_after_the_others_with_nothing_beside_them(extra):
    others, alone = parts(extra)
    assert others == [*extra, "--grep-invert=@alone"]
    assert alone[:len(extra)] == extra and {"--grep=@alone", "--workers=1", "--output=test-results/alone"} <= set(alone)


@pytest.mark.parametrize("extra", [["-g", "a change of page"], ["--grep=quick"], ["speed.spec.ts:124"]])
def test_tests_asked_for_by_title_or_line_run_as_asked(extra):
    assert parts(extra) == [extra]
