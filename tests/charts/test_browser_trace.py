"""Failed browser tests are repeated with a trace, and the run has failed all the same (scripts/charts/browser.py). Playwright is made up here."""
import json
import subprocess

import pytest

from scripts.charts import browser


@pytest.fixture
def runs(monkeypatch, tmp_path):
    """The arguments of every run. The first one fails with the tests that `runs.failed` names, a second one passes."""
    class Runs(list):
        failed = ["a", "b"]

    done = Runs()
    done.reports = []
    (tmp_path / "web/test-results").mkdir(parents=True)

    def run(command, env, **_):
        done.append(command[command.index("test") + 1:])
        done.reports.append(env.get("PLAYWRIGHT_JSON_OUTPUT_NAME"))
        first = len(done) == 1
        (tmp_path / "web/test-results/.last-run.json").write_text(json.dumps({"failedTests": done.failed if first else []}))
        return subprocess.CompletedProcess(command, 1 if first and done.failed is not None else 0)

    monkeypatch.setattr(browser, "CHARTS", tmp_path)
    monkeypatch.setattr(browser.subprocess, "run", run)
    return done


def test_what_failed_is_repeated_with_a_trace_and_the_run_still_fails(runs):
    assert browser.one_run(["home.spec"], {}) == 1
    assert runs == [["home.spec"], ["home.spec", "--last-failed", "--trace=on", "--max-failures=20"]]


def test_the_repeat_leaves_the_report_of_the_first_run_alone(runs):
    assert browser.one_run([], {}, "report.json") == 1
    assert runs == [["--reporter=list,json"], ["--last-failed", "--trace=on", "--max-failures=20"]] and runs.reports == ["report.json", None]


def test_a_run_that_passes_is_not_repeated(runs):
    runs.failed = None
    assert browser.one_run([], {}) == 0 and runs == [[]]


def test_a_run_that_broke_before_any_test_is_not_repeated(runs):
    runs.failed = []
    assert browser.one_run([], {}) == 1 and runs == [[]]


def test_a_caller_who_chose_about_traces_gets_one_run(runs):
    assert browser.one_run(["--trace", "off"], {}) == 1 and runs == [["--trace", "off"]]
