// The `test` every browser spec uses: the clock stands at the fixture's own time, nothing may leave the two fixture
// servers, and a page error or console error fails the test.
import { test as base, expect, type Locator, type Page, type Request } from '@playwright/test';
import type { Place, Step } from '../../src/figures/registry';

export { expect };
export const MAIN = process.env.VC_MAIN!;
export const SHORT = process.env.VC_SHORT!;
if (!MAIN || !SHORT) throw new Error('Run these with: scripts/py -m scripts.charts.browser');
/** What a figure that went wrong looks like. */
export const BROKEN = /\b(NaN|undefined|Infinity)\b|\[object Object\]/g;
const SITES = [MAIN, SHORT].map(url => new URL(url).origin);

async function fixture(page: Page, site: string): Promise<{ now: number; refused: string[] }> {
  return (await page.request.get(site + '/api/fixture')).json();
}
const fixClock = async (page: Page, site: string) => page.clock.setFixedTime((await fixture(page, site)).now * 1000);

/** The requests of a page that have no answer yet, how many there have been, and whether it has gone quiet since it was loaded. */
const requests = new WeakMap<Page, { open: Set<Request>; made: number; quiet: boolean }>();
function follow(page: Page) {
  const seen = { open: new Set<Request>(), made: 0, quiet: false };
  page.on('request', r => { seen.open.add(r); seen.made++; if (r.isNavigationRequest() && r.frame() === page.mainFrame()) seen.quiet = false; });
  page.on('requestfinished', r => { seen.open.delete(r); });
  page.on('requestfailed', r => { seen.open.delete(r); });
  requests.set(page, seen);
}
/** Wait, once for each load, until every request has its answer and the page, having drawn it, asks for nothing more. The same as Playwright's
 *  "networkidle", which adds half a second to every page a test opens. */
async function quiet(page: Page) {
  const seen = requests.get(page);
  if (!seen) return page.waitForLoadState('networkidle');      // a page the test opened itself
  await page.waitForLoadState('load');
  for (let made = -1; !seen.quiet; seen.quiet = !seen.open.size && made === seen.made) {
    await expect.poll(() => seen.open.size, { intervals: [10, 20, 20, 50], timeout: 30_000, message: 'requests without an answer' }).toBe(0);
    made = seen.made;
    await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => setTimeout(done, 50))));
  }
}

export const test = base.extend<{ look: 'dark' | 'light' }>({
  look: ['dark', { option: true }],
  page: async ({ page, context, look }, use) => {
    const outside: string[] = [], errors: string[] = [];
    follow(page);
    await context.route(url => /^https?:$/.test(url.protocol) && !SITES.includes(url.origin), route => { outside.push(route.request().url()); return route.abort(); });
    // The app never reads the body of this 404, so Chrome keeps the request open and the page never goes quiet.
    await context.route(url => url.pathname === '/auth/me', route => route.fulfill({ status: 404 }));
    await context.routeWebSocket(/./, ws => { outside.push(ws.url()); ws.close(); });
    context.on('weberror', e => errors.push(String(e.error())));
    context.on('console', m => {
      if (m.type() !== 'error') return;
      // 404s that are normal: a company with no logo, a holding that never was, and no sign-in on this machine.
      const from = m.location().url;
      if (m.text().includes('status of 404') && /\/api\/(logo|(holding|year)\?)|\/auth\/me/.test(from)) return;
      errors.push(`${m.text()} ${from}`);
    });
    await fixClock(page, MAIN);
    await setStored(page, { look });
    await use(page);
    await page.unrouteAll({ behavior: 'ignoreErrors' });      // a request a test still held back must not fail the run after it
    expect.soft(outside, 'requests that left the fixture servers').toEqual([]);
    expect.soft(errors, 'page and console errors').toEqual([]);
    for (const site of SITES) expect.soft((await fixture(page, site)).refused, 'outside requests the server refused').toEqual([]);
  },
});

/** A section in the navbar. How many holdings need attention stands beside Reviews, and is not part of the name. */
export const section = (name: string) => new RegExp(`^${name}(?=[,.]|$)`);
export const uncounted = (names: string[]) => names.map(name => name.replace(/(\s|, )\d+( needs?.*)?$/, ''));

