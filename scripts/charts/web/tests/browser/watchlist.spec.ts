// The watchlist (docs/vaultchart/spec.md, 8.5): its lists, which are kept in this browser and nowhere else, the dip finder, the two views of a list and the company beside it.
// Its figures are checked in registry.spec.ts and figures.spec.ts, how much it moves while it loads in speed.spec.ts.
import { readFileSync } from 'node:fs';
import type { Locator, Page, Route } from '@playwright/test';
import { EXPECTED } from './figures';
import { MAIN, SHORT, expect, open, setStored, shown, take, test } from './support';
import { sideways, sound } from './sound';

const PATH = '/markets', LISTS = { Chips: ['NVDA', 'MSFT', 'KO'], Banks: ['V'] };
const main = (page: Page) => page.locator('main'), list = (page: Page) => page.getByRole('combobox', { name: 'List', exact: true }), names = (page: Page) => list(page).locator('option').allTextContents();
const stocks = (page: Page) => main(page).getByRole('list', { name: 'Stocks' }).getByRole('listitem'), row = (page: Page, symbol: string) => stocks(page).filter({ has: page.locator(`[data-fig="F263"][data-row="${symbol}"]`) });
const symbols = (page: Page) => stocks(page).locator('[data-fig="F263"]').evaluateAll(all => all.map(el => (el as HTMLElement).dataset.row));
const table = (page: Page) => page.getByRole('table', { name: 'Stocks' }), company = (page: Page) => page.getByRole('complementary', { name: 'Selected company' });
const chart = (page: Page) => page.getByRole('slider', { name: /^Price change over/ }), finder = (page: Page) => page.getByRole('region', { name: 'Dip finder' });
const bars = (page: Page) => chart(page).locator('i[data-fig="F262"]').evaluateAll(all => all.map(el => ({ symbol: (el as HTMLElement).dataset.row!, v: Number((el as HTMLElement).dataset.raw) })));
const typed = (page: Page) => page.getByRole('textbox', { name: 'Add symbol' }), press = (page: Page, name: string) => main(page).getByRole('button', { name, exact: true }).click();
const add = async (page: Page, symbol: string) => { await typed(page).fill(symbol); await press(page, 'Add stock'); };
const saved = (page: Page, key: string) => page.evaluate(key => JSON.parse(localStorage.getItem('vc.' + key)!), key);
const isWatch = (url: URL) => url.pathname === '/api/watch', isHeld = (url: URL) => url.pathname === '/api/holdings';
const moved = (period: string) => (symbol: string) => EXPECTED.any.F262[`row=${symbol} period=${period}`] as number;

test.describe('every form of the page', () => sound([PATH, `${PATH}?view=full`, `${PATH}?list=Watchlist&r=1Y`, `${PATH}?list=Watchlist&view=full&sort=symbol`, `${PATH}?list=Holdings (as held)&view=full&r=1D`]));

