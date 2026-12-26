// Addresses, the browser's history, titles, the choices used last, and the one move of what the app before this one kept
// (docs/vaultchart/spec.md, 5.4, 6.1, 6.2 and 11.5). The addresses and names are written out here, not read from src/app/routes.ts.
import type { Page } from '@playwright/test';
import type { Step } from '../../src/figures/registry';
import { MAIN, expect, open, section, setStored, shown, take, test } from './support';

/** Every page of this phase: its address, its item in the navbar, its tab, and its name in the title. */
const PAGES: [path: string, item: string, tab: string | undefined, name: string][] = [
  ['/', 'Home', undefined, 'Home'],
  ['/reviews', 'Reviews', 'Queue', 'Reviews'],
  ['/reviews/all', 'Reviews', 'Every holding', 'Every holding'],
  ['/reviews/calendar', 'Reviews', 'Calendar', 'Calendar'],
  ['/holdings', 'Holdings', 'Table', 'Holdings'],
  ['/holdings/allocation', 'Holdings', 'Allocation', 'Allocation'],
  ['/holdings/closed', 'Holdings', 'Closed', 'Closed holdings'],
  ['/performance', 'Performance', 'Returns', 'Performance'],
  ['/performance/risk', 'Performance', 'Risk', 'Risk'],
  ['/performance/income', 'Performance', 'Income', 'Income'],
  ['/performance/purchases', 'Performance', 'Purchases', 'Purchases'],
  ['/performance/decisions', 'Performance', 'Decisions', 'Decisions'],
  ['/plan', 'Plan', 'Rebalance', 'Rebalance'],
  ['/plan/goal', 'Plan', 'Goal', 'Goal'],
  ['/markets', 'Markets', 'Watchlist', 'Watchlist'],
  ['/markets/chart', 'Markets', 'Chart', 'AAPL'],                       // the symbol of a first visit
  ['/ledger', 'Ledger', 'Transactions', 'Transactions'],
  ['/ledger/health', 'Ledger', 'Data health', 'Data health'],
  ['/ledger/method', 'Ledger', 'Method', 'Method'],
];
/** The title of the page at an address. Only the chart page has a price in it, once it has one. */
const titleAt = (path: string) => /^\/(markets\/chart|h)\b/.test(path) ? /^[A-Z0-9.=^-]+( [\d,.]+)? · Vaultchart$/ : `${PAGES.find(p => p[0] === path)![3]} · Vaultchart`;
/** The parameters of 6.2. Nothing else may stand in an address. */
const PARAMS = ['p', 'r', 'm', 'bm', 'by', 'view', 'cols', 'sort', 'path', 'i', 'list'];

const main = (page: Page) => page.locator('main');
const navbar = (page: Page) => page.getByRole('navigation', { name: 'Main', exact: true }).filter({ visible: true });
const item = (page: Page, name: string) => navbar(page).getByRole('link', { name: section(name) });
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: / pages$/ }).getByRole('link', { name, exact: true });
const picker = (page: Page) => page.getByTitle('Portfolio and currency', { exact: true });
const entries = (page: Page) => page.evaluate(() => history.length);
/** The page and the choices of the address, the part after the server's name written the way a person reads it. */
const at = (page: Page) => { const url = new URL(page.url()); return { path: decodeURIComponent(url.pathname), said: Object.fromEntries(url.searchParams), hash: url.hash }; };
const isAt = (page: Page, path: string, said: Record<string, string> = {}) => expect.poll(() => at(page), { message: `the address is ${path}` }).toMatchObject({ path, said });

/** Go to a page the way a person does: by the navbar, then by its tab. Gives the page the last click was on. */
async function go(page: Page, path: string): Promise<string> {
  const [, name, tabName] = PAGES.find(p => p[0] === path)!, first = PAGES.find(p => p[1] === name)![0], from = at(page).path;
  await item(page, name).click();
  await isAt(page, first);
  if (first === path) return from;
  await tab(page, tabName!).click();
  await expect.poll(() => at(page).path).toContain(path);
  return first;
}
async function pickPortfolio(page: Page, name: string) {
  await picker(page).click();
  await page.getByRole('group', { name: 'Portfolio', exact: true }).getByRole('button', { name: new RegExp('^' + name) }).click();
}
/** A mark that is gone as soon as the app is loaded again. */
const mark = (page: Page) => page.evaluate(() => { (window as { sameLoad?: true }).sameLoad = true; });
const marked = (page: Page) => page.evaluate(() => (window as { sameLoad?: true }).sameLoad === true);
/** The server says 404 for a symbol without prices and for a portfolio nobody made, which is right, and Chrome writes each in the console. Here the
 *  same answer comes as a 200, so that the console holds only real errors. The app reads the reason, not the number. */
const allowNothingFound = (page: Page) => page.context().route(/\/api\/(chart|levels|portfolio|lots|trades|grid|series)\?/, async route => {
  const response = await route.fetch();
  await route.fulfill({ response, status: response.status() === 404 ? 200 : response.status() });
});

// ----- addresses -----
test('every page opens at its address, with its own title and its place in the navbar and the tabs', async ({ page }) => {
  for (const [path, name, tabName, title] of PAGES) {
    await page.goto(MAIN + path);
    await expect.soft(page, path).toHaveTitle(path === '/markets/chart' ? /^AAPL( [\d,.]+)? · Vaultchart$/ : `${title} · Vaultchart`);
    await expect.soft(page.locator('nav[aria-label="Main"]').filter({ visible: true }).locator('[aria-current="page"]'), `${path}: its item`).toHaveText(new RegExp(`^${name}\\d*$`));
    const tabs = page.getByRole('navigation', { name: / pages$/ }).locator('[aria-current="page"]');
    if (tabName && path !== '/markets/chart') await expect.soft(tabs, `${path}: its tab`).toHaveCount(1);       // the chart has its toolbar there
    if (tabName && path !== '/markets/chart') await expect.soft(tabs, `${path}: its tab`).toHaveText(tabName);
    if (path !== '/markets/chart') await expect.soft(page.getByRole('heading', { level: 1 }), path).toHaveText(title);
    expect.soft(at(page).path, path).toBe(path === '/markets/chart' ? '/markets/chart/AAPL' : path);
    expect.soft(at(page).said.p, `${path}: the portfolio is in the address`).toBe('Total');
  }
  await shown(page);
});

