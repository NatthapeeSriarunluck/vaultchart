"""Browser tests on the invented fixtures (tests/charts/fixtures). Build first: npm run build in scripts/charts/web.

Usage (from the repo root):
  scripts/py -m scripts.charts.browser [extra playwright arguments]
  At most two runs at a time, over all the worktrees of this repo: the second gets two browsers instead of four, and a third waits for its turn.

Starts the app on the main and the short fixture, runs `npx playwright test` against them, and stops both. The tests that measure how quick
the app is (tagged @alone) run after the others, with nothing beside them. Tests that failed are run once more with a trace, for test-results/.
The run has failed all the same, whatever the second time gives.
"""
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
from contextlib import contextmanager
from pathlib import Path

try:
    import fcntl
except ImportError:          # Windows
    fcntl = None
    import msvcrt

ROOT = Path(__file__).resolve().parents[2]
CHARTS = ROOT / "scripts/charts"


SLOTS = (None, 2)          # browsers for the first run (none: as playwright.config.ts says, which is 4) and for a second beside it. Six is what the machine takes


def locked(file):
    """Whether this process now holds the file. The system lets go of it when the process ends, however it ends."""
    try:
        if fcntl:
            fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        else:
            msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1)
        return True
    except OSError:
        return False


@contextmanager
def slot(folder=None, every=2):
    """Waits until fewer than two runs are going on, and gives the number of browsers for this one."""
    folder = folder or Path(subprocess.run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip())
    files = [open(folder / f"vaultchart-browser-{n}.lock", "a") for n in range(len(SLOTS))]
    try:
        said = False
        while (free := next((n for n, file in enumerate(files) if locked(file)), None)) is None:
            if not said:
                print("Two browser test runs are going on already. Waiting for one to end.", flush=True)
                said = True
            time.sleep(every)
        yield SLOTS[free]
    finally:
        for file in files:
            file.close()


def free_ports(n):
    sockets = [socket.socket() for _ in range(n)]           # all held open together, so the ports differ
    for s in sockets:
        s.bind(("127.0.0.1", 0))
    ports = [s.getsockname()[1] for s in sockets]
    for s in sockets:
        s.close()
    return ports


TRACED = 20          # at most this many failures are repeated: when nearly everything fails, one trace tells as much as a thousand


def failures(folder="test-results"):
    """How many tests failed in the last run with this output folder, as Playwright notes it there for --last-failed."""
    try:
        return len(json.loads((CHARTS / "web" / folder / ".last-run.json").read_text(encoding="utf-8"))["failedTests"])
    except (OSError, ValueError, KeyError):
        return 0


def tested(extra, env):
    """The exit code of the tests. Those that failed are repeated with a trace, unless the caller chose about traces."""
    command = [shutil.which("npx") or "npx", "playwright", "test", *extra]
    folder = next((a.removeprefix("--output=") for a in reversed(extra) if a.startswith("--output=")), "test-results")
    code = subprocess.run(command, cwd=CHARTS / "web", env=env).returncode
    if code and not any(a.startswith("--trace") for a in extra) and (n := failures(folder)):
        print(f"\n{n} failed. Running up to {TRACED} of them once more, with a trace. This does not change the result.", flush=True)
        subprocess.run([*command, "--last-failed", "--trace=on", f"--max-failures={TRACED}"], cwd=CHARTS / "web", env=env)
    return code


def wait_for(url, server):
    for _ in range(300):
        if server.poll() is not None:
            break
        try:
            urllib.request.urlopen(url + "/api/fixture", timeout=5).close()
            return
        except OSError:
            time.sleep(0.1)
    raise RuntimeError(f"the fixture server at {url} did not start")


def parts(extra):
    """The arguments of each run of Playwright. Who asks for tests by title or line gets just those, in one run."""
    if any(a.startswith(("-g", "--grep")) or re.search(r":\d+$", a) for a in extra):
        return [extra]
    # A file, or a shard, may have no @alone. Playwright empties its folder first, so the second run has one of its own: the traces of the first must stay.
    alone = ["--grep=@alone", "--workers=1", "--pass-with-no-tests", "--output=test-results/alone"]
    return [[*extra, "--grep-invert=@alone"], [*extra, *alone]]


def main(extra):
    if not (CHARTS / "dist/index.html").is_file():
        print("Build the app first: npm run build in scripts/charts/web")
        return 1
    with slot() as browsers:
        chosen = any(a.startswith(("--workers", "-j")) for a in extra)
        return run([*extra, f"--workers={browsers}"] if browsers and not chosen else extra)


def run(extra):
    servers, urls = [], {}
    try:
        for name, port in zip(("main", "short"), free_ports(2)):
            urls[f"VC_{name.upper()}"] = url = f"http://127.0.0.1:{port}"
            servers.append(subprocess.Popen([sys.executable, "-m", "scripts.charts", "--port", str(port)], cwd=ROOT,
                                            env={**os.environ, "VAULTCHART_FIXTURE": str(ROOT / "tests/charts/fixtures" / name)},
                                            stdout=subprocess.DEVNULL))      # errors still show
            wait_for(url, servers[-1])
        codes = [tested(part, {**os.environ, **urls}) for part in parts(extra)]
        return next((code for code in codes if code), 0)
    finally:
        for server in servers:
            server.terminate()
        for server in servers:
            server.wait(10)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
