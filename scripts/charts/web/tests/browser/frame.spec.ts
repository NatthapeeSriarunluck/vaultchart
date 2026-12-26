// The frame around every page, at every width: the navbar, the tabs, the phone's two bars, and what opens from them
// (docs/vaultchart/spec.md, 6.1 to 6.3 and 7.5 to 7.8). What is expected here is written out from the spec, not read from the app.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { USUAL, check } from './figures';
import { MAIN, expect, faint, open, section, setStored, shown, test, uncounted } from './support';

/** At each of the widths where one more item has room in the bar, and just below it. */
const WIDE = [1440, 1240, 1180, 1179, 1100, 1060, 1000, 980, 920, 919, 840, 839, 800, 720], PHONE = [719, 390, 360];
/** The navbar and its tabs, first to last, with the address of each page. Those of later phases are not there yet. */
const SECTIONS: Record<string, [tab: string, path: string][]> = {
  Home: [['Home', '/']],
  Reviews: [['Queue', '/reviews'], ['Every holding', '/reviews/all'], ['Calendar', '/reviews/calendar']],
  Holdings: [['Table', '/holdings'], ['Allocation', '/holdings/allocation'], ['Closed', '/holdings/closed']],
  Performance: [['Returns', '/performance'], ['Risk', '/performance/risk'], ['Income', '/performance/income'], ['Purchases', '/performance/purchases'], ['Decisions', '/performance/decisions']],
  Plan: [['Rebalance', '/plan'], ['Goal', '/plan/goal']],
  Markets: [['Watchlist', '/markets'], ['Chart', '/markets/chart']],
  Ledger: [['Transactions', '/ledger'], ['Data health', '/ledger/health'], ['Method', '/ledger/method']],
};
const NAMES = Object.keys(SECTIONS);
/** The pages with something on them that covers every portfolio, whichever is chosen. The chart page has its toolbar in the tabs' place. */
const EVERY = ['/reviews', '/reviews/all', '/reviews/calendar', '/performance/decisions', '/plan/goal', '/markets', '/ledger/health', '/ledger/method'];
const LONG = 'Dividend growers of Asia and Europe';

const banner = (page: Page) => page.getByRole('banner'), nav = (page: Page) => page.getByRole('navigation', { name: 'Main', exact: true }), tabs = (page: Page) => page.getByRole('navigation', { name: / pages$/ });
const picker = (page: Page) => page.getByTitle('Portfolio and currency', { exact: true }), fresh = (page: Page) => page.getByTitle('Where the figures come from', { exact: true }), account = (page: Page) => page.getByRole('button', { name: 'Account', exact: true });
const more = (page: Page) => nav(page).getByRole('button', { name: 'More', exact: true }), arrow = (page: Page) => page.getByRole('button', { name: 'Read the Sheet again', exact: true });
/** What is open: a menu, or a dialog. */
const layer = (page: Page) => page.locator('[data-layer], dialog[open]');
const size = (page: Page, width: number) => page.setViewportSize({ width, height: width < 720 ? 844 : 900 });
const box = async (what: Locator) => (await what.boundingBox())!;
const pick = async (page: Page, name: string) => { await picker(page).click(); await layer(page).getByRole('button', { name: new RegExp('^' + name) }).click(); };
/** What has just happened has reached the page and is drawn. */
const drawn = (page: Page) => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
/** How far the page scrolls sideways, which it never should. */
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** What is wrong with a bar: a control outside the window or the bar, one over another, words that are cut or on two lines. */
const faults = (bar: Locator) => bar.evaluate(bar => {
  const edge = bar.getBoundingClientRect(), wrong: string[] = [];
  const all = [...bar.querySelectorAll<HTMLElement>('a, button, input, select, [title]')].filter(e => e.checkVisibility() && !e.closest('[data-layer]') && !e.parentElement!.closest('a, button'))
    .map(e => ({ e, name: e.ariaLabel || e.innerText.trim(), at: e.getBoundingClientRect() })).sort((a, b) => a.at.left - b.at.left);
  all.forEach(({ e, name, at }, i) => {
    const say = (what: string) => wrong.push(`"${name}" ${what}`), before = all[i - 1];
    if (at.left < 0 || at.right > innerWidth) say(`goes from ${at.left} to ${at.right} in a window of ${innerWidth}`);
    if (at.top < edge.top || at.bottom > edge.bottom) say('stands out of the bar');
    if (before && at.left < before.at.right - 0.5) say(`lies over "${before.name}"`);
    for (const part of [e, ...e.querySelectorAll<HTMLElement>('*')]) if (part.clientWidth && part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).overflowX !== 'visible') say(getComputedStyle(part).textOverflow === 'ellipsis' ? `ends in "…" after ${Math.round(part.clientWidth)} px` : 'is cut');
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), range = document.createRange();
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      range.selectNodeContents(n);
      const lines = [...range.getClientRects()].filter(r => r.width);
      if (new Set(lines.map(r => Math.round(r.top))).size > 1) say('is on more than one line');
      if (lines.some(r => r.right > at.right + 0.5) && getComputedStyle(n.parentElement!).textOverflow !== 'ellipsis') say('is wider than its place');
    }
  });
  return wrong;
});
/** The controls in `where` that are smaller than a fingertip. A box to tick counts with its words. */
const small = (where: Locator) => where.evaluate(where => [...where.querySelectorAll<HTMLElement>('a, button, input, select, [role="option"]')].filter(e => e.checkVisibility())
  .map(e => ({ name: e.ariaLabel || e.innerText.trim() || e.closest('label')?.innerText.trim(), at: (e.closest('label') ?? e).getBoundingClientRect() })).filter(({ at }) => at.width < 43.99 || at.height < 43.99)
  .map(({ name, at }) => `${name}: ${Math.round(at.width)} by ${Math.round(at.height)}`));

/** Holds back the answers to the requests `which` picks, until `go` is called. */
async function hold(page: Page, which: (url: URL) => boolean) {
  let go = () => {}, asked = () => {};
  const free = new Promise<void>(done => { go = done; }), started = new Promise<void>(done => { asked = done; });
  await page.route(which, async route => { const answer = await route.fetch(); asked(); await free; await route.fulfill({ response: answer }); });
  return { go, started };
}
const portfolio = (p?: string, base?: string) => (url: URL) => url.pathname === '/api/portfolio' && (!p || url.searchParams.get('p') === p) && (!base || url.searchParams.get('base') === base);
/** Gives the portfolio "World index" another name, as the Sheet can. */
const rename = (page: Page) => page.route(url => url.pathname.startsWith('/api/') && url.pathname !== '/api/logo', async route => {
  const url = new URL(route.request().url());
  if (url.searchParams.get('p') === LONG) url.searchParams.set('p', 'World index');
  const answer = await route.fetch({ url: url.href });
  await route.fulfill({ response: answer, body: (await answer.text()).replaceAll('World index', LONG) });
});

// ----- the navbar -----
for (const [what, kept, long] of [
  ['as it usually is', {}, false], ['with the longest name of the fixture and the FIFO chip', { 'last.portfolio': 'World index', costBasis: 'fifo' }, false], ['with a name longer than its place and the FIFO chip', { 'last.portfolio': LONG, costBasis: 'fifo' }, true],
] as const) test(`${what}, the navbar is one line of 64 px, and of 52 px on a phone, with nothing cut or covered`, async ({ page }) => {
  if (long) await rename(page);
  await setStored(page, kept);
  await open(page, '/performance');
  const p = 'last.portfolio' in kept ? kept['last.portfolio'] : 'Total';
  await expect(picker(page)).toHaveText(`${p}· THB`);
  await expect(banner(page).getByText('FIFO', { exact: true })).toHaveCount('costBasis' in kept ? 1 : 0);
  await expect(banner(page).getByRole('button', { name: 'Search', exact: true })).toHaveText(/^Search(⌘|Ctrl )K$/);
  for (const width of [...WIDE, ...PHONE]) {
    await size(page, width);
    // The name of a portfolio may end in "…" where the bar is full, with enough of it left to know it by: the whole of it is in the list.
    // The currency beside it is always there.
    const wrong = await faults(banner(page)), ends = wrong.filter(f => / ends in "…" after /.test(f)), full = long || p !== 'Total' && width >= 720 && width < 1000;
    expect.soft(full ? wrong.filter(f => !ends.includes(f)) : wrong, `${width} px: what is wrong with the bar`).toEqual([]);
    expect.soft(ends.map(f => Number(f.match(/(\d+) px$/)![1])).filter(px => px < 36), `${width} px: how much is left of a name that is cut`).toEqual([]);
    expect.soft(await picker(page).getByText('· THB', { exact: true }).evaluate(ccy => ccy.scrollWidth <= ccy.clientWidth && ccy.getBoundingClientRect().right <= ccy.closest('button')!.getBoundingClientRect().right), `${width} px: the currency is whole`).toBe(true);
    expect.soft((await box(banner(page))).height, `${width} px: the height of the bar`).toBe(width < 720 ? 52 : 64);
    expect.soft((await box(tabs(page).locator('..'))).height, `${width} px: the height of the tabs`).toBe(44);
    expect.soft(await faults(tabs(page)), `${width} px: what is wrong with the tabs`).toEqual([]);
    expect.soft(await sideways(page), `${width} px: how far the page scrolls sideways`).toBe(0);
  }
  await picker(page).click();
  await expect(layer(page).getByRole('button', { name: new RegExp('^' + p) })).toBeVisible();
  expect(await faults(layer(page).getByRole('group', { name: 'Portfolio', exact: true })), 'the list has every name in full').toEqual([]);
});

