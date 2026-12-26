// The ledger: the transactions, as the app worked them out and beside the Sheet's own rows, and the page of the data health (docs/vaultchart/spec.md, 8.5).
// Their figures are checked in registry.spec.ts and figures.spec.ts.
import type { Locator, Page } from '@playwright/test';
import type { HealthAnswer, TradeRow, TradesAnswer } from '../../src/data/api';
import { MAIN, SHORT, expect, open, setStored, shown, test } from './support';
import { sideways, small, sound } from './sound';

const PHONE = { width: 390, height: 844 }, PATH = '/ledger', SHEET = '/ledger?view=sheet', HEALTH = '/ledger/health', DOTS = '•••••';
const table = (page: Page) => page.getByRole('table', { name: 'Transactions', exact: true }), unused = (page: Page) => page.getByRole('table', { name: 'Rows that gave no transaction' });
const rows = (page: Page) => table(page).locator('tbody tr[data-key]'), row = (page: Page, key: string) => table(page).locator(`tbody tr[data-key="${key}"]`);
const heading = (page: Page, name: string) => table(page).getByRole('columnheader', { name: new RegExp(`^${name}( [▲▼])?$`) }), search = (page: Page) => page.getByRole('textbox', { name: 'Search transactions' });
const keys = (page: Page) => rows(page).evaluateAll(all => all.map(tr => (tr as HTMLElement).dataset.key!)), address = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);
const figure = (where: Locator, id: string, part?: string) => where.locator(`[data-fig="${id}"]${part ? `[data-part="${part}"]` : ''}`), panel = (page: Page) => page.locator('[data-panel]');
const trades = async (page: Page, p = 'Total', site = MAIN): Promise<TradesAnswer> => (await page.request.get(`${site}/api/trades?base=THB&basis=average&p=${encodeURIComponent(p)}`)).json();
const press = (page: Page, name: string) => page.getByRole('group', { name: 'Rows', exact: true }).getByRole('button', { name, exact: true }).click();
/** Change what the server answers at one address. */
const answer = <T>(page: Page, path: string, change: (said: T) => T) => page.route(url => url.pathname === path, async route => { const real = await route.fetch(); await route.fulfill({ response: real, json: change(await real.json()) }); });

test.describe('every form of the transactions', () => sound([PATH, SHEET, `${SHEET}&sort=row`]));
test.describe('every form of the data health', () => sound([HEALTH]));

test.describe('the transactions, as the app worked them out', () => {
  test('are all there at once, newest first, with how many there are', async ({ page }) => {
    await open(page, PATH);
    const T = await trades(page);
    await expect(rows(page)).toHaveCount(T.rows.length);
    await expect(heading(page, 'Date')).toHaveAttribute('aria-sort', 'descending');
    const days = (await keys(page)).map(key => key.slice(0, 10));
    expect(days).toEqual([...days].sort().reverse());
    await expect(page.getByRole('region', { name: 'Transactions' })).toContainText(`${T.rows.length} rows`);
    await expect(unused(page)).toHaveCount(0);
  });

  test('every column sorts, and the address has the order', async ({ page }) => {
    await open(page, PATH);
    const T = await trades(page), SIDES: Record<string, string> = { BUY: 'Buy', SELL: 'Sell', DIVIDEND: 'Dividend', INTEREST: 'Interest', FEE: 'Fee', DEPOSIT: 'Deposit', WITHDRAW: 'Withdrawal' };
    const by: [name: string, key: string, of: (r: TradeRow) => string | number | null | undefined, first: '' | '-'][] = [
      ['Holding', 'ticker', r => r.ticker || null, ''], ['Side', 'side', r => SIDES[r.action], ''], ['Quantity', 'qty', r => r.shares?.value, '-'], ['Price', 'price', r => r.price?.value, '-'], ['Fee', 'fee', r => r.fee?.value, '-'],
      ['Amount', 'amount', r => r.amount.value, '-'], ['Realized gain', 'realized', r => r.realized?.value, '-'], ['Broker', 'broker', r => r.broker || null, ''], ['Date', 'date', r => r.date, '-']];
    await expect(table(page).getByRole('columnheader')).toHaveCount(by.length);
    for (const [name, key, of, first] of by) for (const way of [first, first ? '' : '-']) {
      await heading(page, name).getByRole('button').click();
      await expect.poll(() => address(page, 'sort'), name).toBe(way + key);
      const values = (await keys(page)).map(key => of(T.rows.find(r => r.id === key)!)), there = values.filter(v => v != null);
      expect.soft(values.slice(there.length).every(v => v == null), `${name}: rows without it stand last`).toBe(true);
      const sorted = [...there].sort((a, b) => typeof a === 'string' ? a.localeCompare(b as string) : a! - (b as number));
      expect.soft(there, `${name}, ${way || 'the other way'}`).toEqual(way ? sorted.reverse() : sorted);
    }
  });

  test('the search goes through the day, the ticker, the side and the broker, and leads back to all of them', async ({ page }) => {
    await open(page, PATH);
    const all = await rows(page).count();
    for (const [find, wanted] of [['ko', 'KO'], ['krungsri', 'DEMOEQ'], ['2026-05-14', 'TSLA'], ['14 may 2026', 'TSLA'], ['sell dis', 'DIS'], ['worked out', 'Withdrawal']]) {
      await search(page).fill(find);
      await expect.poll(() => rows(page).count(), find).toBeLessThan(all);
      for (const text of await rows(page).allInnerTexts()) expect.soft(text, find).toContain(wanted);
      await expect(page.getByRole('region', { name: 'Transactions' }).getByRole('status')).toHaveText(`${await rows(page).count()} of ${all} rows`);
    }
    await search(page).fill('nothing like it');
    await expect(table(page)).toHaveCount(0);
    await expect(page.getByText('No transaction is like that.')).toBeVisible();
    await page.getByRole('button', { name: 'Show every transaction' }).click();
    await expect(rows(page)).toHaveCount(all);
    await expect(search(page)).toHaveValue('');
  });

  test('a row that the app added says so and why, and no other does', async ({ page }) => {
    const T = await trades(page), added = T.rows.filter(r => r.inferred).map(r => r.id).sort();
    expect(added.length).toBeGreaterThan(0);
    for (const path of [PATH, SHEET]) {
      await open(page, path);
      const marks = rows(page).filter({ has: page.getByRole('button', { name: /^worked out/ }) });
      expect.soft((await marks.evaluateAll(all => all.map(tr => (tr as HTMLElement).dataset.key!))).sort(), path).toEqual(added);
      await marks.first().getByRole('button', { name: /^worked out/ }).click();
      await expect(page.getByRole('group', { name: 'Why the Sheet has no such row' })).toHaveText('The Sheet has no such row: the app adds a deposit or withdrawal so that cash fits.');
      expect(new URL(page.url()).pathname, 'and opens nothing else').toBe(PATH);
    }
  });

  test('a sale that counts for nothing says so, with its reason', async ({ page }) => {
    await open(page, PATH);
    const sale = row(page, '2026-04-08|GE|SELL|USD');
    await expect(figure(sale, 'F240')).toHaveText('not counted');
    await sale.getByRole('button', { name: /^not counted/ }).click();
    await expect(page.getByRole('group', { name: 'Why it is not counted' })).toContainText('these shares were sold with no purchase on record');
  });

  test('a holding opens from its name and from anywhere in its row, and a row of cash opens nothing', async ({ page }) => {
    await open(page, PATH);
    await rows(page).filter({ hasText: 'Deposit' }).first().locator('td').nth(1).click();
    expect(new URL(page.url()).pathname).toBe(PATH);
    for (const at of [row(page, '2025-02-24|KO|BUY|USD').locator('td').nth(3), row(page, '2025-02-24|KO|BUY|USD').getByRole('link', { name: 'KO' })]) {
      await at.click();
      await expect.poll(() => new URL(page.url()).pathname).toBe('/h/KO');
      await expect(panel(page)).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(panel(page)).toHaveCount(0);
      await expect(row(page, '2025-02-24|KO|BUY|USD')).toBeFocused();
    }
  });

  test('the file has every row, whatever is searched for and however they are shown', async ({ page }) => {
    const T = await trades(page), { readFileSync } = await import('node:fs');
    for (const path of [PATH, SHEET]) {
      await open(page, path);
      await search(page).fill('ko');
      const [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]), lines = readFileSync(await saved.path(), 'utf8').split('\n');
      expect.soft(saved.suggestedFilename()).toBe(`transactions-${T.as_of}.csv`);
      expect.soft(lines.length, path).toBe(T.rows.length + 1);
      expect.soft(lines[0].replace('\ufeff', '')).toBe('Date,Ticker,Side,Quantity,Price,Fee,Currency,Amount (THB),Realized gain (THB),Broker');
      expect.soft(lines.some(line => line.startsWith('2026-05-14,TSLA,SELL,0.6,367.56,1.21,USD,'))).toBe(true);
    }
  });

  test('a portfolio has its own rows and none of cash alone, and the short ledger has its few', async ({ page }) => {
    await open(page, `${PATH}?p=Quality`);
    const T = await trades(page, 'Quality');
    await expect(rows(page)).toHaveCount(T.rows.length);
    await expect(table(page)).not.toContainText('Deposit');
    await expect(figure(table(page), 'F240').first()).toHaveText(/^฿/);
    await open(page, PATH, SHORT);
    await expect(rows(page)).toHaveCount((await trades(page, 'Total', SHORT)).rows.length);
  });

  test('a ledger with nothing in it says where rows come from', async ({ page }) => {
    await answer<TradesAnswer>(page, '/api/trades', said => ({ ...said, rows: [], others: [] }));
    await open(page, PATH);
    await expect(page.getByText('Nothing is recorded yet.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Export CSV' })).toHaveCount(0);
  });
});