test.describe('the lists', () => {
  test('one is made, filled in the order of adding, given another name and deleted, and the others stay as they are', async ({ page }) => {
    await setStored(page, { lists: LISTS });
    await open(page, PATH);
    await press(page, '+ New list');
    await page.getByPlaceholder('List name').fill(' Drinks ');
    await press(page, 'Create');
    await expect(list(page)).toHaveValue('Drinks');
    await expect(list(page), 'the keyboard goes on from there').toBeFocused();
    await expect(main(page)).toContainText('This list is empty. Add a symbol above.');
    for (const symbol of ['ko', 'AAPL']) { await add(page, symbol); await expect(typed(page)).toHaveValue(''); }
    expect(await symbols(page)).toEqual(['KO', 'AAPL']);
    expect(await saved(page, 'lists')).toEqual({ ...LISTS, Drinks: ['KO', 'AAPL'] });
    await press(page, 'Rename');
    await expect(page.getByPlaceholder('List name')).toHaveValue('Drinks');
    await page.getByPlaceholder('List name').fill('Fizz');
    await press(page, 'Save');
    await expect(list(page)).toHaveValue('Fizz');
    expect(await symbols(page)).toEqual(['KO', 'AAPL']);
    expect(await names(page)).toEqual(['Holdings', 'Holdings (as held)', 'Watchlist', 'Chips', 'Banks', 'Fizz']);
    await press(page, 'Delete list');
    await expect(list(page)).toHaveValue('Holdings');
    expect(await saved(page, 'lists')).toEqual(LISTS);
  });

  test('what was removed or deleted can be brought back to its place', async ({ page }) => {
    await setStored(page, { lists: LISTS });
    await open(page, `${PATH}?list=Chips`);
    await page.getByRole('button', { name: 'Remove MSFT' }).click();
    await expect(main(page)).toContainText('MSFT was removed.');
    expect((await saved(page, 'lists')).Chips).toEqual(['NVDA', 'KO']);
    await press(page, 'Undo');
    expect(await symbols(page)).toEqual(LISTS.Chips);
    await press(page, 'Delete list');
    await expect(main(page)).toContainText('The list “Chips” was deleted.');
    expect(await names(page)).not.toContain('Chips');
    await press(page, 'Undo');
    await expect(list(page)).toHaveValue('Chips');
    expect(Object.entries(await saved(page, 'lists'))).toEqual(Object.entries(LISTS));
  });

  test('a name that is taken or empty is refused in words, and stays to be put right', async ({ page }) => {
    await setStored(page, { lists: LISTS });
    await open(page, `${PATH}?list=Banks`);
    await press(page, '+ New list');
    await press(page, 'Create');
    await expect(main(page)).toContainText('Give the list a name first.');
    await page.getByPlaceholder('List name').fill('Chips');
    await press(page, 'Create');
    await expect(main(page)).toContainText('There is a list “Chips” already.');
    await expect(page.getByPlaceholder('List name')).toHaveValue('Chips');
    await press(page, 'Cancel');
    await expect(main(page)).not.toContainText('already');
    await press(page, 'Rename');
    await page.getByPlaceholder('List name').fill('Holdings');
    await press(page, 'Save');
    await expect(main(page)).toContainText('There is a list “Holdings” already.');
    expect(await saved(page, 'lists')).toEqual(LISTS);
  });

  test('a symbol that is none, is there already or is not known is refused in words, and stays to be put right', async ({ page }) => {
    await setStored(page, { watch: ['KO', 'AAPL'] });
    await open(page, `${PATH}?list=Watchlist`);
    for (const [symbol, words] of [['', 'Type a symbol first'], ['a pl', '“A PL” is no symbol.'], ['aapl', 'AAPL is in this list already.'], ['ZZZZ', 'No price was found for “ZZZZ”, so it was not added.']]) {
      await add(page, symbol);
      await expect(main(page).getByRole('status').first(), words).toContainText(words);
      await expect(typed(page)).toHaveValue(symbol);
    }
    expect(await saved(page, 'watch')).toEqual(['KO', 'AAPL']);
    await add(page, 'msft');
    await expect(main(page)).toContainText('MSFT was added.');
    expect(await saved(page, 'watch')).toEqual(['KO', 'AAPL', 'MSFT']);
  });

  test('a symbol is added when nobody can be asked about it, and that is said', async ({ page }) => {
    await setStored(page, { watch: ['KO'] });
    await open(page, `${PATH}?list=Watchlist`);
    await page.route(isWatch, route => route.fulfill({ json: { error: 'Could not reach Yahoo Finance' } }));
    await add(page, 'MSFT');
    await expect(main(page)).toContainText('MSFT was added. Whether there is a price of it could not be checked just now.');
    expect(await saved(page, 'watch')).toEqual(['KO', 'MSFT']);
  });

  test('two windows that are open at once keep what the other one changed, and show it', async ({ page, context }) => {
    await setStored(page, { lists: LISTS, watch: ['KO', 'AAPL'] });
    await open(page, `${PATH}?list=Watchlist`);
    const other = await context.newPage();
    await other.goto(`${MAIN}${PATH}?list=Watchlist`);
    await shown(other);
    await add(page, 'MSFT');
    await expect(row(other, 'MSFT'), 'the other window follows').toBeVisible();
    await add(other, 'NVDA');
    await expect(row(page, 'NVDA')).toBeVisible();
    // Each changes another list: neither may write back what it knew before.
    await list(page).selectOption('Chips');
    await list(other).selectOption('Banks');
    await page.getByRole('button', { name: 'Remove KO' }).click();
    await add(other, 'GE');
    await expect(row(other, 'GE')).toBeVisible();
    expect(await saved(page, 'lists')).toEqual({ Chips: ['NVDA', 'MSFT'], Banks: ['V', 'GE'] });
    expect(await saved(page, 'watch')).toEqual(['KO', 'AAPL', 'MSFT', 'NVDA']);
    await press(other, 'Delete list');
    await expect.poll(() => names(page)).toEqual(['Holdings', 'Holdings (as held)', 'Watchlist', 'Chips']);
  });

  test('a change is made to what is saved at that moment, also when this window was not told of it', async ({ page }) => {
    await setStored(page, { lists: LISTS, watch: ['KO'] });
    await open(page, `${PATH}?list=Chips`);
    await page.evaluate(() => { localStorage.setItem('vc.lists', JSON.stringify({ Chips: ['NVDA', 'MSFT', 'KO', 'AAPL'], Banks: ['V'], Cars: ['TSLA'] })); });      // a window is told only of the changes of others
    await page.getByRole('button', { name: 'Remove MSFT' }).click();
    expect(await saved(page, 'lists')).toEqual({ Chips: ['NVDA', 'KO', 'AAPL'], Banks: ['V'], Cars: ['TSLA'] });
    // The next change too, and not only the first one after the page was opened. The same for the list that the chart shows.
    await page.evaluate(() => { localStorage.setItem('vc.lists', JSON.stringify({ Chips: ['NVDA', 'KO', 'AAPL', 'GE'], Ships: ['DIS'] })); });
    await page.getByRole('button', { name: 'Remove NVDA' }).click();
    expect(await saved(page, 'lists')).toEqual({ Chips: ['KO', 'AAPL', 'GE'], Ships: ['DIS'] });
    await list(page).selectOption('Watchlist');
    for (const [now, symbol, left] of [[['KO', 'AAPL'], 'KO', ['AAPL']], [['AAPL', 'V', 'MSFT'], 'AAPL', ['V', 'MSFT']]] as const) {
      await page.evaluate(now => { localStorage.setItem('vc.watch', JSON.stringify(now)); }, now);
      await page.getByRole('button', { name: `Remove ${symbol}`, exact: true }).click();
      expect(await saved(page, 'watch')).toEqual(left);
    }
  });

  test('a list that was given another name or deleted while a symbol was being checked does not come back, and that is said', async ({ page }) => {
    await setStored(page, { lists: LISTS });
    await open(page, `${PATH}?list=Banks`);
    for (const [does, left] of [[async () => { await press(page, 'Rename'); await page.getByPlaceholder('List name').fill('Lenders'); await press(page, 'Save'); }, { Chips: LISTS.Chips, Lenders: ['V'] }], [() => press(page, 'Delete list'), { Chips: LISTS.Chips }]] as const) {
      const name = await list(page).inputValue();
      let go = () => {};
      const free = new Promise<void>(done => { go = done; }), asked = page.waitForRequest(r => new URL(r.url()).searchParams.get('symbols') === 'AAPL');
      await page.route(url => isWatch(url) && url.searchParams.get('symbols') === 'AAPL', async route => { await free; await route.continue(); });
      await add(page, 'AAPL');
      await asked;
      await does();
      go();
      await expect(main(page).getByRole('status').first()).toHaveText(`The list “${name}” is no longer there, so AAPL was not added.`);
      expect(await saved(page, 'lists')).toEqual(left);
      await page.unrouteAll({ behavior: 'wait' });
    }
  });

  test('when the browser does not keep a change, that is said here and beside the chart, and the change is on both until the window is closed', async ({ page }) => {
    await page.addInitScript(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (key, value) { if (key === 'vc.watch' || key === 'vc.lists') throw new DOMException('full', 'QuotaExceededError'); set.call(this, key, value); }; });
    await open(page, `${PATH}?list=Watchlist`);
    const words = 'Your lists could not be saved: this browser’s storage is full or blocked. The changes stay until you close or reload this window.', beside = page.getByRole('complementary', { name: 'Holdings and watchlist' });
    await expect(main(page).getByRole('alert')).toHaveCount(0);
    await add(page, 'KO');
    await expect(main(page)).toContainText('KO was added.');
    await expect(main(page).getByRole('alert')).toHaveText(words);
    await company(page).getByRole('link', { name: 'Open chart' }).click();
    await expect(beside.locator('[data-fig="F316"][data-row="KO"][data-part="price"]')).toHaveText('66.00');
    await expect(beside.getByRole('alert')).toHaveText(words);
    await beside.getByRole('button', { name: 'Remove QQQ' }).click();
    await page.goBack();
    await expect(row(page, 'KO')).toBeVisible();
    expect(await symbols(page)).not.toContain('QQQ');
  });

  test('looking at the page writes nothing into them', async ({ page }) => {
    await open(page, PATH);
    for (const name of ['Watchlist', 'Holdings (as held)']) { await list(page).selectOption(name); await shown(page); }
    expect(await saved(page, 'watch')).toBeNull();
    expect(await saved(page, 'lists')).toBeNull();
  });
});

