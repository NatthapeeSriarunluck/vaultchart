"""What a fund holds, from the lists that the fund companies publish. funds.json says which list is for which fund, and where it is.

A reader turns a file into the day it is of ("" when it does not say) and its rows (code or "", name, part of the fund). Cash is left out,
so it ends up in what is not named. A file that does not look as it should is an error, never a guess.
"""
import io
import json
import re
import urllib.request
import zipfile
import zlib
from datetime import datetime
from email.utils import parsedate_to_datetime
from pathlib import Path
from xml.etree import ElementTree

from . import outside

FILE = Path(__file__).with_name("funds.json")
MOST_BYTES = 20_000_000                 # of a file, also once it is unpacked
SHEET = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
SAME = {"GOOGL": "GOOG", "FOXA": "FOX", "NWSA": "NWS"}                     # two shares of one company
LEGAL = {"inc", "corp", "corporation", "co", "company", "ltd", "plc", "nv"}


def setup():
    return json.loads((outside.file("funds.json") or FILE).read_text(encoding="utf-8"))


def ssga(body):
    """State Street's workbook: a few lines about the fund, then a table with Name, Ticker and Weight in percent."""
    book = zipfile.ZipFile(io.BytesIO(body))

    def part(name):
        if book.getinfo(name).file_size > MOST_BYTES:
            raise ValueError("the workbook is too large")
        return ElementTree.fromstring(book.read(name))

    texts = ["".join(t.text or "" for t in entry.iter(SHEET + "t")) for entry in part("xl/sharedStrings.xml")]
    lines = []
    for row in part("xl/worksheets/sheet1.xml").iter(SHEET + "row"):
        cells = {re.match("[A-Z]+", c.get("r"))[0]: (c.get("t"), c.findtext(SHEET + "v")) for c in row}
        lines.append({column: texts[int(v)] if kind == "s" else v for column, (kind, v) in cells.items() if v is not None})
    day = next((m[1] for line in lines for v in line.values() if (m := re.match(r"As of (\d\d-\w{3}-\d{4})", v))), None)
    top = next((i for i, line in enumerate(lines) if {"Name", "Ticker", "Weight"} <= set(line.values())), None)
    if day is None or top is None:
        raise ValueError("the workbook has no date or no table")
    column = {name: letter for letter, name in lines[top].items()}
    rows = [(line[column["Ticker"]], line[column["Name"]], float(line[column["Weight"]]) / 100) for line in lines[top + 1:] if column["Weight"] in line]
    return datetime.strptime(day, "%d-%b-%Y").date().isoformat(), [r for r in rows if r[0] != "-"]


def corgi(body):
    """Corgi's page of a fund, which carries its holdings as JSON."""
    found = [json.loads(text) for text in re.findall(r'\{[^{}]*"security_name"[^{}]*\}', body.decode("utf-8"))]
    if not found:
        raise ValueError("the page has no holdings in it")
    day = max(x["as_of_date"] for x in found)
    return day, [(x["security_ticker"], x["security_name"], float(x["weight_pct"]) / 100) for x in found if x["as_of_date"] == day and "cash" not in x["security_ticker"].lower()]


def lhfund(body):
    """LH Fund's PDF of the five largest: a name and a percentage on the same height. Its date is in Thai letters without a code, so it is not read."""
    rows = []
    for packed in re.findall(rb"stream\r?\n(.*?)\r?\nendstream", body, re.S):
        try:
            text = zlib.decompressobj().decompress(packed, MOST_BYTES)
        except zlib.error:                              # a picture or a font
            continue
        heights = {}
        for height, said in re.findall(rb"([\d.]+) Td \(((?:[^()\\]|\\.)*)\) Tj", text):
            heights.setdefault(height, []).append(re.sub(r"\\(.)", r"\1", said.decode("latin-1")).strip())
        rows += [("", line[0], float(line[1]) / 100) for line in heights.values() if len(line) == 2 and re.fullmatch(r"\d{1,3}\.\d+", line[1])]
    return "", rows


READERS = {"ssga": ssga, "corgi": corgi, "lhfund": lhfund}


def fetch(id):
    """One list as it is now: {"source": {"name", "url", "day", "published"}, "rows": [(code, name, part)]}. An error when it cannot be read."""
    about = setup()["lists"][id]
    with outside.open_url(urllib.request.Request(about["url"], headers={"User-Agent": "Mozilla/5.0"}), timeout=15) as answer:
        body, sent = answer.read(MOST_BYTES + 1), getattr(answer, "headers", None) or {}
    if len(body) > MOST_BYTES:
        raise ValueError("the file is too large")
    day, rows = READERS[about["reads"]](body)
    rows = [r for r in rows if r[2] > 0]
    if not rows or not 0 < sum(r[2] for r in rows) < 1.05:
        raise ValueError("its parts do not add up to a fund")
    published = "" if day or not sent.get("Last-Modified") else parsedate_to_datetime(sent["Last-Modified"]).date().isoformat()
    return {"source": {"name": about["name"], "url": about["url"], "day": day or published, "published": bool(published)}, "rows": rows}


def plain(name):
    """A company's name without what is written differently from list to list."""
    return " ".join(w for w in re.sub(r"[^a-z0-9 ]", "", name.lower()).split() if w not in LEGAL)


def company(code):
    code = code.replace(".", "-").upper()                                   # BRK.B is BRK-B where the prices come from
    return SAME.get(code, code)


def contents(fund, read):
    """What is in `fund`: {"rows": {company: (name, part of the fund)}, "sources", "instead"}, or None when no list is set up for it.
    `read(id)` gives a list, or raises. A fund inside the fund is opened as well."""
    known = setup()
    mine = known["funds"].get(fund)
    if mine is None:
        return None
    top, inside = read(mine["list"]), {plain(k): v for k, v in known["lists"][mine["list"]].get("inside", {}).items()}
    sources, parts, codes = [top["source"]], [], {}
    for code, name, part in top["rows"]:
        if plain(name) not in inside:
            parts.append((code, name, part))
            continue
        master = read(inside[plain(name)])
        sources.append(master["source"])
        parts += [(c, n, part * p) for c, n, p in master["rows"]]
        codes |= {plain(n): c for c, n, _ in master["rows"]}
    rows, over = {}, max(1.0, sum(p for _, _, p in parts))                  # rounded weights may add up to a little over the whole
    for code, name, part in parts:
        code = code or codes.get(plain(name))
        id = company(code) if code else name
        first, so_far = rows.get(id, (name, 0.0))
        rows[id] = (first, so_far + part / over)
    return {"rows": rows, "sources": sources, "instead": mine.get("instead", "")}