test('in a card on a phone no name stands without anything under it', async ({ page }) => {
  await page.setViewportSize(PHONE);
  for (const path of [PATH, SHEET]) {
    await open(page, path);
    const cells = await rows(page).locator('td').evaluateAll(all => all.filter(td => td.checkVisibility()).map(td => [td.firstElementChild!.textContent!, (td as HTMLElement).innerText.trim()]));
    expect(cells.length).toBeGreaterThan(100);
    expect.soft(cells.filter(([name, text]) => name === text), path).toEqual([]);
  }
});

test.describe('the transactions, as in the Sheet', () => {
  test('the switch is in the address, is kept, and keeps the order and what is searched for', async ({ page }) => {
    await open(page, `${PATH}?sort=-fee`);
    await search(page).fill('aapl');
    const before = await keys(page);
    await press(page, 'As in the Sheet');
    await expect.poll(() => address(page, 'view')).toBe('sheet');
    expect(address(page, 'sort')).toBe('-fee');
    expect(await keys(page)).toEqual(before);
    await open(page, PATH);
    expect(address(page, 'view'), 'the last one used').toBe('sheet');
    await press(page, 'Worked out');
    await expect(table(page).getByRole('columnheader', { name: /^Realized gain/ })).toHaveCount(1);
  });

  test('each row has its number and, under what the app read, every cell that holds something as it was typed', async ({ page }) => {
    await open(page, SHEET);
    for (const r of (await trades(page)).rows) {
      const at = row(page, r.id), cells = Object.fromEntries(await figure(at, 'F351').evaluateAll(all => all.map(el => [(el as HTMLElement).dataset.part, el.textContent])));
      expect.soft(cells, r.id).toEqual(r.sheet?.cells ?? {});
      if (r.sheet) await expect.soft(figure(at, 'F350'), r.id).toHaveText(String(r.sheet.row));
      else { await expect.soft(figure(at, 'F350'), r.id).toHaveCount(0); await expect.soft(at, r.id).toContainText('No row in the Sheet. The app worked it out.'); }
    }
  });

  test('a typing mistake stands right under what the app made of it', async ({ page }) => {
    const id = '2025-02-24|KO|BUY|USD';
    await answer<TradesAnswer>(page, '/api/trades', said => ({ ...said, rows: said.rows.map(r => r.id !== id ? r : { ...r, shares: { value: 119 }, sheet: { ...r.sheet!, cells: { ...r.sheet!.cells, Shares: '1,19' } } }) }));
    await open(page, SHEET);
    const [read, wrote] = [(await figure(row(page, id), 'F237').boundingBox())!, (await figure(row(page, id), 'F351', 'Shares').boundingBox())!];
    await expect(figure(row(page, id), 'F237')).toHaveText('119');
    await expect(figure(row(page, id), 'F351', 'Shares')).toHaveText('1,19');
    expect(wrote.y).toBeGreaterThanOrEqual(read.y + read.height - 3);
    expect(wrote.y - read.y).toBeLessThan(24);
    expect(Math.abs(wrote.x + wrote.width - read.x - read.width), 'both end at the same place').toBeLessThan(2);
  });

  test('a quantity, a price and a fee have the decimals that were typed, a fee of nothing is 0.00, and only one that was not typed is a dash', async ({ page }) => {
    for (const path of [PATH, SHEET]) {
      await open(page, path);
      const texts = async (key: string) => [await figure(row(page, key), 'F237').innerText(), await figure(row(page, key), 'F238').innerText(), await figure(row(page, key), 'F239').innerText()];
      expect.soft(await texts('2025-03-17|DEMOEQ.BKFUND|BUY|THB'), path).toEqual(['2,150.5', '11.2345', '0.00']);
      expect.soft(await texts('2025-11-03|DEMOEQ.BKFUND|BUY|THB'), path).toEqual(['905.25', '12.6018', '0.00']);
      expect.soft(await texts('2025-08-20|BTC-USD|BUY|USD'), path).toEqual(['0.00845', '113,250.00', '3.86']);
      await expect.soft(figure(row(page, '2026-03-20||DIVIDEND|USD'), 'F239'), path).toHaveText('—');
    }
  });

  test('its rows sort by their number', async ({ page }) => {
    await open(page, SHEET);
    const numbers = async () => (await figure(table(page), 'F350').allInnerTexts()).map(Number);
    await heading(page, 'Row').getByRole('button').click();
    expect(address(page, 'sort')).toBe('row');
    const up = await numbers();
    expect(up).toEqual([...up].sort((a, b) => a - b));
    await heading(page, 'Row').getByRole('button').click();
    expect(await numbers()).toEqual([...up].reverse());
  });

  test('the rows that gave no transaction stand over them with their cells and the reason, those left out first', async ({ page }) => {
    await open(page, SHEET);
    const { others } = await trades(page), all = unused(page).locator('tbody tr');
    await expect(all).toHaveCount(others.length);
    await expect(all.first()).toContainText('Left out');
    await expect(all.filter({ hasText: 'Balance check' })).toHaveCount(others.filter(r => r.check).length);
    for (const r of others) {
      const at = all.filter({ has: page.locator(`[data-fig="F350"]`, { hasText: new RegExp(`^${r.row}$`) }) });
      expect.soft(Object.fromEntries(await figure(at, 'F351').evaluateAll(all => all.map(el => [(el as HTMLElement).dataset.part, el.textContent]))), String(r.row)).toEqual(r.cells);
      await expect.soft(figure(at, 'F352')).toHaveText(r.why);
    }
    expect((await unused(page).boundingBox())!.y).toBeLessThan((await table(page).boundingBox())!.y);
  });

  test('says so when every row gave a transaction, and where they are listed when another portfolio is shown', async ({ page }) => {
    await open(page, SHEET, SHORT);
    await expect(page.getByText('None: every row of the Sheet gave one.')).toBeVisible();
    await open(page, `${SHEET}&p=Quality`);
    await expect(page.getByText('They belong to no portfolio, so they are listed with the Total.')).toBeVisible();
  });

  test('the search goes through what was typed as well, in both tables', async ({ page }) => {
    await open(page, SHEET);
    await search(page).fill('yearly account');
    await expect(rows(page)).toHaveCount(1);
    await expect(unused(page)).toHaveCount(0);
    await search(page).fill('transfer');
    await expect(unused(page).locator('tbody tr')).toHaveCount(1);
    await expect(table(page)).toHaveCount(0);
    await search(page).fill('row 38');
    await expect(unused(page).locator('tbody tr')).toHaveCount(1);
    await search(page).fill('nothing like it');
    await expect(page.getByText('No transaction is like that.')).toBeVisible();
  });

  test('with amounts hidden no cell can be read that is one: shares, commission, the note, and the price of a row of cash', async ({ page }) => {
    await setStored(page, { hideAmounts: true });
    await open(page, SHEET);
    const T = await trades(page), all = [...T.rows.flatMap(r => r.sheet ? [{ key: r.id, cells: r.sheet.cells, traded: /BUY|SELL/.test(r.action) }] : []), ...T.others.map(r => ({ key: `sheet-${r.row}`, cells: r.cells, traded: false }))];
    const said = new Map(await page.locator('main [data-fig="F351"]').evaluateAll(all => all.map((el): [string, string] => [`${(el as HTMLElement).dataset.row} ${(el as HTMLElement).dataset.part}`, el.textContent!])));
    expect(said.size).toBe(all.flatMap(r => Object.keys(r.cells)).length);
    for (const { key, cells, traded } of all) for (const [column, text] of Object.entries(cells))
      expect.soft(said.get(`${key} ${column}`), `${key} ${column}`).toBe(/^(Shares|Commission|Note)$/.test(column) || column === 'Price' && !traded ? DOTS : text);
    await search(page).fill('81,250');
    await expect(page.getByText('No transaction is like that.'), 'and the search does not give them away').toBeVisible();
  });
});

