// Allocation › What you own through your funds: each fund opened, with where its list is from (docs/vaultchart/spec.md, 8.5).
import type { LookAnswer } from '../../src/data/api';
import { USUAL, check } from './figures';
import { expect, open, setStored, test } from './support';
import type { Page } from '@playwright/test';

const PATH = '/holdings/allocation', TITLE = 'What you own through your funds';
const part = (page: Page) => page.getByRole('region', { name: TITLE }), table = (page: Page) => part(page).getByRole('table', { name: TITLE }), row = (page: Page, id: string) => table(page).locator(`tbody tr[data-key="${id}"]`);
const serve = (page: Page, change: (json: LookAnswer) => Partial<LookAnswer>) => page.route(url => url.pathname === '/api/look', async route => { const response = await route.fetch(), json = await response.json(); await route.fulfill({ response, json: { ...json, ...change(json) } }); });

test('a company held directly and through funds is one line, and only one that is held opens a page', async ({ page }) => {
  await open(page, PATH);
  for (const id of ['F393', 'F394', 'F395', 'F396']) await expect(row(page, 'NVDA').locator(`[data-fig="${id}"]`)).toHaveCount(1);
  await expect(row(page, 'GOOG').locator('[data-fig="F393"]')).toHaveCount(0);          // nothing directly: an empty cell and no zero
  await expect(row(page, 'GOOG').getByRole('link')).toHaveCount(0);
  await expect(row(page, 'BTC-USD').locator('[data-fig="F394"]')).toHaveCount(0);
  await expect(part(page)).toContainText('10 more companies');
  const { wrong, compared } = await check(page);
  expect(wrong).toEqual([]);
  expect(compared).toBeGreaterThan(80);
  await row(page, 'NVDA').getByRole('link').click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/h/NVDA');
});

test('each fund says how much of it is known, whose list that is and of which day', async ({ page }) => {
  await open(page, PATH);
  const funds = part(page).getByRole('list', { name: 'The funds and their lists' }).getByRole('listitem');
  await expect(funds).toHaveCount(2);
  await expect(funds.nth(0)).toContainText('Its own list is not read; this is the list of Demo World, which follows the same index.');
  await expect(funds.nth(0)).toContainText('the daily holdings of Demo World, of 19 May 2026');
  await expect(funds.nth(1)).toContainText('the largest of DEMOEQ, published 8 May 2026, and Sample Funds, the daily holdings of Demo World, of 19 May 2026');
});

test('the lines follow the currency', async ({ page }) => {
  await setStored(page, { currency: 'USD' });
  await open(page, PATH);
  expect((await check(page, { ...USUAL, base: 'USD' })).wrong).toEqual([]);
});

test('a fund whose list cannot be read says so and counts as one holding', async ({ page }) => {
  await serve(page, a => ({ funds: a.funds.map(f => ({ ...f, named: { value: null, withheld: 'It could not be read.' }, why: 'The list of Demo Asset could not be read (no data).', sources: [], count: 0 })), unnamed: null, others: null }));
  await open(page, PATH);
  await expect(part(page)).toContainText('The list of Demo Asset could not be read (no data). It counts as one holding here.');
  await expect(part(page)).not.toContainText('Not named by the lists');
});

test('without a fund the part is not there and nothing is asked for', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', r => { if (new URL(r.url()).pathname === '/api/look') asked.push(r.url()); });
  await open(page, PATH + '?p=Bitcoin');
  await expect(page.getByRole('heading', { name: 'How concentrated' })).toBeVisible();
  await expect(part(page)).toHaveCount(0);
  expect(asked).toEqual([]);
});

test('an answer that fails leaves the rest of the page, and says why', async ({ page }) => {
  await page.route(url => url.pathname === '/api/look', route => route.fulfill({ json: { error: 'The figures could not be worked out' } }));
  await open(page, PATH);
  await expect(part(page).getByRole('alert')).toContainText('The figures could not be worked out');
  await expect(page.getByRole('heading', { name: 'How your holdings move together' })).toBeVisible();
});

test('amounts are hidden with the others, shares stay', async ({ page }) => {
  await setStored(page, { hideAmounts: true });
  await open(page, PATH);
  await expect(row(page, 'NVDA').locator('[data-fig="F395"]')).toHaveText('•••••');
  await expect(row(page, 'NVDA').locator('[data-fig="F396"]')).toContainText('%');
});
