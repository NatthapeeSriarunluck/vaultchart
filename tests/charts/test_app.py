"""The desktop app reinstalls packages when the lock file is newer than what is installed. No npm is run."""
import os
from subprocess import CompletedProcess

import pytest

from scripts.charts import app


def write(path, at):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("{}", encoding="utf-8")
    os.utime(path, (at, at))


@pytest.fixture
def web(tmp_path, monkeypatch):
    monkeypatch.setattr(app, "WEB", tmp_path)
    monkeypatch.setattr(app, "npm", lambda: "npm")
    write(tmp_path / "package-lock.json", 2000)
    return tmp_path


@pytest.mark.parametrize("installed, commands", [(None, [["npm", "ci"]]), (1000, [["npm", "install", "--no-save"]]), (3000, [])],
                         ids=["no node_modules", "older install", "up-to-date install"])
def test_packages_are_installed_only_when_needed(web, monkeypatch, installed, commands):
    ran = []
    monkeypatch.setattr(app.subprocess, "run", lambda command, **kwargs: ran.append(command) or CompletedProcess(command, 0))
    if installed:
        write(web / "node_modules/.package-lock.json", installed)
    app.update_packages()
    assert ran == commands


def test_a_failed_install_is_said_and_does_not_stop_the_app(web, monkeypatch, capsys):
    monkeypatch.setattr(app.subprocess, "run", lambda command, **kwargs: CompletedProcess(command, 1))
    app.update_packages()
    assert "could not be installed" in capsys.readouterr().out


def test_a_newer_lock_file_makes_the_build_stale(web, monkeypatch):
    monkeypatch.setattr(app, "DIST_INDEX", web / "dist/index.html")
    write(web / "dist/index.html", 3000)
    assert not app.stale()
    write(web / "package-lock.json", 4000)
    assert app.stale()


@pytest.fixture
def opened(tmp_path, monkeypatch):
    """What the app would run and install, with nothing run, installed or written outside the test's own folder."""
    did = {"commands": [], "installed": [], "vite": 0}

    class Window:
        def wait(self):
            pass

        def terminate(self):
            did["stopped"] = True

    monkeypatch.setattr(app, "HOME", tmp_path / "home")
    monkeypatch.setattr(app, "PROFILE", tmp_path / "home/browser-profile")
    monkeypatch.setattr(app, "find_browser", lambda: "a-browser")
    monkeypatch.setattr(app, "running", lambda port: True)
    monkeypatch.setattr(app, "rebuild", lambda: did["commands"].append("rebuild"))
    monkeypatch.setattr(app, "install", did["installed"].append)
    monkeypatch.setattr(app, "start_vite", lambda: did.update(vite=1) or Window())
    monkeypatch.setattr(app.os, "chdir", lambda path: None)
    monkeypatch.setattr(app.subprocess, "Popen", lambda command, **kwargs: did["commands"].append(command) or Window())

    def run(*words):
        monkeypatch.setattr(app.sys, "argv", ["app", *words])
        app.main()
        return did
    return run


def test_it_opens_in_a_window_of_its_own_with_its_own_profile(opened, tmp_path):
    rebuild, command = opened("--port", "9000")["commands"]
    assert rebuild == "rebuild"
    assert command[:4] == ["a-browser", "--app=http://127.0.0.1:9000/", f"--user-data-dir={tmp_path / 'home/browser-profile'}", "--window-size=1480,920"]


def test_dev_opens_the_server_of_vite_and_stops_it_with_the_window(opened):
    did = opened("--dev")
    [command] = did["commands"]                      # and nothing is built
    assert command[1] == f"--app=http://127.0.0.1:{app.DEV_PORT}/" and did["vite"] and did["stopped"]


def test_install_adds_the_shortcut_and_opens_the_app(opened):
    did = opened("--install")
    assert did["installed"] == ["a-browser"] and len(did["commands"]) == 2