test('at 1024 px every column of the usual ledger is in sight, and no word goes over two lines', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  for (const path of [PATH, SHEET]) {
    await open(page, path);
    const [all, room] = await table(page).evaluate(el => [el.scrollWidth, el.parentElement!.clientWidth]);
    expect.soft(all, path).toBeLessThanOrEqual(room);
    if (path === PATH) expect.soft(new Set(await rows(page).evaluateAll(all => all.map(tr => Math.round(tr.getBoundingClientRect().height)))), 'one line to a row').toEqual(new Set([40]));
  }
});

// ----- a ledger of very many rows -----
const MANY = 1000, TICKERS = ['AAPL', 'KO', 'MSFT', 'NVDA', 'TSLA', 'V', 'VT', 'DIS'];
/** A made-up ledger: one row a day, the newest first, each with a note of another length. Every seventh is a movement of cash, and the oldest eight are the only ones of DIS. */
const made = (said: TradesAnswer): TradesAnswer => ({ ...said, rows: Array.from({ length: MANY }, (_, i): TradeRow => {
  const n = MANY - i, date = new Date(Date.UTC(2026, 4, 19) - i * 86_400_000).toISOString().slice(0, 10), cash = n % 7 === 0, ticker = cash ? '' : n <= 8 ? 'DIS' : TICKERS[n % 7], some = (value: number) => ({ value });
  return { id: `made-${n}`, date, ticker, action: cash ? 'DEPOSIT' : n % 3 ? 'BUY' : 'SELL', currency: 'USD', broker: cash ? '' : 'Dime', shares: cash ? null : some(n), price: cash ? null : some(100 + n % 50), fee: cash ? null : some(n % 5), amount: some(n * 10), realized: cash || n % 3 ? null : some(n - 500), inferred: false,
    sheet: { row: n + 1, cells: { Date: date, ...(cash ? { Action: 'Deposit', Price: String(n * 10) } : { Ticker: ticker, Action: n % 3 ? 'Buy' : 'Sell', Shares: String(n), Price: String(100 + n % 50) }), Currency: 'USD', ...(n % 4 === 0 && { Note: 'a note of some words '.repeat(1 + n % 9).trim() }) } } };
}) });
const number = (key: string) => Number(key.slice(5)), top = (at: Locator) => at.evaluate(el => el.getBoundingClientRect().top);
/** What is in view between the heading and the bottom of the window is rows, without a hole or one that is missing. */
const whole = (page: Page) => table(page).evaluate((el: HTMLTableElement) => {
  const all = [...el.tBodies[0].rows], from = Math.max(el.tBodies[0].getBoundingClientRect().top, 0), to = Math.min(el.tBodies[0].getBoundingClientRect().bottom, innerHeight);
  return all.filter(tr => tr.ariaHidden).every(tr => { const at = tr.getBoundingClientRect(); return at.bottom <= from + 1 || at.top >= to - 1; });
});
const scroll = async (page: Page, to: number) => { await page.evaluate(to => scrollTo(0, to), to); await expect.poll(() => whole(page), `no hole at ${to}`).toBe(true); };