test('each of the seven sections is in the navbar or in "More", from the right first, and opens from there', async ({ page }) => {
  await open(page, '/');
  for (const width of WIDE) {
    await size(page, width);
    const inBar = uncounted(await nav(page).getByRole('link').allInnerTexts()), all = inBar.length === 7;
    expect.soft(inBar, `${width} px: in the bar`).toEqual(NAMES.slice(0, inBar.length));
    if (width > 1180) expect.soft(inBar.length, `${width} px has room for all`).toBe(7);
    expect.soft(await more(page).count(), `${width} px: "More" is there when it is needed`).toBe(all ? 0 : 1);
    if (all) continue;
    await more(page).click();
    expect.soft(await layer(page).getByRole('link').allInnerTexts(), `${width} px: in "More"`).toEqual(NAMES.slice(inBar.length));
    await page.keyboard.press('Escape');
    await expect(layer(page)).toHaveCount(0);
  }
  await more(page).click();
  await layer(page).getByRole('link', { name: 'Ledger' }).click();
  await expect(page).toHaveURL(/\/ledger\?/);
  await expect(layer(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Vaultchart, home' }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
});

test('"More" looks chosen while the open page is one of those in it, and only then', async ({ page }) => {
  for (const [path, name] of [['/ledger', 'Ledger'], ['/markets', 'Markets'], ['/plan', 'Plan'], ['/holdings', 'Holdings']]) {
    await open(page, path);
    for (const width of WIDE.filter(width => width < 1180)) {
      await size(page, width);
      const look = (what: Locator) => what.evaluate(el => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]), chosen = await look(nav(page).locator('a[aria-current="page"]'));      // what the item looks like in the bar
      if (uncounted(await nav(page).getByRole('link').allInnerTexts()).includes(name)) expect.soft(await look(more(page)), `${path} at ${width} px, in the bar`).not.toEqual(chosen);
      else expect.soft(await look(more(page)), `${path} at ${width} px, in "More"`).toEqual(chosen);
    }
  }
});

test('what opens from the bars is inside the window at every width', async ({ page }) => {
  await open(page, '/ledger/method');
  for (const width of [...WIDE, ...PHONE]) {
    await size(page, width);
    for (const [name, button] of [['More', more(page)], ['the picker', picker(page)], ['where the figures come from', fresh(page)], ['the account', account(page)]] as const) {
      if (!await button.count()) continue;
      await button.click();
      const at = await box(layer(page)), tall = page.viewportSize()!.height;
      expect.soft([at.x < 0, at.y < 0, at.x + at.width > width, at.y + at.height > tall], `${width} px: ${name} goes from ${at.x} to ${at.x + at.width}, down to ${at.y + at.height}`).toEqual([false, false, false, false]);
      await page.keyboard.press('Escape');
      await expect(layer(page)).toHaveCount(0);
    }
  }
});

test('the options of the chart open inside the window, also where its toolbar has two lines', async ({ page }) => {
  await open(page, '/markets/chart/KO');
  const options = page.getByTitle('What the chart shows, zoom and snapshot', { exact: true });
  for (const width of [...WIDE, 950, 850]) {
    await size(page, width);
    await options.click();
    const at = await box(layer(page));
    expect.soft([at.x < 0, at.x + at.width > width], `${width} px: they go from ${at.x} to ${at.x + at.width}`).toEqual([false, false]);
    await page.keyboard.press('Escape');
    await expect(layer(page)).toHaveCount(0);
  }
});

test('in a low window what opens starts at its top, and everything in it can be scrolled to and pressed', async ({ page }) => {
  await open(page, '/ledger/method');
  for (const [width, height] of [[844, 390], [667, 375], [360, 640]]) {
    await page.setViewportSize({ width, height });
    for (const [name, button] of [['More', more(page)], ['the picker', picker(page)], ['where the figures come from', fresh(page)], ['the account', account(page)]] as const) {
      if (!await button.count()) continue;
      await button.click();
      if (name === 'where the figures come from') await expect(layer(page).getByRole('listitem').first()).toBeVisible();
      expect.soft(await layer(page).evaluate(what => what.scrollTop), `${width} by ${height}: how far down ${name} opens`).toBe(0);
      const covered = await layer(page).evaluate(what => [...what.querySelectorAll<HTMLElement>('a, button, input')].filter(e => e.checkVisibility()).filter(e => {
        e.scrollIntoView({ block: 'nearest' });
        const at = e.getBoundingClientRect();
        return ![.1, .5, .9].every(y => e.contains(document.elementFromPoint(at.left + at.width / 2, at.top + at.height * y)));
      }).map(e => e.innerText.trim() || e.ariaLabel || e.closest('label')?.innerText));
      expect.soft(covered, `${width} by ${height}: what one cannot get at in ${name}`).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(layer(page)).toHaveCount(0);
    }
  }
});

test('a menu whose button goes when the window gets another width does not keep the keys', async ({ page }) => {
  for (const [name, from, to, button] of [['More', 1000, 1300, more], ['the account', 800, 600, account]] as const) for (const key of ['Tab', 'BracketLeft']) {
    await size(page, from);
    await open(page, '/ledger/method');
    await button(page).click();
    await expect(layer(page)).toBeVisible();
    await size(page, to);
    await expect(button(page)).toHaveCount(0);
    await drawn(page);                                           // the page is told of its new width when it is next drawn
    await page.keyboard.press(key);
    if (key === 'Tab') expect.soft(await page.evaluate(() => document.activeElement!.tagName), `${name}: Tab goes on to something`).toMatch(/^(A|BUTTON)$/);
    else await expect.soft(page, `${name}: [ goes to the tab before`).toHaveURL(/\/ledger\/health\?/, { timeout: 1000 });
  }
});

test('a press beside a menu closes it, and one on another menu opens that one alone', async ({ page }) => {
  await open(page, '/ledger/method');
  for (const width of [1440, 390]) {
    await size(page, width);
    await picker(page).click();
    await expect(layer(page)).toContainText('Cash belongs to the Total only');
    await fresh(page).click();
    await expect(layer(page)).toHaveCount(1);
    await expect(layer(page)).toContainText('Where the figures come from');
    await page.mouse.click(width / 2, 700);
    await expect(layer(page)).toHaveCount(0);
  }
});

test('a press that begins in a window and ends beside it leaves the window open', async ({ page }) => {
  // As when one marks a figure or what one has typed, and lets go too far to the left.
  await open(page, '/holdings');
  for (const { name, from } of OPENS.filter(o => o.name === 'the palette')) {
    await from(page).click();
    await shown(page);
    const at = await box(layer(page));
    await page.mouse.move(at.x + 60, at.y + 25);
    await page.mouse.down();
    await page.mouse.move(at.x - 60, at.y + 25, { steps: 4 });
    await page.mouse.up();
    await drawn(page);
    await expect.soft(layer(page), name).toHaveCount(1, { timeout: 500 });
    if (await layer(page).count()) await page.mouse.click(at.x - 60, at.y + 25);
    await expect(layer(page), `${name}, after a press beside it`).toHaveCount(0);
  }
});

test('the search gives the focus back when Back closes it, and Enter held on its button only opens it', async ({ page }) => {
  await open(page, '/holdings');
  const search = banner(page).getByRole('button', { name: 'Search', exact: true });
  await search.focus();
  await page.keyboard.down('Enter');
  await expect(page.getByRole('combobox', { name: /^Search holdings/ })).toBeFocused();
  for (let i = 0; i < 3; i++) { await page.keyboard.down('Enter'); await drawn(page); }
  await page.keyboard.up('Enter');
  await expect(page.getByRole('combobox', { name: /^Search holdings/ })).toBeFocused();
  await expect(page).toHaveURL(/\/holdings\b/);
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Allocation', exact: true }).first().click();
  await shown(page);
  await search.click();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(search).toBeFocused();
});

test('when the code of the palette does not come, one is told so where one looks', async ({ browser }) => {
  // In a context of its own: the `page` of the other tests takes the browser's word for the missing file as a fault of the app.
  const context = await browser.newContext(), page = await context.newPage();
  await context.route(url => url.origin !== new URL(MAIN).origin || url.pathname === '/auth/me', route => route.abort());
  await context.route(/\/assets\/Palette-/, route => route.abort());
  await open(page, '/holdings');
  await banner(page).getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('newer version');
  await expect(page.getByRole('alert').getByRole('button', { name: 'Load the app again' })).toBeInViewport({ ratio: 1, timeout: 1000 });
  await expect(page.locator('main table').first()).toBeVisible();      // the rest of the app stands
  await context.close();
});

test('a page that the browser brings back from memory shows nothing until it is loaded again', async ({ page }) => {
  await open(page, '/holdings');
  const loaded = page.waitForEvent('load');
  expect(await page.evaluate(() => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); return document.querySelector('main')!.checkVisibility(); })).toBe(false);
  await loaded;
  await expect(page.locator('main table').first()).toBeVisible();
});

