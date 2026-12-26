"""The definitions of GLOSSARY.md, for the Method page.

The browser gets them as a committed file, because the hosted copy does not have the root of the repo (.vercelignore):
  scripts/py -m scripts.charts.glossary      writes web/src/pages/ledger/glossary.ts

A test fails when the two differ. The words to avoid are a rule for who writes the app, so they are left out."""
import json
import re
from pathlib import Path

SOURCE = Path(__file__).resolve().parents[2] / "GLOSSARY.md"
TYPESCRIPT = Path(__file__).parent / "web/src/pages/ledger/glossary.ts"


def read(text):
    """[(heading, [(term, definition)])]. In a definition the other terms stand between double asterisks, as in the file."""
    out = []
    for block in re.split(r"\n\s*\n", text):
        if block.startswith("### "):
            out.append((block[4:].strip(), []))
        elif found := re.match(r"\*\*(.+?)\*\*:\n(.+)", block, re.S):
            lines = [line for line in found.group(2).splitlines() if not line.startswith("_Avoid_")]
            out[-1][1].append((found.group(1), " ".join(lines).strip()))
    return out


def write():
    text = lambda s: json.dumps(s, ensure_ascii=False)
    lines = ["// Written by `scripts/py -m scripts.charts.glossary` from GLOSSARY.md. Change that file, not this one.", "",
             "/** The other terms in a definition stand between double asterisks. */",
             "export const GLOSSARY: { title: string; terms: { name: string; text: string }[] }[] = ["]
    for title, terms in read(SOURCE.read_text(encoding="utf-8")):
        lines += [f"  {{ title: {text(title)}, terms: [", *(f"    {{ name: {text(name)}, text: {text(said)} }}," for name, said in terms), "  ] },"]
    return "\n".join(lines + ["];", ""])


if __name__ == "__main__":
    TYPESCRIPT.write_text(write(), encoding="utf-8", newline="\n")
    print(f"wrote {TYPESCRIPT.name}")