test('a symbol with dots, digits and signs opens its chart, also encoded or in small letters', async ({ page }) => {
  await allowNothingFound(page);
  for (const symbol of ['AAPL80.BK', 'EURUSD=X', '^GSPC', 'BTC-USD', '0700.HK'])
    for (const typed of new Set([symbol, encodeURIComponent(symbol), symbol.toLowerCase()])) {
      const asked = page.waitForRequest(r => new URL(r.url()).pathname === '/api/chart' && new URL(r.url()).searchParams.get('symbol') === symbol);
      await page.goto(`${MAIN}/markets/chart/${typed}`);
      await asked;                                                         // the engine asks for this symbol and no other
      expect.soft(at(page).path, typed).toBe('/markets/chart/' + symbol);
      await expect.soft(page, typed).toHaveTitle(new RegExp(`^${symbol.replace('.BK', '').replace(/[.^]/g, '\\$&')}(\\.BK)?( [\\d,.]+)? · Vaultchart$`));
      await expect.soft(item(page, 'Markets'), typed).toHaveAttribute('aria-current', 'page');
      await expect.soft(page.getByRole('heading', { name: 'Nothing here' }), typed).toHaveCount(0);
    }
  await shown(page);
});

test('an address with no page says "Nothing here", what was asked for, and the way Home', async ({ page }) => {
  await setStored(page, { 'last.portfolio': 'Quality' });
  const none = ['/nowhere', '/holdings/nope', '/markets/chart/AAPL/extra',
    '/markets/chart/AB%20CD', '/markets/chart/%3Cb%3E', '/markets/chart/' + 'A'.repeat(25), '/markets/chart/%E0%A4%A',      // no symbol looks like this
    '/h', '/h/AAPL/extra', '/reviews/nope', '/performance/nope', '/year', '/year/20'];
  for (const path of none) {
    await page.goto(MAIN + path);
    await expect.soft(main(page).getByRole('heading', { name: 'Nothing here', exact: true }), path).toBeVisible();
    await expect.soft(page, path).toHaveTitle('Nothing here · Vaultchart');
    await expect.soft(main(page), `${path}: what was asked for`).toContainText(path);
    await expect.soft(page.locator('[aria-current="page"]'), `${path}: no item is the current one`).toHaveCount(0);
    expect.soft(new URL(page.url()).pathname, 'the address stays, to be corrected').toBe(path);
  }
  await mark(page);
  await main(page).getByRole('link', { name: /Home/ }).click();
  await isAt(page, '/', { p: 'Quality' });
  await expect(page).toHaveTitle('Home · Vaultchart');
  await shown(page);
  expect(await marked(page)).toBe(true);
});

test('an old link to what cannot be a symbol says "Nothing here" too', async ({ page }) => {
  await page.goto(MAIN + '/?symbol=A%20B');
  await expect(main(page).getByRole('heading', { name: 'Nothing here', exact: true })).toBeVisible();
  await expect(main(page)).toContainText('A%20B');
});

const OLD: [old: string, path: string][] = [
  ['/?symbol=AAPL', '/markets/chart/AAPL'], ['/?symbol=AAPL80.BK', '/markets/chart/AAPL80.BK'], ['/?symbol=EURUSD%3DX', '/markets/chart/EURUSD=X'], ['/?symbol=%5EGSPC', '/markets/chart/^GSPC'], ['/?symbol=btc-usd', '/markets/chart/BTC-USD'],
  ['/watchlist', '/markets'], ['/portfolio', '/'], ['/stats', '/'], ['/portfolio#overview', '/'], ['/portfolio#positions', '/holdings'], ['/portfolio#allocation', '/holdings/allocation'],
  ['/portfolio#dividends', '/performance/income'], ['/portfolio#performance', '/performance'], ['/portfolio#risk', '/performance/risk'], ['/portfolio#trades', '/performance/purchases'], ['/portfolio#goal', '/plan/goal'],
  ['/portfolio#rebalance', '/plan'], ['/portfolio#transactions', '/ledger'], ['/portfolio#insights', '/reviews/calendar'], ['/portfolio#method', '/ledger/method'], ['/portfolio#gone', '/'],
];
test('every old link leads to its new page, without an entry of its own in the history', async ({ page }) => {
  await allowNothingFound(page);
  await open(page, '/ledger/health');
  for (const [old, path] of OLD) {
    const before = await entries(page);
    await page.goto(MAIN + old);
    const [, name, , title] = PAGES.find(p => p[0] === path) ?? ['', 'Markets', '', ''];
    await expect.soft(item(page, name), old).toHaveAttribute('aria-current', 'page');
    if (title) await expect.soft(page, old).toHaveTitle(`${title} · Vaultchart`);
    const { path: now, said, hash } = at(page);
    expect.soft([now, hash, said.symbol], old).toEqual([path, '', undefined]);
    expect.soft(await entries(page), `${old}: one entry, the one of opening it`).toBe(before + 1);
  }
  await page.goBack();                                                     // the old address is not in between
  await expect(page).toHaveTitle('Method · Vaultchart');
  await shown(page);
});