/** Wait until the page has nothing left to load and its figures are on screen. */
export async function shown(page: Page) {
  await expect(page.locator('main')).toBeVisible();
  await quiet(page);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await expect(page.getByText(/^(Loading|Working out).*…$/)).toHaveCount(0);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** Put one step of the registry's way to a figure into effect: a saved setting is already in place by then. */
export async function take(page: Page, step: Step) {
  if (step[0] === 'open') await page.getByRole('button', { name: new RegExp(`(^| )${step[1]}$`) }).focus();      // its name begins with the figure it opens from
  if (step[2] === 'last') await shown(page);      // the last one may belong to a chart that is still on its way
  if (step[0] === 'press') { const buttons = page.getByRole('button', { name: step[1], exact: true }); const button = step[2] ? buttons.last() : buttons.first(); if (await button.getAttribute('aria-expanded') !== 'true') await button.click(); }      // pressed again it would close
  if (step[0] === 'choose') {
    const select = page.getByRole('combobox', { name: step[1], exact: true }), group = step[1] ? page.getByRole('group', { name: step[1], exact: true }) : page;
    if (step[1] && await select.count()) await select.selectOption({ label: step[2] });
    else await group.getByRole('button', { name: step[2], exact: true }).first().click();
  }
}
/** Go to a figure's place in the app. */
export async function reveal(page: Page, { page: path, steps = [] }: Place) {
  await setStored(page, Object.fromEntries(steps.filter(s => s[0] === 'set').map(s => [s[1], s[2]])));
  await open(page, path);
  for (const step of steps) await take(page, step);
  await shown(page);
}

/** Open a page of the main fixture (or of `site`) and wait for its figures. */
export async function open(page: Page, path: string, site = MAIN) {
  if (site !== MAIN) await fixClock(page, site);
  await page.goto(site + path);
  await shown(page);
}

/** Set the app's saved settings before the page loads. A value the page later changes is left alone on reload. */
export async function setStored(page: Page, values: Record<string, unknown>) {
  await page.addInitScript(all => {
    for (const [key, value] of Object.entries(all)) if (localStorage.getItem('vc.' + key) === null) localStorage.setItem('vc.' + key, JSON.stringify(value));
  }, values);
}
/** The words in `where` that stand out too little from what is under them, now, as the pointer lies. Axe leaves out what it is not sure of. */
export const faint = (where: Locator) => where.evaluate((where: HTMLElement) => {
  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;
  const paint = (colour: string) => { pen.fillStyle = colour; pen.fillRect(0, 0, 1, 1); };
  const light = () => { const [r, g, b] = [...pen.getImageData(0, 0, 1, 1).data].map(c => c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05; };
  return [where, ...where.querySelectorAll<HTMLElement>('*')].filter(e => e.checkVisibility() && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim())).flatMap(e => {
    const layers: Element[] = [];
    for (let up: Element | null = e; up; up = up.parentElement) layers.unshift(up);
    for (const layer of layers) paint(getComputedStyle(layer).backgroundColor);
    const under = light();
    paint(getComputedStyle(e).color);
    const ratio = Math.max(light(), under) / Math.min(light(), under);
    return ratio < 4.5 ? [`${e.innerText}: ${ratio.toFixed(2)} to 1`] : [];
  });
});

type Point = [x: number, y: number];
/** Fingers on the canvas of a candle chart, from its top left corner. `to` moves them in steps, as a hand does. */
export async function hand(page: Page, canvas = page.locator('main canvas')) {
  const cdp = await page.context().newCDPSession(page), at = (await canvas.boundingBox())!;
  let now: Point[] = [];
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[], first = 0) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], i) => ({ x: at.x + x, y: at.y + y, id: first + i })) });
  return {
    down: async (...points: Point[]) => { now = [...now, ...points]; await send('touchStart', now); },
    to: async (...points: Point[]) => { const from = now; for (let i = 1; i <= 8; i++) { now = points.map(([x, y], k) => [from[k][0] + (x - from[k][0]) * i / 8, from[k][1] + (y - from[k][1]) * i / 8]); await send('touchMove', now); } },
    /** Lifts all fingers, or only the last one: then the event names the finger that goes. */
    up: async (all = true) => { if (all) await send('touchEnd', []); else await send('touchEnd', now.slice(-1), now.length - 1); now = all ? [] : now.slice(0, -1); },
  };
}
