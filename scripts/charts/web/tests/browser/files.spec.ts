// Numbers that stand outside the page's own figures: in the files it saves, and in the details of each portfolio.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { EXPECTED } from './figures';
import { expect, open, test } from './support';

const HERE = EXPECTED.contexts['THB|average|Total'];

/** The rows of a file the page saves, by the names of its columns. The fixture has no comma inside a value. */
async function saved(page: Page, card: string) {
  const section = page.getByRole('region', { name: card, exact: true }).or(page.locator('section').filter({ has: page.getByRole('heading', { name: card, exact: true }) })).first();
  const [file] = await Promise.all([page.waitForEvent('download'), section.getByRole('button', { name: 'Export CSV' }).click()]);
  const [heads, ...rows] = readFileSync((await file.path())!, 'utf8').replace('\ufeff', '').split('\n').map(line => line.split(','));
  expect(new Set(rows.map(r => r.length)), 'every row has every column').toEqual(new Set([heads.length]));
  return rows.map(row => Object.fromEntries(heads.map((h, i) => [h, row[i]])));
}
/** Column name to the figure it holds, and the part of it. */
function compare(rows: Record<string, string>[], columns: Record<string, [id: string, part?: string]>) {
  let compared = 0;
  for (const row of rows) for (const [name, [id, part]] of Object.entries(columns)) {
    const slots = `row=${row.Ticker}`, value = Object.entries(HERE[id]).find(([key]) => key.startsWith(slots + ' ') || key === slots ? !part || key.includes(`part=${part}`) : false)?.[1];
    expect(value, `${id} of ${row.Ticker} is among the expected values`).not.toBeUndefined();
    if (value === null) expect.soft(row[name], `${name} of ${row.Ticker}`).toBe('');
    else expect.soft(Number(row[name]), `${name} of ${row.Ticker}`).toBeCloseTo(value as number, 6);
    compared++;
  }
  return compared;
}

test('the file of open holdings has each number of each holding in its own column', async ({ page }) => {
  await open(page, '/holdings');
  const rows = await saved(page, 'Holdings');
  expect(compare(rows, { Quantity: ['F029'], 'Avg cost': ['F023'], 'Value (THB)': ['F028'], Weight: ['F021'], 'Cost (THB)': ['F032'], 'Unrealized gain (THB)': ['F027'],
    'Unrealized gain %': ['F025'], 'Realized gain (THB)': ['F033'] })).toBe(8 * 9);
});

test('the file of closed holdings has each number in its own column', async ({ page }) => {
  await open(page, '/holdings/closed');
  expect(compare(await saved(page, 'Fully sold'), { 'Realized gain (THB)': ['F112'], 'Return on cost': ['F113'], 'Cost of shares sold (THB)': ['F114'] })).toBeGreaterThan(2);
});

test('the details of each portfolio on Home have its own two gains', async ({ page }) => {
  await open(page, '/');
  const details = page.getByRole('button', { name: /: its gains$/ }), names = (await details.allTextContents()).length;
  expect(names).toBeGreaterThan(3);
  for (const name of ['Total', 'Quality', 'Growth', 'World index', 'Bitcoin']) {
    const own = EXPECTED.contexts[`THB|average|${name}`], sign = (v: number) => v < 0 ? '−' : '+';
    const amount = (id: string) => { const v = Math.round(own[id]['part=amount'] as number); return `${sign(v)}฿${Math.abs(v).toLocaleString('en-US')}`; }, pct = (id: string) => { const v = own[id]['part=pct'] as number; return `${sign(v)}${Math.abs(v * 100).toFixed(2)}%`; };
    await page.getByRole('button', { name: new RegExp(`${name}: its gains$`) }).focus();
    await expect.soft(page.getByRole('group', { name: `${name}: its gains`, exact: true })).toContainText(`Total gain${amount('F004')}Unrealized gain${amount('F003')} (${pct('F003')})`);
  }
});