// ----- the history -----
test('a page, a tab, a portfolio, a holding and a chart are each one step: Back undoes one, Forward does it again', async ({ page }) => {
  await open(page, '/');
  await mark(page);
  type Stop = { url: string; title: RegExp; portfolio: string };
  const stops: Stop[] = [], title = (name: string) => new RegExp(`^${name}( [\\d,.]+)? · Vaultchart$`);
  const stop = async (name: string, portfolio: string, path: string) => {
    await isAt(page, path, { p: portfolio });
    await expect(page).toHaveTitle(title(name));
    stops.push({ url: page.url(), title: title(name), portfolio });
    expect(await entries(page), `${name}: one entry more`).toBe(first + stops.length);
  };
  const first = await entries(page) - 1;
  await stop('Home', 'Total', '/');
  await item(page, 'Performance').click();
  await stop('Performance', 'Total', '/performance');
  await tab(page, 'Risk').click();
  await stop('Risk', 'Total', '/performance/risk');
  await pickPortfolio(page, 'Quality');
  await stop('Risk', 'Quality', '/performance/risk');
  // Clicks on a control in between leave no trace in the history.
  const period = page.getByRole('group', { name: 'Period', exact: true }).first();
  for (const name of ['1M', '6M', '1Y']) await period.getByRole('button', { name, exact: true }).click();
  await isAt(page, '/performance/risk', { r: '1Y' });
  stops.at(-1)!.url = page.url();
  await item(page, 'Holdings').click();
  await stop('Holdings', 'Quality', '/holdings');
  await item(page, 'Holdings').click();                                    // the page and the portfolio that are open already: no step
  await pickPortfolio(page, 'Quality');
  await main(page).getByRole('link', { name: 'KO', exact: true }).click();
  await stop('KO', 'Quality', '/h/KO');
  await page.locator('[data-panel]').getByRole('link', { name: 'Open chart' }).first().click();
  await stop('KO', 'Quality', '/markets/chart/KO');
  await page.getByRole('complementary', { name: 'Holdings and watchlist' }).locator('[data-row="NVDA"]').first().click();
  await stop('NVDA', 'Quality', '/markets/chart/NVDA');
  await item(page, 'Home').click();
  await stop('Home', 'Quality', '/');

  const same = async ({ url, title, portfolio }: Stop) => {
    await expect(page).toHaveURL(url);
    await expect(page).toHaveTitle(title);
    await expect(picker(page)).toContainText(portfolio);
  };
  for (const s of stops.slice(0, -1).reverse()) { await page.goBack(); await same(s); }
  await expect(main(page)).toContainText(/Total · 20 May 2026/);                    // the figures are the Total's again, not only the address
  for (const s of stops.slice(1)) { await page.goForward(); await same(s); }
  await expect(main(page)).toContainText(/Quality, no cash · 20 May 2026/);
  expect(await entries(page)).toBe(first + stops.length);
  expect(await marked(page), 'the app was loaded once').toBe(true);
});

type Control = [param: string, value: string, how: Step | ['sort', heading: string]];
/** One other choice for every parameter of every page. */
const CONTROLS: Record<string, Control[]> = {
  '/': [['r', '1M', ['choose', 'Period', '1M']], ['view', 'return', ['choose', 'Chart', 'Return']]],
  '/reviews/all': [['view', 'claims', ['choose', 'View', 'Claims']]],
  '/holdings': [['cols', 'valuation', ['choose', 'Columns', 'Valuation']], ['sort', '-fair', ['sort', 'To fair value']]],
  '/holdings/allocation': [['by', 'country', ['choose', 'Group by', 'Country']], ['view', 'cost', ['choose', 'Show', 'Cost']]],
  '/holdings/closed': [['sort', '-days', ['sort', 'Days held']]],
  '/performance': [['m', 'time', ['choose', 'How the return is measured', 'Time-weighted']], ['r', '6M', ['choose', 'Period', '6M']], ['bm', 'SPY', ['choose', 'Benchmarks', 'Nasdaq 100 (QQQ)']], ['view', 'gain', ['choose', 'Chart', 'Gain']], ['cols', 'bars', ['choose', 'Show', 'Bars']], ['by', 'quarters', ['choose', 'Period length', 'Quarters']]],
  '/performance/risk': [['r', '3M', ['choose', 'Period', '3M']], ['view', 'beta', ['choose', 'Chart', 'Beta']]],
  '/performance/income': [['view', 'Q', ['choose', 'Period length', 'Quarterly']]],
  '/performance/purchases': [['r', '1Y', ['choose', 'Period', '1Y']], ['view', 'off', ['choose', 'Chart', 'Below the high']], ['sort', '-cost', ['sort', 'Cost']]],
  '/performance/decisions': [['r', '1Y', ['choose', 'Period', '1Y']]],
  '/plan/goal': [['view', 'growth', ['choose', 'Figure', 'Total gain']]],
  '/markets': [['list', 'Watchlist', ['choose', 'List', 'Watchlist']], ['r', '1W', ['choose', 'Period', '1 week']], ['view', 'full', ['choose', 'Table detail', 'All columns']], ['sort', '-last', ['sort', 'Last']]],
  '/markets/chart': [['i', '1w', ['choose', 'Interval', 'W']]],
  '/ledger': [['view', 'sheet', ['choose', 'Rows', 'As in the Sheet']], ['sort', '-fee', ['sort', 'Fee']]],
};
/** The control on the page says the same as the address. */
async function says(page: Page, controls: Control[], when: string) {
  await shown(page);
  for (const [param, value, [kind, name, option]] of controls) {
    if (kind === 'sort') { await expect.soft(page.getByRole('columnheader', { name: new RegExp(`^${name}( [▲▼])?$`) }), `${when}: ${param}`).toHaveAttribute('aria-sort', value.startsWith('-') ? 'descending' : 'ascending'); continue; }
    const list = page.getByRole('combobox', { name, exact: true });
    if (await list.count()) await expect.soft(list, `${when}: ${param}`).toHaveValue(value);
    else await expect.soft(page.getByRole('group', { name, exact: true }).first().getByRole('button', { name: option as string, exact: true }), `${when}: ${param}`).toHaveAttribute('aria-pressed', param === 'bm' ? 'false' : 'true');      // an index that is pressed is taken away
  }
}
for (const [path, controls] of Object.entries(CONTROLS))
  test(`${path}: a choice takes the place of the one before it, is the last one used from then on, and is all in the address`, async ({ page }) => {
    await open(page, '/ledger/method');                                    // a page without choices
    const from = await go(page, path);
    await shown(page);
    const count = await entries(page), usual = at(page).said;
    for (const [param, value, how] of controls) {
      expect.soft(usual[param], `${param} is another one at first`).not.toBe(value);
      if (how[0] === 'sort') await page.getByRole('columnheader', { name: how[1], exact: true }).getByRole('button').click();
      else await take(page, how);
      await expect.poll(() => at(page).said[param], { message: `${param} is in the address` }).toBe(value);
    }
    expect(await entries(page), 'no choice added an entry').toBe(count);
    const address = page.url();
    await page.goBack();
    await isAt(page, from);
    await page.goForward();
    await expect(page).toHaveURL(address);
    await says(page, controls, 'after Forward');
    await go(page, '/ledger/method');
    await page.reload();
    await shown(page);
    await go(page, path);                                                  // the links say nothing about the choices, so these are the last ones used
    await expect(page).toHaveURL(address);
    await says(page, controls, 'on a later visit');
    await page.evaluate(() => localStorage.clear());                        // now the way someone else would open the link
    await page.reload();
    await shown(page);
    await expect(page).toHaveURL(address);
    await says(page, controls, 'by the address alone');
  });

