"""The gate's own counting (what the two ratchets and the first-screen limit look at), and that any one failure fails it."""
import gzip
import json
import subprocess
import sys

import pytest

from scripts.charts import gate
from scripts.charts.gate import HOME, TOKENS, count, first_screen, main, size_kb, whole_app


def test_counts_colours_and_type_escapes():
    files = {"scripts/charts/web/src/ui.tsx": "text-[#369fff] #303030 #abc", "scripts/charts/web/src/a.ts": "x as any; // @ts-ignore"}
    assert count("hard-coded colours", files) == 2
    assert count("type escapes", files) == 2
    assert count("type escapes", {TOKENS: "x as any"}) == 1             # only colours have a file of their own


def test_the_tokens_file_may_hold_colours():
    assert TOKENS == "scripts/charts/web/src/ds/tokens.css"
    assert count("hard-coded colours", {TOKENS: "--acc: #369fff;", "scripts/charts/web/src/other.css": "#303030"}) == 1


def test_a_missing_base_commit_is_said_plainly(capsys):
    assert main("no-such-branch") == 1
    assert 'no commit called "no-such-branch"' in capsys.readouterr().out


CHART = "src/pages/markets/Chart.tsx"


def manifest():
    """What Vite writes for a small app: pages fetched with import(), and two files that several others import."""
    return {"index.html": {"file": "assets/index-1.js", "isEntry": True, "css": ["assets/index-1.css"], "imports": ["_react-1.js"], "dynamicImports": [HOME, CHART]},
            HOME: {"file": "assets/Home-1.js", "isDynamicEntry": True, "css": ["assets/Home-1.css"], "imports": ["_parts-1.js", "index.html"], "dynamicImports": ["src/charts/Donut.tsx"]},
            CHART: {"file": "assets/candle-Chart-1.js", "isDynamicEntry": True, "imports": ["_parts-1.js", "index.html"]},
            "src/charts/Donut.tsx": {"file": "assets/Donut-1.js", "isDynamicEntry": True, "css": ["assets/Donut-1.css"], "imports": ["_parts-1.js"]},
            "_parts-1.js": {"file": "assets/parts-1.js", "css": ["assets/parts-1.css"], "imports": ["_react-1.js", "index.html"]},
            "_react-1.js": {"file": "assets/react-1.js"}}


FIRST = {"index-1.js", "index-1.css", "Home-1.js", "Home-1.css", "parts-1.js", "parts-1.css", "react-1.js"}


def build(dist, chunks):
    """The built app that a manifest describes, with its index.html as Vite writes it, probe.js and a font. No two files have the same size."""
    (dist / ".vite").mkdir(parents=True, exist_ok=True)
    (dist / "assets").mkdir(exist_ok=True)
    (dist / ".vite/manifest.json").write_text(json.dumps(chunks), encoding="utf-8")
    entry = chunks.get("index.html", {"file": "assets/index-1.js"})
    (dist / "index.html").write_text(f'<link rel="manifest" href="/manifest.webmanifest">\n<script type="module" crossorigin src="/{entry["file"]}"></script>\n'
                                     + "".join(f'<link rel="stylesheet" crossorigin href="/{css}">\n' for css in entry.get("css", [])), encoding="utf-8")
    names = {f for c in chunks.values() for f in (c["file"], *c.get("css", []))} | {"assets/probe.js", "assets/font.woff2"}
    for i, name in enumerate(sorted(names)):
        (dist / name).write_bytes(bytes(range(200)) * (i + 1) + name.encode())
    return dist


def test_the_first_screen_is_the_entry_and_home_with_what_they_import_and_their_css(tmp_path):
    files = first_screen(build(tmp_path, manifest()))
    assert sorted(p.name for p in files) == sorted(FIRST)                   # each once, though react and parts are imported twice; Donut and Chart come with import()
    assert size_kb(files) == sum(len(gzip.compress((tmp_path / "assets" / n).read_bytes())) for n in FIRST) / 1000


def test_what_index_html_loads_itself_is_in_the_first_screen_though_the_manifest_does_not_say_so(tmp_path):
    """A script from public/ is not in the manifest, and without cssCodeSplit no file there says that it needs the one style sheet."""
    chunks = manifest()
    del chunks["index.html"]["css"]
    dist = build(tmp_path, chunks | {"style.css": {"file": "assets/style-1.css"}})
    (dist / "theme.js").write_text("dark()", encoding="utf-8")
    with (dist / "index.html").open("a", encoding="utf-8") as page:
        page.write('<link rel="stylesheet" crossorigin href="/assets/style-1.css"><script src="/theme.js"></script>')
    files = first_screen(dist)
    assert sorted(p.name for p in files) == sorted(FIRST - {"index-1.css"} | {"style-1.css", "theme.js"})
    assert set(files) <= set(whole_app(dist))


