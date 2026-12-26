// The palette (Ctrl K) and the keyboard, from docs/vaultchart/spec.md, 6.4.
import type { Page } from '@playwright/test';
import { PAGES } from '../../src/app/routes';
import { MAIN, expect, open, shown, test } from './support';

const PALETTE = 'dialog[open][aria-label="Search"]';
const palette = (page: Page) => page.locator(PALETTE), field = (page: Page) => palette(page).getByRole('combobox'), options = (page: Page) => palette(page).getByRole('option');
const option = (page: Page, name: string | RegExp) => palette(page).getByRole('option', { name, exact: true });
/** Any other window, such as the list of shortcuts. */
const box = (page: Page) => page.locator('dialog[open]:not([aria-label="Search"])');
/** One holding, beside the page. */
const panel = (page: Page) => page.locator('[data-panel]'), holding = (page: Page, name: string | RegExp) => panel(page).getByRole('heading', { level: 2, name });
const layers = (page: Page) => page.locator('dialog[open], [data-layer]');
const account = (page: Page) => page.getByRole('button', { name: 'Account', exact: true });
const eye = (page: Page) => page.getByRole('button', { name: 'Hide amounts' });
const row = (page: Page) => page.locator('main tr:focus');
/** The option that Enter would choose. */
const active = (page: Page) => palette(page).locator('[role="option"][aria-selected="true"]');
/** Walk with J to the row about a holding, from no row at all. */
async function reach(page: Page, text: string | RegExp) {
  const rows = page.locator('main [data-main] tbody tr').or(page.locator('main:not(:has([data-main])) tbody tr')), wanted = rows.filter({ hasText: text }).first();
  await expect(wanted).toBeVisible();
  for (let left = await rows.count(); left && !await wanted.evaluate(el => el === document.activeElement); left--) await page.keyboard.press('j');
  await expect(wanted).toBeFocused();
}
const at = (path: string) => (url: URL) => decodeURIComponent(url.pathname) === path;
const said = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);
/** How wide the chart draws a bar, which its own + and - change. */
const width = (page: Page) => page.evaluate(() => Number(localStorage.getItem('vc.barW') ?? 8));
/** What is on screen after everything a key set off has been drawn. */
const drawn = (page: Page) => page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

async function ask(page: Page, text = '', keys = 'Control+k') {
  await page.keyboard.press(keys);
  await expect(field(page)).toBeFocused();
  if (text) await page.keyboard.type(text);
}
/** Walk to an option with the arrows and choose it. */
async function pick(page: Page, name: string | RegExp) {
  const wanted = option(page, name);
  await expect(wanted).toHaveCount(1);
  for (let left = await options(page).count(); left && await wanted.getAttribute('aria-selected') !== 'true'; left--) await page.keyboard.press('ArrowDown');
  await expect(wanted).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(palette(page)).toHaveCount(0);
}
/** Holds back a part of the app's code until it is let go. */
async function holdCode(page: Page, name: string) {
  let go = () => {};
  const free = new Promise<void>(done => { go = done; });
  await page.route(`**/assets/${name}-*`, async route => { await free; await route.continue(); });
  return go;
}
/** The search answers with nothing, so that only what the app itself knows is on offer. */
const noSearch = (page: Page) => page.route('**/api/search?*', route => route.fulfill({ json: [] }));
/** Holds back the search's answer to one text until it is let go. */
async function holdSearch(page: Page, text: string) {
  let go = () => {}, asked = () => {};
  const free = new Promise<void>(done => { go = done; }), started = new Promise<void>(done => { asked = done; });
  await page.route(url => url.pathname === '/api/search' && url.searchParams.get('q') === text, async route => { const response = await route.fetch(); asked(); await free; await route.fulfill({ response }); });
  return { started, async land() { const landed = page.waitForResponse(r => new URL(r.url()).searchParams.get('q') === text); go(); await (await landed).finished(); await drawn(page); } };
}

// The pages of 6.2 that there are by now: what to type, the page's name in the list, its address.
const ALL: [text: string, name: RegExp, path: string][] = [
  ['reviews', /^Reviews$/, '/reviews'], ['every holding', /^Every holding/, '/reviews/all'], ['calendar', /^Calendar/, '/reviews/calendar'], ['holdings', /^Holdings$/, '/holdings'], ['allocation', /^Allocation/, '/holdings/allocation'], ['closed', /^Closed/, '/holdings/closed'],
  ['performance', /^Performance$/, '/performance'], ['risk', /^Risk/, '/performance/risk'], ['income', /^Income/, '/performance/income'], ['purchases', /^Purchases/, '/performance/purchases'], ['decisions', /^Decisions/, '/performance/decisions'],
  ['rebalance', /^Rebalance/, '/plan'], ['goal', /^Goal/, '/plan/goal'], ['watchlist', /^Watchlist/, '/markets'], ['chart', /^Chart/, '/markets/chart/AAPL'],
  ['transactions', /^Transactions/, '/ledger'], ['data health', /^Data health/, '/ledger/health'], ['method', /^Method/, '/ledger/method'], ['home', /^Home$/, '/']];

