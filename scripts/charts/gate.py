"""The pass/fail check for the Vaultchart redesign. Exit 0 = pass, 1 = fail.

Usage (from the repo root):
  scripts/py -m scripts.charts.gate [--quick | --web | --all] [base]     base defaults to origin/main; --quick leaves out the browser tests,
                                                         which take a quarter of an hour; --web leaves out the Python tests as well
                                                         (GitHub runs that one, with the Python tests in jobs of their own, .github/workflows/ci.yml);
                                                         --all repeats the spec files that passed already on exactly these files too

A full pass of a clean checkout is noted in .git/vaultchart-gate-passed, where .claude/hooks/gate-before-merge.sh looks before Claude merges.

A person reviews the redesign, one pull request per phase, and each phase's pull request switches its own limits
on here. Phase 0: two counts that may only go down (hard-coded colours, type escapes), every test, the build, and
one cap on the download size. Phase 1: the same, and the tests now also hold every figure of the API and of the screen
against tests/charts/fixtures/main/expected.json, and allow no serious accessibility finding. Phase 2: the cap gives way to a limit
on the first screen, which is what index.html loads before Home's figures show, and the browser tests also hold the limits on speed
(tests/browser/speed.spec.ts). Phase 3: a limit on the whole app as well, now that the chart library is in it. Needs the packages in scripts/charts/web (npm ci) and Chrome (in CI: Playwright's Chromium).
"""
import gzip
import json
import re
import shutil
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = "scripts/charts/web/src/"
TOKENS = SRC + "ds/tokens.css"           # the one file where colours are written out
DIST = "scripts/charts/dist"
HOME = "src/pages/home/Home.tsx"       # as Vite's manifest names it
CHART_CODE = "candle-"                 # vite.config.ts begins the name of every built file with code from src/candle like this
FIRST_KB = 120                         # the JS + CSS of the first screen, gzipped
WHOLE_KB = 450                         # and of everything the app can load
RATCHETS = {"hard-coded colours": (r"#[0-9a-fA-F]{6}\b", TOKENS), "type escapes": (r"@ts-ignore|@ts-nocheck|@ts-expect-error|\bas any\b", None)}


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace", check=True).stdout


def count(name, files):
    """How often one ratchet's pattern appears in {path from the repo root: text}."""
    pattern, exempt = RATCHETS[name]
    return sum(len(re.findall(pattern, text)) for path, text in files.items() if path != exempt)


def size_kb(files):
    return sum(len(gzip.compress(p.read_bytes())) for p in files) / 1000


def whole_app(dist):
    """The built JS and CSS. probe.js is copied there for use by hand and the app never loads it."""
    return [p for p in dist.rglob("*") if p.suffix in (".js", ".css") and p.name != "probe.js"]


def first_screen(dist):
    """The built JS and CSS that index.html loads before Home's figures show: what it names itself, the entry and Home, what they import, what that
    imports, and the CSS of each. What is fetched with import() should come later and is left out; tests/browser/speed.spec.ts holds that it does.
    An error when the manifest cannot tell, or when chart code is in it."""
    chunks = json.loads((dist / ".vite/manifest.json").read_text(encoding="utf-8"))
    files = set(re.findall(r'(?:src|href)="/([^"]+\.(?:js|css))"', (dist / "index.html").read_text(encoding="utf-8")))      # a file from public/ is in no manifest
    seen, waiting = set(), [HOME, "index.html"]
    while waiting:
        key = waiting.pop()
        if key in seen:
            continue
        if key not in chunks:
            raise ValueError(f"{key} has no built file of its own in Vite's manifest")
        seen.add(key)
        files |= {chunks[key]["file"], *chunks[key].get("css", [])}
        waiting += chunks[key].get("imports", [])
    chart = {c["file"] for c in chunks.values() if Path(c["file"]).name.startswith(CHART_CODE)}
    if not chart:
        raise ValueError(f'no built file is named "{CHART_CODE}...", so chart code in the first screen would not be seen')
    if chart & files:
        raise ValueError(f"the candle chart's code is in the first screen: {', '.join(sorted(chart & files))}")
    return [dist / f for f in sorted(files)]


