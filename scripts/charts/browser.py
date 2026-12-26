"""Browser tests on the invented fixtures (tests/charts/fixtures). Build first: npm run build in scripts/charts/web.

Usage (from the repo root):
  scripts/py -m scripts.charts.browser [--new] [extra playwright arguments]

Starts the app on the main and the short fixture, runs `npx playwright test` against them, and stops both.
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
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CHARTS = ROOT / "scripts/charts"
SPECS = "scripts/charts/web/tests/browser/"
SHARED = ("scripts", "tests/charts")      # all that the app, the fixtures and the specs are made of. Too much rather than too little
ALWAYS = {"speed.spec.ts"}
WEEK = 7 * 86400


def free_ports(n):
    sockets = [socket.socket() for _ in range(n)]           # all held open together, so the ports differ
    for s in sockets:
        s.bind(("127.0.0.1", 0))
    ports = [s.getsockname()[1] for s in sockets]
    for s in sockets:
        s.close()
    return ports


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


def playwright(arguments, urls):
    npx = shutil.which("npx") or "npx"
    return subprocess.run([npx, "playwright", "test", *arguments], cwd=CHARTS / "web", env={**os.environ, **urls}).returncode


def main(given):
    only_new, extra = "--new" in given, [a for a in given if a != "--new"]
    if not (CHARTS / "dist/index.html").is_file():
        print("Build the app first: npm run build in scripts/charts/web")
        return 1
    keys = {} if extra else spec_keys()       # with arguments of one's own it may be a part of the tests, so nothing is noted
    if only_new and not extra:
        before = passed_before()
        old = sorted(name for name, key in keys.items() if key in before and name not in ALWAYS)
        if old:
            print(f"{len(old)} of {len(keys)} spec files have passed already on exactly this and are left out: {', '.join(old)}", flush=True)
            extra = [f"/{re.escape(name)}$" for name in sorted(set(keys) - set(old))]
    servers, urls = [], {}
    try:
        for name, port in zip(("main", "short"), free_ports(2)):
            urls[f"VC_{name.upper()}"] = url = f"http://127.0.0.1:{port}"
            servers.append(subprocess.Popen([sys.executable, "-m", "scripts.charts", "--port", str(port)], cwd=ROOT,
                                            env={**os.environ, "VAULTCHART_FIXTURE": str(ROOT / "tests/charts/fixtures" / name)},
                                            stdout=subprocess.DEVNULL))      # errors still show
            wait_for(url, servers[-1])
        if not keys:
            return playwright(extra, urls)
        with tempfile.TemporaryDirectory() as folder:
            report = Path(folder) / "report.json"
            code = playwright([*extra, "--reporter=list,json"], {**urls, "PLAYWRIGHT_JSON_OUTPUT_NAME": str(report)})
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