test('"Load the app again" does not wait for a connection that never answers', async ({ browser }) => {
  const context = await browser.newContext(), page = await context.newPage();
  await context.route(url => url.origin !== new URL(MAIN).origin || url.pathname === '/auth/me', route => route.abort());
  await context.route(/\/assets\/Palette-/, route => route.abort());
  await open(page, '/holdings');
  await banner(page).getByRole('button', { name: 'Search', exact: true }).click();
  const again = page.getByRole('alert').getByRole('button', { name: 'Load the app again' });
  await expect(again).toBeVisible();
  await context.route('**/assets/*.js', () => {});                       // no answer at all
  const asked = page.waitForRequest(r => r.isNavigationRequest(), { timeout: 8000 });
  await again.click();
  await asked;
  await context.close();
});

test('"Load the app again" replaces a wrong answer that the browser kept', async ({ browser }) => {
  // A server of its own, because the browser keeps nothing that a test answers through `route`. The first answer for the page's code is "not found", to be kept for a year.
  let wrong = 0;
  const between = createServer(async (request, response) => {
    if (/^\/assets\/Risk-/.test(request.url!) && !wrong++) return response.writeHead(404, { 'Cache-Control': 'max-age=31536000, immutable' }).end();
    const answer = await fetch(MAIN + request.url);
    response.writeHead(answer.status, { 'Content-Type': answer.headers.get('content-type')!, 'Cache-Control': answer.headers.get('cache-control')! }).end(Buffer.from(await answer.arrayBuffer()));
  });
  await new Promise<void>(ready => between.listen(0, '127.0.0.1', ready));
  const context = await browser.newContext(), page = await context.newPage();
  const address = `http://127.0.0.1:${(between.address() as AddressInfo).port}/performance/risk`, alert = page.getByRole('alert').filter({ hasText: 'newer version' });
  await page.goto(address);
  await expect(alert).toBeVisible();
  await page.goto(address);
  await expect(alert).toBeVisible();                                      // the server has the file, the browser does not ask
  expect(wrong).toBe(1);
  await alert.getByRole('button', { name: 'Load the app again' }).click();
  await expect(page.locator('main [data-fig]').first()).toBeVisible();
  await context.close();
  between.close();
});

test('the navbar stays on top when the page scrolls, and so do both bars on a phone', async ({ page }) => {
  await open(page, '/performance');
  for (const width of [1440, 390]) {
    await size(page, width);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300);
    const bars = [banner(page), ...width < 720 ? [nav(page)] : []], ends = [(await box(bars[0])).y, bars[1] ? (b => b.y + b.height)(await box(bars[1])) : 844];
    expect(ends, `${width} px`).toEqual([0, 844]);
    for (const bar of bars) expect(await bar.evaluate(bar => { const b = bar.getBoundingClientRect(); return [.02, .5, .98].every(x => bar.contains(document.elementFromPoint(b.left + b.width * x, b.top + b.height / 2))); }), `${width} px: nothing lies over it`).toBe(true);
  }
});

// ----- the tabs and the page under them -----
/** The lowest edge of anything that can be read or pressed on the page, as far as its own strip shows it. */
const lowest = (page: Page) => page.locator('main').evaluate(main => Math.max(...[...main.querySelectorAll('*')]
  .filter(e => e.checkVisibility() && (e.matches('a, button, input, select, img, svg, canvas') || [...e.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim())))
  .map(e => { let at = e.getBoundingClientRect().bottom; for (let up = e.parentElement; up && up !== main; up = up.parentElement) if (getComputedStyle(up).overflowY !== 'visible') at = Math.min(at, up.getBoundingClientRect().bottom); return at; })));

for (const [name, pages] of Object.entries(SECTIONS)) test(`${name}: every page has one heading, the tabs of its section, and says so when it covers every portfolio, at 390 and at 1440 px`, async ({ page }) => {
  await setStored(page, { 'last.portfolio': 'Quality' });
  for (const [tab, path] of pages) {
    if (path === '/markets/chart') continue;
    await size(page, 390);
    await open(page, path);
    for (const width of [390, 1440]) {
      await size(page, width);
      const phone = width < 720, where = `${path} at ${width} px`, heading = page.getByRole('heading', { level: 1 }), row = tabs(page);
      expect.soft(await heading.count(), `${where}: headings of the page`).toBe(1);
      expect.soft(await page.title(), `${where}: the title is the heading`).toBe(`${await heading.innerText()} · Vaultchart`);
      expect.soft(await row.getByRole('link').allInnerTexts(), `${where}: tabs`).toEqual(pages.length > 1 ? pages.map(([t]) => t) : []);
      if (pages.length > 1) expect.soft(await row.locator('[aria-current="page"]').allInnerTexts(), `${where}: the tab one is on`).toEqual([tab]);
      if (!phone) expect.soft(uncounted(await nav(page).locator('[aria-current="page"]').allInnerTexts()), `${where}: the section one is in`).toEqual([name]);
      expect.soft([(await box(banner(page))).height, pages.length > 1 ? (await box(row)).height : 44], `${where}: the heights of the bar and of the tabs`).toEqual([phone ? 52 : 64, 44]);
      await expect.soft(page.getByText('Covers every portfolio').filter({ visible: true }), `${where}: whether it says that it covers every portfolio`).toHaveCount(EVERY.includes(path) ? 1 : 0, { timeout: 1000 });
      expect.soft(await sideways(page), `${where}: how far it scrolls sideways`).toBe(0);
      if (!phone) continue;
      if (pages.length > 1) expect.soft((await box(heading)).y, `${where}: the tabs are under the heading`).toBeLessThan((await box(row)).y);
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      expect.soft(await lowest(page), `${where}: the end of the page is not under the bottom bar`).toBeLessThanOrEqual((await box(nav(page))).y);
    }
  }
});

test('the chart page has its heading as well, and its own toolbar in place of the tabs', async ({ page }) => {
  await open(page, '/markets/chart/KO');
  await expect(tabs(page)).toHaveCount(0);
  await expect(page.locator('main').getByRole('group', { name: 'Interval', exact: true })).toBeVisible();
  expect((await box(banner(page))).height).toBe(64);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1, { timeout: 2000 });
});

test('the tab one is on is scrolled into view', async ({ page }) => {
  await size(page, 240);                                          // no phone is this narrow; one with large letters is as short of room
  const row = tabs(page), inside = async (name: string) => { const tab = await box(row.getByRole('link', { name, exact: true })), at = await box(row); return tab.x >= at.x - 0.5 && tab.x + tab.width <= at.x + at.width + 0.5; };
  await open(page, '/performance/purchases');
  expect(await row.evaluate(row => row.scrollWidth - row.clientWidth), 'there is something to scroll').toBeGreaterThan(20);
  expect(await inside('Purchases')).toBe(true);
  expect(await inside('Returns')).toBe(false);
  await page.keyboard.press('BracketLeft');
  await page.keyboard.press('BracketLeft');
  await page.keyboard.press('BracketLeft');
  await expect(row.locator('[aria-current="page"]')).toHaveText('Returns');
  expect(await inside('Returns')).toBe(true);
});

