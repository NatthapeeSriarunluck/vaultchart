// What is on screen while an answer is on its way, late, empty or out of date.
import { USUAL, check } from './figures';
import { MAIN, expect, open, shown, test } from './support';

const main = (page: import('@playwright/test').Page) => page.locator('main');

/** Holds back the answers to the requests `which` picks, until `go` is called. */
async function hold(page: import('@playwright/test').Page, path: string, which: (q: URLSearchParams) => boolean) {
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
  await open(page, '/');
  const card = page.locator('[aria-busy]').filter({ has: page.locator('canvas') }).last(), baht = await card.innerText();
  expect(baht).toContain('฿');
  const { go, started } = await hold(page, '/api/series', q => q.get('kind') === 'return');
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
  await open(page, '/performance');
  const canvas = page.locator('canvas[data-fig="F161"]');
  await expect(canvas).toHaveAttribute('data-method', 'simple');
  const { go, started } = await hold(page, '/api/series', q => q.get('m') === 'time');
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
  page.on('request', r => { if (new URL(r.url()).pathname === '/api/holdings') asked++; });
  const { go, started } = await hold(page, '/api/holdings', () => true);
  await page.goto(MAIN + '/markets/chart/SPY');
  await started;
  const spy = page.locator('[data-fig="F316"][data-row="SPY"]').first();
  await expect(spy).toHaveText(/\d/);
  for (let i = 0; i < 3; i++) await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));      // asks for the prices again, as the timer does
  await page.waitForTimeout(300);
  expect(asked).toBe(1);
  await expect(page.locator('[data-fig="F315"]')).toHaveCount(0);
  go();
  await expect(page.locator('[data-fig="F315"]').first()).toBeVisible();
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