test('the same choice holds on every page that has it, and the Watchlist keeps a period of its own', async ({ page }) => {
  await open(page, '/?r=3M');
  for (const path of ['/performance', '/performance/risk', '/performance/decisions', '/performance/purchases']) { await go(page, path); await isAt(page, path, { r: '3M' }); }
  await go(page, '/markets');
  await isAt(page, '/markets', { r: '1M' });
  await shown(page);
  await take(page, ['choose', 'Period', '1 day']);
  await isAt(page, '/markets', { r: '1D' });
  await go(page, '/');
  await isAt(page, '/', { r: '3M' });
  // Each entry of the history keeps its own, whichever was used last.
  await shown(page);
  await take(page, ['choose', 'Period', '1Y']);
  await isAt(page, '/', { r: '1Y' });
  await page.goBack();
  await isAt(page, '/markets', { r: '1D' });
  await page.goBack();
  await isAt(page, '/performance/purchases', { r: '3M' });
  await says(page, [['r', '3M', ['choose', 'Period', '3M']]], 'after Back');
});

// ----- the address, then the last one used, then the usual one -----
test('what the address says wins over the last one used, and that over the usual one', async ({ page }) => {
  await setStored(page, { 'last.period': '6M', 'last.portfolio': 'Quality', 'last.allocation.by': 'nonsense', interval: '1w', symbol: 'VT' });
  await open(page, '/performance?r=1M&view=gain');
  expect(at(page).said).toEqual({ p: 'Quality', r: '1M', view: 'gain', m: 'simple', bm: 'SPY,QQQ', cols: 'returns', by: 'months' });
  await expect(page.getByRole('group', { name: 'Period', exact: true }).getByRole('button', { name: '1M', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(picker(page)).toContainText('Quality');
  await open(page, '/performance/risk');                                   // the address before said 1M, so that is the last one used now
  expect(at(page).said).toMatchObject({ p: 'Quality', r: '1M' });
  await open(page, '/performance?p=Growth&m=money');
  expect(at(page).said).toMatchObject({ p: 'Growth', r: '1M', m: 'money', view: 'gain' });
  await open(page, '/holdings/allocation');
  expect(at(page).said, 'a portfolio is remembered, and a kept value that is not offered is not used').toMatchObject({ p: 'Growth', by: 'sector' });
  await open(page, '/markets/chart');
  expect(at(page), 'the last symbol and interval').toMatchObject({ path: '/markets/chart/VT', said: { i: '1w' } });
  await open(page, '/markets/chart/KO?i=1M');
  await open(page, '/markets/chart');
  expect(at(page)).toMatchObject({ path: '/markets/chart/KO', said: { i: '1M' } });
});

test('a value in the address that is not offered falls back to the last one used, else to the usual one', async ({ page }) => {
  await setStored(page, { 'last.period': '6M', 'last.benchmarks': 'QQQ' });
  await open(page, '/performance?r=9Z&m=magic&view=%3Cb%3E&bm=%3Cb%3E&p=');      // any symbol can be asked for, and this is none
  expect.soft(at(page).said).toEqual({ p: 'Total', r: '6M', m: 'simple', view: 'return', bm: 'QQQ', cols: 'returns', by: 'months' });
  await expect.soft(page.getByRole('group', { name: 'Benchmarks', exact: true }).locator('[aria-pressed="true"]')).toHaveText('Nasdaq 100 (QQQ)');
  await open(page, '/?r=&view=nope');
  expect.soft(at(page).said).toEqual({ p: 'Total', r: '6M', view: 'value' });
  await open(page, '/holdings/allocation?by=planet&view=x&cols=y');
  expect.soft(at(page).said).toEqual({ p: 'Total', by: 'sector', view: 'value' });
  await open(page, '/markets/chart/AAPL?i=7d');
  expect.soft(at(page).said).toEqual({ p: 'Total', i: '1d' });
  await open(page, '/markets?r=ALL&view=3');                                // a period that other pages have and this one does not
  expect.soft(at(page).said).toMatchObject({ r: '1M', view: 'simple' });
});

test('an order or a watchlist that does not exist shows the usual one', async ({ page }) => {
  const sorted = page.locator('main table').first().locator('[aria-sort="ascending"], [aria-sort="descending"]');
  await open(page, '/holdings?sort=-nope');
  await expect.soft(sorted).toHaveText('Value ▼');
  await page.getByRole('columnheader', { name: 'Holding', exact: true }).getByRole('button').click();      // and the next choice works as ever
  await isAt(page, '/holdings', { sort: 'ticker' });
  await expect.soft(sorted).toHaveText('Holding ▲');
  await open(page, '/markets?list=Nope');
  await expect.soft(page.getByRole('combobox', { name: 'List', exact: true })).toHaveValue('Holdings');
  await expect.soft(main(page).getByRole('link', { name: 'Open chart', exact: true })).toBeVisible();      // with its symbols
});

test('a portfolio without the chart that was chosen shows the usual one, and its control says so', async ({ page }) => {
  await open(page, '/performance');
  await take(page, ['choose', 'Chart', 'Cash']);
  const charts = page.getByRole('group', { name: 'Chart', exact: true }), usual = charts.getByRole('button', { name: 'Return', exact: true }), cash = charts.getByRole('button', { name: 'Cash', exact: true });
  await expect(cash).toHaveAttribute('aria-pressed', 'true');
  await pickPortfolio(page, 'Quality');                                     // cash belongs to the Total only
  await expect(main(page).locator('canvas[data-fig="F161"]')).toBeVisible();
  await expect.soft(usual).toHaveAttribute('aria-pressed', 'true', { timeout: 2000 });
  await expect.soft(cash).toHaveCount(0, { timeout: 2000 });
  await pickPortfolio(page, 'Total');
  await expect(cash).toHaveAttribute('aria-pressed', 'true');
});

test('no index at all is a choice like another', async ({ page }) => {
  await open(page, '/performance');
  const indexes = page.getByRole('group', { name: 'Benchmarks', exact: true });
  for (const button of await indexes.getByRole('button').all()) await button.click();
  await isAt(page, '/performance', { bm: 'none' });
  await go(page, '/holdings');
  await go(page, '/performance');
  await isAt(page, '/performance', { bm: 'none' });
  await expect(indexes.locator('[aria-pressed="true"]')).toHaveCount(0);
  await indexes.getByRole('button').first().click();
  await isAt(page, '/performance', { bm: 'SPY' });
});

test('a portfolio that does not exist gives a plain message and the way to the Total, and is not remembered', async ({ page, context }) => {
  await allowNothingFound(page);
  await setStored(page, { 'last.portfolio': 'Quality' });
  await open(page, '/holdings?p=Nope');
  await expect(main(page)).toContainText('There is no portfolio called Nope.');
  await expect(main(page).locator('[data-fig]')).toHaveCount(0);           // and no figures of another one under its name
  const back = main(page).getByRole('button', { name: 'Show the Total', exact: true });
  await expect(back).toBeVisible();
  for (const path of ['/plan/goal', '/markets']) { await page.goto(`${MAIN}${path}?p=Nope`); await shown(page); }      // pages that do not follow the portfolio
  const later = await context.newPage();
  await open(later, '/');
  expect(at(later).said.p).toBe('Quality');
  await later.close();
  await open(page, '/holdings?p=Nope');
  await back.click();
  await isAt(page, '/holdings', { p: 'Total' });
  await expect(main(page).locator('[data-fig="F028"]').first()).toBeVisible();
  await open(page, '/');
  expect(at(page).said.p).toBe('Total');
});

// ----- links -----
/** Rows of the Sheet that gave no transaction belong to no portfolio, so Data health leads to those of the Total. */
const TO_TOTAL = '/ledger?p=Total&view=sheet';
test('every link inside the app carries the portfolio and leads to a page, and no page loads the app again', async ({ page }) => {
  let loads = 0;
  page.on('request', r => { if (r.isNavigationRequest()) loads++; });
  await open(page, '/?p=Quality');
  await mark(page);
  const check = async () => {
    await shown(page);
    const where = at(page).path, links = await page.locator('a[href]').evaluateAll(all => (all as HTMLAnchorElement[]).filter(a => a.origin === location.origin && !a.pathname.startsWith('/auth/')).map(a => a.href));
    expect.soft(links.length, `${where} has links`).toBeGreaterThan(7);
    expect.soft(links.filter(href => new URL(href).searchParams.get('p') !== 'Quality' && !href.endsWith(TO_TOTAL)), `${where}: links without the portfolio`).toEqual([]);
    expect.soft(links.filter(href => { const { pathname } = new URL(href); return !PAGES.some(p => p[0] === pathname) && !/^\/(markets\/chart|h|year)\/[^/]+$/.test(pathname); }), `${where}: links to no page`).toEqual([]);
    expect.soft(at(page).said.p, where).toBe('Quality');
    await expect.soft(page, where).toHaveTitle(titleAt(where));
    expect.soft(Object.keys(at(page).said).filter(k => !PARAMS.includes(k)), `${where}: what else is in the address`).toEqual([]);
  };
  for (const [path] of PAGES) { if (path !== '/') await go(page, path); await check(); }

  // The links and buttons of the pages themselves.
  await page.getByRole('link', { name: 'Vaultchart, home', exact: true }).click();
  await isAt(page, '/', { p: 'Quality' });
  await go(page, '/holdings');
  await isAt(page, '/holdings', { p: 'Quality' });
  await main(page).getByRole('link', { name: 'AAPL', exact: true }).click();
  await isAt(page, '/h/AAPL', { p: 'Quality' });
  await page.locator('[data-panel]').getByRole('link', { name: 'Open chart' }).first().click();
  await expect.poll(() => at(page)).toMatchObject({ path: '/markets/chart/AAPL', said: { p: 'Quality' } });
  await expect(page.locator('[data-panel]')).toHaveCount(0);
  await go(page, '/markets');
  await main(page).getByRole('link', { name: 'Open chart', exact: true }).click();
  await expect.poll(() => at(page)).toMatchObject({ path: expect.stringMatching(/^\/markets\/chart\/./), said: { p: 'Quality' } });
  await go(page, '/holdings');
  await main(page).getByRole('link', { name: 'Rebalance', exact: true }).click();
  await isAt(page, '/plan', { p: 'Quality' });
  await shown(page);
  expect(await marked(page), 'the app was loaded once').toBe(true);
  expect(loads).toBe(1);
});

test('a link opens in a new tab as well, with the same portfolio, and leaves this one alone', async ({ page, context }) => {
  await open(page, '/holdings?p=Growth');
  const here = page.url();
  for (const [link, how, path, title] of [
    [item(page, 'Performance'), { modifiers: ['ControlOrMeta'] }, '/performance', /^Performance · Vaultchart$/],
    [tab(page, 'Allocation'), { button: 'middle' }, '/holdings/allocation', /^Allocation · Vaultchart$/],
    [main(page).getByRole('link', { name: 'NVDA', exact: true }), { modifiers: ['ControlOrMeta'] }, '/h/NVDA', /^NVDA · Vaultchart$/],
  ] as const) {
    const [other] = await Promise.all([context.waitForEvent('page'), link.click(how as Parameters<typeof link.click>[0])]);
    await isAt(other, path, { p: 'Growth' });
    await expect(other).toHaveTitle(title);
    await shown(other);
    await other.close();
    expect(page.url()).toBe(here);
  }
});

test('currency, cost basis and hidden amounts are never in an address, and an address cannot change them', async ({ page }) => {
  await open(page, '/performance');
  const address = page.url();
  await picker(page).click();
  await take(page, ['choose', 'Currency', 'USD']);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await take(page, ['choose', 'Cost basis', 'First in, first out']);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Hide amounts', exact: true }).click();
  await shown(page);
  expect(page.url()).toBe(address);
  const settings = async () => { await expect.soft(picker(page)).toContainText('USD'); await expect.soft(page.getByText('FIFO', { exact: true })).toBeVisible(); await expect.soft(page.getByRole('button', { name: 'Hide amounts', exact: true })).toHaveAttribute('aria-pressed', 'true'); };
  for (const [path] of PAGES) {
    await go(page, path);
    const { said } = at(page);
    expect.soft(Object.keys(said).filter(k => !PARAMS.includes(k)), path).toEqual([]);
    expect.soft(Object.values(said).filter(v => /^(usd|thb|fifo|average)$|hid/i.test(v)), path).toEqual([]);
  }
  await settings();
  await open(page, '/holdings?base=THB&currency=THB&basis=average&costBasis=average&hide=0&hideAmounts=false');      // and a reload keeps them
  await settings();
  expect(Object.keys(at(page).said).filter(k => !PARAMS.includes(k)), 'what means nothing is taken out').toEqual([]);
});

// ----- where a page is left -----
test('Back to a page finds it where it was left', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });                  // so that nearly every page is taller than the window
  await open(page, '/');
  const y = () => page.evaluate(() => Math.round(scrollY)), down = async (to: number) => { await page.evaluate(to => scrollTo(0, to), to); await expect.poll(y).toBe(to); };
  let tall = 0;
  for (const [path] of PAGES) if (!path.startsWith('/markets')) {             // the Watchlist has a test of its own
    await go(page, path);
    await shown(page);
    const to = Math.min(700, await page.evaluate(() => document.documentElement.scrollHeight - innerHeight));
    if (to < 50) continue;
    tall++;
    await down(to);
    const [name, other] = path.startsWith('/plan') ? ['Ledger', '/ledger'] : ['Plan', '/plan'];
    await item(page, name).click();
    await isAt(page, other);
    await expect.poll(y, { message: `the page after ${path} opens at its top` }).toBe(0);
    await shown(page);
    await page.goBack();
    await isAt(page, path);
    await expect.soft.poll(y, { message: path, timeout: 5000 }).toBe(to);
    await shown(page);
    expect.soft(await y(), `${path}, once everything is there`).toBe(to);
  }
  expect(tall, 'pages that were scrolled').toBeGreaterThan(8);
  // From a holding, which lies beside the page, from the chart, which is exactly as tall as the window, and over a change of portfolio.
  await go(page, '/holdings/allocation');
  await take(page, ['choose', 'Group by', 'Holding']);
  await shown(page);
  await down(600);
  const there = await page.evaluate(() => {      // a click on what can be seen, so that nothing scrolls first
    const a = [...document.querySelectorAll<HTMLElement>('main a[data-holding]')].find(el => { const r = el.getBoundingClientRect(); return r.top > 150 && r.bottom < innerHeight - 40; })!;
    a.click();
    return a.dataset.holding!;
  });
  await isAt(page, '/h/' + there);
  await shown(page);
  await page.goBack();
  await expect(page.locator('[data-panel]')).toHaveCount(0);
  await expect.soft.poll(y, { message: 'back from the holding', timeout: 5000 }).toBe(600);
  await item(page, 'Markets').click();
  await isAt(page, '/markets');
  await shown(page);
  await page.goBack();
  await expect.soft.poll(y, { message: 'back from the chart', timeout: 5000 }).toBe(600);
  await pickPortfolio(page, 'Quality');
  await isAt(page, '/holdings/allocation', { p: 'Quality' });
  await shown(page);
  await page.goBack();
  await isAt(page, '/holdings/allocation', { p: 'Total' });
  await shown(page);
  expect.soft(await y(), 'back to the portfolio before').toBe(600);
});