// ----- the phone -----
test('on a phone five places stand at the bottom, and "More" has the others with the theme and the account', async ({ page }) => {
  await page.route(url => url.pathname === '/auth/me', route => route.fulfill({ json: { email: 'demo@example.com' } }));
  await size(page, 390);
  await open(page, '/');
  for (const width of PHONE) {
    await size(page, width);
    expect(uncounted(await nav(page).getByRole('link').or(nav(page).getByRole('button')).allInnerTexts()), `${width} px`).toEqual(['Home', 'Reviews', 'Holdings', 'Performance', 'More']);
    const at = await box(nav(page));
    expect([at.x, at.width, at.y + at.height], `${width} px: from side to side, at the very bottom`).toEqual([0, width, 844]);
    await more(page).click();
    const sheet = layer(page);
    for (const name of ['Plan', 'Markets', 'Ledger']) await expect(sheet.getByText(name, { exact: true })).toBeVisible();
    expect(await sheet.getByRole('link').allInnerTexts()).toEqual([...['Plan', 'Markets', 'Ledger'].flatMap(name => SECTIONS[name].map(([tab]) => tab)), 'Year in review 2026', 'Sign out']);
    for (const control of [sheet.getByRole('button', { name: 'Switch theme' }), sheet.getByRole('group', { name: 'Cost basis', exact: true }), sheet.getByRole('checkbox', { name: 'Single-key shortcuts' }), sheet.getByRole('button', { name: 'Keyboard shortcuts' })]) await expect(control).toBeVisible();
    await expect(sheet).toContainText('Signed in as demo@example.com');
    const across = await box(sheet);
    expect([across.x < 0, across.x + across.width > width, await sheet.evaluate(s => s.scrollWidth > s.clientWidth)], `${width} px: the sheet fits`).toEqual([false, false, false]);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  }
  const look = () => page.evaluate(() => document.documentElement.dataset.theme);
  expect(await look()).toBe('dark');
  await more(page).click();
  await layer(page).getByRole('button', { name: 'Switch theme' }).click();
  expect(await look()).toBe('light');
  await layer(page).getByRole('link', { name: 'Data health' }).click();
  await expect(page).toHaveURL(/\/ledger\/health\?/);
  await expect(layer(page)).toHaveCount(0);
  await banner(page).getByRole('button', { name: 'Search', exact: true }).click();      // over the whole window
  expect(await box(layer(page))).toEqual({ x: 0, y: 0, width: 360, height: 844 });
});

test('the top bar of a phone has four controls, and everything to tap in the bars and the tabs is at least 44 px', async ({ page }) => {
  await size(page, 360);
  await open(page, '/performance');
  await expect(banner(page).getByRole('button').filter({ visible: true })).toHaveCount(4);
  for (const [i, name] of ['Total · THB', 'Search', 'Hide amounts', /^Sheet to 18 May/].entries()) await expect(banner(page).getByRole('button').filter({ visible: true }).nth(i)).toHaveAccessibleName(name);
  await expect(banner(page).getByRole('link').filter({ visible: true })).toHaveCount(0);
  for (const [name, bar] of [['the top bar', banner(page)], ['the bottom bar', nav(page)], ['the tabs', tabs(page)]] as const) expect.soft(await small(bar), name).toEqual([]);
});

test('on a phone everything to tap in what opens from the bars is at least 44 px', async ({ page }) => {
  await size(page, 360);
  await open(page, '/ledger/method');
  for (const [name, button] of [['the picker', picker(page)], ['where the figures come from', fresh(page)], ['More', more(page)], ['the palette', banner(page).getByRole('button', { name: 'Search', exact: true })]] as const) {
    await button.click();
    await expect(layer(page)).toBeVisible();
    expect.soft(await small(layer(page)), name).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(layer(page)).toHaveCount(0);
  }
});

test('on a phone everything to tap in the bar of the chart page is at least 44 px', async ({ page }) => {
  await size(page, 390);
  await open(page, '/markets/chart/KO');
  expect(await small(page.getByRole('button', { name: 'Back', exact: true }).locator('..'))).toEqual([]);
});

test('on a phone the chart page has a slim bar in place of the two, and Back goes where one was', async ({ page }) => {
  await size(page, 390);
  await open(page, '/holdings?p=Quality&sort=ticker');
  const from = page.url(), back = page.getByRole('button', { name: 'Back', exact: true });
  await expect(back).toHaveCount(0);
  await page.locator('main table').getByRole('link', { name: 'KO', exact: true }).click();
  await page.locator('[data-panel]').getByRole('link', { name: 'Open chart' }).first().click();
  await expect(page).toHaveURL(/\/markets\/chart\/KO\?/);
  await expect(back).toBeVisible();
  for (const bar of [banner(page), nav(page)]) await expect(bar).toHaveCount(0);
  const foot = await box(page.locator('main footer'));
  expect(foot.y + foot.height, 'the chart has the room of the bar').toBe(844);
  const slim = await box(back.locator('..')), interval = page.getByRole('combobox', { name: 'Interval', exact: true });
  expect([slim.x, slim.y, slim.width]).toEqual([0, 0, 390]);
  expect(await faults(back.locator('..'))).toEqual([]);
  await expect(page.getByRole('combobox', { name: 'Search symbol' })).toBeVisible();
  await expect(page.locator('main').getByText('KO', { exact: true }).first()).toBeVisible();      // which one it is
  await interval.selectOption({ label: '1h' });
  await expect(page).toHaveURL(/i=1h/);
  expect(await sideways(page)).toBe(0);
  await back.click();
  await expect(page).toHaveURL(/\/h\/KO\?/);
  await back.click();
  await expect(page).toHaveURL(from);
  for (const bar of [banner(page), nav(page)]) await expect(bar).toBeVisible();
});

test('Back from a chart that was opened by its address leads to the watchlist', async ({ page }) => {
  await size(page, 390);
  await open(page, '/markets/chart/KO');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/markets\?/);
  await expect(page.getByRole('heading', { name: 'Watchlist', level: 1 })).toBeVisible();
});

// ----- the picker and the account -----
test('the picker lists the Total, each portfolio with its number of holdings, then the currency', async ({ page }) => {
  await open(page, '/holdings');
  await expect(picker(page)).toHaveText('Total· THB');
  await picker(page).click();
  const list = layer(page).getByRole('group', { name: 'Portfolio', exact: true }), money = layer(page).getByRole('group', { name: 'Currency', exact: true });
  expect((await list.getByRole('button').allInnerTexts()).map(text => text.replace(/\s+/g, ' '))).toEqual(['Total 9 holdings', 'Quality 4 holdings', 'Growth 2 holdings', 'World index 2 holdings', 'Bitcoin 1 holding']);
  expect(await money.getByRole('button').allInnerTexts()).toEqual(['THB', 'USD']);
  expect((await box(list)).y).toBeLessThan((await box(money)).y);
  await expect(layer(page)).toContainText('Cash belongs to the Total only');
  await expect(layer(page).locator('[aria-pressed="true"]')).toHaveText([/^Total/, 'THB']);
  await list.getByRole('button', { name: /^Quality/ }).click();
  await expect(layer(page)).toHaveCount(0);
  await expect(picker(page)).toHaveText('Quality· THB');
  await expect(page).toHaveURL(/[?&]p=Quality(&|$)/);
  await picker(page).click();
  await money.getByRole('button', { name: 'USD' }).click();
  await expect(picker(page)).toHaveText('Quality· USD');
  await shown(page);
  expect((await check(page, { base: 'USD', basis: 'average', p: 'Quality' })).wrong).toEqual([]);
  expect(page.url()).not.toMatch(/USD|THB|average/);             // a copied link changes nobody's currency
  await page.reload();
  await expect(picker(page)).toHaveText('Quality· USD');
});

test('where there is no page the picker works as well, and the way Home takes the choice along', async ({ page }) => {
  await open(page, '/nowhere');
  await expect(page.getByRole('heading', { name: 'Nothing here' })).toBeVisible();
  await expect(picker(page)).toHaveText('Total· THB');
  await pick(page, 'Quality');
  await expect.soft(picker(page)).toHaveText('Quality· THB', { timeout: 1000 });
  await page.getByRole('link', { name: 'Go to Home' }).click();
  await shown(page);
  await expect.soft(picker(page)).toHaveText('Quality· THB', { timeout: 1000 });
});

test('the FIFO chip shows only while the cost basis is first in, first out', async ({ page }) => {
  await open(page, '/ledger/method');
  const chip = banner(page).getByText('FIFO', { exact: true });
  for (const width of [1440, 390]) {
    await size(page, width);
    await expect(chip).toHaveCount(0);
    await (width < 720 ? more(page) : account(page)).click();
    const basis = layer(page).getByRole('group', { name: 'Cost basis', exact: true });
    await basis.getByRole('button', { name: 'First in, first out' }).click();
    await expect(chip).toBeVisible();
    await page.keyboard.press('Escape');
    await chip.click();
    await expect(banner(page).getByRole('group', { name: 'Cost basis' })).toHaveText(new RegExp(`first in, first out.*under ${width < 720 ? 'More' : 'Account'}\\.$`, 's'), { useInnerText: true });
    await page.keyboard.press('Escape');
    await (width < 720 ? more(page) : account(page)).click();
    expect((await box(chip)).x - (b => b.x + b.width)(await box(picker(page))), 'beside the picker').toBeLessThan(12);
    await basis.getByRole('button', { name: 'Average' }).click();
    await expect(chip).toHaveCount(0);
    await page.keyboard.press('Escape');
  }
});

