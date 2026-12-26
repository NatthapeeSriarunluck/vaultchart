// What is on screen before there are figures, while newer ones are on their way, and when they do not come (docs/vaultchart/spec.md, 7.6),
// and what of the owner's figures stays in the browser.
import AxeBuilder from '@axe-core/playwright';
import type { BrowserContext, Page, Route } from '@playwright/test';
import { USUAL, check } from './figures';
import { MAIN, expect, open, setStored, shown, test } from './support';

type Which = (q: URLSearchParams) => boolean;
const isMain = (url: URL, which: Which = () => true) => url.pathname === '/api/portfolio' && which(url.searchParams);
/** Holds back the main answers that `which` picks until `go` is called, and then lets `change` have its way with them. */
async function hold(page: Page, which: Which = () => true) {
  let go = () => {}, asked = () => {};
  const free = new Promise<void>(done => { go = done; }), started = new Promise<void>(done => { asked = done; });
  const wait = async (route: Route) => { asked(); await free; await route.fallback(); };
  await page.route(url => isMain(url, which), wait);
  return { go, started };
}
/** The browser itself says in the console that an answer was a 500 or a 401. That is what these tests ask for. */
const allow = (page: Page) => page.addInitScript(() => { const real = window.fetch; window.fetch = async (...args) => { const r = await real(...args), as = r.headers.get('x-as'); return as ? new Response(await r.text(), { status: +as }) : r; }; });
/** An answer with that status for the app, and one without an error for the browser's console. */
const as = (status: number, error: string) => (route: Route) => route.fulfill({ headers: { 'x-as': String(status) }, json: { error } });

const value = (page: Page) => page.locator('main [data-fig="F005"]').first(), main = (page: Page) => page.getByRole('main');
const picker = (page: Page) => page.getByTitle('Portfolio and currency', { exact: true }), fresh = (page: Page) => page.getByTitle('Where the figures come from', { exact: true });
const layer = (page: Page) => page.locator('[data-layer]');
const pick = async (page: Page, name: string) => { await picker(page).click(); await layer(page).getByRole('button', { name: new RegExp('^' + name) }).click(); };
const now = async (page: Page) => (await (await page.request.get(MAIN + '/api/fixture')).json()).now * 1000;
const MIN = 60_000, HOUR = 60 * MIN;
const copies = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('vc.cache.')).sort());
/** The copy for a portfolio is there: it is written when the browser has nothing better to do. */
const kept = (page: Page, name: string) => expect.poll(() => copies(page)).toContainEqual(expect.stringMatching(new RegExp(`^vc\\.cache\\.[\\w-]{8}\\.${name}\\.usual$`)));
const busy = (page: Page) => main(page).locator('[aria-busy="true"]').first();
/** The first text in the page's first figure, and what was on the page then: watched from before the app starts. */
const watchFirst = (page: Page) => page.addInitScript(() => {
  const seen: string[] = [];
  new MutationObserver(() => { const el = document.querySelector('main [data-fig="F005"]'); if (el && seen.at(-1) !== el.textContent) seen.push(el.textContent!); }).observe(document, { subtree: true, childList: true, characterData: true });
  Object.assign(window, { seen });
});
const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: string[] }).seen);

// ----- the last good copy -----
test('a second visit shows the figures before the server answers, with the time they are from, and then the new ones', async ({ page }) => {
  await open(page, '/');
  await kept(page, 'Total\\.THB\\.average');
  const was = await value(page).innerText(), start = await now(page);
  await page.clock.setFixedTime(start + 32 * MIN);
  await page.route(url => isMain(url), async route => { const answer = await route.fetch(), said = await answer.json(); await route.fulfill({ response: answer, json: { ...said, summary: { ...said.summary, value: { ...said.summary.value, value: said.summary.value.value + 1000 } } } }); });
  const { go, started } = await hold(page);
  await page.reload();
  await started;
  await expect(value(page)).toHaveText(was);
  expect((await check(page, USUAL)).wrong, 'every figure on it').toEqual([]);
  await expect(main(page)).toContainText('As of 19:30');                          // half past seven in Bangkok
  await expect(fresh(page)).toHaveAccessibleName(/as of 19:30/);
  await expect(busy(page)).toBeVisible();
  const top = await value(page).boundingBox();
  go();
  await expect(value(page)).not.toHaveText(was);
  await shown(page);
  await expect(main(page)).not.toContainText('As of');
  await expect(fresh(page)).not.toHaveAccessibleName(/as of/i);
  expect(await value(page).boundingBox().then(b => b!.y), 'nothing has moved').toBe(top!.y);
});