def test_the_whole_app_is_all_built_js_and_css_but_not_the_probe(tmp_path):
    assert {p.name for p in whole_app(build(tmp_path, manifest()))} == FIRST | {"candle-Chart-1.js", "Donut-1.js", "Donut-1.css"}


def test_chart_code_in_the_first_screen_is_named(tmp_path):
    chunks = manifest()
    chunks["_parts-1.js"]["imports"].append("_indicators-1.js")
    chunks["_indicators-1.js"] = {"file": "assets/candle-indicators-1.js"}
    with pytest.raises(ValueError, match="candle-indicators-1.js"):
        first_screen(build(tmp_path, chunks))


def without(key):
    return {k: v for k, v in manifest().items() if k != key}


@pytest.mark.parametrize("chunks, said", [({}, "index.html"), (without("index.html"), "index.html"), (without(HOME), HOME), (without("_react-1.js"), "_react-1.js"),
                                          (without(CHART), "candle")])           # no file is marked, so the check for chart code sees nothing
def test_a_manifest_with_a_piece_missing_is_not_measured(tmp_path, chunks, said):
    with pytest.raises(ValueError, match=said):
        first_screen(build(tmp_path, chunks))


CODE = "const a = '#369fff'; const b = c as any;"


@pytest.fixture
def repo(tmp_path, monkeypatch):
    """A repo with one source file, the same on the base commit, where every command passes. Tests then break one thing."""
    source = tmp_path / gate.SRC / "portfolio/a.ts"
    source.parent.mkdir(parents=True)
    source.write_text(CODE, encoding="utf-8")
    build(tmp_path / "scripts/charts/dist", manifest())
    answers = {("rev-parse", "--verify", "origin/main^{commit}"): "abc123\n", ("ls-tree", "-r", "--name-only", "abc123", gate.SRC): gate.SRC + "portfolio/a.ts\n",
               ("show", f"abc123:{gate.SRC}portfolio/a.ts"): CODE}       # any other question, such as one about HEAD, is an error
    monkeypatch.setattr(gate, "ROOT", tmp_path)
    monkeypatch.setattr(gate, "git", lambda *question: answers[question])
    monkeypatch.setattr(gate, "run", lambda command: (True, "0s", ""))
    return source


def test_the_gate_passes_when_everything_does(repo, capsys):
    assert main() == 0
    out = capsys.readouterr().out
    assert "GATE PASSED" in out and f"PASS  whole app  {size_kb(whole_app(gate.ROOT / gate.DIST)):.1f} kB of 450" in out


@pytest.mark.parametrize("added, name", [(" '#303030'", "no new hard-coded colours"), (" d as any", "no new type escapes")])
def test_one_more_colour_or_type_escape_fails_the_gate(repo, capsys, added, name):
    repo.write_text(CODE + added, encoding="utf-8")
    assert main() == 1
    assert f"GATE FAILED: {name}\n" in capsys.readouterr().out


@pytest.mark.parametrize("part, names", [("tests/charts", "Python tests"), ("tests/charts/auth.test.mjs", "sign-in tests"), ("test", "unit tests"),
                                         ("check:tests", "type-check of the tests"), ("scripts.charts.browser", "browser tests"),
                                         ("build", "type-check and build, browser tests, first screen, whole app")])
def test_any_failed_command_fails_the_gate(repo, monkeypatch, capsys, part, names):
    monkeypatch.setattr(gate, "run", lambda command: (part not in command, "0s", "what went wrong"))
    assert main() == 1
    out = capsys.readouterr().out
    assert f"GATE FAILED: {names}\n" in out and "what went wrong" in out


def test_a_quick_gate_runs_all_but_the_browser_tests_and_says_so(repo, monkeypatch, capsys):
    ran = []
    monkeypatch.setattr(gate, "run", lambda command: (ran.append(command) or True, "0s", ""))
    assert main(quick=True) == 0
    assert len(ran) == 5 and not any("scripts.charts.browser" in command for command in ran)
    out = capsys.readouterr().out
    assert "PASS  first screen" in out and "PASS  whole app" in out
    assert out.endswith("GATE PASSED, but the browser tests were left out\n")