test.describe('the palette', () => {
  test('opens on every page with Ctrl K and Cmd K, gives the focus back on Esc, and leads to every page', async ({ page }) => {
    await noSearch(page);
    await open(page, '/');
    const logo = page.getByRole('link', { name: 'Vaultchart, home' });
    for (const [text, name, path] of ALL) {
      await logo.focus();
      await ask(page);
      await page.keyboard.press('Escape');
      await expect(palette(page)).toHaveCount(0);
      await expect(logo).toBeFocused();
      await ask(page, text, 'Meta+k');
      await pick(page, name);
      await expect(page).toHaveURL(at(path));
      await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
    }
  });

  test('opens from its button, also on the chart page and where there is nothing, and closes on Esc, Close and a click beside it', async ({ page }) => {
    for (const path of ['/markets/chart/SPY', '/no/such/page']) {
      await open(page, path);
      const button = page.getByRole('button', { name: 'Search', exact: true });
      const closes = [() => page.keyboard.press('Escape'), () => palette(page).getByRole('button', { name: 'Close' }).click(), () => page.mouse.click(5, 895)];
      for (const close of closes) {
        await button.click();
        await expect(field(page)).toBeFocused();
        await close();
        await expect(palette(page)).toHaveCount(0);
        await expect(button).toBeFocused();
      }
      await ask(page, 'spy');
      await page.keyboard.press('Control+k');              // it is open already, and keeps what was typed
      await drawn(page);
      await expect(field(page)).toHaveValue('spy');
      await page.keyboard.press('Escape');
      await expect(palette(page)).toHaveCount(0);
    }
  });

  test('is a combobox over a list: one option is the active one, and the arrows and the mouse move it', async ({ page }) => {
    await open(page, '/holdings');
    await ask(page);
    await expect(palette(page)).toHaveJSProperty('open', true);
    expect(await palette(page).evaluate(el => el.matches(':modal'))).toBe(true);
    await expect(field(page)).toHaveAttribute('aria-expanded', 'true');
    const list = palette(page).getByRole('listbox');
    await expect(field(page)).toHaveAttribute('aria-controls', (await list.getAttribute('id'))!);
    const active = async () => {
      const id = await field(page).getAttribute('aria-activedescendant'), on = await options(page).evaluateAll(all => all.flatMap((el, i) => el.getAttribute('aria-selected') === 'true' ? [[i, el.id] as const] : []));
      expect(on, 'exactly one option is selected, the one the field points at').toEqual([[expect.any(Number), id]]);
      return on[0][0];
    };
    const whole = async (i: number) => expect(await options(page).nth(i).evaluate(el => { const a = el.getBoundingClientRect(), b = el.closest('[role=listbox]')!.getBoundingClientRect(); return a.top >= b.top - 1 && a.bottom <= b.bottom + 1; }), `option ${i} is in view`).toBe(true);
    const count = await options(page).count();
    expect(count).toBeGreaterThan(15);
    expect(await active()).toBe(0);
    await options(page).nth(2).hover();
    await expect(options(page).nth(2)).toHaveAttribute('aria-selected', 'true');
    // The mouse stays where it is while the list scrolls under it: the arrows go on from option to option.
    for (let i = 3; i < count; i++) { await page.keyboard.press('ArrowDown'); expect(await active()).toBe(i); await whole(i); }
    await page.keyboard.press('ArrowUp');
    expect(await active()).toBe(count - 2);
    await expect(field(page)).toBeFocused();
    await noSearch(page);
    await page.keyboard.type('risk');                     // another text: from the top again
    await expect(option(page, /^Risk/)).toHaveAttribute('aria-selected', 'true');
    await option(page, /^Risk/).click();
    await expect(page).toHaveURL(at('/performance/risk'));
    await expect(palette(page)).toHaveCount(0);
  });

  test('every option has an id of its own that the field can point at', async ({ page }) => {
    await open(page, '/');
    await ask(page);
    await expect(option(page, 'Portfolio: World index')).toHaveCount(1);
    const ids = await options(page).evaluateAll(all => all.map(el => el.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter(id => !id || /\s/.test(id)), 'an id with a space in it is two ids to aria-activedescendant').toEqual([]);
  });

  test('finds a holding and a sold one, whichever portfolio is chosen, and opens it beside the page', async ({ page }) => {
    await open(page, '/performance/risk?p=Growth');
    await page.keyboard.press('j');
    await expect(row(page)).toHaveCount(1);
    const here = page.url();
    for (const [text, name, title, says] of [['coca', /^KO Coca-Cola$/, 'Coca-Cola', 'Lots still held'], ['walt disney', /^DIS .*sold/, 'The Walt Disney Company', 'Fully sold']] as const) {
      await ask(page, text);
      await pick(page, name);
      await expect(holding(page, title)).toBeVisible();
      await expect(panel(page)).toContainText(says);
      await page.keyboard.press('Escape');
      await expect(panel(page)).toHaveCount(0);
      expect(page.url()).toBe(here);
      await expect(row(page)).toHaveCount(1);             // the focus is back where it was before the palette
    }
  });

  test('finds a holding, a symbol by its name and a symbol as typed from the chart page', async ({ page }) => {
    await open(page, '/markets/chart/SPY');
    await ask(page, 'nvidia');
    await expect(option(page, /^NVDA NVIDIA$/)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(holding(page, 'NVIDIA')).toBeVisible();
    await expect(page.locator('main canvas[role="img"]').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect(page).toHaveURL(at('/markets/chart/SPY'));
    await ask(page, 'gold jun');                          // what the search knows
    await pick(page, /^GC=F Gold/);
    await expect(page).toHaveURL(at('/markets/chart/GC=F'));
    await noSearch(page);
    await ask(page, 'qqq');                               // what only the text says
    await pick(page, /^QQQ/);
    await expect(page).toHaveURL(at('/markets/chart/QQQ'));
  });

  test('a slow answer for an older text never replaces the answer for a newer one', async ({ page }) => {
    await open(page, '/');
    const old = await holdSearch(page, 'sp');
    await ask(page, 'sp');
    await old.started;
    await page.keyboard.type('y');
    await expect(option(page, /^SPY SPDR/)).toHaveCount(1);
    const now = await options(page).allInnerTexts();
    await old.land();                                     // it would bring GE Aerospace
    expect(await options(page).allInnerTexts()).toEqual(now);
  });

  test('Enter goes by the text that is there now, not by what an earlier text found', async ({ page }) => {
    await open(page, '/');
    await ask(page, 'gold jun');
    await expect(option(page, /^GC=F/)).toHaveCount(1);
    await holdSearch(page, 'qqq');
    await field(page).selectText();
    await page.keyboard.type('qqq');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(at('/markets/chart/QQQ'));
  });

  test('the option reached with the arrows stays the active one when the answer of the search comes in', async ({ page }) => {
    await open(page, '/');
    const { started, land } = await holdSearch(page, 'e');
    await ask(page, 'e');
    await started;
    const reviews = option(page, /^Every holding/);
    for (let left = await options(page).count(); left && await reviews.getAttribute('aria-selected') !== 'true'; left--) await page.keyboard.press('ArrowDown');
    await land();
    await expect(option(page, /^QQQ Invesco/)).toHaveCount(1);
    await expect(reviews).toHaveAttribute('aria-selected', 'true');
  });

  test('the active option stays in view when the text changes, and when the answer of the search comes in above it', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 600 });
    await open(page, '/');
    const { started, land } = await holdSearch(page, 'e');
    await ask(page);
    for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowDown');
    await expect(active(page)).toBeInViewport({ ratio: 0.9 });
    await page.keyboard.type('e');
    await expect(options(page).first()).toHaveAttribute('aria-selected', 'true');
    await expect.soft(active(page), 'the first one for another text').toBeInViewport({ ratio: 0.9, timeout: 2000 });
    await started;
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowDown');
    await expect(active(page)).toBeInViewport({ ratio: 0.9 });
    await land();
    await expect(option(page, /^QQQ Invesco/)).toHaveCount(1);
    await expect(active(page), 'the one reached with the arrows').toBeInViewport({ ratio: 0.9, timeout: 2000 });
  });

  test('the name of a page, typed in full, is that page, also when there are holdings and a symbol that fit', async ({ page }) => {
    await page.route('**/api/search?*', route => { const q = new URL(route.request().url()).searchParams.get('q')!; return route.fulfill({ json: [{ symbol: q.toUpperCase().replaceAll(' ', ''), name: 'Some Company', exchange: 'NYSE', type: 'Equity' }] }); });
    await open(page, '/');
    for (const { title } of PAGES) {
      await ask(page, title.toLowerCase());
      await expect(palette(page)).toContainText('Some Company');
      expect.soft(await active(page).locator('span').first().innerText(), `Enter after "${title.toLowerCase()}"`).toBe(title);
      await page.keyboard.press('Escape');
      await expect(palette(page)).toHaveCount(0);
    }
  });

  test('finds a page by the name on its tab as well', async ({ page }) => {
    await noSearch(page);
    await open(page, '/');
    for (const { tab, title } of PAGES.filter(p => p.tab !== p.title)) {
      await ask(page, tab.toLowerCase());
      await expect.soft(option(page, new RegExp(`^${title}`)), `"${tab}"`).toHaveCount(1, { timeout: 2000 });
      await page.keyboard.press('Escape');
      await expect(palette(page)).toHaveCount(0);
    }
  });

  test('says that nothing fits only when the search has answered', async ({ page }) => {
    await open(page, '/');
    const { started, land } = await holdSearch(page, 'gold jun');
    await ask(page, 'gold jun');
    await started;
    await drawn(page);
    await expect.soft(palette(page), 'while the search is on its way').not.toContainText('Nothing fits', { timeout: 1000 });
    await land();
    await expect(option(page, /^GC=F Gold/)).toHaveCount(1);
    await page.route('**/api/search?*', route => route.fulfill({ json: { error: 'Could not reach Yahoo Finance' } }));
    await field(page).selectText();
    await Promise.all([page.waitForResponse(r => r.url().endsWith('q=silver%20jul')), page.keyboard.type('silver jul')]);
    await drawn(page);
    await expect(palette(page), 'when the search has failed').not.toContainText('Nothing fits', { timeout: 1000 });
  });

  test('says so when nothing fits, and Enter and the arrows then do nothing', async ({ page }) => {
    await open(page, '/');
    const here = page.url();
    await noSearch(page);
    await ask(page, 'zzz zzz');
    await expect(palette(page)).toContainText('Nothing fits "zzz zzz"');
    await expect(options(page)).toHaveCount(0);
    expect(await field(page).getAttribute('aria-activedescendant')).toBeNull();
    for (const key of ['ArrowDown', 'ArrowUp', 'Enter']) await page.keyboard.press(key);
    await expect(palette(page)).toHaveCount(1);
    expect(page.url()).toBe(here);
  });

  test('says that it has not got the holdings yet, or could not read them, and not that nothing fits', async ({ page }) => {
    let go = () => {}, fails = false;
    const free = new Promise<void>(done => { go = done; });
    await page.route(url => url.pathname === '/api/portfolio' && url.searchParams.get('p') === 'Total', async route => {
      if (fails) return route.fulfill({ json: { error: 'The Sheet could not be read' } });
      const response = await route.fetch();
      await free;
      await route.fulfill({ response });
    });
    await noSearch(page);
    await page.goto(MAIN + '/holdings?p=Growth');
    await expect(page.locator('main tbody tr').first()).toBeVisible();
    await ask(page, 'mutual fund');
    await expect(palette(page)).toContainText('Searching…');
    await page.waitForTimeout(400);                       // longer than the search itself takes
    await expect.soft(palette(page), 'while the holdings are on their way').not.toContainText('Nothing fits', { timeout: 1000 });
    go();
    await expect(option(page, /^DEMOEQ/)).toHaveCount(1);
    fails = true;
    await page.goto(MAIN + '/holdings?p=Growth');
    await expect(page.locator('main tbody tr').first()).toBeVisible();
    await ask(page, 'mutual fund');
    await expect(palette(page)).toContainText('Your holdings could not be read, so they are not searched.');
  });

  test('closes when Back changes the portfolio under it', async ({ page }) => {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await open(page, '/holdings?p=Total');
      await page.getByTitle('Portfolio and currency', { exact: true }).click();
      await page.getByRole('group', { name: 'Portfolio', exact: true }).getByRole('button', { name: /^Growth/ }).click();
      await expect(page).toHaveURL(url => url.searchParams.get('p') === 'Growth');
      await page.keyboard.press('Escape');
      await ask(page);
      await page.goBack();
      await expect(page).toHaveURL(url => url.searchParams.get('p') === 'Total');
      await expect.soft(palette(page), `${width} px`).toHaveCount(0, { timeout: 2000 });
    }
  });

  test('hides and shows amounts, reads the Sheet again, switches the theme, saves the file of the page and changes the portfolio', async ({ page }) => {
    await noSearch(page);
    await open(page, '/holdings');
    const value = page.locator('[data-fig="F028"][data-row="AAPL"]');
    await expect(value).toHaveText(/฿\d/);
    await ask(page, 'hide amounts');
    await pick(page, 'Hide amounts');
    await expect(value).toHaveText(/•••••/);
    await ask(page, 'amounts');
    await pick(page, 'Show amounts');
    await expect(value).toHaveText(/฿\d/);
    await ask(page, 'sheet');
    await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/sync')), pick(page, 'Read the Sheet again')]);
    for (const theme of ['light', 'dark']) {
      await ask(page, 'theme');
      await pick(page, 'Switch theme');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    }
    await ask(page, 'export');
    const [file] = await Promise.all([page.waitForEvent('download'), pick(page, /^Export/)]);
    expect(file.suggestedFilename()).toMatch(/\.csv$/);
    await ask(page, 'portfolio growth');
    await pick(page, /Growth$/);
    await expect.poll(() => said(page, 'p')).toBe('Growth');
    await expect(page.getByTitle('Portfolio and currency', { exact: true })).toContainText('Growth');
    await expect(page.locator('main tbody tr [data-holding]')).toHaveCount(2);
  });

  test('offers a period and a file only where the page has one', async ({ page }) => {
    await noSearch(page);
    await open(page, '/performance');
    const offers = async (text: string) => { await ask(page, text); await drawn(page); const all = await options(page).allInnerTexts(); await page.keyboard.press('Escape'); await expect(palette(page)).toHaveCount(0); return all.filter(t => !t.includes('what you typed')); };
    await ask(page, 'period 3 months');
    await pick(page, /3 months$/);
    await expect.poll(() => said(page, 'r')).toBe('3M');
    await expect(page.getByRole('group', { name: 'Period', exact: true }).getByRole('button', { name: '3M', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(await offers('period')).toHaveLength(7);
    expect(await offers('export')).toEqual([]);
    await page.keyboard.type('gt');
    await expect(page.getByRole('heading', { name: 'Transactions', level: 2 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Export CSV' })).toBeVisible();
    expect(await offers('period')).toEqual([]);
    expect(await offers('export')).toHaveLength(1);
    await page.keyboard.type('gm');
    await expect(page.getByRole('combobox', { name: 'Period', exact: true })).toBeVisible();
    expect((await offers('period')).map(t => t.replace(/^Period: /, ''))).toEqual(['1 day', '1 week', '1 month', '3 months', '6 months', '1 year']);      // the watchlist's own list
  });

  test('what is typed while a window is on its way acts neither on the page nor on the chart', async ({ page }) => {
    for (const [path, ready] of [['/performance', 'main tbody tr'], ['/markets/chart/SPY', 'main canvas[role="img"]']]) {
      const go = await holdCode(page, 'Palette');
      await page.goto(MAIN + path);                       // the page never goes quiet while the code is held back
      await expect(page.locator(ready).first()).toBeVisible();
      if (path !== '/performance') await expect(page).toHaveTitle(/^SPY .*\d/);      // its bars are here
      const here = page.url(), wide = await width(page);
      await page.keyboard.press('Control+k');
      await page.keyboard.type('goog.+');                  // Holdings, a dot that hides the amounts, and on the chart its search and a zoom
      go();
      await expect(field(page)).toBeFocused();
      expect(page.url()).toBe(here);
      expect(await width(page)).toBe(wide);
      await expect(eye(page)).toHaveAttribute('aria-pressed', 'false');
    }
    const go = await holdCode(page, 'Holding');              // the panel is there before its code: J already goes on to the next holding
    await page.goto(MAIN + '/holdings');
    await reach(page, 'KO');
    const next = await page.locator('main tbody tr:focus + tr [data-holding]').getAttribute('data-holding');
    await page.keyboard.press('Enter');
    await page.keyboard.press('j');
    await expect(page).toHaveURL(at(`/h/${next}`));
    go();
    await expect(holding(page, /./)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(row(page).locator(`[data-holding="${next}"]`)).toHaveCount(1);
  });

  test('Esc calls off a window that is on its way, and the page has its keys again', async ({ page }) => {
    for (const [code, open, over] of [['Palette', () => page.keyboard.press('Control+k'), layers], ['Holding', async () => { await reach(page, 'KO'); await page.keyboard.press('Enter'); }, panel]] as const) {
      const go = await holdCode(page, code), came = page.waitForResponse(r => r.url().includes(`/${code}-`));
      await page.goto(MAIN + '/holdings');
      await expect(page.locator('main tbody tr')).toHaveCount(10);
      await open();
      await expect(over(page)).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect.soft(over(page), code).toHaveCount(0, { timeout: 1000 });
      go();
      await (await came).finished();
      await drawn(page);
      await expect.soft(over(page), `${code}, once its code is here`).toHaveCount(0, { timeout: 1000 });
    }
  });

  test('Ctrl K opens it again in the moment it closes', async ({ page }) => {
    await noSearch(page);
    await open(page, '/holdings');
    for (const [text, key] of [['risk', 'Escape'], ['hide amounts', 'Enter']]) {
      await ask(page, text);
      await expect(options(page).first()).toHaveAttribute('aria-selected', 'true');
      // The browser tells of a closed window a moment later. The key comes before that.
      await page.evaluate(() => new MutationObserver((_, seen) => { seen.disconnect(); queueMicrotask(() => dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK', key: 'k', ctrlKey: true }))); })
        .observe(document.querySelector('dialog[open]')!, { attributeFilter: ['open'] }));
      await page.keyboard.press(key);
      await expect(field(page)).toHaveValue('');
      await expect(field(page)).toBeFocused();
      await drawn(page);
      await expect(palette(page)).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(palette(page)).toHaveCount(0);
    }
    await expect(eye(page)).toHaveAttribute('aria-pressed', 'true');
  });

  test('a page chosen in it is not left under what it was opened over', async ({ page }) => {
    await noSearch(page);
    for (const [what, path, over, text, name, to] of [
      ['the list of shortcuts', '/holdings', () => page.keyboard.press('Shift+Slash'), 'risk', /^Risk/, '/performance/risk'],
      ['a menu', '/holdings', () => account(page).click(), 'risk', /^Risk/, '/performance/risk'],
      ['the indicators of another chart', '/markets/chart/SPY', () => page.getByRole('button', { name: 'Indicators', exact: true }).click(), 'qqq', /^QQQ/, '/markets/chart/QQQ']] as const) {
      await open(page, path);
      await over();
      await expect(layers(page)).toHaveCount(1);
      await ask(page, text);
      await pick(page, name);
      await expect(page).toHaveURL(at(to));
      await expect.soft(layers(page), `${what} over the page that was asked for`).toHaveCount(0, { timeout: 2000 });
    }
  });

  test('the page that a holding is open over can be chosen in it, and then the holding is closed', async ({ page }) => {
    await noSearch(page);
    await open(page, '/holdings');
    await reach(page, 'KO');
    await page.keyboard.press('Enter');
    await expect(panel(page)).toHaveCount(1);
    await ask(page, 'holdings');
    await pick(page, /^Holdings$/);
    await expect(page).toHaveURL(at('/holdings'));
    await expect(panel(page)).toHaveCount(0);
  });

  test('a chart that did not load is asked for again when it is chosen again', async ({ page }) => {
    await page.route('**/api/chart?*', route => route.fulfill({ json: { error: 'no answer' } }));
    await open(page, '/markets/chart/SPY');
    const failed = page.locator('main').getByText('Could not load SPY');
    await expect(failed).toBeVisible();
    await page.unroute('**/api/chart?*');
    await ask(page, 'spdr');
    await pick(page, /^SPY SPDR/);
    await expect(failed).toHaveCount(0, { timeout: 5000 });
  });

  test('when the code of the list of shortcuts does not come, the page behind it stays', async ({ browser }) => {
    const context = await browser.newContext(), page = await context.newPage();      // of its own: the errors in the console are expected here
    await page.route('**/assets/Palette-*', route => route.abort());
    const ahead = page.waitForEvent('requestfailed', r => r.url().includes('/Palette-'));
    await page.goto(MAIN + '/holdings');
    await ahead;
    await page.keyboard.press('Shift+Slash');
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' }).getByRole('alert')).toContainText('This list could not be shown.');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.locator('main [data-fig]').first()).toBeVisible();
    await context.close();
  });

  test('when its code does not come a holding still opens, also when the code of the holding did not come ahead', async ({ browser }) => {
    // In a context of its own: with the `page` of the other tests the errors in the console, which are expected here, would fail it.
    const context = await browser.newContext(), page = await context.newPage();
    await page.route('**/assets/Palette-*', route => route.abort());
    await page.route('**/assets/Holding-*', route => route.abort(), { times: 1 });
    const ahead = ['Palette', 'Holding'].map(name => page.waitForEvent('requestfailed', r => r.url().includes(`/${name}-`)));
    await page.goto(MAIN + '/holdings');
    await Promise.all(ahead);
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('alert')).toHaveCount(1);
    await reach(page, 'KO');
    await page.keyboard.press('Enter');
    await expect(holding(page, 'Coca-Cola')).toBeVisible();
    await context.close();
  });
});

/** What a key can change. */
const state = (page: Page) => page.evaluate(() => {
  const on = document.activeElement!;
  return { at: location.pathname + location.search, amounts: localStorage.getItem('vc.hideAmounts') === 'true', open: document.querySelectorAll('dialog[open], [data-layer]').length, scroll: scrollY,
    focus: `${on.tagName} ${on.getAttribute('aria-label') ?? ''} ${[...document.querySelectorAll(on.tagName)].indexOf(on)}` };
});
/** Every single-key shortcut. On the page used here, Purchases, each of them has something to do. */
const SINGLE = ['j', 'k', '[', '2', '/', '.', 'Shift+Slash', 'g h'];
async function silent(page: Page, why: string, keys = SINGLE, held = '') {
  const before = await state(page);
  for (const key of keys) {
    for (const one of key.split(' ')) await page.keyboard.press(held + one);
    await drawn(page);
    expect(await state(page), `${held}${key} does nothing ${why}`).toEqual(before);
  }
}

test('what could not be shown for one portfolio, currency or holding is tried again for the next', async ({ browser }) => {
  const context = await browser.newContext(), page = await context.newPage();      // of its own: the errors in the console are expected here
  await page.route(url => url.pathname === '/api/portfolio' && url.searchParams.get('p') === 'Growth', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), allocation: null } });
  });
  await page.goto(MAIN + '/holdings/allocation');
  await expect(page.locator('main [data-fig]').first()).toBeVisible();
  const choose = async (name: RegExp) => { await page.getByTitle('Portfolio and currency', { exact: true }).click(); await page.getByRole('group', { name: 'Portfolio', exact: true }).getByRole('button', { name }).click(); };
  const alert = page.getByRole('alert');
  await choose(/^Growth/);
  await expect(alert).toContainText('This page could not be shown.');
  await choose(/^Quality/);
  await expect.soft(alert, 'a page').toHaveCount(0, { timeout: 5000 });

  await page.route(url => url.pathname === '/api/portfolio' && url.searchParams.get('base') === 'USD', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), allocation: null } });
  });
  const currency = (name: string) => page.getByRole('group', { name: 'Currency', exact: true }).getByRole('button', { name, exact: true }).click();
  await page.getByTitle('Portfolio and currency', { exact: true }).click();      // it stays open
  await currency('USD');
  await expect(alert).toContainText('This page could not be shown.');
  await currency('THB');
  await expect.soft(alert, 'a page in another currency').toHaveCount(0, { timeout: 5000 });

  await page.route('**/assets/Holding-*', route => route.fulfill({ status: 404 }));
  await page.goto(MAIN + '/holdings/closed');
  await page.locator('main tbody tr').first().getByRole('cell').nth(1).click();
  await expect(panel(page).getByRole('alert')).toContainText('could not be shown.');
  await page.unroute('**/assets/Holding-*');
  await page.locator('main tbody tr').nth(1).getByRole('cell').nth(1).click();
  await expect.soft(alert, 'a holding').toHaveCount(0, { timeout: 5000 });
  await expect(holding(page, /./)).toBeVisible();
  await context.close();
});

