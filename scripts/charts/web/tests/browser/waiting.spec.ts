// What is on screen while an answer is on its way, late, empty or out of date.
import { createServer, get } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { USUAL, check } from './figures';
import { MAIN, expect, open, shown, test } from './support';

const main = (page: Page) => page.locator('main');

/** Holds back the answers to the requests `which` picks, until `go` is called. */
async function hold(page: Page, path: string, which: (q: URLSearchParams) => boolean) {
  let go = () => {}, asked = () => {};
  const free = new Promise<void>(done => { go = done; }), started = new Promise<void>(done => { asked = done; });
  await page.route(url => url.pathname === path && which(url.searchParams), async route => {
    const answer = await route.fetch();
    asked();
    await free;
    await route.fulfill({ response: answer });
  });
  return { go, started };
}

test('a chart keeps its own name and format until the next chart has its numbers', async ({ page }) => {
  const { go, started } = await hold(page, '/api/series', q => q.get('kind') === 'return');      // from the start, as it is also fetched ahead
  await page.goto(MAIN + '/');
  const card = page.locator('[aria-busy]').filter({ has: page.locator('canvas') }).last();
  await expect(card.locator('canvas')).toHaveAttribute('data-fig', 'F012');
  await expect(card).toHaveAttribute('aria-busy', 'false');
  const baht = await card.innerText();
  expect(baht).toContain('฿');
  await page.getByRole('group', { name: 'Chart', exact: true }).getByRole('button', { name: 'Return', exact: true }).click();
  await started;
  await expect(card).toHaveAttribute('aria-busy', 'true');
  expect(await card.innerText()).toBe(baht);
  await expect(card.locator('canvas')).toHaveAttribute('data-fig', 'F012');
  go();
  await shown(page);
  await expect(card.locator('canvas')).toHaveAttribute('data-fig', 'F013');
  expect(await card.innerText()).toMatch(/%/);
  expect(await card.innerText()).not.toContain('฿');
});

test('the return chart does not show one method under the name of another', async ({ page }) => {
  const { go, started } = await hold(page, '/api/series', q => q.get('m') === 'time');      // from the start, as it is also fetched ahead
  await page.goto(MAIN + '/performance');
  const canvas = page.locator('canvas[data-fig="F161"]');
  await expect(canvas).toHaveAttribute('data-method', 'simple');
  await page.getByRole('group', { name: 'How the return is measured', exact: true }).first().getByRole('button', { name: 'Time-weighted', exact: true }).click();
  await started;
  await expect(canvas).toHaveAttribute('data-method', 'simple');
  go();
  await expect(canvas).toHaveAttribute('data-method', 'time');
});

test('hiding an index takes its line away and changes no figure', async ({ page }) => {
  await open(page, '/performance');
  const legend = main(page).locator('section').filter({ has: page.locator('canvas') }).getByRole('listitem'), names = async () => (await legend.allInnerTexts()).map(t => t.replace(/\s*[+−]?[\d.]+%$/, '').trim()).join(', ');
  const others = async () => { const { wrong, all } = await check(page, USUAL); expect(wrong).toEqual([]); return all.filter(f => f.bench !== 'QQQ').map(({ id, row, period, method, bench, part, raw, text }) => JSON.stringify({ id, row, period, method, bench, part, raw, text })).sort(); }, before = await others();
  expect(await names()).toBe('You, S&P 500 (SPY), Nasdaq 100 (QQQ)');
  const nasdaq = page.getByRole('group', { name: 'Benchmarks', exact: true }).getByRole('button', { name: /Nasdaq/ });
  await nasdaq.click();
  await expect.poll(names).toBe('You, S&P 500 (SPY)');
  await shown(page);
  expect(await others()).toEqual(before);
  await nasdaq.click();
  await expect.poll(names).toBe('You, S&P 500 (SPY), Nasdaq 100 (QQQ)');
});

test('an empty reply is an error, not an endless wait', async ({ page }) => {
  await page.route(url => url.pathname === '/api/portfolio', route => route.fulfill({ status: 200, body: '' }));
  await page.goto('/');
  await expect(page.getByText('The server gave no answer (200).')).toBeVisible();
});