@pytest.mark.parametrize("everything, last", [(False, "--new"), (True, "scripts.charts.browser")])
def test_the_gate_says_which_spec_files_it_left_out_and_can_run_all(repo, monkeypatch, capsys, everything, last):
    ran = []
    monkeypatch.setattr(gate, "run", lambda command: (ran.append(command) or True, "0s", "3 of 4 spec files have passed already on exactly this\nmore"))
    assert main(everything=everything) == 0
    assert [command[-1] for command in ran if "scripts.charts.browser" in command] == [last]
    assert "PASS  browser tests  0s  3 of 4 spec files have passed already" in capsys.readouterr().out


def test_a_web_gate_leaves_out_the_python_tests_too_and_says_so(repo, monkeypatch, capsys):
    ran = []
    monkeypatch.setattr(gate, "run", lambda command: (ran.append(command) or True, "0s", ""))
    assert main(web=True) == 0
    assert len(ran) == 4 and not any("pytest" in command or "scripts.charts.browser" in command for command in ran)
    assert capsys.readouterr().out.endswith("GATE PASSED, but the Python tests and the browser tests were left out\n")


def test_a_first_screen_exactly_at_the_limit_passes_and_a_byte_over_fails(repo, monkeypatch, capsys):
    kb = size_kb(first_screen(gate.ROOT / gate.DIST))
    monkeypatch.setattr(gate, "FIRST_KB", kb)
    assert main() == 0
    monkeypatch.setattr(gate, "FIRST_KB", kb - 0.001)
    assert main() == 1
    out = capsys.readouterr().out
    assert "GATE FAILED: first screen\n" in out and "index-1.js" in out             # it says which files are in it


def test_a_whole_app_exactly_at_its_limit_passes_and_a_byte_over_fails(repo, monkeypatch, capsys):
    kb = size_kb(whole_app(gate.ROOT / gate.DIST))
    monkeypatch.setattr(gate, "WHOLE_KB", kb)
    assert main() == 0
    monkeypatch.setattr(gate, "WHOLE_KB", kb - 0.001)
    assert main() == 1
    out = capsys.readouterr().out
    assert "GATE FAILED: whole app\n" in out and "Donut-1.js" in out                # it says which files are the largest


@pytest.mark.parametrize("lost", [".vite/manifest.json", "assets/Home-1.js", "index.html"])
def test_a_first_screen_that_cannot_be_measured_fails_the_gate(repo, capsys, lost):
    (gate.ROOT / gate.DIST / lost).unlink()
    assert main() == 1
    out = capsys.readouterr().out
    assert "GATE FAILED: first screen\n" in out and "not measured" in out and lost.split("/")[-1] in out


def test_a_first_screen_of_nothing_fails_the_gate(repo, monkeypatch):
    monkeypatch.setattr(gate, "first_screen", lambda dist: [])
    assert main() == 1


def test_chart_code_in_the_first_screen_fails_the_gate(repo, capsys):
    chunks = manifest()
    chunks[HOME]["imports"].append(CHART)
    build(gate.ROOT / gate.DIST, chunks)
    assert main() == 1
    assert "candle-Chart-1.js" in capsys.readouterr().out


@pytest.mark.parametrize("code", [0, 1])
def test_a_command_passes_only_when_it_exits_with_0(code):
    ok, _, output = gate.run([sys.executable, "-c", f"print('said'); raise SystemExit({code})"])
    assert ok == (code == 0) and "said" in output


def test_a_failed_gate_exits_with_1_and_uses_the_base_it_is_given():
    done = subprocess.run([sys.executable, "-m", "scripts.charts.gate", "no-such-branch"], cwd=gate.ROOT, capture_output=True, text=True, encoding="utf-8")
    assert done.returncode == 1 and "no-such-branch" in done.stdout


@pytest.mark.parametrize("code, left_out, dirty, noted", [(0, {}, False, True), (1, {}, False, False), (0, {"quick": True}, False, False), (0, {"web": True}, False, False), (0, {}, True, False)])
def test_only_a_full_pass_of_a_clean_checkout_is_noted(tmp_path, monkeypatch, code, left_out, dirty, noted):
    for command in (["init", "-q"], ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "--allow-empty", "-m", "start"]):
        subprocess.run(["git", *command], cwd=tmp_path, check=True)
    if dirty:
        (tmp_path / "new.txt").touch()
    monkeypatch.setattr(gate, "ROOT", tmp_path)
    monkeypatch.setattr(gate, "main", lambda base="origin/main", quick=False, web=False, everything=False: code)
    assert gate.noted(**left_out) == code
    notes = tmp_path / ".git/vaultchart-gate-passed"
    assert (notes.read_text().split() if notes.exists() else []) == ([gate.git("rev-parse", "HEAD").strip()] if noted else [])