test.describe('with a thousand rows', () => {
  test.beforeEach(async ({ page }) => { await answer<TradesAnswer>(page, '/api/trades', made); });
  const FORMS = [[PATH, { width: 1440, height: 900 }], [SHEET, { width: 1440, height: 900 }], [PATH, { width: 800, height: 900 }], [PATH, PHONE], [SHEET, PHONE]] as const;

  for (const [path, size] of FORMS) test(`${path} at ${size.width} px: only the rows in view are on the page, wherever one scrolls, and all of them can be reached`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page, path);
    await expect(page.getByRole('region', { name: 'Transactions' })).toContainText('1000 rows');
    await expect(table(page)).toHaveAttribute('aria-rowcount', String(MANY + 1));
    const seen = new Set<string>(), strip = await page.locator('main [data-main][data-tight]').count() > 0, end = () => page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    const go = async (part: number) => { if (strip) await page.locator('main [data-main]').evaluate((el, part) => { el.scrollTop = (el.scrollHeight - el.clientHeight) * part; }, part); else await scroll(page, await end() * part); };
    for (const part of [0, 0.1, 0.35, 0.36, 0.8, 1]) {
      await go(part);
      await expect.poll(() => whole(page), `no hole at ${part}`).toBe(true);
      const now = await keys(page);
      expect.soft(now.length, `at ${part}`).toBeLessThan(75);
      now.forEach(key => seen.add(key));
      expect.soft(now.map(number), 'in their order').toEqual([...now.map(number)].sort((a, b) => b - a));
      for (const [i, n] of (await rows(page).evaluateAll(all => all.map(tr => [tr.getAttribute('aria-rowindex'), (tr as HTMLElement).dataset.key!]))).map(([i, key]) => [Number(i), number(key!)])) expect(i, 'its place among all').toBe(MANY - n + 2);
      expect.soft(await sideways(page)).toBeLessThanOrEqual(0);
    }
    expect(seen.has('made-1000') && seen.has('made-1')).toBe(true);
    if (strip) await scroll(page, await end());
    await expect(row(page, 'made-1')).toBeInViewport();
    if (size.width < 720) expect.soft(await small(page), 'too small to tap').toEqual([]);
  });

  test('the columns keep their widths and the heading its place, however far one scrolls', async ({ page }) => {
    for (const path of [PATH, SHEET]) {
      await open(page, path);
      const widths = () => table(page).locator('thead th').evaluateAll(all => all.map(th => Math.round(th.getBoundingClientRect().width))), before = await widths();
      for (const to of [3000, 20000]) {
        await scroll(page, to);
        expect.soft(await widths(), `${path} at ${to}`).toEqual(before);
        expect.soft(await top(table(page).locator('thead th').first()), 'right under the bar').toBeCloseTo(64, 0);
      }
    }
  });

  test('a click on a heading sorts all of them, not only those in view', async ({ page }) => {
    await open(page, PATH);
    await scroll(page, 5000);
    await heading(page, 'Amount').getByRole('button').click();
    await heading(page, 'Amount').getByRole('button').click();
    expect(address(page, 'sort')).toBe('amount');
    await scroll(page, 0);
    expect((await keys(page)).slice(0, 5)).toEqual(['made-1', 'made-2', 'made-3', 'made-4', 'made-5']);
  });

  test('the search finds a row that is not on the page, and leads back to all of them', async ({ page }) => {
    await open(page, PATH);
    await page.keyboard.press('/');
    await expect(search(page)).toBeFocused();
    await search(page).fill('dis');
    await expect(rows(page)).toHaveCount(7);
    for (const text of await rows(page).allInnerTexts()) expect.soft(text).toContain('DIS');
    await expect(table(page)).not.toHaveAttribute('aria-rowcount', /./);
    await page.getByRole('button', { name: 'Show every transaction' }).waitFor({ state: 'detached' });
    await search(page).fill('');
    await expect.poll(async () => (await keys(page))[0]).toBe('made-1000');
    await expect(table(page)).toHaveAttribute('aria-rowcount', String(MANY + 1));
  });

  for (const [path, size] of [FORMS[0], FORMS[1], FORMS[3]]) test(`${path} at ${size.width} px: J and K go from row to row through all of them, also from one that was scrolled away`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page, path);
    const focused = () => page.evaluate(() => (document.activeElement as HTMLElement).dataset.key), STEPS = 70;
    await page.keyboard.press('j');
    expect(await focused()).toBe('made-1000');
    for (let i = 1; i <= STEPS; i++) await page.keyboard.press('j');
    expect(await focused()).toBe(`made-${1000 - STEPS}`);
    await expect(row(page, `made-${1000 - STEPS}`)).toBeInViewport({ ratio: 0.9 });
    await scroll(page, 25000);
    expect(await focused(), 'it keeps the focus').toBe(`made-${1000 - STEPS}`);
    await page.keyboard.press('k');
    expect(await focused()).toBe(`made-${1001 - STEPS}`);
    await expect(row(page, `made-${1001 - STEPS}`)).toBeInViewport({ ratio: 0.9 });
  });

  test('while a holding is open, J finds the next one also where its row is not on the page, and closing leads back to the row it was opened from', async ({ page }) => {
    await open(page, PATH);
    await scroll(page, 8000);
    const from = await rows(page).evaluateAll(all => (all.find(tr => tr.querySelector('[data-holding="KO"]') && tr.getBoundingClientRect().top > 300) as HTMLElement).dataset.key!);
    await row(page, from).locator('td').nth(2).click();
    await expect(panel(page)).toHaveCount(1);
    const listed = [...new Set(made(await trades(page)).rows.map(r => r.ticker).filter(Boolean))], at = () => new URL(page.url()).pathname;
    expect(listed.at(-1)).toBe('DIS');
    for (const next of listed.slice(listed.indexOf('KO') + 1)) { await page.keyboard.press('j'); await expect.poll(at).toBe(`/h/${next}`); }
    await page.keyboard.press('j');
    expect(at(), 'and DIS, far below, is the last one').toBe('/h/DIS');
    for (const next of listed.slice(0, -1).reverse()) { await page.keyboard.press('k'); await expect.poll(at).toBe(`/h/${next}`); if (next === 'KO') break; }
    await scroll(page, 20000);
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect(row(page, from)).toBeFocused();
    await expect(row(page, from)).toBeInViewport();
  });

  test('the file has all of them', async ({ page }) => {
    await open(page, PATH);
    const { readFileSync } = await import('node:fs'), [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
    expect(readFileSync(await saved.path(), 'utf8').split('\n')).toHaveLength(MANY + 1);
  });
});