test.describe('the holdings', () => {
  test('each row of the list leads to its holding over the page, and back', async ({ page }) => {
    for (const view of ['simple', 'full']) {
      await open(page, `${PATH}?view=${view}`);
      const link = main(page).getByRole('link', { name: 'Open the holding KO' });
      await link.click();
      await expect(page.locator('[data-panel]').getByRole('heading', { level: 2, name: /Coca-Cola/ })).toBeVisible();
      await expect(page).toHaveURL(url => url.pathname === '/h/KO');
      await expect(list(page), 'the page is still there').toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page).toHaveURL(url => url.pathname === PATH);
    }
  });

  test('the row itself leads to the chart, by its symbol in the table and through the company beside the list', async ({ page }) => {
    await open(page, `${PATH}?view=full`);
    await expect(table(page).getByTitle('Open the chart')).toHaveCount(7);
    await table(page).getByRole('link', { name: 'KO', exact: true }).click();
    await expect(page).toHaveURL(url => url.pathname === '/markets/chart/KO');
    await open(page, `${PATH}?view=simple`);
    await row(page, 'KO').getByRole('button').click();
    await expect(row(page, 'KO').getByRole('button')).toHaveAttribute('aria-pressed', 'true');
    await company(page).getByRole('link', { name: 'Open chart' }).click();
    await expect(page).toHaveURL(url => url.pathname === '/markets/chart/KO');
  });

  test('a share that is held only as a Thai receipt leads to the receipt, and a fund is on the second list alone', async ({ page }) => {
    await open(page, PATH, SHORT);
    expect(await symbols(page)).toEqual(['AAPL', 'KO']);
    await expect(row(page, 'AAPL').getByRole('link')).toHaveAttribute('href', /^\/h\/AAPL80\.BK\?/);
    await expect(main(page)).toContainText('A Thai DR stands here as the US share behind it, and funds are left out.');
    await list(page).selectOption('Holdings (as held)');
    await shown(page);
    expect(await symbols(page)).toEqual(['AAPL80.BK', 'DEMOEQ.BKFUND', 'DEMOGONE.BKFUND', 'KO']);
    await expect(row(page, 'DEMOGONE.BKFUND')).toContainText('No price was found');
    await expect(row(page, 'DEMOEQ.BKFUND').getByRole('link')).toHaveAttribute('href', /^\/h\/DEMOEQ\.BKFUND\?/);
  });

  test('neither of the two can be changed, and the lists of the owner have no way to a holding', async ({ page }) => {
    await open(page, PATH);
    await expect(typed(page)).toHaveCount(0);
    for (const name of ['Rename', 'Delete list']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
    await list(page).selectOption('Watchlist');
    await expect(typed(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete list' }), 'the one that the chart shows too stays').toHaveCount(0);
    await expect(main(page).getByRole('link', { name: /^Open the holding/ })).toHaveCount(0);
  });

  test('when they cannot be read it says so, with a way to ask again, and does not say that there are none', async ({ page }) => {
    const fail = (route: Route) => route.fulfill({ json: { error: 'The Sheet did not answer' } }), either = (url: URL) => isHeld(url) || url.pathname === '/api/portfolio';      // both say what is held
    await page.route(either, fail);
    await open(page, PATH);
    await expect(main(page)).toContainText('Your holdings could not be read just now.');
    await expect(main(page)).not.toContainText('No holdings found yet.');
    await page.unroute(either, fail);
    await press(page, 'Try again');
    await expect(row(page, 'KO')).toBeVisible();
    await page.route(isHeld, fail);
    await page.getByRole('button', { name: 'Read the Sheet again', exact: true }).click();
    await expect(main(page)).toContainText(/Your holdings could not be read again\. These are from \d+:\d\d\./);
    await expect(row(page, 'KO'), 'the last ones stay').toBeVisible();
  });

  test('without any it says so', async ({ page }) => {
    await page.route(isHeld, async route => { const response = await route.fetch(); await route.fulfill({ response, json: { ...await response.json(), positions: [] } }); });
    await open(page, PATH);
    await expect(main(page)).toContainText('No holdings found yet.');
  });
});

// What is held is in the main answer too, which is nearly always there first: from an earlier page, or as the copy of an earlier visit.
test.describe('the holdings, until they are read again', () => {
  const isMain = (url: URL) => url.pathname === '/api/portfolio', said = (page: Page) => main(page).getByText(/^Holdings as of /);
  /** Holds the answers back until the function that it gives is called. */
  const hold = async (page: Page, which: (url: URL) => boolean) => { let go = () => {}; const free = new Promise<void>(done => { go = done; }); await page.route(which, async route => { await free; await route.fallback(); }); return go; };
  const asks = (page: Page) => { const all: string[] = []; page.on('request', r => { const url = new URL(r.url()); if (isWatch(url)) all.push(url.searchParams.get('symbols')!); }); return all; };
  const kept = (page: Page, p = 'Total') => expect.poll(() => page.evaluate(p => Object.keys(localStorage).some(k => k.startsWith('vc.cache.') && k.includes(`.${p}.`)), p)).toBe(true);
  const settled = (page: Page) => page.waitForTimeout(300);

  test('are those of the main answer: the prices do not wait, and the answer about the holdings then changes nothing', async ({ page }) => {
    const go = await hold(page, isHeld), asked = asks(page);
    await page.goto(MAIN + PATH);
    await expect(row(page, 'KO')).toContainText('%');
    await expect(said(page), 'it was asked just now').toHaveCount(0);
    const before = await symbols(page), answer = page.waitForResponse(r => isHeld(new URL(r.url())));
    go();
    await answer;
    await settled(page);
    expect(await symbols(page)).toEqual(before);
    expect(asked, 'the prices are asked for once').toHaveLength(1);
  });

  test('are those of the last visit, with the time they are from, and what was bought and sold since is put right in its place', async ({ page }) => {
    await open(page, PATH);
    await kept(page);
    const now = await symbols(page);
    // As if KO had been bought since that visit, and DIS sold.
    await page.evaluate(() => { const name = Object.keys(localStorage).find(k => k.startsWith('vc.cache.') && k.includes('.Total.'))!, copy = JSON.parse(localStorage.getItem(name)!), all = copy.said.holdings; all.find((h: { ticker: string }) => h.ticker === 'KO').ticker = 'DIS'; all.sort((a: { ticker: string }, b: { ticker: string }) => a.ticker < b.ticker ? -1 : 1); localStorage.setItem(name, JSON.stringify(copy)); });
    const go = await hold(page, url => isHeld(url) || isMain(url));
    await page.goto(MAIN + PATH);
    await expect(row(page, 'DIS')).toContainText('%');
    await expect(said(page)).toHaveText('Holdings as of 19:30');
    await expect(row(page, 'KO')).toHaveCount(0);
    await row(page, 'V').getByRole('button').click();
    const place = () => row(page, 'V').boundingBox().then(box => box!.y), top = await place();
    go();
    await expect(row(page, 'KO')).toContainText('%');
    await expect(row(page, 'DIS')).toHaveCount(0);
    await expect(said(page)).toHaveCount(0);
    expect(await symbols(page)).toEqual(now);
    expect(await place(), 'the words that went took no room').toBe(top);
    await expect(row(page, 'V').getByRole('button'), 'and the one that was chosen still is').toHaveAttribute('aria-pressed', 'true');
  });

  test('are never those of one portfolio only', async ({ page }) => {
    await open(page, '/holdings?p=Quality');
    await kept(page, 'Quality');
    await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('vc.cache.') && !k.includes('.Quality.')) localStorage.removeItem(k); });
    await page.reload();
    const go = await hold(page, url => isHeld(url) || isMain(url) && url.searchParams.get('p') === 'Total'), asked = asks(page);
    await expect(main(page).locator('[data-raw]').first()).toBeVisible();
    await page.getByRole('link', { name: 'Markets', exact: true }).first().click();
    await expect(main(page)).toContainText('Dip finder');
    await settled(page);
    expect(asked).toEqual([]);
    await expect(stocks(page)).toHaveCount(0);
    go();
    await expect(row(page, 'KO')).toBeVisible();
    expect(asked, 'once, for all of them').toHaveLength(1);
  });

  test('stay when only the answer about the holdings fails, with the time they are from and a way to ask again', async ({ page }) => {
    const fail = (route: Route) => route.fulfill({ json: { error: 'The Sheet did not answer' } });
    await page.route(isHeld, fail);
    await open(page, PATH);
    await expect(main(page)).toContainText('Your holdings could not be read again. These are from 19:30.');
    await expect(row(page, 'KO')).toContainText('%');
    await page.unroute(isHeld, fail);
    await press(page, 'Try again');
    await expect(main(page)).not.toContainText('Your holdings could not be read');
    await expect(row(page, 'KO')).toBeVisible();
  });

  test('go with everything else when the sign-in ends', async ({ page, context }) => {
    await open(page, PATH);
    await kept(page);
    await hold(page, url => isHeld(url) || isMain(url));
    await page.reload();
    await expect(row(page, 'KO')).toBeVisible();
    await context.newPage().then(async other => { await other.goto(MAIN + '/icon.svg'); await other.evaluate(() => { new BroadcastChannel('vc-sign-in').postMessage('ended'); }); await other.close(); });
    await expect(main(page)).toContainText('Your sign-in has ended.');
    await expect(main(page)).not.toContainText('KO');
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('vc.cache.')))).toEqual([]);
  });
});