test('Back to the Watchlist finds it where it was left, with either list', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });                  // so that the short list of the fixture has far to scroll
  await open(page, '/markets?view=full');
  const y = () => page.evaluate(() => scrollY);
  /** Its three answers are in: the holdings, their quotes, and the figures of the company beside them. */
  const whole = async () => { await expect(main(page).locator('[data-fig="F269"]').first()).toHaveText(/\d/); await shown(page); };
  for (const list of ['Watchlist', 'Holdings']) {
    await take(page, ['choose', 'List', list]);
    await whole();
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));      // the end is there only when all of the page is
    await expect.poll(y).toBeGreaterThan(300);
    const to = await y();
    await item(page, 'Ledger').click();
    await isAt(page, '/ledger');
    await shown(page);
    await page.goBack();
    await isAt(page, '/markets', { list });
    await whole();
    await expect.soft.poll(async () => Math.abs(await y() - to), { message: `${list}, px from where it was`, timeout: 5000 }).toBeLessThan(2);
  }
});

test('the price is in the title of the chart page only: not when amounts are hidden, and not after the chart is left, however late it comes', async ({ page }) => {
  let hold: Promise<void> | undefined, close = 0, asked = () => {};
  await page.route(url => url.pathname === '/api/chart', async route => {
    const answer = await (await route.fetch()).json();
    if (close) answer.bars.at(-1).c = close;
    asked();
    await hold;
    await route.fulfill({ json: answer });
  });
  await open(page, '/markets/chart/AAPL');
  const eye = page.getByRole('button', { name: 'Hide amounts', exact: true }), priced = /^AAPL [\d,]+\.\d+ · Vaultchart$/;
  await expect(page).toHaveTitle(priced);
  await eye.click();
  await expect(page).toHaveTitle('AAPL · Vaultchart');
  await eye.click();
  await expect(page).toHaveTitle(priced);
  close = 123.45;
  await page.clock.runFor(5000);                                            // the chart asks for the latest price every 5 seconds
  await expect(page).toHaveTitle('AAPL 123.45 · Vaultchart');

  await page.evaluate(() => { const seen: string[] = (window as { titles?: string[] }).titles = []; new MutationObserver(() => seen.push(document.title)).observe(document.head, { subtree: true, childList: true, characterData: true }); });
  const seen = () => page.evaluate(() => (window as { titles?: string[] }).titles!.splice(0));
  /** Leave the chart while an answer to `ask` is on its way, and let it land after that. */
  const leave = async (ask: () => Promise<unknown>, to: string, title: string) => {
    let free = () => {};
    const started = new Promise<void>(done => { asked = done; });
    hold = new Promise(done => { free = done; });
    await ask();
    await started;
    await item(page, to).click();
    await expect(page).toHaveTitle(title);
    await seen();
    const landed = page.waitForResponse(r => new URL(r.url()).pathname === '/api/chart');
    free();
    await (await landed).finished();
    await page.clock.runFor(40_000);
    await shown(page);
    expect(await page.title()).toBe(title);
    expect(await seen(), `titles on ${to}`).toEqual([]);
  };
  close = 234.56;
  await leave(() => page.clock.runFor(5000), 'Holdings', 'Holdings · Vaultchart');      // the next price
  await leave(() => page.goBack(), 'Plan', 'Rebalance · Vaultchart');                   // the whole chart
});

