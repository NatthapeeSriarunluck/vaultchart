"""Fund look-through (docs/vaultchart/spec.md, phase 8): reading the fund companies' lists, and the companies behind the holdings. Everything here is invented."""
import io
import json
import zipfile
import zlib

import pytest

from scripts.charts import contract, lists, look

from .test_portfolio import desk, prices, trade, value

SPY = {"2026-01-01": 100, "2026-06-01": 100}


# ---------- the readers ----------
def workbook(lines):
    """A small workbook as State Street writes it: every text in a shared list, numbers in the cells."""
    texts = sorted({v for line in lines for v in line if isinstance(v, str)})
    cell = lambda r, c, v: f'<c r="{"ABCDEFGH"[c]}{r}" ' + (f't="s"><v>{texts.index(v)}</v></c>' if isinstance(v, str) else f't="n"><v>{v}</v></c>')
    space = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("xl/sharedStrings.xml", f"<sst {space}>" + "".join(f"<si><t>{t}</t></si>" for t in texts) + "</sst>")
        z.writestr("xl/worksheets/sheet1.xml", f"<worksheet {space}><sheetData>" + "".join(f'<row r="{r}">' + "".join(cell(r, c, v) for c, v in enumerate(line) if v != "") + "</row>" for r, line in enumerate(lines, 1)) + "</sheetData></worksheet>")
    return out.getvalue()


HEAD = ["Name", "Ticker", "Identifier", "SEDOL", "Weight"]


def test_state_streets_workbook():
    body = workbook([["Fund Name:", "An invented fund"], ["Holdings:", "As of 22-Dec-2026"], [""], HEAD, ["APPLE INC", "AAPL", "1", "2", 7.5], ["BERKSHIRE CL B", "BRK.B", "1", "2", "1.5"][:4] + [1.5], ["US DOLLAR", "-", "1", "-", 0.25], ["Not advice."]])
    assert lists.ssga(body) == ("2026-12-22", [("AAPL", "APPLE INC", 0.075), ("BRK.B", "BERKSHIRE CL B", 0.015)])


@pytest.mark.parametrize("lines", [[HEAD, ["APPLE INC", "AAPL", "1", "2", 7.5]], [["Holdings:", "As of 22-Dec-2026"], ["APPLE INC", "AAPL"]]])
def test_a_workbook_without_a_date_or_a_table_is_an_error(lines):
    with pytest.raises(ValueError, match="no date or no table"):
        lists.ssga(workbook(lines))


def test_corgis_page_has_its_newest_day_and_no_cash():
    row = lambda code, weight, day: json.dumps({"security_name": f"{code} Inc", "security_ticker": code, "weight_pct": weight, "as_of_date": day})
    page = f'<p>EUV</p><script>[{row("OLD", "9", "2026-12-22")},{row("TSM", "12.4400", "2026-12-23")},{row("Cash&Other", "0.94", "2026-12-23")}]</script>'
    assert lists.corgi(page.encode()) == ("2026-12-23", [("TSM", "TSM Inc", 0.1244)])
    with pytest.raises(ValueError, match="no holdings"):
        lists.corgi(b"<p>Being rebuilt</p>")


def pdf(*texts):
    said = b"".join(b"BT /F6 11 Tf %s %s Td (%s) Tj T* ET\n" % t for t in texts)
    return b"%PDF-1.7\n1 0 obj\nstream\r\n\xff\xd8 a picture\r\nendstream\n2 0 obj\nstream\r\n" + zlib.compress(said) + b"\r\nendstream\n"


def test_lh_funds_pdf_has_a_name_and_a_percentage_on_one_height():
    body = pdf((b"225.5", b"722.2", b"LH FUND"), (b"89.1", b"608.5", b"Corgi \\(A\\) & Co ETF"), (b"488.3", b"608.5", b"82.13"), (b"83.8", b"590.5", b"Coherent Corp"), (b"490.1", b"590.5", b"2.62"),
               (b"56.0", b"451.4", b"ISIN Code:"), (b"119.9", b"451.4", b"US0000000000"))
    assert lists.lhfund(body) == ("", [("", "Corgi (A) & Co ETF", pytest.approx(0.8213)), ("", "Coherent Corp", pytest.approx(0.0262))])


# ---------- what a fund holds ----------
MASTER = {"source": {"name": "Master"}, "rows": [("COHR", "Coherent Corp", 0.4), ("GOOGL", "Alphabet A", 0.1), ("GOOG", "Alphabet C", 0.1), ("BRK.B", "Berkshire", 0.2)]}
FEEDER = {"source": {"name": "Feeder"}, "rows": [("", "The Master ETF", 0.5), ("", "COHERENT CORPORATION", 0.1), ("", "Robots Ltd", 0.05)]}


@pytest.fixture
def known(monkeypatch):
    monkeypatch.setattr(lists, "setup", lambda: {"lists": {"M": {}, "F": {"inside": {"The Master ETF": "M"}}}, "funds": {"MMM": {"list": "M", "instead": "another"}, "FFF": {"list": "F"}}})
    return {"M": MASTER, "F": FEEDER}.__getitem__


def test_a_fund_inside_a_fund_is_opened_and_a_name_without_a_code_finds_its_company(known):
    found = lists.contents("FFF", known)
    assert {id: round(part, 9) for id, (_, part) in found["rows"].items()} == {"COHR": 0.3, "GOOG": 0.1, "BRK-B": 0.1, "Robots Ltd": 0.05}
    assert [s["name"] for s in found["sources"]] == ["Feeder", "Master"] and found["instead"] == ""