test.describe('the prices', () => {
  test('are read again every five minutes and when the window gets the focus back, but not while it is hidden', async ({ page }) => {
    let asked = 0;
    page.on('requestfinished', r => { if (isWatch(new URL(r.url()))) asked++; });
    await open(page, PATH);
    expect(asked).toBe(1);
    const settled = () => page.evaluate(() => fetch('/icon.svg').then(r => r.text()));      // an answer that came before this one has been read by then
    const again = async (what: string, does: () => Promise<unknown>, more: number) => { const before = asked; await does(); await expect.poll(() => asked - before, { message: what }).toBe(more); await settled(); expect(asked - before, `${what}, and no more`).toBe(more); };
    await again('not every 15 seconds any more', () => page.clock.runFor(4 * 60_000), 0);
    await again('after five minutes', () => page.clock.runFor(61_000), 1);
    await again('on focus', () => page.evaluate(() => window.dispatchEvent(new Event('focus'))), 1);
    const hide = (hidden: boolean) => page.evaluate(hidden => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden }); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); }, hidden);
    await again('while it is hidden', async () => { await hide(true); await page.clock.runFor(11 * 60_000); }, 0);
    await again('once it is seen again, and once only', () => hide(false), 1);
    await again('after Refresh', () => page.getByRole('button', { name: 'Read the Sheet again', exact: true }).click(), 1);
  });

  test('that cannot be read again stay, with the time they are from and a way to ask again', async ({ page }) => {
    await open(page, PATH);
    const was = await row(page, 'KO').locator('[data-fig="F264"]').innerText(), fail = (route: Route) => route.fulfill({ json: { error: 'Could not reach Yahoo Finance' } });
    await page.route(isWatch, fail);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(main(page).getByRole('alert')).toHaveText('Update failed: Could not reach Yahoo Finance');
    await expect(main(page)).toContainText(/Prices may be delayed · updated \d+:\d\d/);
    await expect(row(page, 'KO').locator('[data-fig="F264"]')).toHaveText(was);
    await page.unroute(isWatch, fail);
    await main(page).getByRole('button', { name: 'Try again' }).first().click();
    await expect(main(page).getByRole('alert')).toHaveCount(0);
  });

  test('of a hundred symbols are all there, asked for in parts, and another company is chosen at once', { tag: '@alone' }, async ({ page }) => {      // it times a click
    const many = Array.from({ length: 100 }, (_, i) => `S${i}`), KO = (await (await page.request.get(`${MAIN}/api/watch?symbols=KO`)).json()).KO, asked: number[] = [];
    await setStored(page, { watch: many });
    await page.route(isWatch, route => {
      const wanted = new URL(route.request().url()).searchParams.get('symbols')!.split(',');
      asked.push(wanted.length);
      return route.fulfill({ json: Object.fromEntries(wanted.slice(0, 60).map(symbol => [symbol, { ...KO, symbol, name: `Company ${symbol}`, last: 10 + Number(symbol.slice(1)) }])) });      // the server answers for 60 at once
    });
    await page.route(url => url.pathname === '/api/details', route => route.fulfill({ json: { symbol: 'S0', valuation: [], news: [] } }));
    await open(page, `${PATH}?list=Watchlist`);
    expect(asked.sort((a, b) => a - b)).toEqual([12, 28, 60]);
    await expect(stocks(page)).toHaveCount(100);
    await expect(stocks(page).filter({ hasText: 'Waiting for a quote' })).toHaveCount(0);
    expect(await bars(page)).toHaveLength(100);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    // The time from a click to the row that is marked as chosen. Only the date stands still here, not the time of an event.
    const took = await page.evaluate(async () => {
      const rows = [...document.querySelectorAll<HTMLButtonElement>('main li button[aria-pressed]')], from = new Event('x').timeStamp;
      rows[90].click();
      await new Promise<void>(done => { const channel = new MessageChannel(); channel.port1.onmessage = () => done(); channel.port2.postMessage(0); });
      return { on: rows[90].getAttribute('aria-pressed'), ms: new Event('x').timeStamp - from };
    });
    expect(took.on).toBe('true');
    expect(took.ms).toBeLessThan(100);
    await take(page, ['choose', 'Table detail', 'All columns']);
    await expect(table(page).locator('tbody tr')).toHaveCount(100);
  });

  test.describe('of a long list', () => {
    const LONG = Array.from({ length: 30 }, (_, i) => `S${i}`), waiting = (page: Page) => stocks(page).filter({ hasText: 'Waiting for a quote' });
    /** Answers for LONG, each request when `go` is called for it. `fail`: the requests that get an error, by their number. */
    const answered = async (page: Page, fail: number[] = []) => {
      const KO = (await (await page.request.get(`${MAIN}/api/watch?symbols=KO`)).json()).KO, asked: string[][] = [], free: (() => void)[] = [], held = LONG.map(() => new Promise<void>(done => { free.push(done); }));
      await page.route(url => url.pathname === '/api/details', route => route.fulfill({ json: { symbol: 'S0', valuation: [], news: [] } }));
      await page.route(isWatch, async route => {
        const wanted = new URL(route.request().url()).searchParams.get('symbols')!.split(','), mine = asked.push(wanted) - 1;
        await held[mine];
        await route.fulfill({ json: fail.includes(mine) ? { error: 'Could not reach Yahoo Finance' } : Object.fromEntries(wanted.map(symbol => { const n = Number(symbol.slice(1)); return [symbol, { ...KO, symbol, name: `Company ${symbol}`, last: 10 + n, pct: n / 1000, changes: { ...KO.changes, '1M': n / 100 } }]; })) });
      });
      await setStored(page, { watch: LONG });
      return { asked, go: (n: number) => free[n]() };
    };

    test('come for the first rows first, and nothing changes its place when the rest comes', async ({ page }) => {
      const { asked, go } = await answered(page);
      await page.goto(`${MAIN}${PATH}?list=Watchlist`);
      await expect(waiting(page)).toHaveCount(30);
      expect(asked).toEqual([LONG.slice(0, 12)]);
      go(0);
      await expect(waiting(page)).toHaveCount(18);
      await expect(row(page, 'S11')).toContainText('21.00');
      await expect(company(page)).toContainText('Company S0');
      expect(await symbols(page)).toEqual(LONG);
      await expect(chart(page), 'the bars stand in the order of their values, so they wait for all').toHaveCount(0);
      const places = () => stocks(page).evaluateAll(all => all.map(el => el.getBoundingClientRect().top + scrollY)), before = await places();
      expect(asked).toEqual([LONG.slice(0, 12), LONG.slice(12)]);
      go(1);
      await expect(waiting(page)).toHaveCount(0);
      expect(await bars(page)).toHaveLength(30);
      expect(await places()).toEqual(before);
      go(2);
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect.poll(() => asked.length, 'they are renewed together').toBe(3);
      expect(asked[2]).toEqual(LONG);
    });

    test('come all at once to the table, whose order they make', async ({ page }) => {
      const { asked, go } = await answered(page);
      await page.goto(`${MAIN}${PATH}?list=Watchlist&view=full`);
      await expect(table(page).locator('tbody tr').first()).toContainText('Waiting for a quote');
      go(0);
      await expect(table(page).locator('tbody tr').first()).toContainText('Company S29');
      expect(asked).toEqual([LONG]);
    });

    test('stay when those of the rest fail, which is said, and all are asked for again', async ({ page }) => {
      const { asked, go } = await answered(page, [1]);
      for (const n of [0, 1, 2]) go(n);
      await page.goto(`${MAIN}${PATH}?list=Watchlist`);
      await expect(main(page).getByRole('alert')).toHaveText('Update failed: Could not reach Yahoo Finance');
      await expect(row(page, 'S0')).toContainText('10.00');
      await expect(waiting(page)).toHaveCount(18);
      await main(page).getByRole('button', { name: 'Try again' }).first().click();
      await expect(waiting(page)).toHaveCount(0);
      await expect(main(page).getByRole('alert')).toHaveCount(0);
      expect(asked.map(some => some.length)).toEqual([12, 18, 30]);
    });

    test('are not asked for any further when the first request fails or the list is left', async ({ page }) => {
      const { asked, go } = await answered(page, [0]);
      go(0);
      await page.goto(`${MAIN}${PATH}?list=Watchlist`);
      await expect(main(page).getByRole('alert')).toHaveText('Update failed: Could not reach Yahoo Finance');
      expect(asked).toHaveLength(1);
      await main(page).getByRole('button', { name: 'Try again' }).first().click();
      await expect.poll(() => asked.length).toBe(2);
      await list(page).selectOption('Holdings');
      await expect.poll(() => asked.length).toBe(3);
      const answer = page.waitForResponse(r => new URL(r.url()).searchParams.get('symbols') === LONG.slice(0, 12).join());
      go(1);
      await (await answer).finished();
      await page.evaluate(() => fetch('/icon.svg').then(r => r.text()));
      expect(asked.slice(3)).toEqual([]);
    });
  });
});