test('while the next chart loads the title is not that of the one before, also when the amounts are hidden or shown', async ({ page }) => {
  await open(page, '/markets/chart/KO');
  await expect(page).toHaveTitle(/^KO [\d.]+ · Vaultchart$/);
  let free = () => {};
  const held = new Promise<void>(done => { free = done; });
  await page.route(url => url.pathname === '/api/chart' && url.searchParams.get('symbol') === 'NVDA', async route => { await held; await route.continue(); });
  await page.getByRole('complementary', { name: 'Holdings and watchlist' }).locator('[data-row="NVDA"]').first().click();
  await expect(page).toHaveTitle('NVDA · Vaultchart');
  const eye = page.getByRole('button', { name: 'Hide amounts', exact: true });
  for (const hidden of ['true', 'false']) {
    await eye.click();
    await expect(eye).toHaveAttribute('aria-pressed', hidden);
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));      // the chart has been told by then
    expect.soft(await page.title(), `hidden: ${hidden}`).toBe('NVDA · Vaultchart');
  }
  free();
  await expect(page).toHaveTitle(/^NVDA [\d.]+ · Vaultchart$/);
});

// ----- what the app before this one kept -----
/** A browser with exactly these values in it, and no page of the app opened yet. (The first tab of a test is given a theme by support.ts.) */
async function browserWith(first: Page, values: Record<string, unknown>): Promise<Page> {
  const page = await first.context().newPage();
  await page.goto(MAIN + '/api/fixture');
  await page.evaluate(all => { localStorage.clear(); for (const [key, value] of Object.entries(all)) localStorage.setItem('vc.' + key, JSON.stringify(value)); }, values);
  return page;
}
const everything = (page: Page) => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith('vc.')).map(([k, v]) => [k.slice(3), JSON.parse(v)])) as Record<string, unknown>);

