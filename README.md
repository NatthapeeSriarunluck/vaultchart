# Vaultchart

A portfolio tracker that reads a trade ledger from a CSV address.

This repository holds code and invented test data only. Holdings, statements and research are private and are not here.

- Try it on the invented data: `VAULTCHART_FIXTURE=tests/charts/fixtures/main scripts/py -m scripts.charts --port 8790`
- Use your own ledger: put its address in `.env.local` as `SHEET_CSV_URL`. Never commit that file.
- Tests: `scripts/py -m scripts.charts.gate --quick`
- Before a merge: `scripts/py -m scripts.charts.gate`. It runs the browser tests too, except the spec files that have passed already on exactly the same files; `--all` runs every one. Run one browser test run at a time: several side by side are no faster, and tests hit their time limits.
- `scripts/thesis/theses.json`, `scripts/valuation/assumptions.json` and `scripts/valuation/watchlist.json` are samples. A hosted copy reads the real ones from a private GitHub repo: set `PRIVATE_DATA_REPO` (`owner/name`) and `PRIVATE_DATA_TOKEN` (a token that can only read that repo's contents) in the Vercel project. Without them the live site says the memo file is not here, and never shows the samples.
