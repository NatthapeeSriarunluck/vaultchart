"""Read the trades Sheet (as CSV) into the two files Vaultchart works from.

The running server does this by itself every few minutes (see sync_sheet in __main__.py). To do it by
hand from a CSV export:
  scripts/py -m scripts.charts.holdings path/to/sheet-export.csv

Open quantity = buys minus sells per ticker; average cost uses the average-cost method, fees included.
The outputs, scripts/charts/holdings.json and trades.json, are gitignored: a local copy of the Sheet,
which stays the source of truth.
"""
import csv
import io
import math
import re
import json
import os
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from . import outside

# Where the local copy lives: beside this file, or in VAULTCHART_DATA where the code's own folder is
# read-only (the Vercel deployment sets it to /tmp, see api/index.py).
DATA = outside.data_folder(Path(__file__).parent)
OUT = DATA / "holdings.json"
TRADES = DATA / "trades.json"     # the full ledger, for the portfolio page
BROKERS = ("dime", "webull", "wealthx", "bitkub", "krungsri", "ktam", "lh", "settrade", "innovestx")
# Besides Buy and Sell, the Sheet may hold cash rows. Their amount is Shares x Price, or just Price:
#   Dividend  Ticker = the holding, Commission = tax withheld (taken off the amount)
#   Interest  Ticker left blank, Commission = tax withheld
#   Fee, Deposit, Withdraw  Ticker left blank
#   Balance   Ticker left blank, Price = the cash really in the account that day, Note starts with the broker.
#             One row per broker and currency. The tracker trues its cash up to the total (see portfolio.py).
CASH_ACTIONS = ("DIVIDEND", "INTEREST", "FEE", "DEPOSIT", "WITHDRAW", "BALANCE")
ALIASES = {"DIV": "DIVIDEND", "DIVIDENDS": "DIVIDEND", "WITHDRAWAL": "WITHDRAW", "FEES": "FEE", "CASH BALANCE": "BALANCE", "CASH": "BALANCE",
           # Portseido's own names for cash rows: a tax or interest paid is money out, like a fee
           "INTEREST INCOME": "INTEREST", "TAXES": "FEE", "TAX": "FEE", "INTEREST EXPENSE": "FEE"}
# The trades Sheet, exported as CSV. Its address is private: it comes only from SHEET_CSV_URL, in .env.local or the Vercel project.


def env(name):
    """A value from the environment (how the Vercel deployment gets its keys), else the repo-root .env.local (gitignored), or ''."""
    if outside.fixture:
        return outside.fixture.key(name)
    if os.environ.get(name):
        return os.environ[name]
    path = Path(__file__).resolve().parents[2] / ".env.local"
    if not path.exists():
        return ""
    return next((line.split("=", 1)[1].strip() for line in path.read_text(encoding="utf-8").splitlines() if line.startswith(name + "=")), "")


def sheet_url():
    url = env("SHEET_CSV_URL")
    if not url:
        raise RuntimeError("SHEET_CSV_URL is not set: put the CSV address of the trades Sheet in .env.local")
    return url


def today():
    """Today's date in Bangkok, where the portfolio is kept, whatever clock the server runs on (Vercel runs on UTC)."""
    return (datetime.fromtimestamp(outside.now(), timezone.utc) + timedelta(hours=7)).date()
CLOCK = re.compile(r"\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b")


def clock(row):
    """Time of day as HH:MM:SS from an optional Time column, or from the note, or ''."""
    found = CLOCK.search(row.get("Time", "")) or CLOCK.search(row.get("Note", ""))
    return f"{int(found.group(1)):02d}:{found.group(2)}:{found.group(3) or '00'}" if found and int(found.group(1)) < 24 else ""


def is_day(text):
    """Is this a real date, written like 2026-05-18? The rows are sorted and compared by it as text."""
    try:
        return date.fromisoformat(text).isoformat() == text
    except ValueError:
        return False


def as_number(text):
    """A typed number, with or without commas for thousands; an empty cell is 0. None when it holds anything else."""
    try:
        value = float(text.replace(",", "") or 0)
    except ValueError:
        return None
    return value if math.isfinite(value) else None


def build(csv_path):
    with open(csv_path, encoding="utf-8-sig", newline="") as f:
        return build_text(f.read())