test('the card of what needs attention says when its copy is from, until the new answer is there', async ({ page }) => {
  await open(page, '/');
  await expect.poll(async () => (await copies(page)).some(k => k.endsWith('.attention'))).toBe(true);
  await page.clock.setFixedTime(await now(page) + 32 * MIN);
  let go = () => {};
  const free = new Promise<void>(done => { go = done; });
  await page.route(url => url.pathname === '/api/attention', async route => { await free; await route.fallback(); });
  await page.reload();
  const card = main(page).locator('section').filter({ has: page.getByRole('heading', { name: 'Needs attention' }) });
  await expect(card).toContainText('as of 19:30');
  go();
  await expect(card).toContainText('every holding, by your own memos');
  await expect(card).not.toContainText('as of 19:30');
});

test('a copy from another day says which day', async ({ page }) => {
  await open(page, '/holdings');
  await kept(page, 'Total\\.THB\\.average');
  const start = await now(page), { go } = await hold(page);
  for (const [later, words] of [[24 * HOUR, 'As of 20 May, 19:30'], [366 * 24 * HOUR, 'As of 20 May 2026, 19:30']] as const) {
    await page.clock.setFixedTime(start + later);
    await page.reload();
    await expect(main(page)).toContainText(words);
    await fresh(page).click();
    await expect(layer(page)).toContainText(`Figures updated ${words.slice(6)}.`);
  }
  go();
});

test('hidden amounts are hidden in the copy from the first moment', async ({ page }) => {
  await open(page, '/');
  await kept(page, 'Total\\.THB\\.average');
  await page.getByRole('button', { name: 'Hide amounts', exact: true }).click();
  await expect(value(page)).toHaveText('•••••');
  await watchFirst(page);
  const { go, started } = await hold(page);
  await page.reload();
  await started;
  await expect(value(page)).toHaveText('•••••');
  go();
  await shown(page);
  expect(await seen(page)).toEqual(['•••••']);
});

test('the copy of one portfolio, currency or cost basis is never shown for another', async ({ page }) => {
  await open(page, '/holdings?p=Quality');
  await kept(page, 'Quality\\.THB\\.average');
  const { go } = await hold(page);
  for (const [p, change] of [['Growth', {}], ['Quality', { currency: 'USD' }], ['Quality', { costBasis: 'fifo' }]] as const) {
    await page.evaluate(change => { for (const [k, v] of Object.entries({ currency: 'THB', costBasis: 'average', ...change })) localStorage.setItem('vc.' + k, JSON.stringify(v)); }, change);
    await page.goto(`${MAIN}/holdings?p=${p}`);
    await expect(page.getByText(/^Loading your/)).toBeAttached();
    await expect(main(page).locator('[data-raw]'), JSON.stringify([p, change])).toHaveCount(0);
  }
  // Nor one that says it is for something else than its name.
  await page.evaluate(() => { const [name] = Object.keys(localStorage).filter(k => k.startsWith('vc.cache.') && k.includes('.Quality.')); localStorage.setItem(name.replace('.Quality.', '.Growth.'), localStorage.getItem(name)!); localStorage.setItem('vc.costBasis', '"average"'); });
  await page.goto(`${MAIN}/holdings?p=Growth`);
  await expect(page.getByText(/^Loading your/)).toBeAttached();
  await expect(main(page).locator('[data-raw]')).toHaveCount(0);
  await page.goto(`${MAIN}/holdings?p=Quality`);
  await expect(main(page).locator('[data-raw]').first(), 'its own is').toBeVisible();
  expect((await check(page, { ...USUAL, p: 'Quality' })).wrong).toEqual([]);
  go();
});

