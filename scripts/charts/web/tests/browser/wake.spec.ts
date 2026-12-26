// Coming back to the app after a while (docs/vaultchart/spec.md, 7.6): what stands there says how old it is, what is lost while a laptop wakes up is asked for
// again soon, and a page whose code is gone since a newer version was put online loads the app again by itself.
import type { Browser, Page } from '@playwright/test';
import { MAIN, expect, open, shown, test } from './support';

const HOUR = 3_600_000, main = (page: Page) => page.getByRole('main');
/** Leaves the tab, and comes back to it hours later. */
async function away(page: Page, hours = 4) {
  const { now } = await (await page.request.get(MAIN + '/api/fixture')).json(), turn = (hidden: boolean) => page.evaluate(hidden => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden }); document.dispatchEvent(new Event('visibilitychange')); if (!hidden) window.dispatchEvent(new Event('focus')); }, hidden);
  await turn(true);
  await page.clock.setFixedTime(now * 1000 + hours * HOUR);
  return () => turn(false);
}
/** Holds back what the server says until `go`. */
async function hold(page: Page, path: string) {
  let go = () => {};
  const free = new Promise<void>(done => { go = done; });
  await page.route(url => url.pathname === path, async route => { await free; await route.fallback(); });
  return go;
}

test('back after hours the figures say when they are from, and nothing moves when the new ones come', async ({ page }) => {
  await open(page, '/');
  const back = await away(page), go = await hold(page, '/api/portfolio'), figure = main(page).locator('[data-fig="F005"]').first(), was = await figure.innerText(), top = await figure.boundingBox();
  await expect(main(page)).not.toContainText('As of');
  await back();
  await expect(main(page)).toContainText('As of 19:30', { timeout: 1000 });
  await expect(page.getByTitle('Where the figures come from', { exact: true })).toHaveAccessibleName(/4 h ago.*as of 19:30/);
  await expect(figure).toHaveText(was);
  expect(await figure.boundingBox()).toEqual(top);
  go();
  await expect(main(page)).not.toContainText('As of');
  expect(await figure.boundingBox()).toEqual(top);
});

test('what is lost on waking is there a moment later without a press', async ({ page }) => {
  await page.addInitScript(() => {
    const real = window.fetch, w = Object.assign(window, { lose: 0, asked: 0 });
    window.fetch = (...args) => { if (String(args[0]).startsWith('/api/portfolio')) { w.asked++; if (w.lose-- > 0) return Promise.reject(new TypeError('Failed to fetch')); } return real(...args); };
  });
  await open(page, '/');
  const back = await away(page);
  await page.evaluate(() => Object.assign(window, { lose: 2, asked: 0 }));
  await back();
  await expect(main(page)).toContainText('These are from 19:30.');
  await expect(main(page), 'after 1 and 3 s').not.toContainText('Could not read the newest figures', { timeout: 6000 });
  await expect(main(page)).not.toContainText('As of');
  expect(await page.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(3);
});

test('the company of a holding is asked for again as the rest of the page is', async ({ page }) => {
  await open(page, '/h/KO');
  await expect(page.getByRole('region', { name: 'Company', exact: true }).locator('[data-fig="F282"]')).toHaveText('66.00');
  const asked: string[] = [], back = await away(page);
  page.on('request', r => asked.push(new URL(r.url()).pathname));
  await back();
  await shown(page);
  for (const path of ['/api/watch', '/api/details', '/api/portfolio']) expect(asked.filter(a => a === path), path).toHaveLength(1);
});

// ----- a newer version -----
/** The app as it was opened before a newer version was put online: the code of the chart page is gone, until the app is loaded again when `mended`. `says`: what the server gives for its first page. */
async function before(browser: Browser, { mended = true, says = (html: string) => html.replace(/index-[\w-]+\.js/, 'index-Another1.js') } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }), page = await context.newPage();      // of its own: the missing file is an error in the console
  let gone = false, loads = 0;
  await context.route(url => url.origin !== new URL(MAIN).origin || url.pathname === '/auth/me', route => route.fulfill({ status: 404 }));
  await context.route(/\/assets\/Chart-/, route => gone ? route.fulfill({ status: 404 }) : route.fallback());
  await context.route(url => url.pathname === '/', async route => { if (route.request().resourceType() !== 'fetch') return route.fallback(); const answer = await route.fetch(); await route.fulfill({ response: answer, body: says(await answer.text()) }); });
  page.on('request', r => { if (r.isNavigationRequest()) { loads++; if (mended) gone = false; } });
  await open(page, '/holdings');
  gone = true;
  loads = 0;
  const chart = () => page.evaluate(() => { history.pushState(null, '', '/markets/chart/SPY'); window.dispatchEvent(new PopStateEvent('popstate')); });
  return { page, chart, loads: () => loads, close: () => context.close() };
}
const alert = (page: Page) => main(page).getByRole('alert');

test('a page whose code is gone since a newer version was put online loads the app again by itself, where one was going', async ({ browser }) => {
  const { page, chart, loads, close } = await before(browser);
  await chart();
  await expect(main(page).locator('canvas').first()).toBeVisible();
  expect([loads(), new URL(page.url()).pathname]).toEqual([1, '/markets/chart/SPY']);
  await close();
});

test('when loading again does not help it is not done twice, and there is the button', async ({ browser }) => {
  const { page, chart, loads, close } = await before(browser, { mended: false });
  await chart();
  await expect(alert(page)).toContainText('This page could not be shown.');
  await page.waitForTimeout(1500);
  expect(loads()).toBe(1);
  await expect(alert(page).getByRole('button', { name: 'Load the app again' })).toBeVisible();
  await close();
});

for (const [why, says] of [['has no newer version', (html: string) => html], ['wants one to sign in', () => '<!doctype html><title>Sign in</title><script>location.hash</script>']] as const) test(`the app is not loaded again when the server ${why}`, async ({ browser }) => {
  const { page, chart, loads, close } = await before(browser, { says });
  await chart();
  await expect(alert(page)).toContainText('This page could not be shown.');
  expect(loads()).toBe(0);
  await close();
});

test('the app is not loaded again under what one is typing', async ({ browser }) => {
  let go = () => {};
  const free = new Promise<void>(done => { go = done; }), { page, chart, loads, close } = await before(browser);
  await page.route(url => url.pathname === '/', async route => { if (route.request().resourceType() === 'fetch') await free; await route.fallback(); });
  await chart();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('KO');
  go();
  await expect(alert(page)).toBeAttached();
  await expect(page.getByRole('combobox', { name: /^Search holdings/ })).toHaveValue('KO');
  expect(loads()).toBe(0);
  await close();
});
