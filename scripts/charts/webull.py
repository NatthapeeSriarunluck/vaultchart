"""Check the trades Sheet against what Webull Thailand says the account holds right now.

Reads only: the account list, its positions and its cash. It never places, changes or cancels an order.

Setup, once:
  1. pip install --upgrade webull-openapi-python-sdk     (into the Python that scripts/py runs)
  2. Put WEBULL_APP_KEY and WEBULL_APP_SECRET in the repo-root .env.local (gitignored).
  3. scripts/py -m scripts.charts.webull                 and approve the request in the Webull app.
     The approval is saved in scripts/charts/.webull (gitignored), so the server can then use it.

The Sheet stays the record. This only shows where the two disagree: a trade missing from the Sheet,
a corporate action other than a split, or a typing slip. Splits are counted, as everywhere in the app.
"""
import json
import logging
import sys

from . import outside
from .holdings import DATA

HOST = "api.webull.co.th"
TOKEN_DIR = DATA / ".webull"
CASH_LOG = DATA / "webull_cash.json"     # {date: {currency: cash}}, one entry per day the server read the account
CASH_CURRENCIES = ("THB", "USD")        # always stated, so an empty balance is recorded as zero, not as unknown
SETUP = "Webull is not set up. See the top of scripts/charts/webull.py."


def sheet_symbol(symbol, currency):
    """Webull's name for a holding as the Sheet writes it: Thai-listed ones carry .BK there."""
    return symbol + ".BK" if currency == "THB" and "." not in symbol else symbol


def compare(trades, positions):
    """One row per holding either side knows about, biggest disagreement first.

    trades: the ledger rows, in the shares of today. positions: Webull's own list (symbol, currency, quantity, cost_price, last_price).
    A holding also counts as matching when the Sheet rows with no broker named make up the whole gap.
    """
    sheet, loose = {}, {}                           # loose: rows whose note names no broker
    for t in trades:
        if t["broker"] in ("Webull", "Not recorded") and t["action"] in ("BUY", "SELL"):
            book = sheet if t["broker"] == "Webull" else loose
            book[t["ticker"]] = book.get(t["ticker"], 0.0) + (t["qty"] if t["action"] == "BUY" else -t["qty"])
    held = {sheet_symbol(p["symbol"], p["currency"]): p for p in positions}
    rows = []
    for ticker in sorted(set(sheet) | set(held)):
        ours, p = sheet.get(ticker, 0.0), held.get(ticker)
        theirs = float(p["quantity"]) if p else 0.0
        if abs(ours) < 1e-6 and abs(theirs) < 1e-6:
            continue                                # bought and sold in full, and Webull agrees
        spare = loose.get(ticker, 0.0)
        exact = abs(ours - theirs) < 1e-4
        rows.append({"ticker": ticker, "currency": p["currency"] if p else "", "sheet": round(ours, 6), "webull": theirs,
                     "diff": round(ours - theirs, 6), "match": exact or abs(ours + spare - theirs) < 1e-4,
                     "unlabelled": 0.0 if exact else round(spare, 6),      # shares that agree only once unlabelled rows are counted as Webull's
                     "cost": float(p["cost_price"]) if p else None, "last": float(p["last_price"]) if p else None})
    rows.sort(key=lambda r: (r["match"], r["ticker"]))
    return rows


def fetch(key, secret, wait=300):
    """Webull's positions and cash for the first account. wait: seconds to allow for the approval in the app."""
    if outside.fixture:
        return outside.fixture.webull()
    try:
        from webull.core.client import ApiClient
        from webull.trade.trade_client import TradeClient
    except ImportError:
        raise LookupError("The Webull SDK is not installed. Run: pip install --upgrade webull-openapi-python-sdk")
    if not key or not secret:
        raise LookupError(SETUP)
    TOKEN_DIR.mkdir(parents=True, exist_ok=True)
    client = ApiClient(key, secret, "th", token_check_duration_seconds=wait)
    client.add_endpoint("th", HOST)
    client.set_token_dir(str(TOKEN_DIR))
    # Each TradeClient adds a console and a file handler to the SDK's shared logger and never removes them, so every
    # read would log once more than the one before. Once the logger has them, tell the SDK this client is set up.
    if any(isinstance(h, logging.StreamHandler) for h in logging.getLogger("webull.core").handlers):
        client._stream_logger_set = True
    account = TradeClient(client).account_v2

    def ask(call, *args):
        res = call(*args)
        if res.status_code != 200:
            raise LookupError(f"Webull answered {res.status_code}: {res.text[:200]}")
        return res.json()

    accounts = ask(account.get_account_list)
    if not accounts:
        raise LookupError("Webull returned no accounts for this key.")
    account_id = accounts[0]["account_id"]
    balance = ask(account.get_account_balance, account_id)
    cash = {a["currency"]: float(a["cash_balance"]) for a in balance.get("account_currency_assets", []) if float(a["cash_balance"])}
    return {"account": accounts[0].get("account_number", ""), "positions": ask(account.get_account_position, account_id),
            "cash": cash, "total_value": float(balance.get("total_market_value") or 0), "total_currency": balance.get("total_asset_currency", "")}