test('Esc twice in the same moment closes the holding once, and leaves the page where it is', async ({ page }) => {
  await open(page, '/performance');
  await page.keyboard.type('go');
  await expect(page).toHaveURL(at('/holdings'));
  await reach(page, 'VT');
  await page.keyboard.press('Enter');
  await expect(panel(page)).toHaveCount(1);
  await page.evaluate(() => { for (let i = 0; i < 2; i++) document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })); });
  await expect(panel(page)).toHaveCount(0);
  await drawn(page);
  await expect(page).toHaveURL(at('/holdings'));
  await expect(row(page)).toContainText('VT');
});

test.describe('single keys', () => {
  test('G then a letter opens each part of the app, and G alone does nothing', async ({ page }) => {
    await open(page, '/ledger/method');
    const here = page.url();
    await page.keyboard.press('g');
    await drawn(page);
    expect(page.url()).toBe(here);
    for (const [letter, path] of [['h', '/'], ['r', '/reviews'], ['o', '/holdings'], ['p', '/performance'], ['l', '/plan'], ['m', '/markets'], ['t', '/ledger']]) {
      await page.keyboard.type('g' + letter);
      await expect(page).toHaveURL(at(path));
    }
    await page.keyboard.type('gxh');                      // the letter follows G at once, or not at all
    await drawn(page);
    await expect(page).toHaveURL(at('/ledger'));
    await open(page, '/no/such/page');
    await silent(page, 'where there is no page', ['j', '[', ']', '2', '/']);
    await page.keyboard.type('gh');
    await expect(page).toHaveURL(at('/'));
  });

  test('the letter after G counts for one second', async ({ page }) => {
    await open(page, '/ledger/method');
    const clock = (now: number) => page.evaluate(now => { performance.now = () => now; }, now);
    for (const [wait, path] of [[1001, '/ledger/method'], [999, '/']] as const) {
      await clock(1e6);
      await page.keyboard.press('g');
      await clock(1e6 + wait);
      await page.keyboard.press('h');
      await drawn(page);
      await expect(page).toHaveURL(at(path));
    }
  });

  test('[ and ] go through the tabs in their order and stop at the ends', async ({ page }) => {
    await open(page, '/performance');
    const tabs = page.getByRole('navigation', { name: 'Performance pages' }).getByRole('link'), paths = ['/performance', '/performance/risk', '/performance/income', '/performance/purchases', '/performance/decisions'];
    expect(await tabs.evaluateAll(all => all.map(a => new URL((a as HTMLAnchorElement).href).pathname))).toEqual(paths);
    const here = page.url();
    await page.keyboard.press('[');
    await drawn(page);
    expect(page.url()).toBe(here);
    for (const path of paths.slice(1)) { await page.keyboard.press(']'); await expect(page).toHaveURL(at(path)); }
    await page.keyboard.press(']');
    await drawn(page);
    await expect(page).toHaveURL(at('/performance/decisions'));
    for (const path of paths.slice(0, -1).reverse()) { await page.keyboard.press('['); await expect(page).toHaveURL(at(path)); }
    await page.keyboard.type('gh');                       // Home has no tabs
    await expect(page).toHaveURL(at('/'));
    await page.keyboard.type('][');
    await drawn(page);
    await expect(page).toHaveURL(at('/'));
  });

  test('1 to 7 choose a period in the order the page shows them', async ({ page }) => {
    await open(page, '/');
    const buttons = page.getByRole('group', { name: 'Period', exact: true }).first().getByRole('button');
    for (const [go, path] of [['', '/'], ['gp', '/performance'], [']', '/performance/risk'], [']]', '/performance/purchases'], [']', '/performance/decisions']]) {
      if (go) await page.keyboard.type(go);
      await expect(page).toHaveURL(at(path));
      await expect(buttons).toHaveText(['1W', '1M', '3M', '6M', 'YTD', '1Y', 'All']);
      for (const [i, id] of ['1W', '1M', '3M', '6M', 'YTD', '1Y', 'ALL'].entries()) {
        await page.keyboard.press(String(i + 1));
        await expect(buttons.nth(i)).toHaveAttribute('aria-pressed', 'true');
        expect(said(page, 'r')).toBe(id);
      }
      await silent(page, 'where there are seven periods', ['8', '9', '0']);
    }
    // The watchlist has a list of its own, of six.
    await page.keyboard.type('gm');
    const select = page.getByRole('combobox', { name: 'Period', exact: true });
    await expect(select.locator('option')).toHaveText(['1 day', '1 week', '1 month', '3 months', '6 months', '1 year']);
    for (const [i, id] of ['1D', '1W', '1M', '3M', '6M', '1Y'].entries()) {
      await page.keyboard.press(String(i + 1));
      await expect(select).toHaveValue(id);
      expect(said(page, 'r')).toBe(id);
    }
    await silent(page, 'where there are six periods', ['7']);
  });

  test('numbers, J, K and / do nothing on a page that has no period, no table and no filter', async ({ page }) => {
    const numbers = ['1', '4', '7'];
    await open(page, '/ledger/method');
    await expect(page.locator('main table')).toHaveCount(0);
    await silent(page, 'on Method', [...numbers, 'j', 'k', '/']);
    for (const [keys, path] of [['[', '/ledger/health'], ['[', '/ledger'], ['gl', '/plan'], [']', '/plan/goal'], ['go', '/holdings'], [']', '/holdings/allocation'], ['gr', '/reviews'], [']', '/reviews/all'], [']', '/reviews/calendar']]) {
      await page.keyboard.type(keys);
      await expect(page).toHaveURL(at(path));
      await silent(page, `on ${path}`, numbers);
    }
    await open(page, '/holdings?view=bars');              // where a period can be chosen
    await page.keyboard.press('4');
    await expect.poll(() => said(page, 'r')).toBe('3M');
    await page.keyboard.type('gh');
    await expect(page).toHaveURL(at('/'));
    await silent(page, 'on Home, which is the only page of its section', ['/', '[', ']']);
  });

  test('J and K walk the rows of the main table with a ring, keep the row in view and stop at the ends', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 420 });
    await open(page, '/holdings');
    const rows = page.locator('main tbody tr'), count = await rows.count();
    expect(count).toBe(10);                               // nine holdings and the cash
    const reached = async (i: number) => {
      await expect(rows.nth(i)).toBeFocused();
      const seen = await rows.nth(i).evaluate(el => { const css = getComputedStyle(el), r = el.getBoundingClientRect();
        return { ring: css.outlineStyle !== 'none' && parseFloat(css.outlineWidth) >= 1 && css.outlineColor !== getComputedStyle(document.body).backgroundColor, under: r.top >= document.querySelector('header')!.getBoundingClientRect().bottom - 1, above: r.bottom <= innerHeight + 1 }; });
      expect(seen, `row ${i}`).toEqual({ ring: true, under: true, above: true });
    };
    await rows.nth(4).hover();                            // the mouse does not choose the current row
    await page.keyboard.press('j');
    await reached(0);
    for (let i = 1; i < count; i++) { await page.keyboard.press('j'); await reached(i); }
    await page.keyboard.press('j');
    await reached(count - 1);
    for (let i = count - 2; i >= 0; i--) { await page.keyboard.press('k'); await reached(i); }
    await page.keyboard.press('k');
    await reached(0);
    // From something inside a row the next row is the one under it.
    await rows.nth(3).getByRole('link').focus();
    await page.keyboard.press('j');
    await reached(4);
  });

  test('on a narrow window the row that J and K reach is clear of the bars and of the headings that stay', async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 640 });
    await open(page, '/holdings');
    const rows = page.locator('main tbody tr'), count = await rows.count();
    for (const key of ['j', 'k']) for (let i = 0; i < count; i++) {
      await page.keyboard.press(key);
      expect(await row(page).evaluate(el => {
        const r = el.getBoundingClientRect(), top = Math.max(document.querySelector('header')!.getBoundingClientRect().bottom, el.closest('table')!.tHead!.getBoundingClientRect().bottom);
        return { under: r.top >= top - 1, above: r.bottom <= [...document.querySelectorAll('nav')].find(n => getComputedStyle(n).position === 'fixed')!.getBoundingClientRect().top + 1 };
      }), `${key}, step ${i + 1}`).toEqual({ under: true, above: true });
    }
  });

  test('Enter on a row opens its holding, and Esc goes back to the row', async ({ page }) => {
    for (const [path, ticker] of [['/holdings', 'KO'], ['/holdings/allocation?by=holding', 'KO'], ['/holdings/closed', 'DIS'], ['/performance/income', 'KO'], ['/performance/purchases', 'KO'], ['/performance/decisions', 'KO'], ['/markets?view=full', 'KO']]) {
      await open(page, path);
      const here = page.url();
      await reach(page, ticker);
      await page.keyboard.press('Enter');
      await expect(page, path).toHaveURL(at('/h/' + ticker));
      await expect(holding(page, /./)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(panel(page)).toHaveCount(0);
      expect(page.url()).toBe(here);
      await expect(row(page).getByRole('link').first()).toHaveText(ticker);      // a row of the watchlist leads to its holding as well
    }
  });

  test('Enter opens the holding also on the pages of targets and trades', async ({ page }) => {
    for (const path of ['/plan', '/ledger']) {
      await open(page, path);
      await reach(page, 'KO');
      await page.keyboard.press('Enter');
      await expect.soft(holding(page, 'Coca-Cola'), path).toBeVisible();
    }
  });

  test('a row that names the company behind a fund opens the fund, and the cash under the targets opens nothing', async ({ page }) => {
    await open(page, '/plan');
    await reach(page, 'TSLA');
    await page.keyboard.press('j');                       // the cash is no holding, so the last one is the end
    await expect(row(page)).toContainText('TSLA');
    await page.locator('main tfoot tr', { hasText: 'Cash to keep' }).getByRole('cell').first().click();
    await page.waitForTimeout(300);
    await expect(panel(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/plan\?/);
    await reach(page, 'DEMOEQ');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(at('/h/DEMOEQ.BKFUND'));
    await page.keyboard.press('Escape');
    await expect(row(page)).toContainText('DEMOEQ');
    await row(page).getByRole('cell').nth(1).click();      // and a click does the same
    await expect(page).toHaveURL(at('/h/DEMOEQ.BKFUND'));
  });

  test('a holding is open while its answer is on its way: J goes on to the next, and Esc goes back', async ({ page }) => {
    let go = () => {};
    const free = new Promise<void>(done => { go = done; });
    await page.route('**/api/holding?*', async route => { await free; await route.continue(); });
    await page.goto(MAIN + '/holdings');
    await expect(page.locator('main tbody tr')).toHaveCount(10);
    await page.locator('main tbody tr').first().getByRole('cell').nth(1).click();
    await expect(panel(page)).toBeFocused();
    const second = (await page.locator('main tbody tr [data-holding]').nth(1).getAttribute('data-holding'))!;
    await page.keyboard.press('j');
    await expect(page).toHaveURL(at('/h/' + second));
    go();
    await expect(holding(page, /./)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(row(page).locator(`[data-holding="${second}"]`)).toHaveCount(1);
  });

  test('when there is no answer for a holding, the panel says why', async ({ page }) => {
    await page.route('**/api/holding?*', route => route.fulfill({ json: { error: 'The Sheet could not be read' } }));
    await open(page, '/holdings?p=Growth');
    await reach(page, 'NVDA');
    await page.keyboard.press('Enter');
    await expect(panel(page)).toContainText('The Sheet could not be read');
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect(row(page)).toContainText('NVDA');
  });

  test('Enter and the dot act once when they are held down', async ({ page }) => {
    await noSearch(page);
    await open(page, '/holdings');
    const hold = async (key: string) => { await page.keyboard.down(key); await drawn(page); await page.keyboard.down(key); await page.keyboard.up(key); await drawn(page); };
    await hold('.');
    await expect.soft(eye(page), 'the dot').toHaveAttribute('aria-pressed', 'true', { timeout: 1000 });
    await reach(page, 'KO');
    await hold('Enter');
    await expect.soft(panel(page), 'Enter on a row').toHaveCount(1, { timeout: 1000 });
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect(row(page)).toContainText('KO');
    await ask(page, 'theme');
    await hold('Enter');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(layers(page), 'Enter in the palette, with the focus on a row before it').toHaveCount(0, { timeout: 1000 });
  });

  test('of the other keys only J and K go on when they are held down', async ({ page }) => {
    const hold = async (key: string) => { for (let i = 0; i < 5; i++) { await page.keyboard.down(key); await drawn(page); } await page.keyboard.up(key); };
    await open(page, '/ledger');
    const filter = page.getByRole('textbox', { name: 'Search transactions', exact: true }), rows = page.locator('main tbody tr'), all = await rows.count();
    await hold('/');
    await expect(filter).toBeFocused();
    await expect.soft(filter, 'the key that leads to the filter is not typed into it').toHaveValue('');
    await filter.fill('');
    await page.keyboard.type('//');
    await expect(filter, 'and can be typed there afterwards').toHaveValue('//');
    await filter.fill('');
    await expect(rows).toHaveCount(all);
    await page.keyboard.down('Control');
    await page.keyboard.down('k');
    await page.keyboard.up('Control');
    await expect(page.getByRole('combobox')).toBeFocused();
    await hold('k');
    await expect.soft(page.getByRole('combobox'), 'nor is the K of Ctrl K, when Ctrl is let go first').toHaveValue('');
    await open(page, '/performance');
    await hold(']');
    await expect.soft(page, 'one tab further').toHaveURL(at('/performance/risk'));
    await open(page, '/holdings');
    await hold('j');
    expect(await rows.evaluateAll(all => all.indexOf(document.activeElement as HTMLTableRowElement)), 'J').toBe(4);
  });

  test('Enter on a row with no holding does nothing, and on a symbol that was never held it opens the chart', async ({ page }) => {
    await open(page, '/holdings/allocation?by=holding');
    await reach(page, 'Cash');
    await silent(page, 'on the line of cash', ['Enter']);
    await open(page, '/performance');
    await reach(page, 'You');
    await silent(page, 'on a line of returns', ['Enter']);
    await open(page, '/markets?view=full&list=Watchlist');
    await reach(page, 'GC=F');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(at('/markets/chart/GC=F'));
    await expect(layers(page)).toHaveCount(0);
  });

  test('/ goes to the filter of the page, and what is typed there acts on nothing else', async ({ page }) => {
    for (const [path, name] of [['/ledger', 'Search transactions'], ['/performance/purchases', 'Search purchases']]) {
      await open(page, path);
      const filter = page.getByRole('textbox', { name, exact: true }), here = page.url();
      await page.keyboard.press('/');
      await expect(filter).toBeFocused();
      await expect(filter).toHaveValue('');
      await page.keyboard.type('ko');
      await expect(page.locator('main tbody tr').first()).toContainText('KO');
      await page.keyboard.type('gh.?[2/');
      await expect(filter).toHaveValue('kogh.?[2/');
      expect(page.url()).toBe(here);
      await expect(eye(page)).toHaveAttribute('aria-pressed', 'false');
      await expect(layers(page)).toHaveCount(0);
    }
  });

  test('. hides the amounts and shows them, ? lists every key, and Esc closes only what is on top', async ({ page }) => {
    await open(page, '/holdings');
    const value = page.locator('[data-fig="F028"][data-row="AAPL"]');
    await page.keyboard.press('.');
    await expect(value).toHaveText(/•••••/);
    await page.keyboard.press('.');
    await expect(value).toHaveText(/฿\d/);
    await page.keyboard.press('Shift+Slash');
    await expect(box(page)).toContainText('Keyboard shortcuts');
    await expect(box(page).locator('kbd')).toHaveText(['Ctrl K', 'G then H', 'G then R', 'G then O', 'G then P', 'G then L', 'G then M', 'G then T', '[ ]', '1 to 7', 'J K', 'Enter', 'Shift Enter', '/', '.', '?', 'Esc']);
    await ask(page);                                      // the palette over the list
    await page.keyboard.press('Escape');
    await expect(palette(page)).toHaveCount(0);
    await expect(box(page)).toContainText('Keyboard shortcuts');
    await page.keyboard.press('Escape');
    await expect(box(page)).toHaveCount(0);
    await account(page).click();                          // the palette over a menu
    await expect(layers(page)).toHaveCount(1);
    await ask(page);
    await page.keyboard.press('Escape');
    await expect(palette(page)).toHaveCount(0);
    await drawn(page);
    await expect(layers(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(layers(page)).toHaveCount(0);
    await expect(account(page)).toBeFocused();
  });

  test('the eye and an open menu have the colour of a button that is on', async ({ page }) => {
    await open(page, '/holdings');
    const on = await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: 'Holdings', exact: true }).evaluate(el => getComputedStyle(el).color);
    await expect(eye(page)).not.toHaveCSS('color', on);
    await page.keyboard.press('.');
    await expect.soft(eye(page)).toHaveCSS('color', on, { timeout: 1000 });
    await account(page).focus();
    await page.keyboard.press('Enter');
    await expect(account(page)).toHaveCSS('color', on, { timeout: 1000 });
  });

  test('none of them act under a window, a menu or the palette, with Ctrl, Alt or Cmd held, or in a field', async ({ page }) => {
    await open(page, '/performance/purchases');
    await expect(page.locator('main tbody tr').first()).toBeVisible();
    for (const held of ['Control+', 'Alt+', 'Meta+']) await silent(page, 'with a modifier held', SINGLE.filter(k => held === 'Alt+' || k !== 'k'), held);
    await account(page).click();
    await silent(page, 'under a menu');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+Slash');
    await expect(box(page)).toHaveCount(1);
    await silent(page, 'under the list of shortcuts');
    await page.keyboard.press('Escape');
    await ask(page);
    await silent(page, 'under the palette');
    await expect(field(page)).toHaveValue('jk[2/.?gh');
    await field(page).fill('');
    await page.keyboard.press('Tab');
    await expect(palette(page).getByRole('button', { name: 'Close' })).toBeFocused();
    await silent(page, 'under the palette, beside its field');
    await page.keyboard.press('Escape');
    await expect(palette(page)).toHaveCount(0);
    // All of the above would pass on a page where the keys never work.
    for (const [key, changes] of [['2', 'at'], ['j', 'focus'], ['.', 'amounts'], ['Shift+Slash', 'open']] as const) {
      const before = await state(page);
      await page.keyboard.press(key);
      await expect.poll(async () => (await state(page))[changes], key).not.toEqual(before[changes]);
    }
    await page.keyboard.press('Escape');
    await page.keyboard.type('gm');
    const lists = page.getByRole('combobox', { name: 'List', exact: true });
    await lists.focus();
    await silent(page, 'in a select', ['j', 'k', ']', '2', '.', 'Shift+Slash', 'g p']);
  });

  test('turned off under Account they do nothing, also after a reload, and Ctrl K still works', async ({ page }) => {
    await open(page, '/performance/purchases');
    const setting = page.getByRole('checkbox', { name: 'Single-key shortcuts' });
    await account(page).click();
    await setting.uncheck();
    await page.keyboard.press('Escape');
    await silent(page, 'when turned off');
    await page.reload();
    await shown(page);
    await silent(page, 'when turned off, after a reload');
    await ask(page);
    await page.keyboard.press('Escape');
    await expect(palette(page)).toHaveCount(0);
    await account(page).click();
    await expect(setting).not.toBeChecked();
    await setting.check();
    await page.keyboard.press('Escape');
    await page.keyboard.type('gh');
    await expect(page).toHaveURL(at('/'));
  });

  test('Enter and Space on a link or a button do what they always do', async ({ page }) => {
    await open(page, '/holdings');
    await eye(page).focus();
    await page.keyboard.press('Space');
    await expect(eye(page)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Enter');
    await expect(eye(page)).toHaveAttribute('aria-pressed', 'false');
    const first = page.locator('main tbody tr').first();
    await first.getByRole('link').focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(url => url.pathname.startsWith('/h/'));
    await expect(panel(page)).toHaveCount(1);
    await panel(page).getByRole('button', { name: 'Close' }).focus();
    await page.keyboard.press('Space');
    await expect(panel(page)).toHaveCount(0);
  });

  test('keys pressed quickly in a row each count, from where the one before led', async ({ page }) => {
    await open(page, '/');
    const quick = async (keys: string, path: string) => { await page.keyboard.type(keys); await expect(page).toHaveURL(at(path)); await drawn(page); await expect(page).toHaveURL(at(path)); };
    await quick('gp]][', '/performance/risk');
    await quick('ggo', '/holdings');
    await quick('gtgmgl]', '/plan/goal');
    await quick('gp152', '/performance');
    expect(said(page, 'r')).toBe('1M');
    await quick('go', '/holdings');
    await expect(page.locator('main tbody tr')).toHaveCount(10);
    await page.keyboard.type('...jjjk');
    await expect(page.locator('main tbody tr').nth(1)).toBeFocused();
    await expect(eye(page)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Shift+Slash');
    await page.keyboard.press('Escape');                  // the window is closed for the very next key
    await page.keyboard.press('k');
    await expect(page.locator('main tbody tr').first()).toBeFocused();
  });

  test('what a key does is there at once: nothing moves or fades', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.addInitScript(() => {
      const seen: string[] = [];
      Object.assign(window, { seen });
      for (const type of ['transitionrun', 'animationstart']) addEventListener(type, e => { const { propertyName, animationName } = e as TransitionEvent & AnimationEvent; seen.push(`${propertyName ?? animationName} of "${(e.target as Element).textContent!.slice(0, 30)}"`); }, true);
    });
    await open(page, '/performance');
    const moved = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen.splice(0));
    await moved();
    for (const key of ['2', ']', '[', 'j', '.', 'Shift+Slash', 'Escape', 'Control+k', 'Escape', 'g', 'o', 'j', 'Enter', 'Escape']) {
      await page.keyboard.press(key);
      await drawn(page);
      await drawn(page);
      expect.soft(await moved(), key).toEqual([]);
    }
  });
});

// ----- the Thai layout -----
const THAI: Record<string, string> = { KeyG: 'เ', KeyO: 'น', KeyJ: '่', KeyK: 'า', KeyS: 'ห', KeyZ: 'ผ', BracketRight: 'ล', BracketLeft: 'บ', Digit2: '/', Slash: 'ฝ', Period: 'ใ', Minus: 'ข', Equal: 'ช' };
const SHIFT = 8, CTRL = 2;
/** Presses keys by their place, on a keyboard that writes Thai. */
async function thai(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return async (codes: string, modifiers = 0) => {
    for (const code of codes.split(' ')) {
      const key = modifiers === SHIFT ? 'ฦ' : THAI[code];
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, modifiers, ...(modifiers === CTRL ? {} : { text: key }) });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, modifiers });
    }
  };
}
test('every key works by its place on a Thai keyboard', async ({ page }) => {
  await open(page, '/performance');
  await page.evaluate(() => { const seen: string[] = []; Object.assign(window, { seen }); addEventListener('keydown', e => seen.push(e.key), true); });
  const press = await thai(page);
  await press('Digit2');                                  // it types a slash there
  await expect.poll(() => said(page, 'r')).toBe('1M');
  await press('BracketRight');
  await expect(page).toHaveURL(at('/performance/risk'));
  await press('BracketLeft');
  await expect(page).toHaveURL(at('/performance'));
  await press('KeyG KeyO');
  await expect(page).toHaveURL(at('/holdings'));
  await expect(page.locator('main tbody tr')).toHaveCount(10);
  await press('KeyJ KeyJ KeyK');
  await expect(page.locator('main tbody tr').first()).toBeFocused();
  await press('Period');
  await expect(eye(page)).toHaveAttribute('aria-pressed', 'true');
  await press('Slash', SHIFT);
  await expect(box(page)).toContainText('Keyboard shortcuts');
  await page.keyboard.press('Escape');
  await press('KeyK', CTRL);
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.type('gt');
  const filter = page.getByRole('textbox', { name: 'Search transactions' });
  await expect(filter).toBeVisible();
  await press('Slash');
  await expect(filter).toBeFocused();
  await expect(filter).toHaveValue('');
  expect((await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).slice(0, 12)).toEqual(['/', 'ล', 'บ', 'เ', 'น', '่', '่', 'า', 'ใ', 'ฦ', 'Escape', 'า']);
});