def test_two_shares_of_one_company_are_one_and_a_stand_in_is_named(known):
    found = lists.contents("MMM", known)
    assert found["rows"]["GOOG"] == ("Alphabet A", 0.2) and found["instead"] == "another"
    assert lists.contents("ZZZ", known) is None


def test_weights_that_add_up_to_a_little_over_the_whole_are_brought_back_to_it(monkeypatch):
    monkeypatch.setattr(lists, "setup", lambda: {"lists": {"M": {}}, "funds": {"MMM": {"list": "M"}}})
    found = lists.contents("MMM", lambda id: {"source": {}, "rows": [("A", "A", 0.61), ("B", "B", 0.41)]})
    assert sum(part for _, part in found["rows"].values()) == pytest.approx(1.0, abs=1e-12)


@pytest.mark.parametrize("rows", [[], [("A", "A", 0.0)], [("A", "A", 0.7), ("B", "B", 0.7)]])
def test_a_list_that_does_not_add_up_to_a_fund_is_an_error(monkeypatch, rows):
    monkeypatch.setattr(lists, "setup", lambda: {"lists": {"M": {"name": "M", "url": "https://lists.invented/m", "reads": "corgi"}}, "funds": {}})
    monkeypatch.setattr(lists.outside, "open_url", lambda request, timeout: io.BytesIO(b""))
    monkeypatch.setitem(lists.READERS, "corgi", lambda body: ("2026-01-01", rows))
    with pytest.raises(ValueError, match="do not add up"):
        lists.fetch("M")


def test_every_fund_has_a_list_and_every_list_a_reader_and_a_safe_address():
    known = json.loads(lists.FILE.read_text(encoding="utf-8"))
    assert all(f["list"] in known["lists"] for f in known["funds"].values())
    for one in known["lists"].values():
        assert one["reads"] in lists.READERS and one["url"].startswith("https://") and all(id in known["lists"] for id in one.get("inside", {}).values())


# ---------- the answer ----------
def ask(contents, held=None, base="USD"):
    held = held or {"AAA": 600, "FFF": 400}
    v = desk([trade("2026-01-01", t, "BUY", 1, x) for t, x in held.items()], {t: prices({"2026-01-01": x, "2026-06-01": x}) for t, x in held.items()} | {"SPY": prices(SPY)}).view(base, "average")
    a = look.answer(v, contents)
    assert contract.problems(a, contract.LookAnswer) == []
    lines = [*a["rows"], *(x for x in (a["others"], a["unnamed"]) if x)]
    assert sum(value(x["amount"]) for x in lines) == pytest.approx(value(a["whole"])) and sum(value(x["share"]) for x in lines) == pytest.approx(1)
    return a


def line(x):
    return tuple(round(value(x[k]), 6) for k in ("direct", "inside", "amount", "share"))


def test_a_company_held_directly_and_through_a_fund_is_one_line():
    a = ask({"FFF": {"rows": {"AAA": ("AAA Inc", 0.5), "BBB": ("BBB Inc", 0.25)}, "sources": [], "instead": ""}})
    assert [(r["id"], r["ticker"], *line(r)) for r in a["rows"]] == [("AAA", "AAA", 600, 200, 800, 0.8), ("BBB", None, 0, 100, 100, 0.1)]
    assert line(a["unnamed"]) == (0, 100, 100, 0.1) and a["others"] is None
    assert a["rows"][0]["amount"]["estimate"] and "estimate" not in a["rows"][0]["direct"]
    assert (a["funds"][0]["ticker"], value(a["funds"][0]["named"]), a["funds"][0]["count"]) == ("FFF", 0.75, 2)


def test_the_other_class_of_a_companys_shares_is_the_company_that_a_fund_names():
    a = ask({"FFF": {"rows": {"GOOG": ("Alphabet Inc", 0.5)}, "sources": [], "instead": ""}}, {"GOOGL": 600, "FFF": 400})
    assert [(r["id"], r["ticker"], *line(r)) for r in a["rows"]] == [("GOOG", "GOOGL", 600, 200, 800, 0.8)]


def test_a_fund_whose_list_cannot_be_read_stays_closed_and_says_why():
    a = ask({"FFF": {"why": "The list could not be read."}})
    assert [(r["id"], *line(r)) for r in a["rows"]] == [("AAA", 600, 0, 600, 0.6), ("FFF", 400, 0, 400, 0.4)]
    assert a["funds"][0]["named"] == {"value": None, "withheld": "The list could not be read."} and a["unnamed"] is None
    assert not any("estimate" in r["amount"] for r in a["rows"])


def test_the_long_tail_is_one_line_but_what_is_held_directly_is_always_listed():
    tail = {f"C{i:02}": (f"C{i}", 0.03) for i in range(30)}
    a = ask({"FFF": {"rows": tail, "sources": [], "instead": ""}}, {"AAA": 600, "FFF": 400, "ZZZ": 1})
    assert len(a["rows"]) == look.ROWS + 1 and a["rows"][-1]["id"] == "ZZZ" and a["others"]["count"] == 30 - (look.ROWS - 1)


def test_without_a_fund_there_is_none_to_open():
    assert ask({}, {"AAA": 600})["funds"] == []