test('reading the Sheet again shows what it says now, also when an older request is still on its way', async ({ page }) => {
  await open(page, '/');
  const from = page.getByTitle('Where the figures come from', { exact: true });
  await expect(from).toContainText('Sheet to 18 May');
  // A request that left before the button was pressed, and brings the old answer after it.
  let late = () => {}, asked = () => {}, newer = () => {}, again = () => {}, first = true;
  const free = new Promise<void>(done => { late = done; }), started = new Promise<void>(done => { asked = done; });
  const freeAgain = new Promise<void>(done => { newer = done; }), startedAgain = new Promise<void>(done => { again = done; });
  await page.route(url => url.pathname === '/api/portfolio' && url.searchParams.get('p') === 'Quality', async route => {
    const answer = await route.fetch(), held = first;
    first = false;
    if (held) { asked(); await free; return route.fulfill({ response: answer }); }
    again();
    await freeAgain;
    const said = await answer.json();
    return route.fulfill({ response: answer, json: { ...said, sheet: { ...said.sheet, latest_trade: '2026-05-19' } } });
  });
  await page.clock.setFixedTime(Date.now());                    // every answer kept is old now, so choosing a portfolio asks again
  await page.getByTitle('Portfolio and currency', { exact: true }).click();
  await page.getByRole('group', { name: 'Portfolio', exact: true }).getByRole('button', { name: /^Quality/ }).click();
  await started;
  await Promise.all([page.waitForResponse(r => r.url().includes('/api/sync')), page.getByRole('button', { name: 'Read the Sheet again', exact: true }).click()]);
  late();
  await startedAgain;                                           // the old answer is on the page now, and the new one on its way
  await from.click();
  await expect(page.locator('[data-layer]')).toContainText(/updated \d\d:\d\d\./);      // today, so there is no day before it: not the first hour of 1970
  newer();
  await expect(from).toContainText('Sheet to 19 May');
});

for (const lands of ['before', 'after'] as const)
  test(`an answer fetched ahead that left before the Sheet was read again is asked for again, when it lands ${lands} its portfolio is chosen`, async ({ page }) => {
    let late = () => {}, first = true;
    const free = new Promise<void>(done => { late = done; });
    await page.route(url => url.pathname === '/api/portfolio' && url.searchParams.get('p') === 'Quality', async route => {
      const answer = await route.fetch(), held = first;
      first = false;
      if (held) { await free; return route.fulfill({ response: answer }); }
      const said = await answer.json();
      return route.fulfill({ response: answer, json: { ...said, sheet: { ...said.sheet, latest_trade: '2026-05-19' } } });
    });
    const quality = (r: { url: () => string }) => new URL(r.url()).pathname === '/api/portfolio' && new URL(r.url()).searchParams.get('p') === 'Quality';
    const ahead = page.waitForRequest(quality);
    await page.goto(MAIN + '/');
    await ahead;                                                  // nobody has chosen Quality yet
    const refresh = page.getByRole('button', { name: 'Read the Sheet again', exact: true });
    await Promise.all([page.waitForResponse(r => r.url().includes('/api/sync')), refresh.click()]);
    await expect(refresh).toBeEnabled();                          // it is off until everything on screen is new
    const land = async () => { const landed = page.waitForResponse(quality); late(); await (await landed).finished(); };
    if (lands === 'before') await land();
    await page.getByTitle('Portfolio and currency', { exact: true }).click();
    await page.getByRole('group', { name: 'Portfolio', exact: true }).getByRole('button', { name: /^Quality/ }).click();
    if (lands === 'after') await land();
    await expect(page.getByTitle('Where the figures come from', { exact: true })).toContainText('Sheet to 19 May');
  });

