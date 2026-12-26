# Fixtures

Two invented portfolios for tests and screenshots. Nothing here is a real holding, amount or price: the tickers exist, the numbers are made up.

Run the app on one of them:

```
VAULTCHART_FIXTURE=tests/charts/fixtures/main scripts/py -m scripts.charts --port 8790
```

In this mode every outside answer comes from the folder, the clock stands still at `now`, `.env.local` is not read, the local copy of the Sheet goes to a temporary folder, and any request that tries to leave the machine is refused. `/api/fixture` shows the clock and the list of refused addresses, which should be empty. The code is in `scripts/charts/outside.py` and `scripts/charts/fixture.py`.

| Fixture | What it is for |
|---|---|
| `main` | 16 months. Two currencies, a Thai depositary receipt, a fund, bitcoin, a split, recorded and estimated dividends, deposits and withdrawals in every period, a full sale and a re-purchase, a sale out of two purchases at different prices (so the cost basis matters), a sale with no purchase, cash with balance checks, trade fees and a fee row, a row the tracker cannot read, and one memo for each verdict |
| `short` | Ten weeks, no deposits on record, one holding with no price. For figures that must be withheld or shown as missing. It borrows prices and companies from `main` |

| File | Holds |
|---|---|
| `fixture.json` | `now`, stand-ins for the secret keys, `base` (a folder to borrow missing files from), which logos exist |
| `ledger.csv`, `portfolios.csv` | The two tabs of the Google Sheet |
| `prices/*.csv` | Daily bars, split-adjusted. Shorter and longer bars are worked out from these |
| `symbols.json` | Name, market, currency, splits, dividends, and today's price before the US market opens (`pre`) |
| `companies.json` | Figures, earnings date, past multiples and headlines for the watchlist's side panel |
| `funds.json`, `lists/` | Which list is for which fund, and the lists as the fund companies publish them: a web page and a PDF. `published` in `fixture.json` is the date a server would send with one |
| `webull.json`, `webull_cash.json` | The broker's positions and cash today, and the cash already logged |
| `assumptions.json`, `watchlist.json`, `theses.json`, `journal.json` | Valuation models, memos and the decisions journal |
| `expected.json`, `parity.json` | The answers, see below |

`make.py` writes `prices/`. It is only needed to add a symbol or change a price path.

## The two answer files

| File | Holds | Written by |
|---|---|---|
| `main/expected.json` | The **correct** value of every money and return figure | `scripts/py tests/charts/fixtures/expected.py` |
| `main/parity.json` | What the browser code worked out before the figures moved to the server, faults included | Nothing any more. It was written once, by the browser code that phase 1 deletes, and is kept as it is (spec 11.2) |

`expected.md` is the rule book: every definition in words, the key format both files share, and, in section 8, where the two files differ and why. `expected.py` shares no code with the app's own calculations, so that each can check the other. A second script, written separately from the same rules, gave the same 24,742 values before the first version was accepted.

**How they are used.** `tests/charts/figures.py` lays the answers of the API out by the same figure ids and keys, so it is also the list of where each figure stands in the API. `tests/charts/test_answers.py` then checks:

- every value of `expected.json` against the API, in all 20 contexts, with nothing allowed beyond the last digits;
- every value of `parity.json` against the API, under the two conditions it was written in (NVDA at its last close, portfolios by type). Each allowed difference is in the table `INTENDED` in that test, with its cause; a difference outside the table fails, and so does an entry that matches nothing;
- the two calculators (F219 to F233) against `parity.json`, with what was typed then.

`tests/charts/test_expected.py` checks that `expected.json` is still what `expected.py` writes.

`scripts/charts/web/tests/browser/figures.spec.ts` then holds the screen against `expected.json`: every figure on every page must show the value, in the right words, for the currency, cost basis, portfolio, period and method chosen, and changing one control must change only the figures it governs (spec 11.3). No figure may stand beside a name that belongs to another one, or have the colour of the opposite sign. `files.spec.ts` checks the numbers that are not on the page itself: in the saved CSV files, in the tooltips of the portfolio tiles, and whether the rebalance page says Buy or Sell.

In `parity.json` the portfolios are the ones by type (`all`, `stocks`, `etfs`, `bitcoin`), in `expected.json` those of `portfolios.csv`. On this fixture `all` is `Total`, `etfs` is `World index` and `bitcoin` is `Bitcoin`.

The same figure has the same key in both files. Some keys are in one file only. `parity.json` alone has every day of a chart in `THB|average|all` (elsewhere both keep month ends), the goal and rebalance calculators, and figures the redesign retires. `expected.json` alone has every method, recorded and estimated dividends apart (F034), and the short periods the old app left out.

**Changing the main fixture makes both out of date.** Change the ledger or a price only for a reason. `expected.json` can be written again; read the difference before accepting it. `parity.json` cannot, so the parity tests end when the fixture it describes changes.