test('a copy that cannot be read, or that the page cannot draw, does not keep the figures away', async ({ browser }) => {
  const context = await browser.newContext(), page = await context.newPage();      // of its own: the error in the console is expected here
  await page.route(url => url.pathname === '/auth/me', route => route.fulfill({ status: 404 }));
  await open(page, '/');
  await kept(page, 'Total\\.THB\\.average');
  const spoil = (how: 'broken' | 'no summary' | 'names only') => page.evaluate(how => {
    const [name] = Object.keys(localStorage).filter(k => k.startsWith('vc.cache.') && k.includes('.Total.')), whole = localStorage.getItem(name)!, { at, said } = JSON.parse(whole);
    localStorage.setItem(name, how === 'broken' ? whole.slice(0, 5000) : JSON.stringify({ at, said: how === 'no summary' ? { ...said, summary: undefined } : { base: said.base, basis: said.basis, portfolio: said.portfolio } }));
  }, how);
  for (const how of ['broken', 'no summary'] as const) {
    await spoil(how);
    const { go } = await hold(page);
    await page.reload();
    await expect(how === 'broken' ? page.getByText('Loading your portfolio…') : page.getByText('This page could not be shown.')).toBeVisible();
    go();
    await expect(value(page), how).toHaveText(/฿\d/);
    await shown(page);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.route(url => url.pathname === '/auth/me', route => route.fulfill({ status: 404 }));
    await kept(page, 'Total\\.THB\\.average');
  }
  // One that not even the bars can be drawn from. It must not come back each time the app is opened.
  await spoil('names only');
  await page.reload();
  await expect.poll(() => copies(page)).toEqual([]);
  await page.reload();
  await shown(page);
  await expect(value(page)).toHaveText(/฿\d/);
  await context.close();
});

test('a holding opened over figures kept from before shows none of its own until its answer is here', async ({ page }) => {
  await open(page, '/holdings');
  await kept(page, 'Total\\.THB\\.average');
  const { go } = await hold(page), panel = page.locator('[data-panel]');
  let answer = () => {};
  const free = new Promise<void>(done => { answer = done; });
  await page.route('**/api/holding?*', async route => { await free; await route.continue(); });
  await page.reload();
  await page.getByRole('row').filter({ has: page.locator('[data-holding="KO"]') }).getByRole('cell').nth(2).click();
  await expect(panel).toHaveCount(1);
  await page.waitForTimeout(500);                                // longer than its code takes
  await expect(panel.locator('[data-fig]')).toHaveCount(0);
  answer();
  await expect(panel.getByRole('heading', { level: 2, name: 'Coca-Cola' })).toBeVisible();
  go();
});

test('the copies of another build go, and drawings, lists and the other settings stay', async ({ page }) => {
  const mine = { drawings: { AAPL: [{ type: 'hline', p: 12.5 }] }, watch: ['SPY'], lists: { Mine: ['KO'] }, 'cache.Z9.Total.THB.average.usual': 'old', 'cache.dev.attention': 'old' };
  await setStored(page, mine);
  await page.goto(MAIN + '/');
  await expect.poll(() => copies(page)).not.toContain('vc.cache.dev.attention');
  await kept(page, 'Total\\.THB\\.average');
  await expect.poll(async () => (await copies(page)).filter(k => k.endsWith('.attention')).length).toBe(1);
  expect(await copies(page)).toHaveLength(2);
  expect(await page.evaluate(() => ['drawings', 'watch', 'lists'].map(k => JSON.parse(localStorage.getItem('vc.' + k)!)))).toEqual([mine.drawings, mine.watch, mine.lists]);
});

test('with the storage full of other things the app works, keeps no copy, and what was there is still there', async ({ page }) => {
  const filled = await (async () => {
    await page.goto(MAIN + '/icon.svg');
    return page.evaluate(() => {
      localStorage.setItem('vc.drawings', JSON.stringify({ AAPL: [{ type: 'hline', p: 12.5 }] }));
      let filler = '';
      for (let step = 4_000_000; step > 100; step = Math.floor(step / 2)) for (;;) { try { localStorage.setItem('vc.filler', filler + 'x'.repeat(step)); filler += 'x'.repeat(step); } catch { break; } }
      localStorage.setItem('vc.filler', filler.slice(0, -2000));       // room for a setting or two
      return filler.length - 2000;
    });
  })();
  expect(filled).toBeGreaterThan(2_000_000);
  await open(page, '/');
  await page.waitForTimeout(300);
  expect(await copies(page)).toEqual([]);
  await expect(value(page)).toHaveText(/฿\d/);
  await pick(page, 'Quality');
  await shown(page);
  expect(await page.evaluate(() => [localStorage.getItem('vc.filler')!.length, localStorage.getItem('vc.drawings'), localStorage.getItem('vc.last.portfolio')])).toEqual([filled, JSON.stringify({ AAPL: [{ type: 'hline', p: 12.5 }] }), '"Quality"']);
});