const style = { color: '#5aa9e6', width: 3, dash: 'dashed', fill: true, text: 'Text', size: 14 };
/** Keys that keep their name and value. */
const UNCHANGED = {
  drawings: { AAPL: [{ type: 'hline', p: 250.5 }, { type: 'trend', a: { t: 1767225600, p: 240 }, b: { t: 1772323200, p: 262 } }], 'BTC-USD': [{ id: 'k3j9x2a', type: 'rect', style, pts: [{ t: 1767225600, p: 90000 }, { t: 1772323200, p: 99000 }] }] },      // the first two are of the oldest kind
  watch: ['VT', 'KO', 'EURUSD=X'], lists: { Chips: ['NVDA'], 'กองทุน & "more"': ['AAPL80.BK', 'GC=F'] }, inds: [{ uid: 'a1b2c3d', id: 'sma', params: { n: 50 }, colors: ['#c77dff'] }], toolStyle: { trend: style },
  showTrades: false, showLevels: false, showExt: false, symbol: 'KO', interval: '1w', type: 'line', log: true, barW: 11, magnet: true, watchTab: 'Chips', watchPeriod: '3M', watchView: 'full', look: 'light',
};
const MOVED = {
  pfBase: 'USD', pfBasis: 'fifo', pfGroup: 'bitcoin', pfRange: '6M', pfBench: ['QQQ'], pfAllocGroup: 'country', pfPeriod: '1w', stSpan: 'week', pfBuyOnly: true, pfMethod: 'money',
  pfTargets: { AAPL: 40, 'BTC-USD': 7.5 }, pfGoal: { monthly: 1234, rate: 6.5, years: 17 }, pfNewMoney: 4321,
};

