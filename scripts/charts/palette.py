"""Can the app's colours be read, and told apart? The rule of docs/vaultchart/spec.md 7.2, for both looks.

  scripts/py -m scripts.charts.palette             check scripts/charts/web/src/ds/tokens.css and rewrite docs/vaultchart/palette.md

  * Every text colour has a contrast of at least 4.5 to 1 on a card and on what floats; a chart colour at least 3 to 1.
  * Text on a tile or a cell of a map can be read on each strength of `up` and `down` (STRENGTHS in charts/tint.ts).
  * Any two of the five colours that say how things stand and the eight of the charts differ by at least 12 (CIEDE2000),
    and by at least 8 as someone without red, green or blue cones sees them.
"""
import math
import re
import sys
from itertools import combinations
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TOKENS = ROOT / "scripts/charts/web/src/ds/tokens.css"
TINT = ROOT / "scripts/charts/web/src/charts/tint.ts"
REPORT = ROOT / "docs/vaultchart/palette.md"

SURFACES = ("panel", "raised")
WORDS = ("ink", "text", "dim")
STATES = ("up", "down", "fired", "due", "acc")
SERIES = tuple(f"c{i}" for i in range(1, 9))
READ, SEEN = 4.5, 3.0                          # contrast: of text, and of a mark in a chart (WCAG 1.4.3 and 1.4.11)
# Machado, Oliveira and Fernandes 2009, "A Physiologically-based Model for Simulation of Color Vision Deficiency",
# severity 1.0, applied to linear RGB. With each: how far apart two colours must be.
VISION = {
    "normal": (None, 12),
    "protanopia": (((.152286, 1.052583, -.204868), (.114503, .786281, .099216), (-.003882, -.048116, 1.051998)), 8),
    "deuteranopia": (((.367322, .860646, -.227968), (.280085, .672501, .047413), (-.011820, .042940, .968881)), 8),
    "tritanopia": (((1.255528, -.076749, -.178779), (-.078411, .930809, .147602), (.004733, .691367, .303900)), 8),
}


def linear(colour: str) -> list[float]:
    """#RRGGBB as linear light."""
    parts = [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in parts]


def contrast(a: str, b: str) -> float:
    light = lambda colour: sum(w * c for w, c in zip((.2126, .7152, .0722), linear(colour)))
    low, high = sorted((light(a), light(b)))
    return (high + .05) / (low + .05)


def lab(colour: str, matrix=None) -> tuple[float, float, float]:
    """A colour in CIELAB (D65), as seen by an eye that `matrix` describes."""
    light = linear(colour)
    if matrix:
        light = [min(1.0, max(0.0, sum(m * c for m, c in zip(row, light)))) for row in matrix]
    r, g, b = light
    xyz = ((.4124564 * r + .3575761 * g + .1804375 * b) / .95047, .2126729 * r + .7151522 * g + .0721750 * b, (.0193339 * r + .1191920 * g + .9503041 * b) / 1.08883)
    x, y, z = (t ** (1 / 3) if t > 216 / 24389 else (24389 / 27 * t + 16) / 116 for t in xyz)
    return 116 * y - 16, 500 * (x - y), 200 * (y - z)


def difference(one, two) -> float:
    """CIEDE2000 between two CIELAB colours (Sharma, Wu and Dalal 2005, whose test pairs tests/charts/test_palette.py holds)."""
    (l1, a1, b1), (l2, a2, b2) = one, two
    mean = (math.hypot(a1, b1) + math.hypot(a2, b2)) / 2
    grey = 1 + .5 * (1 - math.sqrt(mean ** 7 / (mean ** 7 + 25 ** 7)))
    a1, a2 = a1 * grey, a2 * grey
    c1, c2 = math.hypot(a1, b1), math.hypot(a2, b2)
    hue = lambda a, b: math.degrees(math.atan2(b, a)) % 360 if a or b else 0.0
    h1, h2 = hue(a1, b1), hue(a2, b2)
    turn = 0.0 if c1 * c2 == 0 else (h2 - h1 + 180) % 360 - 180
    dl, dc, dh = l2 - l1, c2 - c1, 2 * math.sqrt(c1 * c2) * math.sin(math.radians(turn / 2))
    l, c = (l1 + l2) / 2, (c1 + c2) / 2
    if c1 * c2 == 0:
        h = h1 + h2
    elif abs(h1 - h2) <= 180:
        h = (h1 + h2) / 2
    else:
        h = (h1 + h2 + (360 if h1 + h2 < 360 else -360)) / 2
    cos = lambda degrees: math.cos(math.radians(degrees))
    t = 1 - .17 * cos(h - 30) + .24 * cos(2 * h) + .32 * cos(3 * h + 6) - .2 * cos(4 * h - 63)
    sl, sc, sh = 1 + .015 * (l - 50) ** 2 / math.sqrt(20 + (l - 50) ** 2), 1 + .045 * c, 1 + .015 * c * t
    rt = -2 * math.sqrt(c ** 7 / (c ** 7 + 25 ** 7)) * math.sin(math.radians(60 * math.exp(-((h - 275) / 25) ** 2)))
    return math.sqrt((dl / sl) ** 2 + (dc / sc) ** 2 + (dh / sh) ** 2 + rt * (dc / sc) * (dh / sh))