test('prices on the chart page do not wait for the holdings, and a slow answer is not asked for twice', async ({ page }) => {
  let asked = 0;
  const whole = (q: URLSearchParams) => !q.has('gain');
  page.on('request', r => { const url = new URL(r.url()); if (url.pathname === '/api/holdings' && whole(url.searchParams)) asked++; });
  const { go, started } = await hold(page, '/api/holdings', whole);
  await page.goto(MAIN + '/markets/chart/SPY');
  await started;
  const spy = page.locator('[data-fig="F316"][data-row="SPY"]').first();
  await expect(spy).toHaveText(/\d/);
  for (let i = 0; i < 3; i++) await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));      // asks for the prices again, as the timer does
  await page.waitForTimeout(300);
  expect(asked).toBe(1);
  const nvda = page.locator('[data-fig="F314"][data-row="NVDA"]');
  await expect(nvda, 'the shares and costs do not wait for the gains').toHaveText('—');
  await expect(page.locator('[data-fig="F312"][data-row="NVDA"]')).toHaveText(/\d/);
  await nvda.click();
  await expect(page.getByText('The gain is still being worked out.')).toBeVisible();
  await page.keyboard.press('Escape');
  go();
  await expect(nvda).toHaveText(/%/);
});

test('a change of currency or portfolio asks a plan only with its own amounts', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', r => { const url = new URL(r.url()), q = url.searchParams; if (url.pathname.startsWith('/api/plan/')) asked.push([q.get('base'), q.get('p'), q.get('monthly') ?? q.get('new'), q.get('targets')].filter(Boolean).join(' ')); });
  const choose = async (group: string, name: RegExp) => {
    asked.length = 0;
    await page.getByTitle('Portfolio and currency', { exact: true }).click();
    await page.getByRole('group', { name: group, exact: true }).getByRole('button', { name }).click();
    await page.keyboard.press('Escape');
    await shown(page);
  };
  await open(page, '/plan/goal');
  await choose('Currency', /USD/);
  expect.soft(asked, 'the deposit of the goal').toEqual(['USD Total 1500']);
  await page.evaluate(() => { localStorage.setItem('vc.newMoney.USD', '700'); localStorage.setItem('vc.targets.Total', '{"KO":10}'); });
  await open(page, '/plan');
  await choose('Portfolio', /^Quality/);
  expect.soft(asked, 'the targets').toEqual(['USD Quality 700 {}']);
  await choose('Currency', /THB/);
  expect.soft(asked, 'the new money').toEqual(['THB Quality 0 {}']);
});