test('the first load moves every old setting to its new place, and keeps the old ones', async ({ page: first }) => {
  const before = { ...UNCHANGED, ...MOVED }, page = await browserWith(first, before);
  await open(page, '/');
  const now = await everything(page);
  expect(Object.fromEntries(Object.keys(before).map(k => [k, now[k]])), 'the old values, and those that keep their name').toEqual(before);
  expect(now).toMatchObject({ 'last.portfolio': 'Bitcoin', 'targets.Total': MOVED.pfTargets, 'goal.USD': MOVED.pfGoal, 'newMoney.USD': 4321 });
  expect(Object.keys(now).filter(k => /^(goal|newMoney)\.THB$|^targets\.(?!Total$)/.test(k)), 'the other currency and the other portfolios start empty').toEqual([]);
  // Where each one is used.
  const on = (group: string, name: string) => expect.soft(page.getByRole('group', { name: group, exact: true }).first().getByRole('button', { name, exact: true }), `${group}: ${name}`).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(picker(page)).toContainText('Bitcoin· USD');
  await expect(page.getByText('FIFO', { exact: true })).toBeVisible();
  await isAt(page, '/', { p: 'Bitcoin', r: '6M' });
  await on('Period', '6M');
  await go(page, '/holdings');
  await page.getByRole('group', { name: 'View', exact: true }).getByRole('button', { name: 'Bars', exact: true }).click();
  await on('Period', '1W');
  await go(page, '/performance');
  await page.getByRole('button', { name: 'Recent days, weeks and months', exact: true }).click();
  await on('Each bar is one', 'Week');
  await isAt(page, '/performance', { r: '6M', bm: 'QQQ', m: 'simple' });      // money-weighted stood there by itself, so it was never the owner's choice
  await go(page, '/holdings/allocation');
  await isAt(page, '/holdings/allocation', { by: 'country' });
  await go(page, '/plan/goal');
  for (const [fig, value] of [['F215', '1234'], ['F216', '6.5'], ['F217', '17']]) await expect.soft(page.locator(`input[data-fig="${fig}"]`)).toHaveValue(value);
  await pickPortfolio(page, 'Total');
  await go(page, '/plan');
  await expect.soft(page.getByRole('checkbox', { name: 'Only buy, never sell' })).toBeChecked();
  await expect.soft(page.getByRole('spinbutton', { name: 'New money to add (USD)' })).toHaveValue('4321');
  await expect.soft(page.getByRole('spinbutton', { name: 'Target for AAPL', exact: true })).toHaveValue('40');
  await go(page, '/markets');
  await isAt(page, '/markets', { list: 'Chips', r: '3M', view: 'full' });
  await expect.soft(page.getByRole('combobox', { name: 'List' }).locator('option')).toContainText(Object.keys(UNCHANGED.lists));
  await go(page, '/markets/chart');
  await isAt(page, '/markets/chart/KO', { i: '1w' });
  await shown(page);
  expect.soft(await page.getByRole('combobox', { name: 'Chart type' }).inputValue()).toBe('line');
  await go(page, '/');
  await shown(page);
  const after = await everything(page);
  expect(Object.fromEntries(Object.keys(before).map(k => [k, after[k]])), 'also after every one of them was used').toEqual(before);
});

test('the settings are moved once, and never over a newer value', async ({ page: first }) => {
  const page = await browserWith(first, { ...MOVED, currency: 'THB', 'last.period': '1M', 'targets.Total': { KO: 12 } });      // three are there already
  await open(page, '/');
  expect(await everything(page)).toMatchObject({ currency: 'THB', 'last.period': '1M', 'targets.Total': { KO: 12 }, 'last.portfolio': 'Bitcoin', costBasis: 'fifo' });
  await isAt(page, '/', { p: 'Bitcoin', r: '1M' });
  // The owner chooses again, and the old values are still there on the next load.
  await pickPortfolio(page, 'Growth');
  await take(page, ['choose', 'Period', '1Y']);
  await page.evaluate(() => { localStorage.removeItem('vc.targets.Total'); localStorage.removeItem('vc.goal.USD'); localStorage.setItem('vc.pfBasis', '"average"'); });
  await open(page, '/');
  await isAt(page, '/', { p: 'Growth', r: '1Y' });
  const now = await everything(page);
  expect(now).toMatchObject({ costBasis: 'fifo', 'last.portfolio': 'Growth', 'last.period': '1Y', pfRange: '6M' });
  expect([now['targets.Total'], now['goal.USD']], 'nothing is moved a second time').toEqual([undefined, undefined]);
});

test('each old group becomes the portfolio with its name, and amounts typed in without a currency are baht', async ({ page: first }) => {
  await allowNothingFound(first);                                           // this ledger has portfolios with other names
  for (const [group, name] of [['all', 'Total'], ['stocks', 'Stocks'], ['etfs', 'ETFs & funds'], ['bitcoin', 'Bitcoin']]) {
    const page = await browserWith(first, { pfGroup: group, pfGoal: MOVED.pfGoal, pfNewMoney: 9000 });
    await page.goto(MAIN + '/');
    await expect.poll(() => at(page).said.p, { message: group }).toBe(name);
    const now = await everything(page);
    expect.soft(now, group).toMatchObject({ 'last.portfolio': name, 'goal.THB': MOVED.pfGoal, 'newMoney.THB': 9000 });
    expect.soft(Object.keys(now).filter(k => /\.USD$/.test(k)), group).toEqual([]);
    await shown(page);
    await page.close();
  }
});

test('a new visitor gets the dark theme, and one who never chose keeps the light one', async ({ page: first }) => {
  const theme = (page: Page) => page.locator('html').getAttribute('data-theme');
  for (const [who, values, look] of [['new', {}, 'dark'], ['only ever looked at a chart', { symbol: 'AAPL' }, 'light'], ['chose the currency', { pfBase: 'USD' }, 'light'], ['chose dark', { look: 'dark', pfBase: 'USD' }, 'dark'], ['chose light', { look: 'light' }, 'light']] as const) {
    const page = await browserWith(first, values);
    await open(page, '/ledger/method');
    expect.soft(await theme(page), who).toBe(look);
    await page.reload();                                                    // by now there are settings, which must not make the visitor an old one
    await shown(page);
    expect.soft(await theme(page), `${who}, the next time`).toBe(look);
    await page.close();
  }
});

test('a browser that lets the app keep nothing still shows it, and a choice lasts until the page is left', async ({ page: first }) => {
  const page = await first.context().newPage();
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Access is denied for this document.', 'SecurityError'); } }));
  await page.goto(MAIN + '/');
  await expect(main(page), 'the page is not blank').toContainText('Total · 20 May 2026');
  await pickPortfolio(page, 'Quality');
  await shown(page);
  await take(page, ['choose', 'Period', '3M']);
  await picker(page).click();
  await take(page, ['choose', 'Currency', 'USD']);
  await page.keyboard.press('Escape');
  await go(page, '/performance');
  await isAt(page, '/performance', { p: 'Quality', r: '3M' });
  await expect(picker(page)).toHaveText('Quality· USD');
  await go(page, '/markets/chart');
  await expect(page).toHaveTitle(/^AAPL [\d.]+ · Vaultchart$/);
  await shown(page);
});