test('the account menu has the cost basis, the shortcuts and the way out, and the theme is a button beside it', async ({ page }) => {
  await page.route(url => url.pathname === '/auth/me', route => route.fulfill({ json: { email: 'demo@example.com' } }));
  await open(page, '/ledger/method');
  await expect(account(page)).toHaveText('d');                   // the first letter, drawn as a capital
  await account(page).click();
  await expect(layer(page).getByRole('group', { name: 'Cost basis', exact: true })).toBeVisible();
  await expect(layer(page).getByRole('checkbox', { name: 'Single-key shortcuts' })).toBeChecked();
  await expect(layer(page)).toContainText('Signed in as demo@example.com');
  await expect(layer(page).getByRole('link', { name: 'Sign out' })).toHaveAttribute('href', '/auth/logout');
  await layer(page).getByRole('button', { name: 'Keyboard shortcuts' }).click();
  await expect(page.locator('dialog[open]')).toContainText('Search holdings, symbols, pages and actions');
  await expect(page.locator('[data-layer]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await banner(page).getByRole('button', { name: 'Switch theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('a page that covers every portfolio keeps the Total\'s figures, and the choice is kept for the others', async ({ page }) => {
  await open(page, '/plan/goal');
  await pick(page, 'Quality');                                   // on such a page, for the next one
  await shown(page);
  await expect(picker(page)).toHaveText('Quality· THB');
  const wrong = async (p: string) => { await expect(page.locator('main [data-raw]').nth(5)).toBeVisible(); await shown(page); return (await check(page, { ...USUAL, p })).wrong; };
  expect.soft(await wrong('Total'), 'the goal').toEqual([]);
  for (const [name, tab, p] of [['Reviews', '', 'Total'], ['Holdings', '', 'Quality'], ['Markets', '', 'Total'], ['Performance', '', 'Quality'], ['Plan', 'Goal', 'Total'], ['Home', '', 'Quality']]) {
    await nav(page).getByRole('link', { name: section(name) }).click();
    if (tab) await tabs(page).getByRole('link', { name: tab, exact: true }).click();
    await expect(page).toHaveURL(/[?&]p=Quality(&|$)/);
    await expect(picker(page)).toHaveText('Quality· THB');
    expect.soft(await wrong(p), `${name} ${tab}`).toEqual([]);
  }
});

// ----- how fresh the figures are -----
/** Grey or amber, by the colour itself. */
const dot = (page: Page) => fresh(page).locator('i').evaluate(dot => {
  const [r, g, b] = getComputedStyle(dot).backgroundColor.match(/[\d.]+/g)!.map(Number), most = Math.max(r, g, b), spread = (most - Math.min(r, g, b)) / most;
  return spread < 0.35 ? 'grey' : r > g && g > b && spread > 0.5 ? 'amber' : `rgb(${r}, ${g}, ${b})`;
});
type Said = { sheet: object; holdings: { ticker: string }[] };
/** Everything that makes the figures old, as the server says it, and what the popover says of it. */
const LATE: [what: string, change: (said: Said) => object, words: RegExp][] = [
  ['the Sheet could not be read', said => ({ ...said, sheet: { ...said.sheet, ok: false, error: 'HTTP Error 503' } }), /Sheet could not be read.*HTTP Error 503/],
  ['an update fails', () => ({ error: 'The server is busy' }), /failed.*The server is busy/],
  ['a price is old', said => ({ ...said, holdings: said.holdings.map(r => r.ticker === 'KO' ? { ...r, price_old: true, price_date: '2026-05-12' } : r) }), /price.*\bKO\b/],
  ['a price is missing', said => ({ ...said, unpriced: [{ ticker: 'NVDA', reason: 'Yahoo has no price for it' }] }), /price.*\bNVDA\b/],
];
/** Home, and a way to have the Sheet read again with another answer. */
async function answering(page: Page) {
  let change = (said: Said): object => said;
  await page.route(portfolio(), async route => { const answer = await route.fetch(); await route.fulfill({ response: answer, json: change(await answer.json()) }); });
  await open(page, '/');
  return async (next: typeof change) => { change = next; await arrow(page).click(); await expect(arrow(page)).toBeEnabled(); };
}

test('the dot is grey when all is well, and amber with the reason in its popover when the Sheet, an update or a price is late', async ({ page }) => {
  const again = await answering(page), value = page.locator('[data-fig="F005"]'), was = await value.innerText(), usual = await fresh(page).ariaSnapshot();
  expect(await dot(page)).toBe('grey');
  await expect(fresh(page)).toHaveText('Sheet to 18 May · just now');
  for (const [what, change, words] of LATE) {
    await again(change);
    await expect.poll(() => dot(page), what).toBe('amber');
    expect.soft(await fresh(page).ariaSnapshot(), `${what}: a screen reader is told as well`).not.toBe(usual);
    await fresh(page).click();
    await expect.soft(layer(page), what).toContainText(words);
    await expect.soft(value, `${what}: the last good figures stay`).toHaveText(was);
    await page.keyboard.press('Escape');
    await again(said => said);
    await expect.poll(() => dot(page), `${what} no longer`).toBe('grey');
  }
});

test('one sees that something is late without the colour of the dot as well, in both themes', async ({ page }) => {
  await size(page, 1000);                                        // where the dot stands without its words
  /** What is drawn on the button, but for its colours. */
  const shape = () => fresh(page).evaluate((button: HTMLElement) => [...button.querySelectorAll('*')].filter(e => e.checkVisibility()).map(e => {
    const s = getComputedStyle(e), at = e.getBoundingClientRect();
    return [e.tagName, e.getAttribute('d'), at.width, at.height, s.borderRadius, s.rotate, s.transform, s.clipPath, s.borderWidth, s.boxShadow.replace(/\w+\([^)]*\)/g, ''), ...['::before', '::after'].map(part => getComputedStyle(e, part).content)].join(' ');
  }).join('\n') + button.innerText);
  const again = await answering(page), usual = await shape();
  for (const theme of ['dark', 'light']) {
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    expect(await dot(page), theme).toBe('grey');
    for (const [what, change] of LATE.slice(theme === 'dark' ? 0 : 3)) {
      await again(change);
      await expect.poll(() => dot(page), `${theme}: ${what}`).toBe('amber');
      expect.soft(await shape(), `${theme}: ${what}`).not.toBe(usual);
      await again(said => said);
      await expect.poll(() => dot(page), `${theme}: ${what} no longer`).toBe('grey');
    }
    await banner(page).getByRole('button', { name: 'Switch theme' }).click();
  }
});

test('the popover lists the sources, the exchange rate and when they were read, at every width', async ({ page }) => {
  await page.clock.setFixedTime((await (await page.request.get(MAIN + '/api/fixture')).json()).now * 1000 + 5 * 60_000);
  await open(page, '/ledger/method');
  const { sources } = await (await page.request.get(MAIN + '/api/health')).json(), { usdthb } = await (await page.request.get(MAIN + '/api/portfolio?base=THB&basis=average&p=Total')).json();
  expect(sources.length).toBeGreaterThan(3);
  for (const width of [1440, 1000, 390]) {
    await size(page, width);
    await expect(fresh(page)).toHaveAccessibleName('Sheet to 18 May · 5 min ago');
    await fresh(page).click();
    await expect(layer(page).getByRole('listitem')).toContainText(sources.map((s: { name: string }) => s.name));
    await expect(layer(page)).toContainText(`1 USD = ${usdthb.toFixed(2)} THB`);
    await expect(layer(page)).toContainText('up to 18 May, read at 19:30.');       // it was read at 12:30 in Greenwich
    await expect(layer(page)).not.toContainText(/\d{4}-\d\d|[AP]M/);
    await expect(layer(page)).toContainText('updated 19:35');
    await page.keyboard.press('Escape');
  }
});

test('the popover gives the time of the figures on the page, not of an update that failed or is on its way', async ({ page }) => {
  const again = await answering(page), { now } = await (await page.request.get(MAIN + '/api/fixture')).json();
  /** It may leave the time out, but what it gives must be right. The figures came at 7:30. */
  const time = async () => { await fresh(page).click(); const said = (await layer(page).innerText()).match(/updated ([\d:]+)/)?.[1] ?? '19:30'; await shut(page); return said; };
  await page.clock.setFixedTime(now * 1000 + 3600_000);
  await again(() => ({ error: 'The server is busy' }));
  await expect.poll(() => dot(page)).toBe('amber');
  expect.soft(await time(), 'an hour later, when an update has just failed').toBe('19:30');
  await page.clock.setFixedTime(now * 1000);
  await again(said => said);
  await expect.poll(() => dot(page)).toBe('grey');
  const { started } = await hold(page, portfolio('Total', 'USD'));
  await picker(page).click();
  await layer(page).getByRole('button', { name: 'USD', exact: true }).click();
  await shut(page);
  await started;
  expect.soft(await time(), 'while the figures in dollars are on their way').toBe('19:30');
});

test('a source that was not read says so in words and by its mark, beside whatever else is known of it', async ({ page }) => {
  // As the server says it when Webull does not answer: how many days it has on record, and no time.
  await page.route(url => url.pathname === '/api/health', async route => {
    const answer = await route.fetch(), said = await answer.json();
    await route.fulfill({ response: answer, json: { ...said, sources: said.sources.map((s: { id: string }) => s.id === 'webull' ? { ...s, ok: false, at: null } : s.id === 'prices' ? { ...s, ok: false } : s.id === 'memos' ? { ...s, ok: null, at: null } : s) } });
  });
  await open(page, '/');
  await fresh(page).click();
  await expect(layer(page).getByRole('listitem').filter({ hasText: 'Webull' })).toContainText('days on record');
  await expect(layer(page).getByRole('listitem').filter({ hasText: 'Webull' })).toContainText(/not read/i, { timeout: 1000 });
  await expect(layer(page).getByRole('listitem').filter({ hasText: 'Yahoo' })).toContainText(/not read/i);      // the time is that of the last reading that worked
  const turned = await layer(page).getByRole('listitem').evaluateAll(all => all.filter(li => getComputedStyle(li.querySelector('i')!).rotate !== 'none').map(li => li.textContent));
  expect(turned).toEqual([expect.stringContaining('Yahoo'), expect.stringContaining('Webull')]);
  await expect(layer(page).locator('.bg-up, .bg-down')).toHaveCount(0);
});

test('the arrow reads the Sheet again and is off meanwhile; on a phone it is a button in the popover', async ({ page }) => {
  await open(page, '/');
  for (const width of [1440, 390]) {
    await size(page, width);
    if (width < 720) { await expect(arrow(page)).toHaveCount(0); await fresh(page).click(); }
    const { go, started } = await hold(page, url => url.pathname === '/api/sync'), button = width < 720 ? layer(page).getByRole('button') : arrow(page);
    await button.focus();
    await page.keyboard.press('Enter');
    await started;
    await expect(button).toBeDisabled();
    const asked = page.waitForRequest(r => portfolio('Total')(new URL(r.url())));      // and then what it says now
    go();
    await asked;
    await expect(button).toBeEnabled();
    await expect.soft(button, `${width} px: who pressed it with the keyboard is still on it`).toBeFocused({ timeout: 500 });
    await page.unrouteAll({ behavior: 'wait' });
  }
});

// ----- while an answer is on its way -----
test('opening the menu of the currency, or that of the cost basis, asks for what is on screen under the other one, so that the choice itself waits for nothing', async ({ page }) => {
  await open(page, '/');
  for (const [menu, other, word] of [[picker, ['base', 'USD'], 'USD'], [account, ['basis', 'fifo'], 'First in, first out']] as const) {
    const asked: string[] = [], count = (r: { url(): string }) => { const { pathname, searchParams: q } = new URL(r.url()); if (/^\/api\/(portfolio|series)$/.test(pathname) && q.get('p') === 'Total' && q.get(other[0]) === other[1] && ['ALL', null].includes(q.get('r'))) asked.push(pathname); };
    page.on('request', count);
    await menu(page).click();
    await expect.poll(() => [...asked].sort()).toEqual(['/api/portfolio', '/api/series']);
    await page.waitForLoadState('networkidle');
    await layer(page).getByRole('button', { name: word, exact: true }).click();
    await shown(page);
    expect(asked, 'and not once more by the choice').toHaveLength(2);
    page.off('request', count);
    await page.keyboard.press('Escape');
  }
});

test('while an answer is on its way the page is marked busy, and its figures keep the portfolio and currency they are for', async ({ page }) => {
  await open(page, '/');
  const hero = page.locator('main header').filter({ has: page.locator('[data-fig="F005"]') }), busy = page.locator('main [aria-busy]').first(), usd = await hold(page, portfolio('Total', 'USD'));
  await picker(page).click();
  await layer(page).getByRole('button', { name: 'USD', exact: true }).click();
  await page.keyboard.press('Escape');
  await usd.started;
  await expect(busy).toHaveAttribute('aria-busy', 'true');
  await expect(hero).toContainText(/^Total · 20 May 2026฿/);
  expect.soft((await check(page)).wrong, 'baht under its own name').toEqual([]);
  usd.go();
  await expect(hero).toContainText(/^Total · 20 May 2026\$/);
  await shown(page);
  expect.soft((await check(page, { ...USUAL, base: 'USD' })).wrong, 'then dollars').toEqual([]);
  // Two choices, one after the other, whose answers come the wrong way round.
  await page.evaluate(() => localStorage.setItem('vc.costBasis', '"fifo"'));
  await page.reload();
  await shown(page);
  await page.evaluate(() => scrollTo(0, 0));
  const quality = await hold(page, portfolio('Quality', 'THB')), growth = await hold(page, portfolio('Growth', 'THB'));
  await picker(page).click();
  await layer(page).getByRole('button', { name: 'THB', exact: true }).click();
  await layer(page).getByRole('button', { name: /^Quality/ }).click();
  await quality.started;
  await pick(page, 'Growth');
  await growth.started;
  growth.go();
  await expect(hero).toContainText(/^Growth, no cash · 20 May 2026฿/);
  quality.go();
  await shown(page);
  await expect(hero).toContainText(/^Growth, no cash · 20 May 2026฿/);
  await expect(picker(page)).toHaveText('Growth· THB');
  expect.soft((await check(page, { base: 'THB', basis: 'fifo', p: 'Growth' })).wrong, 'the last one chosen').toEqual([]);
});

test('a page that is opened shows no figure of another portfolio while its own answer is on its way', async ({ page }) => {
  // To a page that covers every portfolio while the Total is not there yet, and from one while the chosen portfolio is not.
  for (const [from, late, section, tab, title] of [['/holdings', 'Total', 'Plan', 'Goal', 'Goal'], ['/plan/goal', 'Quality', 'Holdings', '', 'Holdings']]) {
    const { go, started } = await hold(page, portfolio(late));
    await page.goto(`${MAIN}${from}?p=Quality`);
    await expect(page.locator('main [data-raw]').first()).toBeVisible();
    await nav(page).getByRole('link', { name: section, exact: true }).click();
    if (tab) await tabs(page).getByRole('link', { name: tab, exact: true }).click();
    await started;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await expect(page.locator('main [data-raw]').or(page.getByText(/^Loading/)).first()).toBeVisible();
    expect.soft((await check(page, { ...USUAL, p: late })).wrong.slice(0, 4), `${title}, without the answer for ${late}`).toEqual([]);
    go();
    await shown(page);
    const { wrong, all } = await check(page, { ...USUAL, p: late });
    expect.soft(wrong, `${title}, with it`).toEqual([]);
    expect(all.length).toBeGreaterThan(3);
  }
  // And on a page that does not say whose figures it has, when another is chosen there before its answer has been fetched ahead.
  const { go, started } = await hold(page, portfolio('Growth'));
  await page.goto(`${MAIN}/holdings?p=Quality`);
  await expect(page.locator('main [data-raw]').first()).toBeVisible();
  await started;
  await pick(page, 'Growth');
  await expect(picker(page)).toHaveText('Growth· THB');
  await expect(page.locator('main [aria-busy="true"]').or(page.getByText(/^Loading/)).first()).toBeVisible();
  expect.soft((await check(page, { ...USUAL, p: 'Growth' })).wrong.slice(0, 4), 'Holdings, with Growth just chosen').toEqual([]);
  go();
  await shown(page);
  const { wrong, all } = await check(page, { ...USUAL, p: 'Growth' });
  expect.soft(wrong, 'and with its answer').toEqual([]);
  expect(all.length).toBeGreaterThan(3);
});

test('figures with an answer of their own are gone until it is there, when the portfolio and the currency have changed', async ({ page }) => {
  for (const path of ['/', '/performance', '/performance/risk', '/performance/purchases', '/plan', '/ledger']) {      // the pages that ask for more than the main answer
    await open(page, `${path}?p=Total`);
    const { go, started } = await hold(page, url => url.pathname.startsWith('/api/') && url.pathname !== '/api/portfolio' && url.searchParams.get('p') === 'Quality' && url.searchParams.get('base') === 'USD');
    await picker(page).click();
    await layer(page).getByRole('button', { name: 'USD', exact: true }).click();
    await layer(page).getByRole('button', { name: /^Quality/ }).click();
    await started;
    await expect(page.locator('main [aria-busy]').first()).toHaveAttribute('aria-busy', 'false');      // the main answer is there
    const scope = { base: 'USD', basis: 'average', p: 'Quality' } as const;
    expect.soft((await check(page, scope)).wrong, `${path}, before`).toEqual([]);
    go();
    await shown(page);
    expect.soft((await check(page, scope)).wrong, `${path}, after`).toEqual([]);
    await page.evaluate(() => localStorage.setItem('vc.currency', '"THB"'));
  }
});

test('when the answer for a portfolio fails there is a message in place of figures, and the way back to the Total', async ({ page }) => {
  await page.route(portfolio('Quality'), route => route.fulfill({ json: { error: 'The server is busy' } }));
  await open(page, '/');
  await pick(page, 'Quality');
  await expect(page.locator('main')).toContainText('The server is busy');
  await expect(page.locator('main [data-raw]')).toHaveCount(0);
  await expect(picker(page)).toHaveText('Quality· THB');
  expect(await dot(page)).toBe('amber');
  await picker(page).click();
  expect.soft((await layer(page).getByRole('group', { name: 'Portfolio', exact: true }).getByRole('button').allInnerTexts()).map(text => text.split('\n')[0]), 'the others can still be chosen').toEqual(['Total', 'Quality', 'Growth', 'World index', 'Bitcoin']);
  await shut(page);
  await page.getByRole('button', { name: 'Show the Total' }).click();
  await expect(picker(page)).toHaveText('Total· THB');
  await shown(page);
  const { wrong, all } = await check(page);
  expect(wrong).toEqual([]);
  expect(all.length).toBeGreaterThan(15);
});

// ----- what opens: names, focus, keys -----
/** Everything that opens from anywhere, and how. `wide` and `phone`: where it is. */
const OPENS: { name: string; title: string; dialog?: boolean; at?: number; wide?: boolean; phone?: boolean; from: (page: Page) => Locator }[] = [
  { name: 'the picker', title: 'Portfolio and currency', wide: true, phone: true, from: picker },
  { name: 'where the figures come from', title: 'Where the figures come from', wide: true, phone: true, from: fresh },
  { name: 'the account', title: 'Account', wide: true, from: account },
  { name: 'the menu More', title: 'More', at: 1000, wide: true, from: more },
  { name: 'the sheet More', title: 'More', dialog: true, phone: true, from: more },
  { name: 'the palette', title: 'Search', dialog: true, wide: true, phone: true, from: page => banner(page).getByRole('button', { name: 'Search', exact: true }) },
];
const shut = async (page: Page) => { await page.keyboard.press('Escape'); await expect(layer(page)).toHaveCount(0); };
const grave = async (page: Page, where: string) => (await new AxeBuilder({ page }).include(where).withTags(['wcag2a', 'wcag2aa']).analyze()).violations.filter(v => v.impact === 'serious' || v.impact === 'critical')
  .flatMap(v => v.nodes.map(n => `${v.id}: ${n.html.slice(0, 160)} ${n.any[0]?.message ?? ''}`));

for (const look of ['dark', 'light'] as const) test.describe(`${look} theme`, () => {
  test.use({ look });
  for (const width of [1440, 390]) test(`nothing that opens has serious accessibility findings at ${width} px`, async ({ page }) => {
    // With everything on show that is not always there: the FIFO chip, and all that can be late.
    await setStored(page, { costBasis: 'fifo' });
    await page.route(portfolio(), async route => { const answer = await route.fetch(); await route.fulfill({ response: answer, json: [LATE[0], LATE[2], LATE[3]].reduce((said, [, change]) => change(said) as Said, await answer.json()) }); });
    await size(page, width);
    await open(page, '/holdings');
    for (const { name, at, wide, phone, from } of OPENS) {
      if (!(width < 720 ? phone : wide)) continue;
      if (at) await size(page, at);
      await from(page).click();
      await shown(page);
      expect.soft(await grave(page, '[data-layer], dialog[open]'), name).toEqual([]);
      expect.soft(await faint(layer(page)), `${name}: what can hardly be read`).toEqual([]);
      expect.soft(await grave(page, 'header.vc-bar'), `the bar behind ${name}`).toEqual([]);
      if (name === 'the palette') { await page.keyboard.type('ko'); await expect(layer(page).getByRole('option').first()).toContainText('KO'); expect.soft(await grave(page, 'dialog[open]'), 'the palette with words in it').toEqual([]); }
      await shut(page);
      if (at) await size(page, width);
    }
    await page.keyboard.press('Shift+Slash');
    await expect(layer(page)).toContainText('Keyboard shortcuts');
    expect.soft(await grave(page, 'dialog[open]'), 'the list of shortcuts').toEqual([]);
  });
});

for (const look of ['dark', 'light'] as const) test.describe(`${look} theme, under the pointer`, () => {
  test.use({ look });
  test('what the pointer is on can still be read', async ({ page }) => {
    await size(page, 1000);
    await open(page, '/holdings');
    const over = async (where: string, what: Locator) => { for (const one of await what.filter({ visible: true }).all()) { await one.hover(); expect.soft(await faint(one), where).toEqual([]); } };
    await over('the bar', banner(page).locator('a, button'));
    await over('the tabs', tabs(page).getByRole('link'));
    for (const [name, button] of [['the picker', picker(page)], ['More', more(page)], ['the account', account(page)], ['the palette', banner(page).getByRole('button', { name: 'Search', exact: true })]] as const) {
      await button.click();
      await expect(layer(page)).toBeVisible();
      await over(name, name === 'the palette' ? layer(page).getByRole('option') : layer(page).locator('a, button'));
      await shut(page);
    }
  });
});

test('each dialog has its title for a name', async ({ page }) => {
  await size(page, 390);
  await open(page, '/holdings');
  for (const { name, title, dialog, from } of OPENS) if (dialog) {
    await from(page).click();
    await expect(layer(page)).toBeVisible();
    await expect.soft(layer(page), name).toHaveAccessibleName(title, { timeout: 500 });
    await shut(page);
  }
  await page.keyboard.press('Shift+Slash');
  await expect.soft(layer(page), 'the list of shortcuts').toHaveAccessibleName('Keyboard shortcuts', { timeout: 500 });
});

test('Escape closes what is open and puts the focus back where it was', async ({ page }) => {
  for (const width of [1440, 390]) {
    await size(page, width);
    await open(page, '/holdings');
    for (const { name, dialog, at, wide, phone, from } of OPENS) if (width < 720 ? phone : wide) {
      if (at) await size(page, at);
      await from(page).focus();
      await page.keyboard.press('Enter');
      await expect(layer(page), name).toBeVisible();
      if (!dialog) await expect.soft(from(page), `${width} px: ${name} is open, for a screen reader`).toHaveAttribute('aria-expanded', 'true');
      await shut(page);
      if (!dialog) await expect.soft(from(page), `${width} px: ${name} is closed, for a screen reader`).toHaveAttribute('aria-expanded', 'false');
      await expect.soft(from(page), `${width} px: ${name}`).toBeFocused({ timeout: 500 });
      if (at) await size(page, width);
    }
  }
});

test('a choice made in the picker with the keyboard puts the focus back on it', async ({ page }) => {
  await open(page, '/ledger/method');
  await picker(page).focus();
  await page.keyboard.press('Enter');
  const quality = layer(page).getByRole('button', { name: /^Quality/ });
  for (let i = 0; i < 5 && !await quality.evaluate(b => b === document.activeElement); i++) await page.keyboard.press('Tab');
  await expect(quality).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(picker(page)).toHaveText('Quality· THB');
  await expect(picker(page)).toBeFocused({ timeout: 1000 });
});

/** Presses Tab often enough to go all the way round what is open, and says where else the focus came. The browser's own buttons are between the last and the first. */
async function strays(page: Page, from: Locator) {
  const stops = await layer(page).locator('a, button, input, select').count(), out = new Set<string>(), button = await from.elementHandle();
  for (let i = 0; i < stops + 3; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(button => { const e = document.activeElement!; return e === document.body || e === button || e.closest('[data-layer], dialog[open]') ? '' : e.ariaLabel || e.textContent; }, button);
    if (at) out.add(at);
  }
  return [...out];
}
for (const kind of ['dialog', 'menu'] as const) test(`the focus stays in a ${kind} while it is open`, async ({ page }) => {
  for (const width of [1440, 390]) {
    await size(page, width);
    await open(page, '/holdings');
    for (const { name, dialog, at, wide, phone, from } of OPENS) if ((width < 720 ? phone : wide) && !!dialog === (kind === 'dialog')) {
      if (at) await size(page, at);
      await from(page).click();
      await shown(page);
      expect.soft(await strays(page, from(page)), `${width} px: ${name}`).toEqual([]);
      await page.keyboard.press('Escape');
      if (at) await size(page, width);
    }
  }
});

/** Press Tab until `goal` has the focus. Each stop on the way must be in sight, under no bar, and marked. */
async function reach(goal: Locator, most: number, key = 'Tab') {
  const page = goal.page(), wanted = await goal.elementHandle(), stops: string[] = [], lost: string[] = [];
  for (let i = 0; i < most; i++) {
    await page.keyboard.press(key);
    const at = await page.evaluate(wanted => {
      const e = document.activeElement as HTMLElement, b = e.getBoundingClientRect(), s = getComputedStyle(e), top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      if (e === document.body) return;                           // past the last stop, on the way to the first
      return { name: e.ariaLabel || e.innerText?.trim() || e.tagName, there: e === wanted, ok: !!top && (e.contains(top) || !!e.closest('label')?.contains(top)) && s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 };
    }, wanted);
    if (!at) continue;
    stops.push(at.name);
    if (!at.ok) lost.push(at.name);
    if (at.there) { expect.soft(lost, 'stops one cannot see').toEqual([]); return stops; }
  }
  throw new Error(`${goal} was not among the ${most} stops: ${stops.join(' | ')}`);
}
test('with the keyboard alone one reaches the navbar, the tabs, yesterday\'s figure and a heading that sorts', async ({ page }) => {
  await open(page, '/');
  expect(uncounted(await reach(account(page), 20))).toEqual(['Vaultchart, home', ...NAMES, expect.stringContaining('Total'), 'Search', 'Hide amounts', expect.stringContaining('Sheet to'), 'Read the Sheet again', 'Switch theme', 'Account']);
  const yesterday = page.locator('[data-fig="F008"]').first();
  await reach(page.getByRole('button', { name: / Today$/ }), 20);
  await expect(yesterday).toBeInViewport({ ratio: 1 });
  await open(page, '/holdings');
  const heading = page.locator('main [data-main]').getByRole('columnheader', { name: /^Shares/ }), above = tabs(page).getByRole('link', { name: 'Allocation' });
  await reach(heading.getByRole('button'), 80);
  await page.keyboard.press('Enter');
  await expect(heading).toHaveAttribute('aria-sort', 'descending');      // a column of numbers: the largest first
  await page.keyboard.press('Space');
  await expect(heading).toHaveAttribute('aria-sort', 'ascending');
  await reach(above, 80, 'Shift+Tab');         // and back up, which is not under the navbar
  await open(page, '/holdings');
  await reach(tabs(page).getByRole('link', { name: 'Allocation' }), 20);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/holdings\/allocation\?/);
});

test('with the keyboard alone one gets everywhere on a phone', async ({ page }) => {
  await size(page, 390);
  await open(page, '/plan/goal');
  const way = await reach(more(page), 40);                       // past the fields of the page, none of them under a bar
  expect(way.slice(0, 6)).toEqual([expect.stringContaining('Total'), 'Search', 'Hide amounts', expect.stringContaining('Sheet to'), 'Rebalance', 'Goal']);
  expect(uncounted(way.slice(-5))).toEqual(['Home', 'Reviews', 'Holdings', 'Performance', 'More']);
  await page.keyboard.press('Enter');
  await reach(layer(page).getByRole('link', { name: 'Transactions' }), 20);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/ledger\?/);
  await expect(layer(page)).toHaveCount(0);
  await shown(page);
  await reach(picker(page), 12);
  await page.keyboard.press('Enter');
  await reach(layer(page).getByRole('button', { name: /^Growth/ }), 6);
  await page.keyboard.press('Enter');
  await expect(picker(page)).toHaveText('Growth· THB');
});

test('a control that lies under a bar comes out when the keyboard reaches it', async ({ page }) => {
  await open(page, '/plan/goal');
  const button = (name: string) => page.locator('main').getByRole('button', { name, exact: true }), field = (name: RegExp) => page.locator('main').getByLabel(name);
  for (const [width, y, bar, goal, next] of [
    [1440, 20, banner(page), button('Value'), button('Net invested')], [390, 10, banner(page), field(/^Expected return/), field(/^For/)], [390, 455, nav(page), button('Value'), button('Net invested')],
  ] as const) {
    await page.setViewportSize({ width, height: 500 });
    await next.evaluate((next: HTMLElement) => next.focus({ preventScroll: true }));
    const covered = async () => { const at = await box(goal), edge = await box(bar); return at.y < edge.y + edge.height && at.y + at.height > edge.y; };
    await expect(async () => {      // again, should a chart have moved it by finding its new width
      await goal.evaluate((goal, y) => scrollBy(0, goal.getBoundingClientRect().top - y), y);
      expect(await covered(), `${width} px, at ${y}: it is under the bar to begin with`).toBe(true);
    }).toPass({ timeout: 5000 });
    await page.keyboard.press('Shift+Tab');
    await expect(goal).toBeFocused();
    expect.soft(await covered(), `${width} px, at ${y}: and still with the focus on it`).toBe(false);
  }
});

test('the ring around what has the focus is whole, in the bars and in what opens from them', async ({ page }) => {
  /** The controls in `where` whose ring is cut by the window or by a box that hides what stands out of it. */
  const cut = (where: Locator) => where.evaluate(where => [...where.querySelectorAll<HTMLElement>('a, button, input')].filter(e => e.checkVisibility()).filter(e => {
    e.focus();
    const s = getComputedStyle(e), out = parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset) - 0.5, at = e.getBoundingClientRect(), frames = [new DOMRect(0, 0, innerWidth, innerHeight)];
    if (s.outlineStyle === 'none') return true;
    for (let up = e.parentElement; up; up = up.parentElement) if (getComputedStyle(up).overflowX !== 'visible' && up !== document.documentElement && up !== document.body) frames.push(up.getBoundingClientRect());
    return frames.some(f => at.left - out < f.left || at.top - out < f.top || at.right + out > f.right || at.bottom + out > f.bottom);
  }).map(e => e.ariaLabel || e.innerText.trim() || e.closest('label')?.innerText));
  await open(page, '/performance');
  await page.keyboard.press('Tab');                              // the ring is for those who use the keyboard
  for (const width of [1440, 390]) {
    await size(page, width);
    for (const [name, bar] of [['the top bar', banner(page)], ['the tabs', tabs(page)], ...width < 720 ? [['the bottom bar', nav(page)] as const] : []] as const) expect.soft(await cut(bar), `${width} px: ${name}`).toEqual([]);
    for (const { name, dialog, wide, phone, at, from } of OPENS) if ((width < 720 ? phone : wide) && !at) {
      await from(page).focus();
      await page.keyboard.press('Enter');
      await expect(layer(page)).toBeVisible();
      expect.soft(await cut(layer(page)), `${width} px: ${name}${dialog ? ', a dialog' : ''}`).toEqual([]);
      await shut(page);
    }
  }
});

