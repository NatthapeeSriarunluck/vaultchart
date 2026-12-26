# Vaultchart

A portfolio tracker that reads a trade ledger from a CSV address.

This repository holds code and invented test data only. Holdings, statements and research are private and are not here.

- Try it on the invented data: `VAULTCHART_FIXTURE=tests/charts/fixtures/main scripts/py -m scripts.charts --port 8790`
- Use your own ledger: put its address in `.env.local` as `SHEET_CSV_URL`. Never commit that file.
- Tests: `scripts/py -m scripts.charts.gate --quick`
- `scripts/thesis/theses.json`, `scripts/valuation/assumptions.json` and `scripts/valuation/watchlist.json` are samples.