def themes(css: str) -> dict[str, dict[str, str]]:
    """{"dark" and "light": {token: #RRGGBB}} from tokens.css. The light look changes only what it names."""
    dark, light = css.split('[data-theme="light"]')
    read = lambda text: {name: value.upper() for name, value in re.findall(r"--color-([a-z0-9]+):\s*(#[0-9a-fA-F]{6})\b", text)}
    return {"dark": read(dark), "light": read(dark) | read(light)}


def contrasts(colours: dict[str, str]) -> list[tuple[str, str, float, float]]:
    """(token, surface, contrast, what it must be) for every text and chart colour."""
    return [(name, surface, contrast(colours[name], colours[surface]), SEEN if name in SERIES else READ)
            for name in (*WORDS, *STATES, *SERIES) for surface in SURFACES]


def closest(colours: dict[str, str]) -> dict[str, tuple[float, str, str]]:
    """{kind of vision: the two colours that are hardest to tell apart, and by how much they differ}."""
    out = {}
    for kind, (matrix, _) in VISION.items():
        seen = {name: lab(colours[name], matrix) for name in (*STATES, *SERIES)}
        out[kind] = min((difference(seen[a], seen[b]), a, b) for a, b in combinations(seen, 2))
    return out


def strengths() -> list[int]:
    """How much of `up` or `down` a tile has, in hundredths, as the app draws it."""
    return [int(n) for n in re.search(r"STRENGTHS = \[([\d, ]+)\]", TINT.read_text(encoding="utf-8"))[1].split(",")]


def mixed(colour: str, under: str, hundredths: int) -> str:
    """What `color-mix(in srgb, colour N%, under)` gives."""
    parts = lambda c: [int(c[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round((a * hundredths + b * (100 - hundredths)) / 100):02X}" for a, b in zip(parts(colour), parts(under)))


def tiles(colours: dict[str, str]) -> list[tuple[str, int, float]]:
    """(up or down, strength, contrast of the text on it)."""
    return [(name, n, contrast(colours["ink"], mixed(colours[name], colours["panel"], n))) for name in ("up", "down") for n in strengths()]


def problems(colours: dict[str, str]) -> list[str]:
    low = [f"{name} on {surface}: contrast {got:.2f}, needs {need}" for name, surface, got, need in contrasts(colours) if got < need]
    near = [f"{a} and {b}, {kind}: difference {got:.1f}, needs {VISION[kind][1]}" for kind, (got, a, b) in closest(colours).items() if got < VISION[kind][1]]
    faint = [f"ink on {n}% {name}: contrast {got:.2f}, needs {READ}" for name, n, got in tiles(colours) if got < READ]
    return low + faint + near


def report(css: str) -> str:
    lines = ["# The colours, checked", "", "Written by `scripts/py -m scripts.charts.palette` from `scripts/charts/web/src/ds/tokens.css`. The rule is in `spec.md`, 7.2.", ""]
    for look, colours in themes(css).items():
        found = problems(colours)
        lines += [f"## {look.capitalize()}: {'FAIL' if found else 'pass'}", "", *(f"- {p}" for p in found), *([""] if found else []),
                  "| Colour | Value | On a card | On what floats | Needs |", "|---|---|---|---|---|"]
        by_name = {}
        for name, _, got, need in contrasts(colours):
            by_name.setdefault(name, [need]).append(got)
        lines += [f"| `{name}` | `{colours[name]}` | {card:.2f} | {floats:.2f} | {need} |" for name, (need, card, floats) in by_name.items()]
        lines += ["", "Text on a tile, at each strength of its colour:", "", "| Colour | " + " | ".join(f"{n}%" for n in strengths()) + " | Needs |", "|---" * (len(strengths()) + 2) + "|"]
        lines += [f"| `{of}` | " + " | ".join(f"{got:.2f}" for name, _, got in tiles(colours) if name == of) + f" | {READ} |" for of in ("up", "down")]
        lines += ["", "The two of `up`, `down`, `fired`, `due`, `acc` and `c1` to `c8` that are hardest to tell apart:", "",
                  "| Vision | Closest pair | Difference (CIEDE2000) | Needs |", "|---|---|---|---|"]
        lines += [f"| {kind} | `{a}`, `{b}` | {got:.1f} | {VISION[kind][1]} |" for kind, (got, a, b) in closest(colours).items()] + [""]
    return "\n".join(lines)


if __name__ == "__main__":
    text = TOKENS.read_text(encoding="utf-8")
    REPORT.write_text(report(text), encoding="utf-8", newline="\n")
    wrong = [f"{look}: {p}" for look, colours in themes(text).items() for p in problems(colours)]
    print("\n".join(wrong) or f"Every colour passes. Written: {REPORT.relative_to(ROOT).as_posix()}")
    sys.exit(bool(wrong))