def build_text(text):
    """(holdings summary, full ledger) from the Sheet's CSV text. Each row of the ledger carries the Sheet's own row, as it was typed."""
    book, latest, ledger, unused = {}, "", [], []
    rows = [{(k or "").strip(): (v or "").strip() for k, v in row.items()} for row in csv.DictReader(io.StringIO(text.lstrip("\ufeff")))]
    for number, row in sorted(enumerate(rows, 2), key=lambda numbered: numbered[1].get("Date", "")):       # row 1 is the headings
        typed = {"row": number, "cells": {name: text for name, text in row.items() if name and isinstance(text, str) and text}}
        leave_out = lambda why: unused.append({**typed, "why": why})
        ticker, action = row.get("Ticker", "").upper(), row.get("Action", "").upper()
        action = ALIASES.get(action, action)
        if action not in ("BUY", "SELL") + CASH_ACTIONS or (action in ("BUY", "SELL") and not ticker):
            # A row the tracker cannot use must not vanish quietly. One with only a remark or a currency is no lost trade.
            if action:
                leave_out(f"a {action.capitalize()} row needs a ticker." if action in ("BUY", "SELL") else f"the action \"{row.get('Action', '')}\" is not one the tracker knows.")
            elif ticker or row.get("Shares") or row.get("Price"):
                leave_out("it has no Action.")
            continue
        if not is_day(row.get("Date", "")):
            leave_out("its date must be written like 2026-05-18.")
            continue
        qty, price, fee = as_number(row.get("Shares", "")), as_number(row.get("Price", "")), as_number(row.get("Commission", ""))
        wrong = next((column for column, value in (("Shares", qty), ("Price", price), ("Commission", fee)) if value is None), None)
        if wrong:                                       # without its text, which may be an amount
            leave_out(f"its {wrong} must be a number.")
            continue
        if action in ("BUY", "SELL") and not qty:
            leave_out(f"a {action.capitalize()} row needs a number of shares.")
            continue
        if action in ("BUY", "SELL") and qty < 0:
            leave_out("its Shares must not be negative: the Action says whether it was bought or sold.")
            continue
        if action != "BALANCE":                     # a balance check is not a trade
            latest = max(latest, row.get("Date", ""))
        # the broker: the Sheet's Broker column, or for rows written before it existed the first word of the note
        broker = (row.get("Broker") or row.get("Note", "").split(" ")[0]).strip(" ;,").lower()
        if action in CASH_ACTIONS:
            amount = qty * price if qty and price else (price or qty)
            ledger.append({"date": row.get("Date", ""), "ticker": ticker if action == "DIVIDEND" else "", "action": action, "qty": 0.0, "price": 0.0,
                           "fee": fee if action in ("DIVIDEND", "INTEREST") else 0.0,          # tax withheld
                           "amount": amount - (fee if action in ("DIVIDEND", "INTEREST") else 0.0),
                           "currency": (row.get("Currency") or "USD").upper(),
                           "broker": broker.capitalize() if broker in BROKERS and action != "DIVIDEND" else "", "time": clock(row), "sheet": typed})
            continue
        p = book.setdefault(ticker, {"qty": 0.0, "cost": 0.0, "currency": (row.get("Currency") or "USD").upper(), "brokers": set()})
        first = broker
        if first in BROKERS:
            p["brokers"].add(first.capitalize())
        ledger.append({"date": row.get("Date", ""), "ticker": ticker, "action": action, "qty": qty, "price": price,
                       "fee": fee, "currency": p["currency"],
                       "broker": first.capitalize() if first in BROKERS else "Not recorded", "time": clock(row), "sheet": typed})
        if action == "BUY":
            p["qty"] += qty
            p["cost"] += qty * price + fee          # fees are part of cost, as on the portfolio page
        else:
            avg = p["cost"] / p["qty"] if p["qty"] > 0 else price
            p["qty"] -= qty
            p["cost"] -= qty * avg
    positions, warnings = [], []
    for ticker, p in sorted(book.items()):
        if p["qty"] < -1e-6:
            warnings.append(f"{ticker}: sells exceed buys by {-p['qty']:g} (missing opening balance?)")
        if p["qty"] > 1e-6:
            positions.append({"ticker": ticker, "symbol": ticker, "qty": round(p["qty"], 8),
                              "avg_cost": p["cost"] / p["qty"], "currency": p["currency"], "brokers": sorted(p["brokers"])})
    skipped = [f"Sheet row {u['cells'].get('Date', '')} {u['cells'].get('Ticker', '').upper()} was left out: {u['why']}" for u in unused]
    return {"latest_trade": latest, "generated": today().isoformat(), "positions": positions, "warnings": warnings, "skipped": skipped, "unused": unused}, ledger


def save(data, ledger):
    """Write both files. Returns True when the trades differ from what was saved before."""
    try:
        changed = json.loads(TRADES.read_text(encoding="utf-8"))["trades"] != ledger
    except (OSError, ValueError, KeyError):
        changed = True
    files = ((OUT, json.dumps(data, indent=1)),
             (TRADES, json.dumps({"latest_trade": data["latest_trade"], "generated": data["generated"], "skipped": data.get("skipped", []), "unused": data.get("unused", []), "trades": ledger})))
    for path, text in files:                        # write beside, then swap in, so a reader never sees half a file
        tmp = path.with_suffix(".tmp")
        tmp.write_text(text, encoding="utf-8", newline="\n")
        tmp.replace(path)
    return changed


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    data, ledger = build(sys.argv[1])
    save(data, ledger)
    print(f"{len(data['positions'])} open positions, latest trade {data['latest_trade']} -> {OUT.name}")
    for w in data["warnings"]:
        print("warning:", w)
