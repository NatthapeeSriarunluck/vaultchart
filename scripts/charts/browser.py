"""Browser tests on the invented fixtures (tests/charts/fixtures). Build first: npm run build in scripts/charts/web.

Usage (from the repo root):
  scripts/py -m scripts.charts.browser [extra playwright arguments]

Starts the app on the main and the short fixture, runs `npx playwright test` against them, and stops both. Tests that failed are run once more
with a trace, for test-results/. The run has failed all the same, whatever the second time gives.
"""
import json
import os
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CHARTS = ROOT / "scripts/charts"


def free_ports(n):
    sockets = [socket.socket() for _ in range(n)]           # all held open together, so the ports differ
    for s in sockets:
        s.bind(("127.0.0.1", 0))
    ports = [s.getsockname()[1] for s in sockets]
    for s in sockets:
        s.close()
    return ports


TRACED = 20          # at most this many failures are repeated: when nearly everything fails, one trace tells as much as a thousand


def failures():
    """How many tests failed in the last run, as Playwright notes it for --last-failed."""
    try:
        return len(json.loads((CHARTS / "web/test-results/.last-run.json").read_text(encoding="utf-8"))["failedTests"])
    except (OSError, ValueError, KeyError):
        return 0


def tested(extra, env):
    """The exit code of the tests. Those that failed are repeated with a trace, unless the caller chose about traces."""
    command = [shutil.which("npx") or "npx", "playwright", "test", *extra]
    code = subprocess.run(command, cwd=CHARTS / "web", env=env).returncode
    if code and not any(a.startswith("--trace") for a in extra) and (n := failures()):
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


def main(extra):
    if not (CHARTS / "dist/index.html").is_file():
        print("Build the app first: npm run build in scripts/charts/web")
        return 1
    servers, urls = [], {}
    try:
        for name, port in zip(("main", "short"), free_ports(2)):
            urls[f"VC_{name.upper()}"] = url = f"http://127.0.0.1:{port}"
            servers.append(subprocess.Popen([sys.executable, "-m", "scripts.charts", "--port", str(port)], cwd=ROOT,
                                            env={**os.environ, "VAULTCHART_FIXTURE": str(ROOT / "tests/charts/fixtures" / name)},
                                            stdout=subprocess.DEVNULL))      # errors still show
            wait_for(url, servers[-1])
        return tested(extra, {**os.environ, **urls})
    finally:
        for server in servers:
            server.terminate()
        for server in servers:
            server.wait(10)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
