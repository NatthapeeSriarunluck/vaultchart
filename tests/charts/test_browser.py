"""Which spec files `scripts.charts.browser --new` may leave out: only those that passed on exactly the same files."""
import json
import subprocess
import time

import pytest

from scripts.charts import browser
from scripts.charts.browser import SPECS, passed_files


def ran(status="expected", results=1):
    return {"status": status, "results": [{}] * results}


def report(*files, errors=()):
    """A Playwright report: (file, tests) each, with the tests inside a describe."""
    return {"suites": [{"file": name, "specs": [], "suites": [{"specs": [{"tests": tests}]}]} for name, tests in files], "errors": list(errors)}


def test_a_file_passed_when_every_test_of_it_ran_and_none_failed():
    assert passed_files(report(("a.spec.ts", [ran(), ran("skipped")]), ("b.spec.ts", [ran(), ran("unexpected")]), ("c.spec.ts", [ran("flaky", 2)]),
                               ("d.spec.ts", [ran(), ran("skipped", 0)]), ("e.spec.ts", []))) == {"a.spec.ts"}


def test_nothing_passed_in_a_run_that_broke_off():
    assert passed_files(report(("a.spec.ts", [ran()]), errors=[{"message": "out of memory"}])) == set()


class Repo:
    def __init__(self, folder):
        self.folder, self.fails, self.during, self.asked, self.browsers = folder, set(), lambda: None, [], []

    def __truediv__(self, name):
        return self.folder / name


@pytest.fixture
def repo(tmp_path, monkeypatch):
    """A repo with two specs and the speed one, where Playwright passes whatever it is asked to run except what is in `fails`."""
    files = {SPECS + "a.spec.ts": "a", SPECS + "b.spec.ts": "b", SPECS + "speed.spec.ts": "s", SPECS + "support.ts": "help", "scripts/charts/portfolio.py": "1",
             "tests/charts/fixtures/main/x.json": "{}", "wiki/page.md": "words", ".gitignore": "dist/", "scripts/charts/dist/index.html": "built"}
    for name, text in files.items():
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_text(text, encoding="utf-8")
    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    monkeypatch.setattr(browser, "ROOT", tmp_path)
    monkeypatch.setattr(browser, "CHARTS", tmp_path / "scripts/charts")
    begin = subprocess.Popen
    monkeypatch.setattr(subprocess, "Popen", lambda command, *a, **k: begin(command, *a, **k) if command[0] == "git" else Server())
    monkeypatch.setattr(browser, "wait_for", lambda url, server: None)
    made = Repo(tmp_path)

    def tested(arguments, env, report_file=None):
        names = [name for name in ("a.spec.ts", "b.spec.ts", "speed.spec.ts") if not (wanted := [a for a in arguments if a.startswith("/")]) or any(browser.re.search(w, "/" + name) for w in wanted)]
        made.asked.append(names)
        made.during()
        made.browsers.append([a for a in arguments if a.startswith("--workers")])
        if report_file:
            with open(report_file, "w", encoding="utf-8") as out:
                json.dump(report(*((n, [ran("unexpected" if n in made.fails else "expected")]) for n in names)), out)
        return int(bool(made.fails & set(names)))

    monkeypatch.setattr(browser, "tested", tested)
    return made


class Server:
    def terminate(self): pass
    def wait(self, seconds): pass


ALL = ["a.spec.ts", "b.spec.ts", "speed.spec.ts"]


def again(repo, *arguments):
    browser.main(list(arguments) or ["--new"])
    return repo.asked[-1]


def test_a_second_run_leaves_out_what_passed_but_measures_the_speed_again(repo, capsys):
    assert again(repo) == ALL
    assert again(repo) == ["speed.spec.ts"]
    assert "2 of 3 spec files have passed already" in capsys.readouterr().out


def test_without_new_everything_runs_and_is_noted(repo):
    browser.main([])
    browser.main([])
    assert repo.asked == [ALL, ALL] and again(repo) == ["speed.spec.ts"]


def test_a_file_that_failed_runs_again_and_the_run_fails(repo):
    repo.fails.add("b.spec.ts")
    assert browser.main(["--new"]) == 1
    assert browser.main(["--new"]) == 1 and repo.asked[-1] == ["b.spec.ts", "speed.spec.ts"]


def test_a_changed_spec_runs_again_alone(repo):
    again(repo)
    (repo / SPECS / "a.spec.ts").write_text("a2", encoding="utf-8")
    assert again(repo) == ["a.spec.ts", "speed.spec.ts"]


@pytest.mark.parametrize("name", [SPECS + "support.ts", "scripts/charts/portfolio.py", "tests/charts/fixtures/main/x.json", "scripts/charts/dist/index.html", "scripts/charts/new.py"])
def test_a_change_in_what_they_share_runs_all_again(repo, name):
    again(repo)
    (repo / name).write_text("other", encoding="utf-8")
    assert again(repo) == ALL


def test_a_change_elsewhere_runs_nothing_again(repo):
    again(repo)
    (repo / "wiki/page.md").write_text("other words", encoding="utf-8")
    assert again(repo) == ["speed.spec.ts"]


def test_an_edit_during_the_run_leaves_nothing_noted(repo):
    repo.during = lambda: (repo / "scripts/charts/portfolio.py").write_text("2", encoding="utf-8")
    again(repo)
    (repo / "scripts/charts/portfolio.py").write_text("1", encoding="utf-8")
    repo.during = lambda: None
    assert again(repo) == ALL


def test_a_run_of_a_part_notes_nothing(repo):
    again(repo, "/a\\.spec\\.ts$")
    assert again(repo) == ALL


def test_a_run_beside_another_gets_two_browsers_and_its_passes_are_noted_all_the_same(repo):
    with browser.slot():
        assert again(repo) == ALL
        assert again(repo) == ["speed.spec.ts"]
    assert repo.browsers == [["--workers=2"]] * 2


def test_a_pass_counts_for_a_week(repo, monkeypatch):
    again(repo)
    later = time.time() + browser.WEEK + 1
    monkeypatch.setattr(browser.time, "time", lambda: later)
    assert again(repo) == ALL