// ----- the chart page -----
test.describe('on the chart page', () => {
  const search = (page: Page) => page.getByRole('combobox', { name: 'Search symbol' });

  test('the keys are the chart\'s own: a letter opens its search, and the app\'s single keys do nothing', async ({ page }) => {
    await open(page, '/markets/chart/SPY');
    await silent(page, 'on the chart page', ['[', ']', '2', '/', '.', 'Shift+Slash']);
    const here = page.url(), was = await width(page);
    await page.keyboard.type('gh');                       // for the app: Home
    await expect(search(page)).toBeFocused();
    await page.keyboard.type('+-.');                      // a field has the focus now, so the chart does not zoom
    await expect(search(page)).toHaveValue('gh+-.');
    expect(await width(page)).toBe(was);
    expect(page.url()).toBe(here);
    await ask(page);                                      // from inside a field as well
    await page.keyboard.press('Escape');
    await expect(search(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(search(page)).not.toBeFocused();
    await page.keyboard.press('j');
    await expect(search(page)).toBeFocused();
    await expect(search(page)).toHaveValue('j');
  });

  test('+ and - zoom, the arrows move the chart, Delete removes a drawing and Ctrl Z brings it back, but not from under the palette', async ({ page }) => {
    await open(page, '/markets/chart/SPY');
    const picture = async () => { await drawn(page); return page.locator('main canvas[role="img"]').evaluate(el => (el as HTMLCanvasElement).toDataURL()); };
    const drawings = () => page.evaluate(() => (JSON.parse(localStorage.getItem('vc.drawings') ?? '{}').SPY ?? []).length);
    const was = await width(page);
    for (const [key, way] of [['+', 1], ['-', 0], ['-', -1], ['=', 0]] as const) { await page.keyboard.press(key); expect(Math.sign(Math.round((await width(page) - was) * 100)), key).toBe(way); }
    const start = await picture();
    await page.keyboard.press('ArrowLeft');
    expect(await picture() === start, 'the left arrow moves the chart').toBe(false);
    await page.keyboard.press('ArrowRight');
    expect(await picture() === start, 'and the right arrow moves it back').toBe(true);
    await page.getByTitle(/^Horizontal line/).click();
    await page.locator('main canvas[role="img"]').click({ position: { x: 400, y: 200 } });
    expect(await drawings()).toBe(1);
    await ask(page, 'ab');
    for (const key of ['Backspace', 'Delete', 'Control+z', 'ArrowLeft']) await page.keyboard.press(key);
    await drawn(page);
    expect(await drawings()).toBe(1);
    await page.keyboard.press('Escape');
    await expect(palette(page)).toHaveCount(0);
    for (const [key, left] of [['Delete', 0], ['Control+z', 1], ['Meta+z', 0]] as const) { await page.keyboard.press(key); expect(await drawings(), key).toBe(left); }
  });

  test('they work by their place on a Thai keyboard as well', async ({ page }) => {
    await open(page, '/markets/chart/SPY');
    const press = await thai(page), drawings = () => page.evaluate(() => (JSON.parse(localStorage.getItem('vc.drawings') ?? '{}').SPY ?? []).length), was = await width(page);
    await press('Equal');
    expect.soft(await width(page), 'the key of +').toBeGreaterThan(was);
    await press('Minus Minus');
    expect.soft(await width(page), 'the key of -').toBeLessThan(was);
    await page.getByTitle(/^Horizontal line/).click();
    await page.locator('main canvas[role="img"]').click({ position: { x: 400, y: 200 } });
    await page.keyboard.press('Delete');
    expect(await drawings()).toBe(0);
    await press('KeyZ', CTRL);
    expect.soft(await drawings(), 'Ctrl and the key of Z').toBe(1);
    await press('KeyS');
    await expect(search(page)).toBeFocused({ timeout: 1000 });
  });

  test('"Open chart" in a holding closes it, also over the chart of that holding', async ({ page }) => {
    await open(page, '/markets/chart/NVDA');
    await ask(page, 'nvidia');
    await pick(page, /^NVDA NVIDIA$/);
    await expect(holding(page, 'NVIDIA')).toBeVisible();
    await panel(page).getByRole('link', { name: 'Open chart' }).first().click();
    await expect(page).toHaveURL(at('/markets/chart/NVDA'));
    await expect(panel(page)).toHaveCount(0);
  });

  test('its keys stay behind when the page is left, and the app has its own again', async ({ page }) => {
    await noSearch(page);
    await open(page, '/markets/chart/SPY');
    await page.keyboard.press('+');
    const was = await width(page);
    await ask(page, 'purchases');
    await pick(page, /^Purchases/);
    await expect(page.locator('main tbody tr').first()).toBeVisible();
    await page.keyboard.press('+');
    await page.keyboard.press('2');
    await expect.poll(() => said(page, 'r')).toBe('1M');
    await page.keyboard.press('j');
    await expect(row(page)).toHaveCount(1);
    expect(await width(page)).toBe(was);
    await page.keyboard.type('go');
    await expect(page).toHaveURL(at('/holdings'));
  });

  test('the chart has the keys only while nothing is over it', async ({ page }) => {
    await open(page, '/markets/chart/SPY');
    const trend = page.getByTitle(/^Trend line/), was = await width(page);
    await trend.click();
    await expect(trend).toHaveClass(/text-acc/);
    const still = async () => { await drawn(page); expect(await width(page)).toBe(was); await expect(trend).toHaveClass(/text-acc/); };
    await ask(page, 'g+-');
    await expect(field(page)).toHaveValue('g+-');
    await still();
    await page.keyboard.press('Escape');                  // it closes the palette, and does not put the tool away as well
    await expect(palette(page)).toHaveCount(0);
    await still();
    await page.getByTitle('What the chart shows, zoom and snapshot').click();
    await expect(layers(page)).toHaveCount(1);
    await page.keyboard.type('s+-');
    await expect(search(page)).not.toBeFocused();
    await still();
    await page.keyboard.press('Escape');
    await expect(layers(page)).toHaveCount(0);
    await still();
    await ask(page, 'nvidia');
    await expect(option(page, /^NVDA NVIDIA$/)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(holding(page, 'NVIDIA')).toBeVisible();   // a holding over the chart
    await page.keyboard.type('s+');
    await expect(search(page)).not.toBeFocused();
    await still();
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await still();
    await page.keyboard.press('Escape');
    await expect(trend).not.toHaveClass(/text-acc/);
    await page.keyboard.press('+');
    expect(await width(page)).toBeGreaterThan(was);
  });
});

test('with a holding open over a table without a period, the number keys and the palette leave its period alone', async ({ page }) => {
  const behind = () => page.evaluate(() => new URL((history.state as { behind?: string }).behind ?? location.href, location.origin).searchParams.get('r'));
  await open(page, '/holdings?view=table&r=1D');
  await page.keyboard.press('j'); await page.keyboard.press('Enter');
  await expect(panel(page)).toHaveCount(1);
  await page.keyboard.press('3');
  expect(await behind()).toBe('1D');
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('period');
  await expect(page.getByRole('option', { name: /^Period: / })).toHaveCount(0);
});