test.describe('the dip finder', () => {
  test('has a bar for each symbol, the best first, over the chosen period, and none is green or red', async ({ page }) => {
    for (const [period, name] of [['1M', '1 month'], ['1Y', '1 year']] as const) {
      await open(page, `${PATH}?r=${period}`);
      const all = await bars(page), v = moved(period);
      expect(all.map(b => b.symbol)).toEqual(['AAPL', 'BTC-USD', 'KO', 'NVDA', 'TSLA', 'V', 'VT'].sort((a, b) => v(b) - v(a)));
      for (const b of all) expect(b.v).toBeCloseTo(v(b.symbol), 9);
      await expect(finder(page)).toContainText(`Price change over ${name}`);
      await expect(chart(page)).toHaveAccessibleDescription(new RegExp(`^${all[0].symbol}: \\+[\\d.]+% is the best over ${name}, and ${all.at(-1)!.symbol}: −[\\d.]+% the worst\\.`));
    }
    await expect(main(page).locator('.up, .down, .bg-up, .bg-down, .text-up, .text-down')).toHaveCount(0);
  });

  test('a bar goes up from the line of nought for a rise and down for a fall, as high as its value', async ({ page }) => {
    await open(page, PATH);
    const boxes = await chart(page).locator('i[data-fig="F262"]').evaluateAll(all => all.map(el => { const { top, bottom, height } = el.getBoundingClientRect(); return { v: Number((el as HTMLElement).dataset.raw), top, bottom, height }; }));
    const nought = boxes.find(b => b.v > 0)!.bottom, unit = boxes[0].height / boxes[0].v;
    for (const b of boxes) {
      expect.soft(b.v > 0 ? b.bottom : b.top, String(b.v)).toBeCloseTo(nought, 0);
      expect.soft(Math.abs(b.height - Math.abs(b.v) * unit), String(b.v)).toBeLessThan(1.1);
    }
  });

  test('the pointer and the arrow keys read a bar, a click or Enter chooses its company', async ({ page }) => {
    await open(page, PATH);
    const all = (await bars(page)).map(b => b.symbol), words = finder(page).locator('p [data-fig="F262"]');
    await expect(words, 'the company that is chosen').toHaveAttribute('data-row', 'AAPL');
    const slot = (n: number) => chart(page).locator(`[data-slot="${n}"]`);
    await slot(4).hover();
    await expect(words).toHaveAttribute('data-row', all[4]);
    await expect(company(page).getByRole('heading', { level: 2 }), 'only read').toHaveText('AAPL');
    await slot(4).click();
    await expect(company(page).getByRole('heading', { level: 2 })).toHaveText(all[4]);
    await expect(row(page, all[4]).getByRole('button')).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.move(0, 0);
    await chart(page).focus();
    await page.keyboard.press('End');
    await expect(chart(page)).toHaveAttribute('aria-valuetext', new RegExp(`^${all.at(-1)}: −`));
    await page.keyboard.press('ArrowLeft');
    await expect(words).toHaveAttribute('data-row', all.at(-2)!);
    await page.keyboard.press('Enter');
    await expect(company(page).getByRole('heading', { level: 2 })).toHaveText(all.at(-2)!);
  });

  test('on a phone keeps a symbol of up to five letters whole, and parts a longer one before its digits', async ({ page }) => {
    await setStored(page, { watch: ['AAPL', 'MSFT', 'KO', 'NVDA', 'V', 'TSLA', 'VT', 'DIS', 'SPY', 'QQQ', 'GE', 'GOOGL', 'BTC-USD', 'AAPL80.BK'] });
    await page.route(isWatch, async route => { const response = await route.fetch(), said = await response.json(); await route.fulfill({ response, json: { ...said, GOOGL: { ...said.MSFT, symbol: 'GOOGL' } } }); });
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      await open(page, `${PATH}?list=Watchlist`);
      const lines = await chart(page).locator('[data-slot] > span').evaluateAll(all => Object.fromEntries(all.map(el => {      // the letters of a name by the line they stand on
        const lines = new Map<number, string>(), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange();
        for (let n = walk.nextNode(); n; n = walk.nextNode()) for (let i = 0; i < n.textContent!.length; i++) { range.setStart(n, i); range.setEnd(n, i + 1); const y = Math.round(range.getBoundingClientRect().top); lines.set(y, (lines.get(y) ?? '') + n.textContent![i]); }
        return [el.textContent, [...lines.values()]];
      })));
      for (const symbol of ['NVDA', 'AAPL', 'MSFT', 'GOOGL']) expect.soft(lines[symbol], `${width} px`).toEqual([symbol]);
      expect.soft(lines.AAPL80, `${width} px`).toEqual(['AAPL', '80']);
      expect.soft(await sideways(page)).toBeLessThanOrEqual(0);
    }
  });

  test('has the same as a table, also what has no price from that long ago, and why', async ({ page }) => {
    await page.route(isWatch, async route => { const response = await route.fetch(), said = await response.json(); await route.fulfill({ response, json: { ...said, V: { ...said.V, changes: { ...said.V.changes, '1Y': null } } } }); });
    await open(page, `${PATH}?r=1Y`);
    const drawn = await bars(page);
    expect(drawn.map(b => b.symbol)).not.toContain('V');
    await expect(finder(page)).toContainText('1 without a price from 1 year ago');
    await press(page, 'Show as table');
    const cells = page.getByRole('table', { name: 'Price change over 1 year' }).locator('tbody [data-fig="F262"]');
    expect(await cells.evaluateAll(all => all.map(el => (el as HTMLElement).dataset.row))).toEqual([...drawn.map(b => b.symbol), 'V']);
    expect((await cells.evaluateAll(all => all.map(el => Number((el as HTMLElement).dataset.raw)))).slice(0, -1)).toEqual(drawn.map(b => b.v));
    await cells.last().click();
    await expect(page.getByText('There is no price of V from 1 year ago.')).toBeVisible();
    await press(page, 'Show as chart');
    await expect(chart(page)).toBeVisible();
  });

  test('says when there is no price history', async ({ page }) => {
    await page.route(isWatch, async route => { const response = await route.fetch(), said: Record<string, object> = await response.json(); await route.fulfill({ response, json: Object.fromEntries(Object.entries(said).map(([k, q]) => [k, { ...q, changes: {} }])) }); });
    await open(page, PATH);
    await expect(finder(page)).toContainText('No price history yet.');
  });

  test('gives its changes as a file with the columns it always had', async ({ page }) => {
    await open(page, `${PATH}?r=3M`);
    const all = await bars(page), coming = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download as CSV' }).click();
    const file = await coming;
    expect(file.suggestedFilename()).toBe('watchlist-3M.csv');
    expect(readFileSync(await file.path(), 'utf8')).toBe('\ufeff' + [['Symbol', 'Change %'], ...all.map(b => [b.symbol, (b.v * 100).toFixed(2)])].map(line => line.join(',')).join('\n'));
  });
});