test('beside the copies there is room for many more drawings', async ({ page }) => {
  await page.route(url => isMain(url), async route => { const answer = await route.fetch(); await route.fulfill({ response: answer, json: { ...await answer.json(), filler: 'x'.repeat(900_000) } }); });      // about as much as a large portfolio
  await open(page, '/');
  await kept(page, 'Total\\.THB\\.average');
  const start = await now(page);
  for (const [i, p] of ['Quality', 'Growth', 'Bitcoin'].entries()) { await page.clock.setFixedTime(start + (i + 1) * HOUR); await pick(page, p); await kept(page, p + '\\.THB\\.average'); }
  await expect.poll(async () => (await copies(page)).map(k => k.split('.')[3])).toEqual(['Bitcoin', 'Growth']);
  await page.evaluate(() => localStorage.setItem('vc.drawings', 'x'.repeat(200_000)));      // would throw
});

// ----- signing out -----
/** The hosted copy: one is signed in until the way out is taken. From then on every page is the one to sign in. */
const signedIn = async (context: BrowserContext) => {
  let out = false;
  await context.route(url => url.pathname === '/auth/me', route => route.fulfill({ json: { email: 'demo@example.com' } }));
  await context.route(url => url.origin === MAIN, route => {
    if (route.request().url().endsWith('/auth/logout')) out = true;
    return out && route.request().resourceType() === 'document' ? route.fulfill({ contentType: 'text/html', body: '<h1>Sign in</h1>' }) : route.fallback();
  });
};
test('signing out takes the copies away, and the figures in the other windows, and nothing else that is kept', async ({ page, context }) => {
  await setStored(page, { drawings: { AAPL: [{ type: 'hline', p: 12.5 }] } });
  await signedIn(context);
  await open(page, '/');
  await kept(page, 'Total\\.THB\\.average');
  const other = await context.newPage();
  await open(other, '/holdings?p=Quality');
  await kept(other, 'Quality\\.THB\\.average');
  const { go, started } = await hold(other);                     // it is asked for before one signs out, and comes after
  await other.getByRole('button', { name: 'Read the Sheet again', exact: true }).click();
  await started;
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await layer(page).getByRole('link', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(await copies(page)).toEqual([]);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Sign in' }), 'and Back does not bring the figures back').toBeVisible();
  await expect(main(other)).toContainText('Your sign-in has ended.');
  await expect(other.locator('main [data-raw]')).toHaveCount(0);
  go();
  await other.waitForTimeout(500);
  await expect(other.locator('main [data-raw]')).toHaveCount(0);
  expect(await copies(page)).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('vc.drawings'))).toContain('hline');
});

test('when the server says that the sign-in has ended there are no figures any more, none are kept, and there is a way to sign in', async ({ page }) => {
  await allow(page);
  for (const path of ['/', '/markets', '/markets/chart/SPY']) {
    await open(page, path);
    await kept(page, 'Total\\.THB\\.average');
    await page.route(url => isMain(url), as(401, 'Your sign-in has ended. Reload the page to sign in again.'));
    await page.getByRole('button', { name: 'Read the Sheet again', exact: true }).click();
    await expect(main(page).getByRole('alert')).toContainText('Your sign-in has ended.');
    await expect(main(page).locator('[data-raw], [data-fig]')).toHaveCount(0);
    expect(await copies(page)).toEqual([]);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await main(page).getByRole('button', { name: 'Sign in again' }).click();      // loads the page, and the server then asks one to sign in
    await page.waitForEvent('load');
    await shown(page);
  }
});

test('after signing in again in another window the figures are back when one comes back to this one', async ({ page }) => {
  await allow(page);
  await open(page, '/');
  const was = await value(page).innerText();
  await page.route(url => isMain(url), as(401, 'Your sign-in has ended. Reload the page to sign in again.'));
  await page.getByRole('button', { name: 'Read the Sheet again', exact: true }).click();
  await expect(main(page).getByRole('alert')).toContainText('Your sign-in has ended.');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(value(page)).toHaveText(was);
});

