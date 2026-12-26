"""What the browser tests run beside: the timings need a quiet machine."""
import pytest

from scripts.charts import browser
from scripts.charts.browser import parts


@pytest.mark.parametrize("extra", [[], ["speed.spec.ts"], ["--shard", "2/6"]])
def test_the_timings_run_after_the_others_with_nothing_beside_them(extra):
    others, alone = parts(extra)
    assert others == [*extra, "--grep-invert=@alone"]
    assert alone[:len(extra)] == extra and {"--grep=@alone", "--workers=1", "--output=test-results/alone"} <= set(alone)


@pytest.mark.parametrize("extra", [["-g", "a change of page"], ["--grep=quick"], ["speed.spec.ts:124"]])
def test_tests_asked_for_by_title_or_line_run_as_asked(extra):
    assert parts(extra) == [extra]


@pytest.mark.parametrize("codes, code", [([0, 0], 0), ([1, 0], 1), ([0, 1], 1), ([-9, 0], -9)])
def test_a_failure_in_either_run_fails_all_and_the_report_is_of_the_first(monkeypatch, codes, code):
    reports, left = [], list(codes)
    monkeypatch.setattr(browser, "one_run", lambda extra, env, report=None: reports.append(report) or left.pop(0))
    assert browser.tested([], {}, "report.json") == code
    assert reports == ["report.json", None]
