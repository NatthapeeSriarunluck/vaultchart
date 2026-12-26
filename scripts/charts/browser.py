"""Browser tests on the invented fixtures (tests/charts/fixtures). Build first: npm run build in scripts/charts/web.

Usage (from the repo root):
  scripts/py -m scripts.charts.browser [--new] [extra playwright arguments]
  At most two runs at a time, over all the worktrees of this repo: the second gets two browsers instead of four, and a third waits for its turn.

Starts the app on the main and the short fixture, runs `npx playwright test` against them, and stops both. The tests that measure how quick
the app is (tagged @alone) run after the others, with nothing beside them. Tests that failed are run once more with a trace, for test-results/.
The run has failed all the same, whatever the second time gives.
--new leaves out each spec file that has passed already on exactly what is here now: the same spec, scripts/, tests/charts/ and build. The passes
are noted in .git/vaultchart-browser-passed and count for a week, since a newer Chrome or Python is not seen. speed.spec.ts always runs: it measures this machine.
"""
import hashlib
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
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
SPECS = "scripts/charts/web/tests/browser/"
SHARED = ("scripts", "tests/charts")      # all that the app, the fixtures and the specs are made of. Too much rather than too little
ALWAYS = {"speed.spec.ts"}
WEEK = 7 * 86400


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


def one_run(extra, env, report=None):
    """The exit code of one run of Playwright. Those that failed are repeated with a trace, unless the caller chose about traces. `report` is a file for
    what Playwright says of each test. The repeat writes none: it knows only of the tests that failed."""
    command = [shutil.which("npx") or "npx", "playwright", "test", *extra]
    folder = next((a.removeprefix("--output=") for a in reversed(extra) if a.startswith("--output=")), "test-results")
    noting = (["--reporter=list,json"], {"PLAYWRIGHT_JSON_OUTPUT_NAME": str(report)}) if report else ([], {})
    code = subprocess.run([*command, *noting[0]], cwd=CHARTS / "web", env={**env, **noting[1]}).returncode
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


def tested(extra, env, report=None):
    """The exit code of all the tests. The `report` leaves out those that run alone, which are run every time anyway."""
    codes = [one_run(part, env, None if n else report) for n, part in enumerate(parts(extra))]
    return next((code for code in codes if code), 0)


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", check=True).stdout


def spec_keys():
    """{spec file: a hash of everything its result depends on}: the spec itself, and what all of them share."""
    shared, specs = hashlib.sha256(f"{sys.platform} {sys.version} {os.environ.get('CI', '')}".encode()), {}
    files = {ROOT / name for name in git("ls-files", "-z", "--cached", "--others", "--exclude-standard", *SHARED).split("\0") if name}
    files |= {p for p in (CHARTS / "dist").rglob("*") if p.name != "probe.js"}      # the gate copies probe.js there after the tests
    for path in sorted(p for p in files if p.is_file()):
        name, content = path.relative_to(ROOT).as_posix(), hashlib.sha256(path.read_bytes()).hexdigest()
        if name.startswith(SPECS) and name.endswith(".spec.ts"):
            specs[name.removeprefix(SPECS)] = content
        else:
            shared.update(f"{name} {content}\n".encode())
    return {name: hashlib.sha256(f"{shared.hexdigest()} {name} {content}".encode()).hexdigest() for name, content in specs.items()}


def notes_file():
    return Path(git("rev-parse", "--path-format=absolute", "--git-common-dir").strip()) / "vaultchart-browser-passed"


def passed_before():
    """The keys of the passes of the last week."""
    try:
        lines = [line.split() for line in notes_file().read_text(encoding="utf-8").splitlines()]
    except FileNotFoundError:
        return set()
    return {line[0] for line in lines if len(line) == 2 and line[1].isdigit() and 0 <= time.time() - int(line[1]) < WEEK}


def passed_files(report):
    """The spec files of a Playwright JSON report in which every test ran to its end and none went wrong or needed a second try."""
    def tests(suite):
        for spec in suite.get("specs", []):
            yield from spec["tests"]
        for inner in suite.get("suites", []):
            yield from tests(inner)

    good, bad = set(), set()
    for suite in report.get("suites", []):
        all_of_it = list(tests(suite))
        fine = all_of_it and all(t["results"] and t["status"] in ("expected", "skipped") for t in all_of_it)      # a test that was never begun has no results
        (good if fine else bad).add(suite["file"])
    return set() if report.get("errors") else good - bad


def main(given):
    only_new, extra = "--new" in given, [a for a in given if a != "--new"]
    if not (CHARTS / "dist/index.html").is_file():
        print("Build the app first: npm run build in scripts/charts/web")
        return 1
    with slot() as browsers:
        keys = {} if extra else spec_keys()       # with arguments of one's own it may be a part of the tests, so nothing is noted
        before = passed_before() if only_new and keys else set()
        old = sorted(name for name, key in keys.items() if key in before and name not in ALWAYS)
        if old:
            print(f"{len(old)} of {len(keys)} spec files have passed already on exactly this and are left out: {', '.join(old)}", flush=True)
            extra = [f"/{re.escape(name)}$" for name in sorted(set(keys) - set(old))]
        chosen = any(a.startswith(("--workers", "-j")) for a in extra)
        return run([*extra, f"--workers={browsers}"] if browsers and not chosen else extra, keys)


def run(extra, keys):
    """The exit code of the tests. The spec files in `keys` that pass are noted under their key."""
    servers, urls = [], {}
    try:
        for name, port in zip(("main", "short"), free_ports(2)):
            urls[f"VC_{name.upper()}"] = url = f"http://127.0.0.1:{port}"
            servers.append(subprocess.Popen([sys.executable, "-m", "scripts.charts", "--port", str(port)], cwd=ROOT,
                                            env={**os.environ, "VAULTCHART_FIXTURE": str(ROOT / "tests/charts/fixtures" / name)},
                                            stdout=subprocess.DEVNULL))      # errors still show
            wait_for(url, servers[-1])
        env = {**os.environ, **urls}
        if not keys:
            return tested(extra, env)
        with tempfile.TemporaryDirectory() as folder:
            report = Path(folder) / "report.json"
            code = tested(extra, env, report)
            if report.is_file() and spec_keys() == keys:      # nothing was edited meanwhile
                now = int(time.time())
                with open(notes_file(), "a", encoding="utf-8") as notes:
                    notes.writelines(f"{keys[name]} {now}\n" for name in sorted(passed_files(json.loads(report.read_text(encoding="utf-8")))) if name in keys)
        return code
    finally:
        for server in servers:
            server.terminate()
        for server in servers:
            server.wait(10)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
