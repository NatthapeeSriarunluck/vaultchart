// What the app before the redesign had, and no other spec looks at (docs/vaultchart/kept.md).
import { readFileSync } from 'node:fs';
import { expect, MAIN, open, test } from './support';

/** The files that can be saved: the page, its name, the columns it had, and the other ways to show the page, which change nothing in the file. Two are named after the figures now: "Unrealized gain" was "Unrealized", and "Realized gain" was "Realized". */
const FILES: [path: string, name: RegExp, columns: string[], shown?: string[]][] = [
  ['/holdings', /^positions-2026-05-20\.csv$/, ['Ticker', 'Name', 'Type', 'Quantity', 'Currency', 'Avg cost', 'Price', 'Value (THB)', 'Weight', 'Cost (THB)', 'Unrealized gain (THB)', 'Unrealized gain %', 'Realized gain (THB)', 'First buy', 'Brokers'], ['?cols=valuation', '?view=bars', '?view=map']],
  ['/holdings/closed', /^closed-positions-2026-05-20\.csv$/, ['Ticker', 'Realized gain (THB)', 'Return on cost', 'Cost of shares sold (THB)', 'First buy', 'Last sale']],
  ['/ledger', /^transactions-2026-05-20\.csv$/, ['Date', 'Ticker', 'Side', 'Quantity', 'Price', 'Fee', 'Currency', 'Amount (THB)', 'Realized gain (THB)', 'Broker']],
  ['/markets?r=1M', /^watchlist-1M\.csv$/, ['Symbol', 'Change %']],
];
for (const [path, name, columns, others = []] of FILES) test(`the file of ${path} opens in a spreadsheet as it did, with every column it had, whatever is on screen`, async ({ page }) => {
  const saved: string[] = [];
  for (const shown of ['', ...others]) {
    await open(page, path + shown);
    const [file] = await Promise.all([page.waitForEvent('download'), page.locator('main [data-export]').first().click()]);
    expect(file.suggestedFilename()).toMatch(name);
    saved.push(readFileSync((await file.path())!, 'utf8'));
  }
  const [text] = saved, [heads, ...rows] = text.slice(1).split('\n');
  expect(text[0], 'the mark that tells a spreadsheet how the letters are written').toBe('\ufeff');
  expect(heads.split(',').filter(head => columns.includes(head))).toEqual(columns);
  expect(rows.length).toBeGreaterThan(1);
  others.forEach((shown, i) => expect.soft(saved[i + 1].split('\n').sort(), `${path}${shown} has the same rows and columns`).toEqual(text.split('\n').sort()));
});

test('the app can be installed: its manifest and its icon are there, and the page names them', async ({ page }) => {
  await open(page, '/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href'), answer = await page.request.get(MAIN + href), manifest = await answer.json();
  expect(answer.headers()['content-type']).toContain('application/manifest+json');
  expect(manifest).toMatchObject({ name: 'Vaultchart', start_url: '/', display: 'standalone', background_color: expect.stringMatching(/^#/), theme_color: expect.stringMatching(/^#/) });
  const icon = await page.request.get(MAIN + manifest.icons[0].src);
  expect([icon.status(), icon.headers()['content-type']]).toEqual([200, 'image/svg+xml']);
});

test('the bar of the browser on a phone, and that of the installed app, have the colour of the navbar in either look', async ({ page }) => {
  await open(page, '/');
  const bar = () => page.evaluate(() => { const probe = document.body.appendChild(document.createElement('i')); probe.style.color = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content; const { color } = getComputedStyle(probe); probe.remove(); return [color, getComputedStyle(document.querySelector('header')!).backgroundColor]; });
  const [dark, navbar] = await bar();
  expect(dark).toBe(navbar);
  await page.getByRole('button', { name: 'Switch theme' }).click();
  await expect.poll(async () => { const [asked, shown] = await bar(); return asked === shown && asked !== dark; }).toBe(true);
});

/** What a page explains where its figures stand. The old app had each of these as a hint or a footnote (gaps B2 to B5, B8, B10 and B12). */
const NOTES: [path: string, texts: string[]][] = [
  ['/holdings/allocation', ['1.00 is two holdings that rise and fall together, 0 two that have nothing to do with each other, and below 0 two that tend to go opposite ways.', 'A Thai DR is measured on its own price, which trades at other hours than the US share',
    'Sector, industry and country come from a short list in scripts/charts/classify.py. A Thai DR is classed as the company behind it, and what is not on the list goes by its type.']],
  ['/holdings/allocation?by=country', ['what is not on the list is not classified.']],
  ['/holdings/allocation?view=gain', ['Only what stands above its cost counts here']],
  ['/holdings/allocation?view=loss', ['Only what stands below its cost counts here']],
  ['/performance', ['The same deposits and withdrawals, on the same days, put into the benchmark instead.']],
  ['/performance/risk', ['Its move for each 1% the S&P 500 moves', 'Yearly return that its beta does not explain']],
  ['/performance/income', ['if each holding pays again what it paid over the last twelve months, on the same days, before tax', 'A payment is projected on the day that the same one came last year.']],
  ['/performance/purchases', ['Each purchase is judged on its own, and a sale uses up the oldest shares first.', 'fees and currency moves counted and dividends not', 'Against the S&P 500 is that gain less what the same money in the S&P 500 fund gained']],
];
for (const [path, texts] of NOTES) test(`${path} still explains its figures`, async ({ page }) => {
  await open(page, path);
  for (const text of texts) await expect.soft(page.locator('main')).toContainText(text);
});

test('the Calendar says when the hour of a report is not known', async ({ page }) => {
  await page.route(url => url.pathname === '/api/reviews', async route => {
    const answer = await route.fetch(), json = await answer.json(), calendar = json.calendar.map((r: { kind: string }) => r.kind === 'earnings' ? { ...r, text: 'Earnings' } : r);
    await route.fulfill({ response: answer, json: { ...json, calendar } });
  });
  await open(page, '/reviews/calendar');
  await expect(page.locator('main tr').filter({ hasText: 'Earnings' }).first()).toContainText('time not announced');
});

test('a company has its logo, and its first letter where there is none', async ({ page }) => {
  await page.route(url => url.pathname === '/api/logo' && url.searchParams.get('symbol') === 'KO', route => route.fulfill({ status: 404, json: { error: 'No logo' } }));
  await open(page, '/holdings');
  const row = (ticker: string) => page.locator('main tbody tr').filter({ has: page.locator(`[data-row="${ticker}"]`) }).first();
  await expect.poll(() => row('AAPL').locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  for (const [ticker, letter] of [['KO', 'K'], ['DEMOEQ.BKFUND', 'D']] as const) {      // one the server has no logo of, and a fund, which has none
    await expect(row(ticker).getByText(letter, { exact: true })).toBeVisible();
    await expect(row(ticker).locator('img')).toHaveCount(0);
  }
});