test('once the sign-in has ended no choice brings the figures or the names of the portfolios back', async ({ page, context }) => {
  await open(page, '/');
  await context.newPage().then(async other => { await other.goto(MAIN + '/icon.svg'); await other.evaluate(() => { new BroadcastChannel('vc-sign-in').postMessage('ended'); }); });
  await expect(main(page)).toContainText('Your sign-in has ended.');
  const { go, started } = await hold(page);
  await picker(page).click();
  await expect(layer(page)).not.toContainText('Quality');
  await layer(page).getByRole('button', { name: 'USD', exact: true }).click();
  await started;
  await expect(page.getByText(/^Loading your/)).toBeAttached();
  await expect(main(page).locator('[data-raw]')).toHaveCount(0);
  go();
  await expect(value(page)).toHaveText(/\$\d/);
});

test('after the sign-in ended while other parts were on screen, the figures are still refreshed every five minutes', async ({ page, context }) => {
  await open(page, '/');
  await expect(page.locator('main canvas[data-fig]')).toBeVisible();
  await context.newPage().then(async other => { await other.goto(MAIN + '/icon.svg'); await other.evaluate(() => { new BroadcastChannel('vc-sign-in').postMessage('ended'); }); await other.close(); });
  await expect(main(page)).toContainText('Your sign-in has ended.');
  await page.getByRole('link', { name: 'Holdings', exact: true }).first().click();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(main(page).locator('[data-raw]').first()).toBeVisible();
  const again = page.waitForRequest(r => isMain(new URL(r.url()), q => q.get('p') === 'Total'), { timeout: 5000 });      // the others are fetched ahead
  await page.clock.setFixedTime(await now(page) + 6 * MIN);
  await page.clock.runFor(31_000);
  await again;
});

for (const [broken, route] of [['its other parts', '/api/attention'], ['the figures themselves', '/api/portfolio']] as const)
  test(`after signing in again, ${broken} failing to come is an ordinary failure, and nobody is asked to sign in once more`, async ({ page, context }) => {
    await allow(page);
    await open(page, '/');
    await context.newPage().then(async other => { await other.goto(MAIN + '/icon.svg'); await other.evaluate(() => { new BroadcastChannel('vc-sign-in').postMessage('ended'); }); await other.close(); });
    await expect(main(page)).toContainText('Your sign-in has ended.');
    await page.evaluate(() => localStorage.setItem('vc.cache.kept-by-another-window', '{}'));
    let fails = true;
    await page.route(url => url.pathname === route, answer => fails ? answer.fulfill({ json: { error: 'The server is busy.' } }) : answer.fallback());
    const answered = page.waitForResponse(r => new URL(r.url()).pathname === route);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await answered;
    await expect(main(page)).toContainText('The server is busy');
    await expect(main(page).getByRole('button', { name: 'Sign in again' })).toHaveCount(0);
    expect(await copies(page), 'those of the other windows stay').toContain('vc.cache.kept-by-another-window');
    if (route === '/api/attention') await expect(value(page)).toBeVisible();
    fails = false;
    await expect(async () => {      // by itself, without another focus. Nothing is asked for while another part still waits for the first answer since the sign-in
      await page.clock.runFor(31_000);
      await expect(value(page)).toBeVisible({ timeout: 2000 });
      await expect(main(page)).not.toContainText('The server is busy', { timeout: 2000 });
    }).toPass();
  });

test('a clock that was set back does not make old figures new', async ({ page }) => {
  const start = await now(page);
  await page.clock.setFixedTime(start + 24 * HOUR);
  await page.goto(MAIN + '/');
  await shown(page);
  const again = page.waitForRequest(r => isMain(new URL(r.url())), { timeout: 5000 });
  await page.clock.setFixedTime(start);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await again;
});