test('a holding asks for nothing any more once it is closed', async ({ page }) => {
  let asked: string[] = [];
  page.on('request', r => { const url = new URL(r.url()); if (url.pathname.startsWith('/api/')) asked.push(url.pathname + url.search); });
  await open(page, '/holdings?p=Growth');
  await page.keyboard.press('j');
  await page.keyboard.press('Enter');
  const panel = page.locator('[data-panel]');
  await expect(panel.getByRole('heading', { level: 2 })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await shown(page);
  const before = asked.filter(url => /holding|memos|series/.test(url));
  expect(before.length).toBeGreaterThan(0);
  asked = [];
  await page.clock.setFixedTime(Date.now());                    // every answer is old now
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(() => asked.some(url => url.startsWith('/api/portfolio?'))).toBe(true);
  expect(asked.filter(url => before.includes(url))).toEqual([]);            // a holding beside it may still be asked for ahead, for the first time
});

// ----- a request that is not answered -----
const SLOW = 'Still waiting for the server.';
const total = (page: Page) => page.locator('main [data-fig="F005"]').first(), retryOf = (page: Page) => main(page).getByRole('button', { name: 'Retry' }).first(), sheetTo = (page: Page) => page.getByTitle('Where the figures come from', { exact: true });
/** The main answers of the Total, each held until `go(n)` is called with its number, from 0; from `free` on they come at once. The one numbered n says that the Sheet goes to the day 19 + n. */
async function lost(page: Page, free = 1) {
  let asked = 0;
  const gates = Array.from({ length: 9 }, () => { let go = () => {}; const open = new Promise<void>(done => { go = done; }); return { go, open }; });
  await page.route(url => url.pathname === '/api/portfolio' && url.searchParams.get('p') === 'Total', async route => {
    const n = asked++, answer = await route.fetch(), said = await answer.json();
    if (n < free) await gates[n].open;
    await route.fulfill({ response: answer, json: { ...said, sheet: { ...said.sheet, latest_trade: `2026-05-${19 + n}` } } });
  });
  return { go: (n: number) => gates[n].go(), asked: () => asked };
}

/** How many requests to that address are on their way. */
function under(page: Page, which: (url: URL) => boolean = url => url.pathname === '/api/portfolio' && url.searchParams.get('p') === 'Total') {
  const on = new Set<object>(), over = (r: object) => { on.delete(r); };
  page.on('request', r => { if (which(new URL(r.url()))) on.add(r); });
  page.on('requestfinished', over);
  page.on('requestfailed', over);
  return { now: () => on.size };
}

test('what is not answered in 45 seconds is asked for once more, at once and without a click', async ({ page }) => {
  const { asked } = await lost(page);
  await page.goto(MAIN + '/');
  await expect.poll(asked).toBe(1);
  await page.clock.runFor(44_000);
  await expect(page.getByText('Still reading the Sheet')).toBeVisible();
  await expect(retryOf(page)).toHaveCount(0);
  expect(asked(), 'a slow answer is not asked for twice').toBe(1);
  await page.clock.runFor(2000);
  await expect(total(page)).toBeVisible();
  expect(asked()).toBe(2);
});

test('a server that is only slow is waited for in calm words, with at most two requests, and the first of them still counts', async ({ page }) => {
  const { go, asked } = await lost(page, 9), on = under(page);
  await page.goto(MAIN + '/');
  await expect.poll(asked).toBe(1);
  await page.clock.runFor(46_000);
  await expect(main(page)).toContainText(SLOW);
  await expect(main(page)).not.toContainText(/could not|failed/i);
  await expect(page.getByTitle('Where the figures come from', { exact: true })).toHaveAccessibleName(/^Loading/);
  await expect.poll(asked).toBe(2);
  await page.clock.runFor(60_000);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  expect(asked(), 'nor by the clock, nor by coming back').toBe(2);
  for (const n of [3, 4, 5]) { await retryOf(page).click(); await expect.poll(asked).toBe(n); await expect.poll(on.now).toBe(2); await page.clock.runFor(46_000); await expect(retryOf(page)).toBeVisible(); }
  go(0);
  await expect(sheetTo(page)).toContainText('Sheet to 19 May');
  await expect(main(page)).not.toContainText(SLOW);
  await expect.poll(on.now, 'the other one is stopped').toBe(0);
  await page.clock.runFor(50_000);
  await expect(main(page)).not.toContainText(SLOW);
  expect(asked()).toBe(5);
});

test('when both requests are lost the page begins again by itself after a while', async ({ page }) => {
  const { asked } = await lost(page, 2);
  await page.goto(MAIN + '/');
  await expect.poll(asked).toBe(1);
  await page.clock.runFor(46_000);
  await expect.poll(asked).toBe(2);
  await page.clock.runFor(110_000);
  expect(asked()).toBe(2);
  await page.clock.runFor(12_000);
  await expect(main(page)).toContainText('The server could not be reached.');
  await page.clock.runFor(30_000);
  await expect(total(page)).toBeVisible();
  expect(asked()).toBe(3);
});

test('the last good figures stay while the server says nothing, with the time they are from', async ({ page }) => {
  await open(page, '/');
  const was = await total(page).innerText(), { go, asked } = await lost(page, 9), bar = page.getByRole('status').filter({ hasText: 'The newest figures are not here yet. These are from 19:30.' });
  await page.getByRole('button', { name: 'Read the Sheet again', exact: true }).click();
  await expect.poll(asked).toBe(1);
  await page.clock.runFor(46_000);
  await expect(bar).toContainText(SLOW);
  await expect(total(page)).toHaveText(was);
  await expect(sheetTo(page)).toHaveAccessibleName(/newer figures are on their way/);
  await expect(page.getByRole('button', { name: 'Read the Sheet again', exact: true }), 'and Refresh can be pressed again').toBeEnabled();
  await expect.poll(asked).toBe(2);
  go(0);
  await expect(bar).toHaveCount(0);
  await expect(sheetTo(page)).toContainText('Sheet to 19 May');
});

test('an answer in the currency before, or to the question before Refresh, never takes the place of what was asked for since', async ({ page }) => {
  await open(page, '/');
  const { go, asked } = await lost(page, 3), first = page.waitForRequest(r => r.url().includes('/api/portfolio?') && r.url().includes('base=USD'));
  await page.getByTitle('Portfolio and currency', { exact: true }).click();
  await page.locator('[data-layer]').getByRole('button', { name: 'USD', exact: true }).click();
  await first;
  await page.keyboard.press('Escape');
  await expect(main(page)).toContainText('Still in THB');
  await page.getByRole('button', { name: 'Read the Sheet again', exact: true }).click();
  await expect.poll(asked).toBe(2);
  go(1);      // the one after Refresh
  await expect(sheetTo(page)).toContainText('Sheet to 20 May');
  await expect(main(page)).not.toContainText('Still in THB');
  await expect(total(page)).toContainText('$');
  go(0);
  await page.waitForTimeout(300);
  await expect(sheetTo(page)).toContainText('Sheet to 20 May');
});

test('something fetched ahead that is lost does not keep the rest from being fetched ahead', async ({ page }) => {
  const asked: string[] = [];
  await page.route(url => url.pathname === '/api/portfolio' && url.searchParams.get('p') !== 'Total', async route => { const p = new URL(route.request().url()).searchParams.get('p')!; asked.push(p); if (asked.length > 1) await route.fallback(); });
  await page.goto(MAIN + '/');
  await expect(total(page)).toBeVisible();
  await page.clock.runFor(1000);
  await expect.poll(() => asked.length).toBe(1);
  await page.clock.runFor(46_000);
  await expect(async () => { await page.clock.runFor(1000); expect(new Set(asked).size).toBeGreaterThan(2); }).toPass();
  expect(asked.filter(p => p === asked[0]), 'what nobody looks at is not asked for again').toHaveLength(1);
  await expect(main(page)).not.toContainText(SLOW);
});

test('a page whose own code does not come says so after 45 seconds, and is shown when it comes after all', async ({ page }) => {
  let go = () => {};
  const free = new Promise<void>(done => { go = done; });
  await page.route(/\/assets\/Risk-.*\.js/, async route => { await free; await route.fallback(); });
  await page.goto(MAIN + '/performance/risk');
  const says = page.getByRole('status').filter({ hasText: 'Still waiting for a file of the app.' });
  await expect(page.getByText(/^Loading your/)).toBeAttached();
  await page.waitForTimeout(500);
  await page.clock.runFor(40_000);
  await expect(says).toHaveCount(0);
  await page.clock.runFor(6000);
  await expect(says.getByRole('button', { name: 'Load the app again' })).toBeVisible();
  go();
  await expect(says).toHaveCount(0);
  await expect(page.locator('main [data-fig]').first()).toBeVisible();
});

test('Refresh does not wait for a lost request, and what that brings later does not take the place of the newer answer', async ({ page }) => {
  const { go, asked } = await lost(page);
  await page.goto(MAIN + '/');
  await expect.poll(asked).toBe(1);
  await page.getByRole('button', { name: 'Read the Sheet again', exact: true }).click();
  await expect(sheetTo(page)).toContainText('Sheet to 20 May');
  const landed = page.waitForResponse(r => new URL(r.url()).pathname === '/api/portfolio');
  go(0);
  await (await landed).finished();
  await page.waitForTimeout(300);
  await expect(sheetTo(page)).toContainText('Sheet to 20 May');
  expect(asked()).toBe(2);
});

test('a Sheet that is not read in 45 seconds does not keep the figures from being asked for', async ({ page }) => {
  await page.addInitScript(() => { AbortSignal.timeout = ms => { const stop = new AbortController(); setTimeout(() => stop.abort(new DOMException('', 'TimeoutError')), ms); return stop.signal; }; });      // by the clock of the test
  await open(page, '/');
  const { asked } = await lost(page, 0), refresh = page.getByRole('button', { name: 'Read the Sheet again', exact: true }), reading = page.waitForRequest(r => r.url().endsWith('/api/sync'));
  await page.route(url => url.pathname === '/api/sync', () => {});
  await refresh.click();
  await reading;
  expect(asked()).toBe(0);
  await page.clock.runFor(46_000);
  await expect.poll(asked).toBe(1);
  await expect(refresh).toBeEnabled();
});

test('a long answer that keeps coming is waited for', async ({ page }) => {
  await page.addInitScript(() => {
    const real = window.fetch;
    window.fetch = async (...args) => {
      const r = await real(...args);
      if (!String(args[0]).startsWith('/api/portfolio')) return r;
      const all = new Uint8Array(await r.arrayBuffer()), size = Math.ceil(all.length / 4);
      let i = 0;
      return new Response(new ReadableStream({ async pull(to) { if (i) await new Promise(next => setTimeout(next, 30_000)); if (i < 4) to.enqueue(all.slice(i * size, ++i * size)); else to.close(); } }, { highWaterMark: 0 }));
    };
  });
  let asked = 0;
  page.on('request', r => { const url = new URL(r.url()); if (url.pathname === '/api/portfolio' && url.searchParams.get('p') === 'Total') asked++; });
  await page.goto(MAIN + '/');
  await expect(page.getByText(/^Loading your/)).toBeAttached();
  for (let i = 0; i < 11; i++) { await page.clock.runFor(10_000); await expect(main(page)).not.toContainText(SLOW, { timeout: 100 }); }      // 110 s of it
  expect(asked).toBe(1);
  await expect(async () => { await page.clock.runFor(5000); await expect(total(page)).toBeVisible({ timeout: 500 }); }).toPass();
});

test('when the network is there again what failed is asked for at once', async ({ page }) => {
  await page.route(url => url.pathname === '/api/portfolio', route => route.fulfill({ json: { error: 'The server is busy' } }));
  await page.goto(MAIN + '/');
  await expect(main(page)).toContainText('The server is busy');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(total(page)).toBeVisible({ timeout: 5000 });
});

test('a request that was lost before the sign-in ended says nothing over that, and does not hold up the figures after signing in again', async ({ page, context }) => {
  await open(page, '/');
  const { go, asked } = await lost(page), on = under(page);
  await page.getByRole('button', { name: 'Read the Sheet again', exact: true }).click();
  await expect.poll(asked).toBe(1);
  await context.newPage().then(async other => { await other.goto(MAIN + '/icon.svg'); await other.evaluate(() => { new BroadcastChannel('vc-sign-in').postMessage('ended'); }); });
  await expect(main(page)).toContainText('Your sign-in has ended.');
  await expect.poll(on.now, 'nothing of the owner is on its way any more').toBe(0);
  go(0);
  await page.clock.runFor(50_000);
  await expect(main(page)).toContainText('Your sign-in has ended.');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(total(page)).toBeVisible();
});

test('the browser does not hold the second request back while the first one is lost', async ({ browser }) => {
  // Over a server of its own: with `page.route` the browser has no cache, and it is there that Chrome lets one request wait 20 s for another to the same address.
  let asked = 0;
  const server = createServer((request, reply) => {
    if (request.url!.startsWith('/api/portfolio') && !asked++) return;
    get(MAIN + request.url, answer => { reply.writeHead(answer.statusCode!, answer.headers); answer.pipe(reply); });
  });
  await new Promise<void>(done => { server.listen(0, '127.0.0.1', done); });
  const context = await browser.newContext(), page = await context.newPage();
  await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  await expect.poll(() => asked).toBe(1);
  await page.getByRole('button', { name: 'Read the Sheet again', exact: true }).click();
  await expect(total(page)).toBeVisible({ timeout: 10_000 });
  await context.close();
  server.closeAllConnections();
  server.close();
});
