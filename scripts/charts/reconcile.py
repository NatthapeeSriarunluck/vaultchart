"""Check the tracker against the broker statements (Webull monthly, and the one Dime statement on file).

Usage (from the repo root; needs pdftotext and the statement PDFs in Statements/Monthly/Webull PDF/Raw):
  scripts/py -m scripts.charts.reconcile

For each statement it compares the month-end market value of stocks with what the tracker computes from the
Webull trades in the ledger, priced at Yahoo's month-end closes and converted at the statement's own
USD/THB rate (so only quantities and prices are being tested, not the exchange-rate source).
"""
import json
import re
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import portfolio as engine
from .__main__ import TRADES, daily

PDFS = sorted((Path(__file__).resolve().parents[2] / "Statements" / "Monthly" / "Webull PDF" / "Raw").glob("*.PDF"))
# What the Dime statement says: {"end": "YYYY-MM-DD", "USD": market value, "THB": market value} of securities on its last day. Kept beside
# the statements, never in the code; without the file that check is left out.
DIME = Path(__file__).resolve().parents[2] / "Statements" / "Monthly" / "dime.json"
NUMBER = re.compile(r"-?[\d,]+\.\d+")


def statement(pdf):
    """Period end, USD/THB rate and closing market value of stocks from one statement."""
    lines = subprocess.check_output(["pdftotext", "-layout", str(pdf), "-"]).decode("utf-8", "ignore").splitlines()
    out = {"file": pdf.name, "end": None, "fx": None, "close": None}
    for i, line in enumerate(lines):
        m = re.search(r"Period:\s*\d{2}/\d{2}/\d{4}\s*-\s*(\d{2})/(\d{2})/(\d{4})", line)
        if m:
            out["end"] = f"{m.group(3)}-{m.group(2)}-{m.group(1)}"
        m = re.search(r"USD/THB\s*=\s*([\d.]+)", line)
        if m:
            out["fx"] = float(m.group(1))
        if "Market Value (Stocks)" in line and "Market Value (Options)" in line and out["close"] is None:
            # The opening and closing rows follow the heading, but the extracted text scatters their cells over
            # several lines (and puts the 'Closing' label beside the opening row). So go by column instead:
            # the figures that sit under the "Market Value (Stocks)" heading are the opening value, then the closing one.
            left, right = line.index("Market Value (Stocks)"), line.index("Market Value (Options)")
            under = []
            for ln in lines[i + 1:i + 6]:
                if "CASH REPORT" in ln:
                    break
                under += [m.group() for m in NUMBER.finditer(ln) if left - 4 <= m.start() < right]
            if len(under) >= 2:
                out["close"] = float(under[1].replace(",", ""))
    return out


def holdings_at(trades, hist, end):
    """[(currency, shares, price)] of what `trades` (none dated after `end`) leave held at that day's close.

    The price is in the holding's own currency: the newest close on or before `end`, else the last trade's price."""
    if not trades:
        return []
    # the display currency moves neither the shares nor a price in the holding's own currency
    market = engine.Market(hist, hist["THB=X"]["closes"], "THB", min(t["date"] for t in trades), end)
    out = []
    for h in engine.replay(trades, market).holdings.values():
        if not h.open:
            continue
        close = market.closes[h.ticker].at(end) if h.ticker in market.closes else None
        source, price = (hist[h.ticker]["currency"], close) if close is not None else (h.paid[1], h.paid[0])
        out.append((h.currency, h.shares, price * market.rate(source, h.currency, end)))
    return out


def main():
    if not shutil.which("pdftotext"):
        sys.exit("pdftotext not found on PATH (install poppler).")
    if not PDFS:
        sys.exit("No Webull statements found.")
    trades = [t for t in json.loads(TRADES.read_text(encoding="utf-8"))["trades"] if t["broker"] == "Webull" and t["action"] in ("BUY", "SELL")]
    symbols = sorted({t["ticker"] for t in trades} | {"THB=X"})
    with ThreadPoolExecutor(8) as pool:
        hist = dict(zip(symbols, pool.map(lambda s: daily(s, {"range": "2y"}), symbols)))

    def value(until, end, rate):
        sub = [t for t in trades if t["date"] <= until]
        # each holding in its own currency; only dollar holdings are converted, at the statement's rate
        return sum(shares * price * (rate if currency == "USD" else 1.0) for currency, shares, price in holdings_at(sub, hist, end))

    print(f"{'month end':11} {'statement':>13} {'tracker':>13} {'difference':>11}   note")
    worst, unread = 0.0, 0
    for s in map(statement, PDFS):
        if not s["end"] or s["close"] is None or not s["fx"]:
            print(f"{s['file']:11} could not be read")
            unread += 1
            continue
        mine = value(s["end"], s["end"], s["fx"])
        gap, note = mine - s["close"], ""
        if abs(gap) > 1.0:
            # A purchase on the last day of the month is in the tracker but may not be in the statement yet.
            before = value(max((t["date"] for t in trades if t["date"] < s["end"]), default=s["end"]), s["end"], s["fx"])
            if abs(before - s["close"]) < abs(gap) * 0.1 + 1.0:
                gap_after, note = before - s["close"], "matches once trades made on the last day of the month are left out"
                print(f"{s['end']:11} {s['close']:13,.2f} {mine:13,.2f} {gap:11,.2f}   {note} ({gap_after:,.2f})")
                continue
            worst = max(worst, abs(gap) / max(s["close"], 1.0))
        print(f"{s['end']:11} {s['close']:13,.2f} {mine:13,.2f} {gap:11,.2f}   {note}")
    said = json.loads(DIME.read_text(encoding="utf-8")) if DIME.exists() else None
    dime = said and [t for t in json.loads(TRADES.read_text(encoding="utf-8"))["trades"]
            if t["broker"] == "Dime" and t["action"] in ("BUY", "SELL") and t["date"] <= said["end"]]
    if dime:
        names = sorted({t["ticker"] for t in dime} | {"THB=X"})
        with ThreadPoolExecutor(8) as pool:
            prices = dict(zip(names, pool.map(lambda s: daily(s, {"range": "2y"}), names)))
        held = holdings_at(dime, prices, said["end"])
        print()
        print(f"Dime, {said['end']}")
        for currency in ("USD", "THB"):
            mine = sum(shares * price for c, shares, price in held if c == currency)
            gap = mine - said[currency]
            worst = max(worst, abs(gap) / said[currency])
            print(f"{currency + ' holdings':11} {said[currency]:13,.2f} {mine:13,.2f} {gap:11,.2f}")
    if unread:
        print(f"{unread} of {len(PDFS)} statements could not be read, so they were not compared.")
    if worst >= 0.001:
        print(f"Largest unexplained difference: {worst:.2%}")
    elif unread < len(PDFS) or dime:
        print("Every other statement reconciles." if unread else "Every statement reconciles.")


if __name__ == "__main__":
    main()
