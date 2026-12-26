"""Browser tests on the invented fixtures (tests/charts/fixtures). Build first: npm run build in scripts/charts/web.

Usage (from the repo root):
  scripts/py -m scripts.charts.browser [extra playwright arguments]

Starts the app on the main and the short fixture, runs `npx playwright test` against them, and stops both. The tests that measure how quick
the app is (tagged @alone) run after the others, with nothing beside them.
"""
import os
import re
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
    servers, urls = [], {}
    try:
        for name, port in zip(("main", "short"), free_ports(2)):
            urls[f"VC_{name.upper()}"] = url = f"http://127.0.0.1:{port}"
            servers.append(subprocess.Popen([sys.executable, "-m", "scripts.charts", "--port", str(port)], cwd=ROOT,
                                            env={**os.environ, "VAULTCHART_FIXTURE": str(ROOT / "tests/charts/fixtures" / name)},
                                            stdout=subprocess.DEVNULL))      # errors still show
            wait_for(url, servers[-1])
        npx = shutil.which("npx") or "npx"
        codes = [subprocess.run([npx, "playwright", "test", *part], cwd=CHARTS / "web", env={**os.environ, **urls}).returncode for part in parts(extra)]
        return next((code for code in codes if code), 0)
    finally:
        for server in servers:
            server.terminate()
        for server in servers:
            server.wait(10)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