test('when another currency cannot be read the last good figures stay under their own name, with the reason, and another portfolio shows none of them', async ({ page }) => {
  await open(page, '/');
  const was = await value(page).innerText(), busyServer = (route: Route) => route.fulfill({ json: { error: 'The server is busy.' } });
  await page.route(url => isMain(url, q => q.get('base') === 'USD'), busyServer);
  await picker(page).click();
  await layer(page).getByRole('button', { name: 'USD', exact: true }).click();
  await expect(main(page).getByRole('status').filter({ hasText: 'Could not read the newest figures. These are from 19:30. The server is busy.' })).toBeVisible();
  await expect(main(page)).toContainText('Still in THB');
  await expect(value(page)).toHaveText(was);
  await layer(page).getByRole('button', { name: /^Growth/ }).click();
  await expect(main(page).getByRole('alert')).toContainText('The server is busy.');
  await expect(main(page).locator('[data-raw]')).toHaveCount(0);
});

// ----- before there are figures -----
test('a first visit shows where the page will be, says that it is loading, and after four seconds that the Sheet is still being read', async ({ page }) => {
  const { go, started } = await hold(page);
  await page.goto(MAIN + '/');
  await started;
  await expect(busy(page)).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Loading your portfolio…' })).toBeAttached();
  await expect(main(page)).not.toContainText('Still reading the Sheet');
  const blocks = await busy(page).boundingBox();
  expect(blocks!.height).toBeGreaterThan(600);
  expect(await busy(page).evaluate(box => box.getAnimations({ subtree: true }).length), 'nothing in it moves').toBe(0);
  await page.clock.runFor(4000);
  await expect(page.getByText('Still reading the Sheet')).toBeVisible({ timeout: 1000 });
  expect(await busy(page).boundingBox(), 'and stays where it is').toEqual(blocks);
  go();
  await shown(page);
  await expect(value(page)).toBeVisible();
  await expect(page.getByText('Still reading the Sheet')).toHaveCount(0);
});

test('a portfolio that has not been read shows an empty page at once, and one in another currency the old figures under their own name, undimmed', async ({ page }) => {
  await open(page, '/');
  const { go } = await hold(page, q => q.get('base') === 'USD' || q.get('p') === 'Growth');
  const usual = await main(page).locator('[aria-busy]').first().evaluate(e => getComputedStyle(e).opacity);
  await picker(page).click();
  await layer(page).getByRole('button', { name: 'USD', exact: true }).click();
  await expect(busy(page)).toBeVisible();
  await expect(main(page)).toContainText('Still in THB');
  await expect(value(page)).toHaveText(/฿\d/);
  expect(await busy(page).evaluate(e => getComputedStyle(e).opacity)).toBe(usual);
  await layer(page).getByRole('button', { name: /^Growth/ }).click();
  await expect(main(page).locator('[data-raw]')).toHaveCount(0);
  await expect(page.getByText(/^Loading your/)).toBeAttached();
  go();
  await shown(page);
  await expect(main(page)).not.toContainText('Still');
  expect((await check(page, { base: 'USD', basis: 'average', p: 'Growth' })).wrong).toEqual([]);
});

// ----- when it fails -----
test('when an update fails the last good figures stay, with the time they are from, the reason and a way to try again', async ({ page }) => {
  await open(page, '/');
  const was = await value(page).innerText(), start = await now(page), bar = page.getByRole('status').filter({ hasText: 'Could not read the newest figures.' });
  await page.route(url => isMain(url), route => route.fulfill({ json: { error: 'The server is busy' } }));
  await page.clock.setFixedTime(start + 5 * MIN);
  await page.getByRole('button', { name: 'Read the Sheet again', exact: true }).click();
  await expect(bar).toContainText('These are from 19:30. The server is busy');
  await expect(value(page)).toHaveText(was);
  await bar.getByRole('button', { name: 'Retry' }).click();
  await expect(bar.getByRole('button', { name: 'Retry' })).toBeEnabled();
  await expect(bar).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await bar.getByRole('button', { name: 'Retry' }).click();
  await expect(bar).toHaveCount(0);
  await expect(value(page)).toHaveText(was);
});

