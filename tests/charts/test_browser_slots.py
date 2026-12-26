"""At most two browser test runs at a time, over all worktrees (scripts/charts/browser.py)."""
import subprocess
import sys
from pathlib import Path

from scripts.charts import browser

ROOT = Path(__file__).resolve().parents[2]
HOLD = "import sys; from pathlib import Path; from scripts.charts.browser import slot\nwith slot(Path(sys.argv[1]), 0.05) as n: print(n, flush=True); sys.stdin.readline()"


def another(folder):
    return subprocess.Popen([sys.executable, "-c", HOLD, str(folder)], cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)


def test_the_second_run_gets_two_browsers_and_the_third_waits(tmp_path):
    first = another(tmp_path)
    assert first.stdout.readline() == "None\n"
    second = another(tmp_path)
    assert second.stdout.readline() == "2\n"
    third = another(tmp_path)
    assert "Waiting" in third.stdout.readline()
    first.communicate("\n")
    assert third.stdout.readline() == "None\n"          # it takes the place of the first
    for run in (second, third):
        run.communicate("\n")


def test_a_run_that_is_killed_leaves_no_lock_behind(tmp_path):
    first = another(tmp_path)
    first.stdout.readline()
    first.kill()
    first.communicate()
    with browser.slot(tmp_path) as browsers:
        assert browsers is None


def test_the_number_of_browsers_goes_to_playwright_unless_the_caller_chose_one(monkeypatch, tmp_path):
    given = []
    (tmp_path / "dist").mkdir()
    (tmp_path / "dist/index.html").touch()
    monkeypatch.setattr(browser, "CHARTS", tmp_path)
    monkeypatch.setattr(browser, "run", lambda extra, keys: given.append(extra) or 0)
    held = browser.slot
    monkeypatch.setattr(browser, "slot", lambda: held(tmp_path, 0.05))
    browser.main(["home.spec"])
    with held(tmp_path):
        browser.main(["home.spec"])
        browser.main(["--workers=1"])
    assert given == [["home.spec"], ["home.spec", "--workers=2"], ["--workers=1"]]