test.describe('with two hundred rows', () => {
  test.beforeEach(async ({ page }) => { await answer<TradesAnswer>(page, '/api/trades', said => { const { rows } = made(said); return { ...said, rows: rows.slice(0, 200).map((r, i) => i === 150 ? { ...r, broker: 'A broker with quite a long name' } : r) }; }); });
  /** How many rows there are after each change from now on, and with how many different widths of the columns and heights of the table. */
  const watch = (page: Page) => table(page).evaluate((el: HTMLTableElement) => {
    const seen: { rows: number; size: string }[] = Object.assign(window, { seen: [] }).seen;
    new MutationObserver(() => seen.push({ rows: el.tBodies[0].querySelectorAll('[data-key]').length, size: [el.offsetHeight, ...[...el.tHead!.rows[0].cells].map(th => Math.round(th.getBoundingClientRect().width))].join() })).observe(el.tBodies[0], { childList: true });
  });
  const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: { rows: number; size: string }[] }).seen);

  test('all of them are on the page', async ({ page }) => {
    await open(page, PATH);
    await expect(rows(page)).toHaveCount(200);
    await expect(rows(page).last()).toHaveAttribute('data-key', 'made-801');
    await expect(table(page).locator('tbody tr[aria-hidden]')).toHaveCount(0);
    await expect(table(page)).not.toHaveAttribute('aria-rowcount', /./);
  });

  for (const [width, to] of [[1440, 0], [1440, 3000], [1000, 0]]) test(`another order draws those in view first and the others right after, and nothing moves meanwhile (${width} px, at ${to})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, PATH);
    await expect(rows(page)).toHaveCount(200);
    await scroll(page, to);
    await watch(page);
    await heading(page, 'Quantity').getByRole('button').click();
    await heading(page, 'Quantity').getByRole('button').click();
    await expect.poll(async () => (await seen(page)).length).toBeGreaterThan(1);
    await expect(rows(page)).toHaveCount(200);
    const all = await seen(page);
    expect(all[0].rows, 'only those in view at first').toBeLessThan(80);
    const drawing = new Set(all.filter(s => s.rows < 200).map(s => s.size)), [before, after] = [[...drawing][0], all.at(-1)!.size].map(size => size.split(',').map(Number));
    expect(drawing.size, 'one height, and one width of each column').toBe(1);
    after.forEach((px, i) => expect(Math.abs(px - before[i]), 'then only as much as the arrow in the heading takes, also when the widest cell came last').toBeLessThan(15));
    expect(Math.abs(await page.evaluate(() => scrollY) - to), 'a click brings a heading that sticks a few px nearer').toBeLessThan(20);
    const listed = (await keys(page)).map(number), traded = listed.filter(n => n % 7);
    expect(traded, 'the smallest first').toEqual([...traded].sort((a, b) => a - b));
    expect(listed.slice(traded.length).every(n => n % 7 === 0), 'and those without one last').toBe(true);
  });

  test('hiding the amounts hides them in every row, also in those that were drawn before', async ({ page }) => {
    await open(page, PATH);
    await expect(rows(page)).toHaveCount(200);
    await page.keyboard.press('.');
    await expect(figure(table(page), 'F240').first()).toHaveText('•••••');
    expect(new Set(await figure(table(page), 'F240').allInnerTexts())).toEqual(new Set(['•••••']));
    await heading(page, 'Amount').getByRole('button').click();
    await expect(heading(page, 'Amount')).toHaveAttribute('aria-sort', 'descending');
    await expect(rows(page)).toHaveCount(200);
    expect(new Set(await figure(table(page), 'F240').allInnerTexts())).toEqual(new Set(['•••••']));
  });

  test('newer figures take no row away', async ({ page }) => {
    await open(page, PATH);
    await expect(rows(page)).toHaveCount(200);
    await watch(page);
    const read = page.waitForResponse(r => new URL(r.url()).pathname === '/api/trades');
    await page.getByRole('banner').getByRole('button', { name: 'Read the Sheet again' }).click();
    await read;
    await shown(page);
    expect((await seen(page)).map(s => s.rows).filter(n => n < 200)).toEqual([]);
  });
});

test.describe('on a phone with fifty cards', () => {
  test.beforeEach(async ({ page }) => {
    await answer<TradesAnswer>(page, '/api/trades', said => ({ ...said, rows: made(said).rows.slice(0, 50) }));
    await page.setViewportSize(PHONE);
  });
  type Look = { cards: number; high: number; first: string; hole: boolean };
  /** What stands there at each picture from now on, until it is asked for. */
  const watch = (page: Page) => page.evaluate(() => {
    const looks: Look[] = Object.assign(window, { looks: [] }).looks;
    const look = () => {
      const all = [...document.querySelectorAll<HTMLElement>('table[aria-label="Transactions"] tbody tr')], seen = all.filter(row => { const { top, bottom } = row.getBoundingClientRect(); return bottom > 0 && top < innerHeight; });
      if (all.length) looks.push({ cards: all.filter(row => row.dataset.key).length, high: document.documentElement.scrollHeight, first: seen.find(row => row.dataset.key)?.dataset.key ?? '', hole: seen.some(row => row.ariaHidden) });
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  const looks = (page: Page) => page.evaluate(() => (window as unknown as { looks: Look[] }).looks);

  test('those in view are drawn first and the others right after, with no hole in sight', async ({ page }) => {
    await open(page, HEALTH);
    await watch(page);
    await page.getByRole('navigation').getByRole('link', { name: 'Transactions' }).click();
    await expect(rows(page)).toHaveCount(50);
    const all = await looks(page);
    expect(all[0].cards, 'only those in view at first').toBeLessThan(30);
    expect(all.filter(l => l.hole)).toEqual([]);
    await expect(table(page).locator('tbody tr[aria-hidden]')).toHaveCount(0);
    await expect(table(page)).not.toHaveAttribute('aria-rowcount', /./);
  });

  test('a page that is opened again is as tall as it was from its first picture on', async ({ page }) => {
    await open(page, PATH);
    await expect(rows(page)).toHaveCount(50);
    const high = await page.evaluate(() => document.documentElement.scrollHeight), to = (name: string) => page.getByRole('navigation').getByRole('link', { name }).click();
    await to('Data health');
    await expect(table(page)).toHaveCount(0);
    await watch(page);
    await to('Transactions');
    await expect(rows(page)).toHaveCount(50);
    const all = await looks(page);
    expect(all[0].cards, 'it is drawn in parts here as well').toBeLessThan(30);
    expect([...new Set(all.map(l => l.high))].filter(other => Math.abs(other - high) > 1), `as tall as ${high}`).toEqual([]);
  });

  test('scrolled at once to its end, the last card stands there', async ({ page }) => {
    await open(page, HEALTH);
    await page.getByRole('navigation').getByRole('link', { name: 'Transactions' }).click();
    await expect(rows(page).first()).toBeVisible();
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect(rows(page)).toHaveCount(50);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect(rows(page).last()).toBeInViewport();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
  });

  test('another order is that of all of them, and hidden amounts are hidden in every card', async ({ page }) => {
    await open(page, PATH);
    await expect(rows(page)).toHaveCount(50);
    await page.getByRole('combobox', { name: 'Order' }).selectOption({ label: 'Quantity' });
    await page.keyboard.press('Escape');
    await expect(rows(page)).toHaveCount(50);
    const traded = (await keys(page)).map(number).filter(n => n % 7);
    expect(traded).toEqual([...traded].sort((a, b) => b - a));
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press('.');
    await expect(figure(table(page), 'F240').first()).toHaveText(DOTS);
    expect(new Set(await figure(table(page), 'F240').allInnerTexts())).toEqual(new Set([DOTS]));
  });
});

test('on a computer eighty rows without set widths of the columns are drawn at once', async ({ page }) => {
  await page.route(url => url.pathname === '/api/lots', async route => { const real = await route.fetch(), said = await real.json(); await route.fulfill({ response: real, json: { ...said, lots: Array.from({ length: 80 }, (_, i) => ({ ...said.lots[i % said.lots.length], id: `made-${i}` })) } }); });
  await open(page, '/performance');
  await page.evaluate(() => { const seen: number[] = Object.assign(window, { seen: [] }).seen; new MutationObserver(() => { const there = document.querySelectorAll('table[aria-label="Every purchase"] tbody tr').length; if (there) seen.push(there); }).observe(document.body, { childList: true, subtree: true }); });
  await page.getByRole('navigation').getByRole('link', { name: 'Purchases' }).click();
  await expect(page.getByRole('table', { name: 'Every purchase' }).locator('tbody tr')).toHaveCount(80);
  expect(new Set(await page.evaluate(() => (window as unknown as { seen: number[] }).seen))).toEqual(new Set([80]));
});

// ----- data health -----
const about = (page: Page) => page.getByRole('region', { name: 'About your data' }), sources = (page: Page) => page.getByRole('table', { name: 'Where the figures come from' });
const source = (page: Page, name: string) => sources(page).locator('tbody tr').filter({ hasText: name });
test.describe('the data health', () => {
  test('says what is wrong before what is only good to know, each with what to do', async ({ page }) => {
    await answer<HealthAnswer>(page, '/api/health', said => ({ ...said, items: [...said.items].reverse() }));
    await open(page, HEALTH);
    const items = about(page).getByRole('listitem');
    await expect(items.locator('h3')).toHaveText(['Sheet rows that were left out', 'Sales with no purchase on record', 'Holdings not yet assigned to a portfolio']);
    await expect(about(page)).toContainText('2 to put right, 1 to know');
    for (const [title, advice] of [['Sheet rows', 'Correct the row in the Sheet.'], ['Sales with', 'Add the missing purchase to the Sheet, or correct the sale.'], ['Holdings not', 'add its ticker to the portfolios tab of the Sheet.']]) await expect.soft(items.filter({ hasText: title })).toContainText(advice);
    await expect(items.first()).toContainText('To put right:');
    await expect(items.last()).toContainText('To know:');
  });

  test('writes its dates in words, but for the one that shows how to type them', async ({ page }) => {
    const typed = 'Sheet row 2026-5-19 KO was left out: its date must be written like 2026-05-18.';
    await answer<HealthAnswer>(page, '/api/health', said => ({ ...said, items: said.items.map(item => item.id === 'skipped' ? { ...item, lines: [...item.lines, typed] } : item) }));
    await open(page, HEALTH);
    await expect(about(page)).toContainText('Sheet row 12 May 2026 VT was left out');
    await expect(about(page)).toContainText(typed);
    await expect(source(page, 'Valuation models')).toContainText('as of 4 May 2026');
  });

  test('leads to the rows of the Sheet, those of the Total', async ({ page }) => {
    await open(page, '/ledger?p=Quality');
    await open(page, `${HEALTH}?p=Quality`);
    await about(page).getByRole('link', { name: 'Open the rows of the Sheet' }).first().click();
    await shown(page);
    expect([new URL(page.url()).pathname, address(page, 'p'), address(page, 'view')]).toEqual([PATH, 'Total', 'sheet']);
    await expect(unused(page)).toContainText('Left out');
  });

  test('has advice for everything the server can say', async ({ page }) => {
    const { readFileSync } = await import('node:fs'), ids = [...new Set([...readFileSync(new URL('../../../health.py', import.meta.url), 'utf8').matchAll(/\badd\("(\w+)"/g)].map(m => m[1]))];
    expect(ids.length).toBeGreaterThan(9);
    await answer<HealthAnswer>(page, '/api/health', said => ({ ...said, items: ids.map(id => ({ id, level: 'problem', title: `About ${id}`, lines: ['A line.'] })) }));
    await open(page, HEALTH);
    for (const id of ids) expect.soft((await about(page).getByRole('listitem').filter({ has: page.locator(`[data-row="${id}"]`) }).locator('p').allInnerTexts()).at(-1), id).toMatch(/^[A-Z][^]{25,}/);
  });

  test('says in one line that nothing is wrong', async ({ page }) => {
    await answer<HealthAnswer>(page, '/api/health', said => ({ ...said, items: [] }));
    await open(page, HEALTH);
    await expect(about(page)).toContainText('Nothing is missing, old or left out.');
    await expect(about(page).getByRole('listitem')).toHaveCount(0);
    await expect(about(page)).not.toContainText('to put right');
  });

  test('does not say that nothing is missing over a source that failed', async ({ page }) => {
    await answer<HealthAnswer>(page, '/api/health', said => ({ ...said, items: [], sources: said.sources.map(s => s.id === 'memos' ? { ...s, ok: false, at: null, detail: 'The memo file is not here.' } : s) }));
    await open(page, HEALTH);
    await expect(about(page)).toContainText('Nothing is wrong with the rows and prices. A source below could not be read.');
    await expect(about(page)).not.toContainText('Nothing is missing');
  });

  test('does not send one to the table for a failure that the table does not show', async ({ page }) => {
    await answer<HealthAnswer>(page, '/api/health', said => ({ ...said, items: [{ id: 'stale', level: 'problem', title: 'The newest prices and trades could not be read', lines: ['Could not load the USD/THB exchange rate from Yahoo Finance. The figures are from the last reading that worked.'] }] }));
    await open(page, HEALTH);
    await expect(sources(page)).not.toContainText('Failed');
    await expect(about(page)).toContainText('It is tried again every five minutes.');
    await expect(about(page)).not.toContainText('table below');
  });

  test('each source has its state in words and when it was last read, the failed ones first', async ({ page }) => {
    const read = Date.UTC(2026, 4, 18, 5, 5) / 1000;
    await answer<HealthAnswer>(page, '/api/health', said => ({ ...said, sources: said.sources.map(s => s.id === 'prices' ? { ...s, at: read } : s.id === 'memos' ? { ...s, ok: false, at: null, detail: 'The file is not there.' } : s.id === 'earnings' ? { ...s, ok: null, at: null, detail: 'No key is set up.' } : s.id === 'funds' ? { ...s, ok: null, at: null, detail: '' } : s) }));
    await open(page, HEALTH);
    const names = (await (await page.request.get(MAIN + '/api/health')).json() as HealthAnswer).sources.map(s => s.name);
    await expect(sources(page).locator('tbody tr')).toHaveCount(names.length);
    await expect(sources(page).locator('tbody tr').first()).toContainText('Memo file');
    await expect(source(page, 'Memo file')).toContainText(/Failed\s*The file is not there\./);
    await expect(source(page, 'Finnhub')).toContainText(/Not set up\s*No key is set up\./);
    await expect(figure(source(page, 'Finnomena'), 'F355')).toHaveText('Not read');
    await expect(figure(source(page, 'Google Sheet, trades'), 'F355')).toHaveText('Read');
    await expect(figure(source(page, 'Google Sheet, trades'), 'F354')).toHaveText('19:30');
    await expect(figure(source(page, 'Yahoo'), 'F354'), 'with its day when that is not today').toHaveText('18 May, 12:05');
    await expect(source(page, 'Webull')).toContainText('days on record');
    await source(page, 'Memo file').getByRole('button').click();
    await expect(page.getByRole('group', { name: 'Why there is no time' })).toHaveText('No time is on record for it.');
  });

  test('the short ledger has its own: a holding without a price, and Webull not reached', async ({ page }) => {
    await open(page, HEALTH, SHORT);
    await expect(about(page).getByRole('listitem').first()).toContainText('DEMOGONE: Finnomena did not return its price');
    await expect(about(page)).toContainText("Webull's cash could not be read");
    await expect(source(page, 'Webull')).toContainText('Failed');
  });

  test('an answer that does not come says why and can be asked for again', async ({ page }) => {
    let broken = true;
    await page.route(url => url.pathname === '/api/health', route => broken ? route.fulfill({ json: { error: 'The server is busy.' } }) : route.continue());
    await open(page, HEALTH);
    await expect(page.getByRole('main').getByRole('alert')).toContainText('The server is busy.');
    broken = false;
    await page.getByRole('main').getByRole('button', { name: 'Retry' }).click();
    await expect(about(page)).toBeVisible();
  });

  test('the dot in the navbar leads here, and both name the same sources', async ({ page }) => {
    await open(page, '/');
    await page.getByTitle('Where the figures come from', { exact: true }).click();
    const layer = page.locator('[data-layer]');
    await expect(layer.getByRole('listitem').first()).toBeVisible();            // the list is asked for when the layer opens
    const names = await layer.getByRole('listitem').locator('.text-text').allInnerTexts(), times = (await layer.getByRole('listitem').allInnerTexts()).flatMap(text => text.match(/\d\d:\d\d$/) ?? []);
    await layer.getByRole('link', { name: 'Open Data health' }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(HEALTH);
    await expect(layer).toHaveCount(0);
    await expect(sources(page).locator('tbody th')).toHaveText(names);
    expect(times, 'and the same times').toEqual(await figure(sources(page), 'F354').allInnerTexts());
  });
});

test.describe('the check against Webull', () => {
  const check = (page: Page) => page.getByRole('region', { name: 'Webull check' }), list = (page: Page) => page.getByRole('table', { name: 'Webull check' }), of = (page: Page, ticker: string) => list(page).locator(`tr[data-key="${ticker}"]`);
  const ask = async (page: Page) => { await check(page).getByRole('button', { name: 'Check against Webull' }).click(); await shown(page); };

  test('asks nothing until it is pressed, and says that it only reads', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', r => { if (new URL(r.url()).pathname === '/api/webull') asked.push(r.method()); });
    await open(page, HEALTH);
    await expect(check(page)).toContainText('Read-only: this asks Webull for positions and cash, and never places an order.');
    await expect(check(page)).toContainText('Compares share counts in the Sheet with what Webull reports now');
    expect(asked).toEqual([]);
    await ask(page);
    await expect(check(page).getByRole('button', { name: 'Check again' })).toBeVisible();
    expect(asked).toEqual(['GET']);
  });

  test('lists what differs first, in words that say how, with the cash and what the account is worth', async ({ page }) => {
    await open(page, HEALTH);
    await ask(page);
    expect(await list(page).locator('tbody tr').evaluateAll(all => all.map(tr => (tr as HTMLElement).dataset.key))).toEqual(['GE', 'TSLA', 'AAPL', 'KO', 'NVDA', 'V']);
    for (const [ticker, says] of [['GE', '−1.25'], ['TSLA', '+0.1'], ['AAPL', 'Matches'], ['NVDA', 'Matches'], ['KO', 'Matches with 11.9 unlabelled']]) await expect.soft(figure(of(page, ticker), 'F099')).toHaveText(says);
    for (const id of ['F097', 'F098']) await expect.soft(figure(of(page, 'NVDA'), id), 'bought before its split, and counted in the shares of today').toHaveText('10.5');
    await expect(figure(of(page, 'GE'), 'F100')).toHaveText('—');
    await expect(check(page)).toContainText('6 holdings · 2 differ from the Sheet');
    for (const id of ['F100', 'F101']) for (const text of await figure(list(page), id).allInnerTexts()) expect.soft(text, id).toMatch(/^(\d+\.\d\d USD|—)$/);
    await expect(check(page)).toContainText(/Cash at Webull: 1,312\.47 USD\.\s+Account value there: 7,342\.18 USD\./);
    for (const words of ['cash is shown but not compared', 'A positive difference means the Sheet holds more shares than Webull does.', 'Unlabelled means Sheet rows whose note names no broker']) await expect.soft(check(page)).toContainText(words);
    await list(page).getByRole('button', { name: 'Holding' }).click();
    await expect(list(page).locator('tbody tr').first()).toHaveAttribute('data-key', 'AAPL');
    expect(address(page, 'sort'), 'its order is not that of the page').toBeNull();
  });

  test('with amounts hidden a difference has no sign either', async ({ page }) => {
    await page.addInitScript(() => { localStorage['vc.hideAmounts'] = 'true'; });
    await open(page, HEALTH);
    await ask(page);
    for (const ticker of ['GE', 'TSLA']) await expect.soft(figure(of(page, ticker), 'F099')).toHaveText('•••••');
  });

  test('one holding that differs is told of in the singular', async ({ page }) => {
    await page.route(url => url.pathname === '/api/webull', async route => { const real = await route.fetch(), said = await real.json(); await route.fulfill({ response: real, json: { ...said, rows: said.rows.slice(0, 1), mismatches: 1 } }); });
    await open(page, HEALTH);
    await ask(page);
    await expect(figure(check(page), 'F102')).toHaveText('1 holding · 1 differs from the Sheet');
  });

  for (const width of [390, 360]) test(`fits a phone of ${width} px, and nothing in a card goes over what stands beside it`, async ({ page }) => {
    await page.setViewportSize({ ...PHONE, width });
    await open(page, HEALTH);
    await ask(page);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    expect(await small(page)).toEqual([]);
    expect(await list(page).locator('tbody td').evaluateAll(all => all.filter(td => td.checkVisibility() && td.scrollWidth > td.clientWidth).map(td => (td as HTMLElement).innerText))).toEqual([]);
  });

  test('says why when Webull does not answer, and can be asked again', async ({ page }) => {
    let broken = true;
    await page.route(url => url.pathname === '/api/webull', route => broken ? route.fulfill({ json: { error: 'Webull did not answer.' } }) : route.continue());
    await open(page, HEALTH);
    await check(page).getByRole('button', { name: 'Check against Webull' }).click();
    await expect(check(page).getByRole('alert')).toHaveText('Webull did not answer.');
    broken = false;
    await ask(page);
    await expect(list(page)).toBeVisible();
    await expect(check(page).getByRole('alert')).toHaveCount(0);
  });
});