def balance_rows(log):
    """Ledger Balance rows (see holdings.py) for every day in the cash log: Webull's real cash, per currency."""
    return [{"date": day, "ticker": "", "action": "BALANCE", "qty": 0.0, "price": 0.0, "fee": 0.0, "amount": float(amount),
             "currency": currency, "broker": "Webull", "time": ""}
            for day, cash in sorted(log.items()) for currency, amount in sorted(cash.items())]


def logged():
    """The cash log, {day: {currency: cash}}; empty when there is none."""
    try:
        return json.loads(CASH_LOG.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def logged_rows():
    """Balance rows for every day in the log, without asking Webull."""
    return balance_rows(logged())


def cash_rows(key, secret, today, wait=5):
    """Balance rows from Webull's cash: today's, read now and added to the log, plus every earlier day in the log.

    If Webull cannot be reached or is not set up, the rows are the logged days alone (none on a fresh install)."""
    try:
        log = json.loads(CASH_LOG.read_text(encoding="utf-8"))
    except OSError:
        log = {}
    except ValueError:                              # damaged: kept beside, as its days cannot be read again from Webull
        CASH_LOG.replace(CASH_LOG.with_suffix(".damaged.json"))
        log = {}
    try:
        cash = fetch(key, secret, wait)["cash"]
    except Exception:
        return balance_rows(log), False
    reading = {c: cash.get(c, 0.0) for c in dict.fromkeys(CASH_CURRENCIES + tuple(cash))}
    if log.get(today) != reading:
        log[today] = reading
        tmp = CASH_LOG.with_suffix(".tmp")          # write beside, then swap in, so a crash never leaves half a file
        tmp.write_text(json.dumps(log, indent=1, sort_keys=True), encoding="utf-8", newline="\n")
        tmp.replace(CASH_LOG)
    return balance_rows(log), True


def check(key, secret, trades, wait=300):
    """What the page shows: the comparison rows, Webull's cash, and how many holdings disagree.

    trades: gives the ledger rows, in the shares of today. Asked only once Webull has answered: `wait` is for the approval in the app."""
    live = fetch(key, secret, wait)
    rows = compare(trades(), live["positions"])
    return {"account": live["account"], "rows": rows, "mismatches": sum(not r["match"] for r in rows),
            "cash": live["cash"], "total_value": live["total_value"], "total_currency": live["total_currency"]}


def main():
    from .__main__ import env, trades_of_today
    try:
        result = check(env("WEBULL_APP_KEY"), env("WEBULL_APP_SECRET"), trades_of_today)
    except LookupError as e:
        sys.exit(str(e))
    print(f"Account {result['account']}: {len(result['rows'])} holdings, {result['mismatches']} disagree with the Sheet")
    print(f"{'Ticker':<12}{'Sheet':>14}{'Webull':>14}{'Difference':>14}")
    for r in result["rows"]:
        print(f"{r['ticker']:<12}{r['sheet']:>14,.4f}{r['webull']:>14,.4f}{r['diff']:>14,.4f}{'' if r['match'] and not r['unlabelled'] else f"   matches with {r['unlabelled']:,.0f} from rows with no broker named" if r['match'] else '   <-- check'}")
    print("Cash at Webull: " + (", ".join(f"{amount:,.2f} {c}" for c, amount in result["cash"].items()) or "none"))


if __name__ == "__main__":
    main()