def run(command):
    start = time.monotonic()
    done = subprocess.run(command, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
    return done.returncode == 0, f"{time.monotonic() - start:.0f}s", done.stdout


def main(base="origin/main", quick=False, web=False, everything=False):
    quick = quick or web
    try:
        base = git("rev-parse", "--verify", base + "^{commit}").strip()
    except subprocess.CalledProcessError:
        print(f'GATE FAILED: there is no commit called "{base}" here. Run git fetch origin, or name another base.')
        return 1
    failed = []

    def check(name, ok, detail="", output=""):
        print(f"{'PASS' if ok else 'FAIL'}  {name}  {detail}".rstrip(), flush=True)
        if not ok:
            failed.append(name)
            if output:
                print(output[-2500:], flush=True)

    before = {p: git("show", f"{base}:{p}") for p in git("ls-tree", "-r", "--name-only", base, SRC).splitlines()}
    after = {p.relative_to(ROOT).as_posix(): p.read_text(encoding="utf-8", errors="replace") for p in (ROOT / SRC).rglob("*") if p.is_file()}
    for name in RATCHETS:
        was, now = count(name, before), count(name, after)
        check(f"no new {name}", now <= was, f"{was} -> {now}")

    npm = [shutil.which("npm") or "npm", "--prefix", "scripts/charts/web"]
    commands = {"Python tests": [sys.executable, "-m", "pytest", "tests/charts", "tests/thesis", "-q"],
                "sign-in tests": ["node", "--test", "tests/charts/auth.test.mjs"],
                "unit tests": [*npm, "test"],
                "type-check of the tests": [*npm, "run", "check:tests"],
                "type-check and build": [*npm, "run", "build"]}
    if web:
        del commands["Python tests"]
    with ThreadPoolExecutor(len(commands)) as pool:
        for name, (ok, took, output) in zip(commands, pool.map(run, commands.values())):
            check(name, ok, took, output)

    if "type-check and build" in failed:
        check("browser tests", False, "not run: the build failed")
        check("first screen", False, "not measured: the build failed")
        check("whole app", False, "not measured: the build failed")
    else:
        if not quick:
            ok, took, output = run([sys.executable, "-m", "scripts.charts.browser", *([] if everything else ["--new"])])
            left_out = next((line for line in output.splitlines() if "have passed already" in line), "")
            check("browser tests", ok, f"{took}  {left_out}".rstrip(), output)
        dist = ROOT / DIST
        try:
            files = first_screen(dist)
            kb = size_kb(files)
            check("first screen", 0 < kb <= FIRST_KB, f"{kb:.1f} kB of {FIRST_KB}", "\n".join(f"{size_kb([p]):8.1f} kB  {p.name}" for p in files))
        except (OSError, ValueError) as why:
            check("first screen", False, f"not measured: {why}")
        files = whole_app(dist)
        kb = size_kb(files)
        check("whole app", 0 < kb <= WHOLE_KB, f"{kb:.1f} kB of {WHOLE_KB}", "\n".join(f"{size_kb([p]):8.1f} kB  {p.name}" for p in sorted(files, key=lambda p: -size_kb([p]))[:15]))
        shutil.copy(Path(__file__).with_name("probe.js"), dist / "assets/probe.js")      # dist/ is ignored by git and wiped by each build

    print("GATE FAILED: " + ", ".join(failed) if failed else "GATE PASSED, but the Python tests and the browser tests were left out" if web
          else "GATE PASSED, but the browser tests were left out" if quick else "GATE PASSED")
    return 1 if failed else 0


def clean_commit():
    """The commit that is checked out, or none while anything differs from it."""
    return None if git("status", "--porcelain").strip() else git("rev-parse", "HEAD").strip()


def noted(*base, quick=False, web=False, everything=False):
    """The gate, and a note of the commit when all of it has passed on just that commit."""
    commit = clean_commit()
    code = main(*base, quick=quick, web=web, everything=everything)
    if code == 0 and not (quick or web) and commit and commit == clean_commit():
        with open(Path(git("rev-parse", "--path-format=absolute", "--git-common-dir").strip()) / "vaultchart-gate-passed", "a", encoding="utf-8") as notes:
            notes.write(commit + "\n")
    return code


if __name__ == "__main__":
    given = [a for a in sys.argv[1:] if a not in ("--quick", "--web", "--all")]
    if len(given) > 1 or any(a.startswith("-") for a in given):
        sys.exit(__doc__)
    sys.exit(noted(*given, quick="--quick" in sys.argv, web="--web" in sys.argv, everything="--all" in sys.argv))