test('when the server cannot be reached on a second visit the copy stays, and says why', async ({ browser }) => {
  const context = await browser.newContext({ timezoneId: 'Asia/Bangkok' }), page = await context.newPage();      // of its own: the errors in the console are expected here
  await page.clock.setFixedTime(await now(page));
  await page.route(url => url.pathname === '/auth/me', route => route.fulfill({ status: 404 }));
  await open(page, '/');
  await kept(page, 'Total\\.THB\\.average');
  const was = await value(page).innerText();
  await page.route(url => isMain(url), route => route.abort());
  await page.reload();
  await expect(main(page)).toContainText('Could not read the newest figures. These are from 19:30. The server could not be reached.');
  await expect(value(page)).toHaveText(was);
  await expect(main(page), 'it is said once').not.toContainText('As of');
  await expect(main(page).locator('[aria-busy="true"] [data-fig="F005"]'), 'nothing is on its way').toHaveCount(0);
  await context.close();
});

test('with nothing to show there is the reason and a way to try again, which brings the figures', async ({ page }) => {
  await page.route(url => isMain(url), route => route.fulfill({ json: { error: 'The Sheet could not be read' } }));
  await page.goto(MAIN + '/');
  const alert = main(page).getByRole('alert');
  await expect(alert).toContainText('The Sheet could not be read');
  await expect(main(page).locator('[data-raw]')).toHaveCount(0);
  await expect(alert.getByRole('button', { name: 'Show the Total' }), 'it is the Total already').toHaveCount(0);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await alert.getByRole('button', { name: 'Retry' }).click();
  await expect(value(page)).toBeVisible();
  await shown(page);
});

test('a portfolio that is no longer in the Sheet is not shown from its copy for longer than it takes to ask', async ({ page }) => {
  await allow(page);
  await open(page, '/holdings?p=Quality');
  await kept(page, 'Quality\\.THB\\.average');
  await page.route(url => isMain(url, q => q.get('p') === 'Quality'), as(404, 'There is no portfolio called Quality.'));
  await page.reload();
  await expect(main(page).getByRole('alert')).toContainText('There is no portfolio called Quality.');
  await expect(main(page).locator('[data-raw]')).toHaveCount(0);
  expect((await copies(page)).filter(k => k.includes('Quality'))).toEqual([]);
  await main(page).getByRole('button', { name: 'Show the Total' }).click();
  await expect(main(page).locator('[data-raw]').first()).toBeVisible();
  await shown(page);
});

for (const look of ['dark', 'light'] as const) test.describe(`${look} theme`, () => {
  test.use({ look });
  for (const width of [1440, 390]) test(`none of these states has serious accessibility findings at ${width} px, or is wider than the window`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    /** But for the page's own tables, which scroll sideways on a phone. */
    const fine = async (what: string) => {
      const found = (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).disableRules('scrollable-region-focusable').analyze()).violations.filter(v => v.impact === 'serious' || v.impact === 'critical').flatMap(v => v.nodes.map(n => `${v.id}: ${n.html.slice(0, 160)}`));
      expect.soft(found, what).toEqual([]);
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), what).toBeLessThanOrEqual(0);
    };
    await allow(page);
    const { go, started } = await hold(page);
    await page.goto(MAIN + '/holdings');
    await started;
    await page.clock.runFor(4000);
    await expect(page.getByText('Still reading the Sheet')).toBeVisible();
    await fine('before there are figures');
    go();
    await shown(page);
    await kept(page, 'Total\\.THB\\.average');
    const again = await hold(page);
    await page.clock.setFixedTime(await now(page) + 26 * HOUR);
    await page.reload();
    await again.started;
    await expect(main(page)).toContainText('As of');
    await fine('the copy');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    again.go();
    await page.route(url => isMain(url), route => route.fulfill({ json: { error: 'The Sheet could not be read (HTTP Error 503).' } }));
    await page.reload();
    await expect(main(page)).toContainText('Could not read the newest figures.');
    await fine('an update that failed');
    await page.goto(MAIN + '/holdings?p=Growth');
    await expect(main(page).getByRole('alert')).toContainText('The Sheet could not be read');
    await fine('nothing to show');
  });
});

// ----- when figures are asked for again -----
/** The portfolios asked for from now on. */
const asks = (page: Page) => { const all: string[] = []; page.on('request', r => { const url = new URL(r.url()); if (isMain(url)) all.push(url.searchParams.get('p')!); }); return all; };
const settled = (page: Page) => page.waitForTimeout(300);
const focus = (page: Page, event = 'focus') => page.evaluate(event => (event === 'focus' ? window : document).dispatchEvent(new Event(event)), event);

