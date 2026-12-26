// Closed: the record of what was fully sold, and the table of it (docs/vaultchart/spec.md, 8.4). Its figures are checked in registry.spec.ts and figures.spec.ts, its file in files.spec.ts.
import type { Page } from '@playwright/test';
import { sound } from './sound';
import { SHORT, expect, open, test } from './support';

const PATH = '/holdings/closed', table = (page: Page) => page.getByRole('table', { name: 'Closed holdings' });
const order = (page: Page) => table(page).locator('tbody tr').evaluateAll(all => all.map(tr => (tr as HTMLElement).dataset.key));
const heading = (page: Page, name: string) => table(page).getByRole('columnheader', { name: new RegExp(`^${name}`) });
/** The answer with something else in it. */
const answer = (page: Page, change: (json: any) => object) => page.route(url => url.pathname === '/api/portfolio', async route => { const response = await route.fetch(), json = await response.json(); await route.fulfill({ response, json: { ...json, ...change(json) } }); });

test.describe('every form of the page', () => sound([PATH, `${PATH}?p=Quality&sort=first`, `${PATH}?p=Growth`]));

test('the six figures stand in one row, each with what it covers', async ({ page }) => {
  await open(page, PATH);
  const record = page.getByRole('region', { name: 'Record' }), tops = await record.locator('[data-fig]').evaluateAll(all => all.map(el => [(el as HTMLElement).dataset.fig, Math.round(el.getBoundingClientRect().top)]));
  expect(tops.map(([id]) => id).sort()).toEqual(['F105', 'F106', 'F107', 'F108', 'F109', 'F110']);
  expect(new Set(tops.map(([, top]) => top)).size).toBe(1);
  await expect(record).toContainText('1 of 2 made a gain');
  await expect(record).toContainText('MSFT');
});

test('the largest gain stands first, each heading sorts, and the totals stay under them', async ({ page }) => {
  await open(page, PATH);
  expect(await order(page)).toEqual(['MSFT', 'DIS']);
  await expect(heading(page, 'Realized gain')).toHaveAttribute('aria-sort', 'descending');
  for (const [name, first] of [['Holding', 'DIS'], ['Return on cost', 'MSFT'], ['Cost of shares sold', 'MSFT'], ['First buy', 'DIS'], ['Last sale', 'DIS'], ['Days held', 'MSFT']]) {
    await heading(page, name).getByRole('button').click();
    expect.soft((await order(page))[0], name).toBe(first);
    await expect.soft(table(page).locator('tfoot')).toContainText('+฿6,561');
  }
});

test('a row opens its holding, from anywhere in it', async ({ page }) => {
  await open(page, PATH);
  await table(page).locator('tr[data-key="DIS"] td').nth(3).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/h/DIS');
  await page.keyboard.press('Escape');
  await table(page).getByRole('link', { name: 'MSFT', exact: true }).press('Enter');
  await expect.poll(() => new URL(page.url()).pathname).toBe('/h/MSFT');
});

test('without a loss the figures of the losses say why there is none', async ({ page }) => {
  const why = 'No closed holding made a loss.', none = { value: null, missing: why };
  await answer(page, ({ closed, closed_stats }) => ({ closed: closed.slice(0, 1), closed_stats: { ...closed_stats, count: 1, losers: 0, average_loss: none, won_per_lost: none, biggest_loss: null } }));
  await open(page, PATH);
  for (const id of ['F107', 'F108', 'F110']) await expect.soft(page.locator(`[data-fig="${id}"]`), id).toHaveText('—');
  await expect(page.getByRole('region', { name: 'Record' }).getByText(why)).toHaveCount(3);
});

test('where nothing was sold it says so, and leads to what is held', async ({ page }) => {
  await open(page, `${PATH}?p=Growth`);
  await expect(page.locator('main')).toContainText('Nothing has been fully sold yet.');
  await expect(page.getByRole('button', { name: 'Export CSV' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Open what is held' }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/holdings');
});

test('on a phone it is a list of cards, and the figures stand two by two', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, PATH);
  await page.getByRole('combobox', { name: 'Order' }).selectOption({ label: 'Holding' });
  expect(await order(page)).toEqual(['DIS', 'MSFT']);
  const lefts = await page.getByRole('region', { name: 'Record' }).locator('[data-fig]').evaluateAll(all => new Set(all.map(el => Math.round(el.getBoundingClientRect().left))).size);
  expect(lefts).toBe(2);
});
test('it says so when nothing was sold yet', async ({ page }) => { await open(page, PATH, SHORT); await expect(page.locator('main')).toContainText('Nothing has been fully sold yet.'); });