test('nothing animates for people who ask for less motion', async ({ page }) => {
  type Move = { what: string; ms: number; moves: boolean };
  await page.addInitScript(() => {
    const seen: Move[] = (window as unknown as { seen: Move[] }).seen = [];
    const note = (e: TransitionEvent | AnimationEvent) => {
      const at = e.target as Element, name = 'propertyName' in e ? e.propertyName : e.animationName, ms = Math.max(0, ...at.getAnimations().map(a => Number(a.effect?.getComputedTiming().activeDuration ?? 0)));
      seen.push({ what: `${name} of ${at.ariaLabel || at.tagName.toLowerCase() + '.' + (at.getAttribute('class') ?? '').split(' ').slice(0, 3).join('.')}`, ms, moves: !/color|shadow|opacity|fill|stroke|outline|decoration|visibility/.test(name) });
    };
    addEventListener('transitionrun', note, true);
    addEventListener('animationstart', note, true);
    // What the app moves by itself sends no event.
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, how) { seen.push({ what: `animate of ${this.tagName.toLowerCase()}`, ms: Number(typeof how === 'object' ? how.duration : how), moves: true }); return animate.call(this, frames, how); };
  });
  const { go } = await hold(page, portfolio('Total', 'USD'));
  await open(page, '/holdings');
  await arrow(page).click();
  for (const width of [1440, 390]) {
    await size(page, width);
    for (const { at, wide, phone, from } of OPENS) if (width < 720 ? phone : wide) {
      if (at) await size(page, at);
      await from(page).click();
      await expect(layer(page)).toBeVisible();
      await shut(page);
      if (at) await size(page, width);
    }
  }
  await size(page, 1440);
  await tabs(page).getByRole('link', { name: 'Allocation' }).click();
  await picker(page).click();
  await layer(page).getByRole('button', { name: 'USD', exact: true }).click();
  await expect(page.locator('main [aria-busy="true"]').first()).toBeVisible();
  go();
  await shown(page);
  await layer(page).getByRole('button', { name: /^Quality/ }).click();
  await shown(page);
  await size(page, 390);
  await more(page).click();
  await layer(page).getByRole('link', { name: 'Chart' }).click();
  for (const name of ['Drawing tools', 'Holdings and watchlist', 'Chart options']) await page.getByRole('button', { name, exact: true }).click();
  await drawn(page);
  const seen = await page.evaluate(() => (window as unknown as { seen: Move[] }).seen), told = (moves: Move[]) => [...new Set(moves.map(m => `${m.what}, ${m.ms} ms`))];
  expect.soft(told(seen.filter(m => m.moves)), 'what moves').toEqual([]);
  expect.soft(told(seen.filter(m => !m.moves && m.ms > 100)), 'fades longer than 100 ms').toEqual([]);
});