test('the figures on screen are asked for again when they are five minutes old, and not before', async ({ page }) => {
  await open(page, '/');
  const start = await now(page), all = asks(page);
  await page.clock.setFixedTime(start + 5 * MIN - 1000);
  await page.clock.runFor(MIN);                                  // the app looks at the clock every now and then
  await settled(page);
  expect(all).toEqual([]);
  await page.clock.setFixedTime(start + 5 * MIN);
  await page.clock.runFor(MIN);
  await settled(page);
  expect(all, 'once, and only what is on screen').toEqual(['Total']);
  await fresh(page).click();
  await expect(layer(page)).toContainText('Figures updated 19:35.');
  await page.keyboard.press('Escape');
  await page.evaluate(() => Object.defineProperty(document, 'hidden', { value: true, configurable: true }));
  await page.clock.setFixedTime(start + HOUR);
  await page.clock.runFor(MIN);
  await settled(page);
  expect(all, 'not while nobody can see it').toEqual(['Total']);
});

test('one who comes back to the tab, or from another window, gets new figures when these are a minute old', async ({ page }) => {
  await open(page, '/');
  const start = await now(page), all = asks(page);
  for (const event of ['focus', 'visibilitychange']) { await page.clock.setFixedTime(start + MIN - 1000); await focus(page, event); }
  await settled(page);
  expect(all).toEqual([]);
  for (const [i, event] of ['focus', 'visibilitychange'].entries()) {
    await page.clock.setFixedTime(start + (i + 1) * MIN);
    await focus(page, event); await focus(page, event);
    await expect.poll(() => all, event).toHaveLength(i + 1);
    await settled(page);
    expect(all, event).toHaveLength(i + 1);
  }
});

test('what failed is tried again before the five minutes are over', async ({ page }) => {
  await page.route(url => isMain(url), route => route.fulfill({ json: { error: 'The server is busy' } }));
  await page.goto(MAIN + '/');
  await expect(main(page)).toContainText('The server is busy');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.clock.runFor(MIN);
  await expect(value(page)).toBeVisible();
  await shown(page);
});

test('the other portfolios are fetched after the first paint, one after another, and then open at once', async ({ page }) => {
  const at: [string, string][] = [];
  let open_ = 0, most = 0;
  await page.route(url => isMain(url), async route => {
    const p = new URL(route.request().url()).searchParams.get('p')!;
    if (p !== 'Total') most = Math.max(most, ++open_);
    at.push([p, await page.evaluate(() => document.querySelector('main [data-fig="F005"]') ? 'after' : 'before')]);
    const answer = await route.fetch();
    if (p !== 'Total') { await page.waitForTimeout(200); open_--; }      // long enough for the next one to be asked for as well, if it did not wait
    await route.fulfill({ response: answer });
  });
  await open(page, '/');
  expect(at).toEqual([['Total', 'before'], ['Quality', 'after'], ['Growth', 'after'], ['World index', 'after'], ['Bitcoin', 'after']]);
  expect(most).toBe(1);
  const { go } = await hold(page);
  await pick(page, 'Growth');
  await expect(value(page)).toBeVisible({ timeout: 1000 });
  expect((await check(page, { ...USUAL, p: 'Growth' })).wrong).toEqual([]);
  expect(await copies(page), 'only what was on screen is kept').not.toContainEqual(expect.stringContaining('Bitcoin'));
  go();
});

test.describe('for people who have not asked for less motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });
  test('the dot fades in once when figures come, and nothing else on the page moves', async ({ page }) => {
    await open(page, '/');
    const start = await now(page), dot = fresh(page).locator('i');
    await dot.evaluate(e => { Object.assign(window, { was: e, fades: [] as string[] }); for (const kind of ['transitionrun', 'animationstart'] as const) document.addEventListener(kind, e => (window as unknown as { fades: string[] }).fades.push(`${(e.target as Element).tagName} ${'propertyName' in e ? e.propertyName : e.animationName}`)); });
    await page.clock.setFixedTime(start + 5 * MIN);
    await focus(page);
    await expect.poll(() => page.evaluate(() => (window as unknown as { fades: string[] }).fades)).toEqual(['I opacity']);
    await shown(page);
    expect(await page.evaluate(() => (window as unknown as { fades: string[] }).fades)).toEqual(['I opacity']);
  });
});