test.describe('the two views', () => {
  test('the simple one keeps the order of the list, and says where the price stands in its year', async ({ page }) => {
    await setStored(page, { watch: ['TSLA', 'EURUSD=X', 'AAPL'] });
    await open(page, `${PATH}?list=Watchlist`);
    expect(await symbols(page)).toEqual(['TSLA', 'EURUSD=X', 'AAPL']);
    await expect(row(page, 'EURUSD=X').locator('[data-fig="F264"]'), 'as many decimals as it is quoted with').toHaveText('1.1618');
    await expect(row(page, 'AAPL').getByTitle('52-week range 182.34 to 285.38')).toBeVisible();
  });

  test('the simple one says over its numbers what they are, each head at the right edge of its column, and in the name of a row', async ({ page }) => {
    await setStored(page, { watch: ['TSLA', 'KO', 'AAPL'] });
    for (const [width, path] of [[1440, PATH], [1440, `${PATH}?list=Watchlist`], [390, PATH], [390, `${PATH}?list=Watchlist`]] as const) {
      await page.setViewportSize({ width, height: 844 });
      await open(page, path);
      const edge = (what: Locator) => what.evaluate(el => { const all = document.createRange(); all.selectNodeContents(el); return Math.max(...[...all.getClientRects()].map(r => r.right)); }), list = main(page).getByRole('region', { name: 'Stocks' });
      for (const [head, id] of [['Last', 'F264'], ['That day', 'F265']]) expect.soft(Math.abs(await edge(list.getByText(head, { exact: true })) - await edge(row(page, 'KO').locator(`[data-fig="${id}"]`))), `${head} at ${width} px, ${path}`).toBeLessThan(1.5);
      const line = (await row(page, 'KO').locator('[data-fig="F266"]').boundingBox())!;
      expect.soft(Math.abs(await edge(list.getByText('52-week range', { exact: true })) - line.x - line.width), `52-week range at ${width} px, ${path}`).toBeLessThan(1.5);
      await expect(row(page, 'AAPL').getByRole('button', { name: /^AAPL Apple Inc\. 285\.00 \+0\.5% that day,? 52-week range 182\.34 to 285\.38$/ })).toBeVisible();
    }
  });

  test('a price in the lowest quarter of its year is said to be near its low, in words', async ({ page }) => {
    await open(page, PATH);
    const rows = await stocks(page).evaluateAll(all => all.map(li => ({ symbol: li.querySelector<HTMLElement>('[data-fig="F263"]')!.dataset.row!, words: li.textContent!.includes('near low'), name: li.querySelector('[data-fig="F266"]')!.ariaLabel!, last: Number(li.querySelector<HTMLElement>('[data-fig="F264"]')!.dataset.raw) })));
    for (const { symbol, words, name, last } of rows) {
      const [low, high] = name.match(/[\d,.]+\d/g)!.map(text => Number(text.replaceAll(',', ''))).slice(1), near = (last - low) / (high - low) < 0.25;
      expect.soft([words, name.endsWith(', near its low')], `${symbol}: ${last} of ${low} to ${high}`).toEqual([near, near]);
    }
    expect(new Set(rows.map(r => r.words)).size, 'there are some of both').toBe(2);
  });

  test('on a phone all of the logo, the symbol and the name of a card leads to the chart', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, `${PATH}?view=full`);
    for (const symbol of ['V', 'NVDA']) {
      const card = table(page).locator(`tr[data-key="${symbol}"]`), link = card.getByTitle('Open the chart'), way = card.getByRole('link', { name: /^Open the holding/ });
      await link.scrollIntoViewIfNeeded();
      const area = await card.locator('th').evaluate((cell, title) => {      // as a finger finds it: every point that belongs to the link
        const link = cell.querySelector(`[title="${title}"]`)!, box = cell.getBoundingClientRect(), hits: [number, number][] = [];
        for (let x = box.left; x < box.right; x += 2) for (let y = box.top - 8; y < box.bottom + 8; y += 1) if (document.elementFromPoint(x, y) === link) hits.push([x, y]);
        const xs = hits.map(([x]) => x), ys = hits.map(([, y]) => y);
        return { width: Math.max(...xs) - Math.min(...xs) + 2, height: Math.max(...ys) - Math.min(...ys) + 1 };
      }, 'Open the chart');
      expect.soft(area.width, symbol).toBeGreaterThan(150);
      expect.soft(area.height, symbol).toBeGreaterThanOrEqual(43.5);
      await way.click({ trial: true });      // the holding keeps its own
    }
    await table(page).locator('[data-fig="F268"][data-row="NVDA"]').click({ force: true });
    await expect(page).toHaveURL(url => url.pathname === '/markets/chart/NVDA');
  });

  test('the full one has every column, in the order that is chosen', async ({ page }) => {
    await open(page, `${PATH}?view=full`);
    const at = (id: string) => table(page).locator(`tbody [data-fig="${id}"]`), values = (id: string) => at(id).evaluateAll(all => all.map(el => Number((el as HTMLElement).dataset.raw)));
    const sorted = (all: number[]) => [...all].sort((a, b) => b - a);
    expect(await values('F271'), 'the best of the day first').toEqual(sorted(await values('F271')));
    for (const heading of ['Last', 'Low', 'Volume']) await expect(table(page).getByRole('button', { name: heading, exact: true })).toBeVisible();
    await table(page).getByRole('button', { name: 'Volume', exact: true }).click();
    await expect.poll(() => values('F277')).toEqual(sorted(await values('F277')));
    for (const id of ['F267', 'F268', 'F269', 'F270', 'F271', 'F272', 'F273', 'F274', 'F275', 'F277', 'F278']) await expect.soft(at(id), id).toHaveCount(7);
    await expect(table(page).locator('tr[data-key="AAPL"]')).toContainText('286.35 pre-market');
  });

  test('says of the open, the high and the low whether they are above the close before', async ({ page }) => {
    await open(page, `${PATH}?view=full`);
    const cell = (symbol: string, id: string) => table(page).locator(`tr[data-key="${symbol}"] [data-fig="${id}"]`), side = (symbol: string, id: string) => cell(symbol, id).locator('xpath=..');
    for (const symbol of ['AAPL', 'KO', 'BTC-USD']) {
      const before = Number(await cell(symbol, 'F272').getAttribute('data-raw'));
      for (const id of ['F273', 'F274', 'F275']) await expect.soft(side(symbol, id), `${symbol} ${id}`).toHaveAttribute('title', Number(await cell(symbol, id).getAttribute('data-raw')) > before ? 'Above the close before' : 'Below the close before');
    }
    await expect(main(page)).toContainText('▲ is above the close before and ▼ below it.');
  });

  test('a fund has a dash where it has no figure, with the reason', async ({ page }) => {
    await open(page, `${PATH}?view=full&list=Holdings (as held)`);
    const fund = table(page).locator('tr[data-key="DEMOEQ.BKFUND"]');
    await fund.locator('[data-fig="F273"]').click();
    await expect(page.getByText('It has one price a day.')).toBeVisible();
  });
});

test.describe('the company beside the list', () => {
  test('is the first of the list, then the one that is chosen, with the price that its row has', async ({ page }) => {
    await open(page, PATH);
    await expect(company(page)).toContainText('Apple Inc. · NasdaqGS');
    for (const symbol of ['KO', 'BTC-USD']) {
      await row(page, symbol).getByRole('button').click();
      await shown(page);
      await expect(company(page).getByRole('heading', { level: 2 })).toHaveText(symbol);
      await expect(company(page).locator('[data-fig="F282"]')).toHaveText(await row(page, symbol).locator('[data-fig="F264"]').innerText());
    }
  });

  test('comes into sight when a row is pressed and it stands under the list, and beside the list nothing moves', async ({ page }) => {
    const top = () => company(page).evaluate(el => el.getBoundingClientRect().top), heading = company(page).getByRole('heading', { level: 2 });
    await setStored(page, { watch: ['AAPL', 'MSFT', 'KO', 'NVDA', 'V', 'TSLA', 'VT', 'DIS', 'SPY', 'QQQ', 'GE', 'GC=F', 'BTC-USD', 'AAPL80.BK'] });
    for (const [width, height] of [[390, 844], [900, 900]]) {
      await page.setViewportSize({ width, height });
      await open(page, `${PATH}?list=Watchlist`);
      expect(await top(), `${width} px: it is out of sight at first`).toBeGreaterThan(height);
      await row(page, 'MSFT').getByRole('button', { name: /Microsoft/ }).click();
      await expect(heading).toHaveText('MSFT');
      await expect(heading).toBeInViewport({ ratio: 1 });
      expect(await top(), 'under the bar, not behind it').toBeLessThan(height / 3);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, `${PATH}?list=Watchlist`);
    await row(page, 'MSFT').scrollIntoViewIfNeeded();
    const was = await page.evaluate(() => scrollY);
    await row(page, 'MSFT').getByRole('button', { name: /Microsoft/ }).click();
    await expect(heading).toHaveText('MSFT');
    expect(await page.evaluate(() => scrollY)).toBe(was);
  });

  test('has the figures of the company behind a Thai receipt, and says so', async ({ page }) => {
    await open(page, `${PATH}?list=Holdings (as held)`);
    await row(page, 'AAPL80.BK').getByRole('button').click();
    await expect(company(page)).toContainText('Figures for AAPL');
    await expect(company(page)).toContainText('Last 30 sessions of AAPL80', { ignoreCase: true });
  });

  test('is there at once where the mouse rests before the click, and further on for who goes from row to row', async ({ page }) => {
    const asked: string[] = [], isDetails = (url: URL) => url.pathname === '/api/details';
    let answer = () => {}, held = Promise.resolve();
    await page.route(isDetails, async route => { asked.push(new URL(route.request().url()).searchParams.get('symbol')!); await held; await route.fallback(); });
    await setStored(page, { watch: ['AAPL', 'MSFT', 'KO', 'NVDA', 'V'] });
    await open(page, `${PATH}?list=Watchlist`);
    await expect(company(page).locator('[data-fig="F279"]')).toContainText('Apple');
    expect(asked, 'nothing is read ahead for who does nothing').toEqual(['AAPL']);
    held = new Promise(done => { answer = done; });
    const press = row(page, 'MSFT').getByRole('button', { name: /Microsoft/ });
    await press.hover();
    await expect.poll(() => asked).toEqual(['AAPL', 'MSFT']);
    await press.click();
    await expect(company(page).locator('[aria-busy="true"]')).toBeVisible();
    expect(asked, 'the click takes what is on its way').toEqual(['AAPL', 'MSFT']);
    answer();
    await expect(company(page).locator('[aria-busy="true"]')).toHaveCount(0);
    await expect.poll(() => asked, 'the row after it').toEqual(['AAPL', 'MSFT', 'KO']);
    await shown(page);
    held = new Promise(done => { answer = done; });
    await row(page, 'KO').getByRole('button', { name: /Coca/ }).click();
    await expect(company(page).locator('[data-fig="F279"][data-row="KO"]')).toContainText('Coca');
    await expect(company(page).locator('[aria-busy="true"]'), 'though the server has not answered').toHaveCount(0);
    answer();
  });

  test('says when its figures could not be read, and asks again', async ({ page }) => {
    const fail = (route: Route) => route.fulfill({ json: { error: 'No answer' } }), isDetails = (url: URL) => url.pathname === '/api/details';
    await page.route(isDetails, fail);
    await open(page, PATH);
    await expect(company(page)).toContainText('The company’s figures could not be read just now.');
    await expect(company(page).locator('[data-fig="F282"]'), 'the price is there all the same').toHaveText('285.00');
    await page.unroute(isDetails, fail);
    await company(page).getByRole('button', { name: 'Try again' }).click();
    await expect(company(page)).toContainText('Apple Inc. · NasdaqGS');
    await expect(company(page).locator('[data-fig="F285"]')).toHaveText('4.21T');
  });
});
