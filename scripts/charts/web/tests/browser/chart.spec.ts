// The chart page and the Watchlist as parts of the app: what a choice asks the server for, what another window may change, and what is said
// when an answer is late or does not come. The candle engine itself has unit tests (tests/unit/engine.test.ts).
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { sideways, small, sound } from './sound';
import { MAIN, SHORT, expect, faint, open, setStored, shown, take, test } from './support';

const at = (page: Page) => { const url = new URL(page.url()); return decodeURIComponent(url.pathname) + ' ' + url.searchParams.get('i'); };
const box = (page: Page) => page.getByRole('combobox', { name: 'Search symbol' });
const panel = (page: Page, symbol: string) => page.locator(`aside [data-fig="F315"][data-row="${symbol}"]`);
const results = (page: Page) => page.locator('.vc-bar ul li');
const drawings = (page: Page, symbol: string) => page.evaluate(of => (JSON.parse(localStorage.getItem('vc.drawings') ?? '{}')[of] ?? []).length, symbol);
/** Everything the page asks for from now on that is about one symbol, as "what symbol interval". */
function listen(page: Page) {
  const asked: string[] = [];
  page.on('request', r => {
    const { pathname, searchParams: q } = new URL(r.url()), what = pathname.match(/^\/api\/(chart|trades|levels|ext)$/)?.[1];
    if (what && !q.has('recent') && !q.has('p')) asked.push([what, q.get('symbol') ?? q.get('symbols'), q.get('interval')].filter(Boolean).join(' '));
  });
  return asked;
}
const once = (symbol: string, interval: string) => [`chart ${symbol} ${interval}`, `ext ${symbol}`, `levels ${symbol}`, `trades ${symbol}`];
/** A minute goes by, after which a chart that was left is no longer the latest. */
const aMinute = async (page: Page) => page.clock.setFixedTime(await page.evaluate(() => Date.now()) + 60_000);
/** The answer to a search comes when it is let go. */
async function holdSearch(page: Page) {
  let go = () => {}, asked = () => {};
  const free = new Promise<void>(done => { go = done; }), started = new Promise<void>(done => { asked = done; });
  await page.route('**/api/search?*', async route => { const response = await route.fetch(); asked(); await free; await route.fulfill({ response }); });
  return { go, started };
}

test('a symbol that is chosen is asked for once, wherever it is chosen', async ({ page }) => {
  await open(page, '/markets/chart/SPY?i=1d');
  const asked = listen(page);
  const ways: [how: string, symbol: string, choose: () => Promise<unknown>][] = [
    ['in the side panel', 'NVDA', () => panel(page, 'NVDA').click()],
    ['in the search box', 'TSLA', async () => { await box(page).fill('TSLA'); await box(page).press('Enter'); }],
    ['in the palette', 'KO', async () => { await page.keyboard.press('Control+k'); await page.keyboard.type('KO'); await page.getByRole('option', { name: /^KO .*open the chart/i }).or(page.getByRole('option', { name: /^KO .*(NYSE|Coca)/ })).last().click(); }],
    ['with Back', 'TSLA', () => page.goBack()]];
  for (const [how, symbol, choose] of ways) {
    await aMinute(page);
    asked.length = 0;
    await choose();
    await expect(page).toHaveTitle(new RegExp(`^${symbol} [\\d,.]+ · `));
    await shown(page);
    const others = asked.filter(what => what.split(' ')[1] !== symbol);
    expect.soft(asked.filter(what => !others.includes(what)).sort(), how).toEqual(once(symbol, '1d'));
    expect.soft(others.length ? others : ['chart'], `${how}: of the others at most the chart of one, that may be next`).toEqual([expect.stringMatching(/^chart/)]);
  }
});

test('a chart that was left a moment ago is there without being asked for again', async ({ page }) => {
  await open(page, '/markets/chart/SPY?i=1d');
  await panel(page, 'NVDA').click();
  await expect(page).toHaveTitle(/^NVDA [\d,.]+ · /);
  await shown(page);
  const asked = listen(page), newest = page.waitForRequest(r => { const q = new URL(r.url()).searchParams; return q.get('symbol') === 'SPY' && q.has('recent'); }, { timeout: 4000 });
  await page.goBack();
  await expect(page).toHaveTitle(/^SPY [\d,.]+ · /);
  await newest;                                  // before the next of the five seconds could bring them
  await shown(page);
  expect([...asked].sort()).toEqual(once('SPY', '1d').slice(1));
  asked.length = 0;
  await panel(page, 'NVDA').click();
  await expect(page, 'also from a row').toHaveTitle(/^NVDA [\d,.]+ · /);
  await shown(page);
  expect([...asked].sort()).toEqual(once('NVDA', '1d').slice(1));
});

test('a row under a resting mouse or with the focus has its chart read before it is opened, and one that is passed over has not', async ({ page }) => {
  await open(page, '/markets/chart/SPY?i=1d');
  const asked = listen(page), charts = () => asked.filter(a => a.startsWith('chart'));
  for (const symbol of ['AAPL', 'KO', 'TSLA']) await panel(page, symbol).dispatchEvent('pointerover', { pointerType: 'mouse' }).then(() => panel(page, symbol).dispatchEvent('pointerout', { pointerType: 'mouse' }));
  await page.waitForTimeout(300);
  expect(charts(), 'passed over').toEqual([]);
  await panel(page, 'NVDA').hover();
  await expect.poll(charts).toEqual(['chart NVDA 1d']);
  await page.waitForLoadState('networkidle');
  await panel(page, 'NVDA').click();
  await expect(page).toHaveTitle(/^NVDA [\d,.]+ · /);
  await shown(page);
  expect([...asked].sort()).toEqual(once('NVDA', '1d'));
  await page.mouse.move(400, 400);
  await panel(page, 'KO').focus();
  await expect.poll(charts).toEqual(['chart NVDA 1d', 'chart KO 1d']);
});

for (const width of [1440, 360]) test(`a chart that was left a minute ago is there at once and says that it is not the latest, for as long as that takes, at ${width} px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await open(page, '/markets/chart/SPY?i=1d');
  const line = page.locator('main footer'), said = line.getByRole('status'), chart = page.getByRole('region', { name: 'Chart', exact: true }), box = await page.locator('main canvas[role="img"]').boundingBox();
  await page.evaluate(() => { history.pushState(null, '', '/markets/chart/NVDA?i=1d'); dispatchEvent(new PopStateEvent('popstate')); });
  await expect(page).toHaveTitle(/^NVDA [\d,.]+ · /);
  await shown(page);
  await aMinute(page);
  let land = () => {};
  const held = new Promise<void>(done => { land = done; });
  await page.route(url => url.pathname === '/api/chart', async route => { await held; await route.continue(); });
  await page.goBack();
  await expect(said).toHaveText('Not the latest, from 19:30');
  await expect(line).toContainText('Loading SPY…');
  await expect(chart.locator('b').first()).toHaveText('SPY');
  await expect(page).toHaveTitle('SPY · Vaultchart');      // no price
  await expect(page.locator('#root')).not.toContainText('Live, updated');
  expect(await page.locator('main canvas[role="img"]').boundingBox(), 'the chart keeps its room').toEqual(box);
  await page.waitForTimeout(5500);                         // a tick of the live prices goes by
  await expect(said).toHaveText('Not the latest, from 19:30');
  land();
  await expect(line).toContainText('Live, updated 19:31');
  await expect(said).toHaveCount(0);
  await expect(page).toHaveTitle(/^SPY [\d,.]+ · /);
});

test('the chart that is left is not asked for once more, also when it did not load', async ({ page }) => {
  await page.route(url => url.pathname === '/api/chart' && url.searchParams.get('symbol') === 'TSLA', route => route.fulfill({ json: { error: 'no answer' } }));
  await open(page, '/markets/chart/TSLA?i=1d');
  await expect(page.getByText('Could not load TSLA')).toBeVisible();
  const asked = listen(page);
  await panel(page, 'KO').click();
  await expect(page).toHaveTitle(/^KO [\d,.]+ · /);
  await shown(page);
  expect([...asked].sort()).toEqual(once('KO', '1d'));
});

test('Back and Forward between charts of another symbol and interval ask for one chart each', async ({ page }) => {
  await open(page, '/markets/chart/SPY?i=1d');
  await panel(page, 'NVDA').click();
  await expect.poll(() => at(page)).toBe('/markets/chart/NVDA 1d');
  await take(page, ['choose', 'Interval', 'W']);
  await expect.poll(() => at(page)).toBe('/markets/chart/NVDA 1w');
  await shown(page);
  const asked = listen(page);
  for (const [way, symbol, interval] of [['goBack', 'SPY', '1d'], ['goForward', 'NVDA', '1w']] as const) {
    await aMinute(page);
    asked.length = 0;
    await page[way]();
    await expect(page).toHaveTitle(new RegExp(`^${symbol} [\\d,.]+ · `));
    await shown(page);
    expect.soft([...asked].sort(), way).toEqual(once(symbol, interval));
  }
});

test('a window keeps its own interval when another symbol is chosen in it, whatever another window shows', async ({ page, context }) => {
  await open(page, '/markets/chart/NVDA?i=1d');
  const other = await context.newPage();
  await other.goto(MAIN + '/markets/chart/SPY?i=1w');
  await shown(other);
  await panel(page, 'KO').click();
  await expect.poll(() => at(page), 'from the side panel').toBe('/markets/chart/KO 1d');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('spdr');
  await page.getByRole('option', { name: /^SPY SPDR/ }).click();
  await expect.poll(() => at(page), 'from the palette').toBe('/markets/chart/SPY 1d');
  await page.getByRole('navigation', { name: 'Main', exact: true }).filter({ visible: true }).getByRole('link', { name: 'Holdings', exact: true }).click();
  await expect(page).toHaveURL(/\/holdings\?p=Total&view=table&r=1D&cols=overview$/);          // and it goes nowhere else
  await other.close();
});

test('the interval that is shown, pressed again, reads the chart again', async ({ page }) => {
  await open(page, '/markets/chart/AAPL?i=1d');
  const asked = listen(page), weekly = () => asked.filter(a => a === 'chart AAPL 1w').length;
  await page.route('**/api/chart?*', route => route.fulfill({ json: { error: 'no answer' } }));
  await take(page, ['choose', 'Interval', 'W']);
  const failed = page.getByText('Could not load AAPL');
  await expect(failed).toBeVisible();
  await page.unroute('**/api/chart?*');
  await take(page, ['choose', 'Interval', 'W']);
  await expect(failed, 'a chart that did not load').toHaveCount(0, { timeout: 5000 });
  await shown(page);
  const before = weekly();
  await take(page, ['choose', 'Interval', 'W']);
  await expect.poll(weekly, 'one that did, after the computer has slept for example').toBe(before + 1);
});

test('what is typed in the search of the chart is kept until something is found for it', async ({ page }) => {
  await open(page, '/markets/chart/SPY');
  const { go, started } = await holdSearch(page);
  await box(page).fill('coca cola');
  await box(page).press('Enter');                                     // before the results are there
  await expect(box(page)).toHaveValue('coca cola');
  await started;
  go();
  await expect(page.getByText('Nothing fits "coca cola".')).toBeVisible();      // it is written Coca-Cola there
  await expect(box(page)).toBeFocused();
  await box(page).fill('coca');
  await expect(results(page).first()).toContainText('KO');
  await box(page).press('Enter');
  await expect.poll(() => at(page)).toBe('/markets/chart/KO 1d');
  await expect(box(page)).toHaveValue('');
  await page.unroute('**/api/search?*');
  await page.route('**/api/search?*', route => route.fulfill({ json: { error: 'Could not reach Yahoo Finance' } }));
  await box(page).fill('walt disney');
  await expect(page.getByText('The search did not answer.')).toBeVisible();
  await box(page).fill('');
  await box(page).press('Enter');
  await expect(box(page), 'Enter in an empty box leaves it').not.toBeFocused();
});

test('Enter in the search of the chart goes by the text that is there now, and a late answer opens nothing', async ({ page }) => {
  await open(page, '/markets/chart/SPY');
  await box(page).fill('NV');
  await expect(results(page).first()).toContainText('NVDA');
  await box(page).fill('MSFT');
  await box(page).press('Enter');
  await expect.poll(() => at(page), 'not what the text before it found').toBe('/markets/chart/MSFT 1d');
  const { go, started } = await holdSearch(page);
  await box(page).fill('KO');
  await started;
  await box(page).press('Enter');
  await expect.poll(() => at(page)).toBe('/markets/chart/KO 1d');
  const landed = page.waitForResponse('**/api/search?*');
  go();
  await (await landed).finished();
  await page.waitForTimeout(200);
  await expect(results(page), 'a list over the chart').toHaveCount(0);
});

test('a search that did not answer is asked again with Enter', async ({ page }) => {
  await open(page, '/markets/chart/SPY');
  await page.route('**/api/search?*', route => route.fulfill({ json: { error: 'no answer' } }));
  await box(page).fill('walt disney');
  await expect(page.getByText('The search did not answer.')).toBeVisible();
  await page.unroute('**/api/search?*');
  await box(page).press('Enter');
  await expect.poll(() => at(page)).toBe('/markets/chart/DIS 1d');
});

test('the Enter that ends a word in an input method opens nothing', async ({ page }) => {
  await open(page, '/markets/chart/SPY');
  await box(page).fill('KO');
  await expect(results(page).first()).toContainText('KO');
  await box(page).evaluate(field => { field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })); });
  await page.waitForTimeout(100);
  expect(at(page)).toBe('/markets/chart/SPY 1d');
  await expect(box(page)).toHaveValue('KO');
});

for (const [path, row] of [['/markets?list=Holdings', '[data-fig="F263"]:has-text("DIS")'], ['/markets/chart/SPY', 'aside [data-fig="F315"][data-row="DIS"]']])
  test(`${path}: an answer from before the Sheet was read again does not take the place of the newer one`, async ({ page }) => {
    let asked = 0, go = () => {};
    const old = new Promise<void>(done => { go = done; });
    await page.route('**/api/holdings', async route => {
      const first = !asked++, response = await route.fetch(), said = await response.json();
      if (first) { await old; return route.fulfill({ response }); }
      await route.fulfill({ response, json: { ...said, positions: [...said.positions, { ...said.positions[0], ticker: 'DIS', symbol: 'DIS' }] } });
    });
    await page.goto(MAIN + path);
    await expect.poll(() => asked).toBe(1);
    await page.getByRole('button', { name: 'Read the Sheet again', exact: true }).click();
    await expect(page.locator(row).first()).toBeVisible({ timeout: 5000 });
    go();
    await page.waitForTimeout(500);
    await expect(page.locator(row).first()).toBeVisible();
  });

test('a company typed as one word and Enter opens its chart, also before the search has answered', async ({ page }) => {
  await open(page, '/markets/chart/SPY');
  const { go, started } = await holdSearch(page);
  await box(page).fill('tesla');
  await box(page).press('Enter');
  await started;
  expect(at(page), 'TESLA is no symbol').toBe('/markets/chart/SPY 1d');
  go();
  await expect.poll(() => at(page)).toBe('/markets/chart/TSLA 1d');
  await expect(box(page)).toHaveValue('');
  await page.unroute('**/api/search?*');
  await page.route(url => /^\/api\/(chart|levels)$/.test(url.pathname) && url.searchParams.get('symbol') === 'QWXYZ', route => route.fulfill({ json: { error: 'no answer' } }));
  await box(page).fill('QWXYZ');
  await box(page).press('Enter');
  await expect.poll(() => at(page), 'what the search does not know is taken as it is').toBe('/markets/chart/QWXYZ 1d');
});

test('an answer that comes after a click elsewhere opens no list, and opens no chart', async ({ page }) => {
  await open(page, '/markets/chart/SPY');
  const { go, started } = await holdSearch(page);
  await box(page).fill('tesla');
  await started;
  await box(page).press('Enter');
  await page.locator('main canvas[role="img"]').click({ position: { x: 400, y: 300 } });
  const landed = page.waitForResponse('**/api/search?*');
  go();
  await (await landed).finished();
  await page.waitForTimeout(200);
  await expect(results(page)).toHaveCount(0);
  expect(at(page)).toBe('/markets/chart/SPY 1d');
});

test('a new search does not begin with what the one before it found', async ({ page }) => {
  await open(page, '/markets/chart/SPY');
  await box(page).fill('disney');
  await expect(results(page).first()).toContainText('DIS');
  await box(page).press('Enter');
  await expect.poll(() => at(page)).toBe('/markets/chart/DIS 1d');
  const { go, started } = await holdSearch(page);
  await box(page).fill('mi');
  await started;
  await expect(results(page)).toHaveCount(0);
  go();
  await expect(results(page).first()).toContainText('MSFT');
});

test('Ctrl Z leaves the drawings of a symbol that is not on screen', async ({ page }) => {
  await open(page, '/markets/chart/AAPL');
  await page.getByTitle(/^Horizontal line/).click();
  await page.locator('main canvas[role="img"]').click({ position: { x: 400, y: 200 } });
  await panel(page, 'KO').click();
  await expect(page).toHaveTitle(/^KO [\d,.]+ · /);
  await page.keyboard.press('Control+z');
  expect(await drawings(page, 'AAPL')).toBe(1);
  await page.goBack();
  await expect(page).toHaveTitle(/^AAPL [\d,.]+ · /);
  await page.keyboard.press('Control+Shift+z');
  expect(await drawings(page, 'AAPL'), 'nothing can be done again, so the keys for that do nothing').toBe(1);
  await page.keyboard.press('Control+z');
  expect(await drawings(page, 'AAPL'), 'back on it, it can still be taken back').toBe(0);
});

test('Ctrl Z takes back nothing that was drawn on an earlier visit', async ({ page }) => {
  await open(page, '/markets/chart/AAPL');
  for (const y of [200, 260]) { await page.getByTitle(/^Horizontal line/).click(); await page.locator('main canvas[role="img"]').click({ position: { x: 400, y } }); }
  expect(await drawings(page, 'AAPL')).toBe(2);
  const link = (name: string) => page.getByRole('navigation', { name: 'Main', exact: true }).filter({ visible: true }).getByRole('link', { name, exact: true });
  await link('Holdings').click();
  await shown(page);
  await page.goBack();
  await shown(page);
  await page.keyboard.press('Control+z');
  expect(await drawings(page, 'AAPL')).toBe(2);
  await page.getByTitle(/^Horizontal line/).click();
  await page.locator('main canvas[role="img"]').click({ position: { x: 400, y: 320 } });
  expect(await drawings(page, 'AAPL')).toBe(3);
  await page.keyboard.press('Control+z');
  expect(await drawings(page, 'AAPL'), 'what was drawn on this one').toBe(2);
});

for (const [path, row] of [['/markets?list=Holdings', '[data-fig="F263"]:has-text("DIS")'], ['/markets/chart/SPY', 'aside [data-fig="F315"][data-row="DIS"]']])
  test(`${path}: reading the Sheet again brings what it says now`, async ({ page }) => {
    let trades = 0;
    page.on('request', r => { if (/\/api\/trades\?symbol=/.test(r.url())) trades++; });
    await open(page, path);
    await expect(page.locator(row)).toHaveCount(0);
    const before = trades;
    await page.route('**/api/holdings', async route => {
      const response = await route.fetch(), said = await response.json();
      await route.fulfill({ response, json: { ...said, positions: [...said.positions, { ...said.positions[0], ticker: 'DIS', symbol: 'DIS' }] } });
    });
    await page.getByRole('button', { name: 'Read the Sheet again', exact: true }).click();
    await expect(page.locator(row).first()).toBeVisible({ timeout: 5000 });
    if (path.includes('chart')) expect(trades, 'the marks of the trades').toBe(before + 1);
  });

test('the chart page says that its holdings are those of every portfolio', async ({ page }) => {
  await setStored(page, { 'last.portfolio': 'Quality' });
  await open(page, '/markets/chart/AAPL');
  await expect(page.locator('aside')).toContainText('The holdings of every portfolio.');
});

// ----- the page itself -----
const CHART = '/markets/chart/AAPL?i=1d', canvas = (page: Page) => page.locator('main canvas[role="img"]'), press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).first().click();
const saved = <T>(page: Page, key: string) => page.evaluate(key => JSON.parse(localStorage.getItem('vc.' + key) ?? 'null') as T, key);
const line = async (page: Page, y: number) => { await page.getByTitle(/^Horizontal line/).click(); await canvas(page).click({ position: { x: 400, y } }); };

for (const path of [CHART, '/markets/chart/GC=F?i=1w']) test.describe(path, () => { test.describe.configure({ timeout: 180_000 }); sound([path]); });      // of a share that is held, and of what is not

test('the crosshair lies over the chart where the pointer is, takes nothing from it, and the chart under it is not painted for that', async ({ page }) => {
  await page.addInitScript(() => {
    const { fillText } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fillText = function (...args) { if (this.canvas.role === 'img') window.dispatchEvent(new Event('test-painted')); return fillText.apply(this, args); };
  });
  await open(page, CHART);
  await expect(page.locator('[data-fig="F365"]')).toContainText('bars from');
  const at = (await canvas(page).boundingBox())!, parts = page.locator('main section > div:not([class]) > canvas');
  await expect(parts.first()).toBeHidden();
  await page.evaluate(() => { const w = window as unknown as { painted: number }; w.painted = 0; addEventListener('test-painted', () => { w.painted++; }); });
  const paints: number[] = [];
  for (const [x, y] of [[300, 120], [420, 200], [540, 260.5]]) {
    const before = await page.evaluate(() => (window as unknown as { painted: number }).painted);
    await page.mouse.move(at.x + x, at.y + y);
    await expect(parts.first()).toBeVisible();
    await expect.poll(async () => Math.abs((await parts.nth(1).boundingBox())!.y - at.y - y), 'the line across').toBeLessThanOrEqual(1);
    const [down, , price, day] = await parts.evaluateAll(all => all.map(el => el.getBoundingClientRect().toJSON() as DOMRect));
    expect(Math.abs(down.x - at.x - x), 'the line down is on the bar').toBeLessThanOrEqual(5);
    expect([Math.abs(price.x + 74 - at.x - at.width) < 2, Math.abs(price.y + 9 - at.y - y) < 2, Math.abs(day.x + day.width / 2 - down.x) < 3, Math.abs(day.bottom - at.y - at.height) < 3], 'the price and the day on their axes').toEqual([true, true, true, true]);
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.getAttribute('role'), [at.x + x, at.y + y])).toBe('img');
    paints.push(await page.evaluate(() => (window as unknown as { painted: number }).painted) - before);
  }
  expect(Math.min(...paints), 'a live price may come between two moves').toBe(0);
  await page.mouse.move(at.x + 300, at.y - 20);
  await expect(parts.first()).toBeHidden();
});

/** What opens on the page, and on which width it is there. */
const FORMS: [what: string, steps: ((page: Page) => Promise<unknown>)[], phone?: boolean][] = [
  ['the table', [page => press(page, 'Show as table')]],
  ['the options', [page => press(page, 'Chart options')]],
  ['the lists', [page => press(page, 'Holdings and watchlist')], true],
  ['the tools', [page => press(page, 'Drawing tools')], true],
  ['the indicators', [page => press(page, 'Indicators')], false],
  ['the indicators', [page => press(page, 'Chart options'), page => press(page, 'Indicators')], true],
  ['the settings of one', [page => press(page, 'Chart options'), page => press(page, 'Indicators'), page => press(page, 'Settings of Volume')], true],
  ['a drawing that is selected', [page => line(page, 200)], false],
  ['a drawing that is selected', [page => press(page, 'Drawing tools'), page => page.getByTitle(/^Rectangle/).click(), page => canvas(page).click({ position: { x: 80, y: 200 } }), page => canvas(page).click({ position: { x: 200, y: 300 } })], true],
];
for (const look of ['dark', 'light'] as const) test.describe(look, () => {
  test.use({ look });
  for (const [width, height] of [[1440, 900], [390, 844], [360, 640]]) test(`what opens on the page can be read, reached and tapped, at ${width} px`, async ({ page }) => {
    test.slow();                          // seven pages, each looked at by axe
    await page.setViewportSize({ width, height });
    for (const [what, steps, phone] of FORMS) {
      if (phone !== undefined && phone !== width < 720) continue;
      await open(page, CHART);
      for (const step of steps) await step(page);
      await shown(page);
      const { violations } = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect.soft(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' ')}`), what).toEqual([]);
      expect.soft(await faint(page.locator('main')), `${what}: too faint`).toEqual([]);
      expect.soft(await sideways(page), `${what}: wider than the window`).toBeLessThanOrEqual(0);
      if (width < 720) expect.soft(await small(page), `${what}: too small to tap`).toEqual([]);
    }
  });
});

test('the chart is told in a sentence, which follows when the view has come to rest and not at each price', async ({ page }) => {
  await open(page, CHART);
  const words = page.locator('[data-fig="F365"]');
  await expect(canvas(page)).toHaveAccessibleName('Candle chart of AAPL');
  await expect(canvas(page)).toHaveAccessibleDescription(/^AAPL, Apple Inc\.: daily bars from .* to 19 May 2026\. The last price, of 19 May 2026, is 285\.00 USD, 1\.49 \(0\.53%\) higher than the bar before\. In view the highest price is [\d.]+ on .*, and the lowest [\d.]+ on .*\. Your average cost is 239\.87 USD; the last price is 18\.82% above it\. Your trades in view: 2 purchases\. Indicators: Vol 20, SMA 50 and RSI 14\. /);
  const before = await words.innerText();
  await page.waitForResponse(r => /\/api\/chart\?.*recent/.test(r.url()));      // a price came in
  await page.waitForTimeout(600);
  expect(await words.innerText()).toBe(before);
  await page.keyboard.press('NumpadAdd');
  await expect(words).not.toHaveText(before);
  await expect(words).toContainText('The last price, of 19 May 2026, is 285.00 USD');
  await panel(page, 'KO').click();
  await expect(canvas(page)).toHaveAccessibleDescription(/^KO, .* Your average cost is .* below it\./);
});

test('in words a bar of a week is named by its first day and one of a month by its month, as the day of the price is not known', async ({ page }) => {
  for (const [path, ...words] of [
    ['/markets/chart/KO?i=1w', 'The last price, in the week of 18 May 2026, is 66.00 USD'], ['/markets/chart/VT?i=1w', 'the highest price is 159.28 in the week of 23 Mar 2026'],
    ['/markets/chart/KO?i=1M', ' to May 2026. The last price, in May 2026, is 66.00 USD'], ['/markets/chart/AAPL80.BK?i=1M', 'The last price, in May 2026, is 28.75 THB', 'the highest price is 29.33 in May 2026']]) {
    await open(page, path);
    for (const said of words) await expect.soft(page.locator('[data-fig="F365"]'), path).toContainText(said);
  }
});

test('what stands over the chart is on a ground of its own, no wider than its words, so that no line runs through it', async ({ page }) => {
  await open(page, CHART);
  for (const words of ['Apple Inc.', 'SMA 50', 'RSI 14']) {
    const row = page.getByRole('region', { name: 'Chart', exact: true }).locator('div', { has: page.getByText(words, { exact: true }) }).last();
    expect.soft(await row.evaluate(el => [getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)', el.getBoundingClientRect().width < 0.6 * el.parentElement!.getBoundingClientRect().width]), words).toEqual([true, true]);
  }
});

test('the line under the chart says that the prices may be delayed, and since when they were not read again', async ({ page }) => {
  await open(page, CHART);
  const line = page.locator('main footer'), late = line.getByRole('status');
  await expect(line).toContainText('Live, updated 19:30 · prices may be delayed · NasdaqGS · USD · 1,135 bars · exchange time (America/New_York) · data from Yahoo Finance');
  await expect(late).toHaveCount(0);
  await page.route(url => url.pathname === '/api/chart' && url.searchParams.has('recent'), route => route.fulfill({ json: { error: 'no answer' } }));
  await expect(late).toHaveText('Not updated since 19:30', { timeout: 15_000 });
  await expect(line).not.toContainText('Live');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await expect(line).toContainText('Live, updated 19:30', { timeout: 15_000 });
});

test('"Show as table" puts the latest bars in place of the chart, each as the server gave it, and the sentence over them', async ({ page }) => {
  await open(page, CHART);
  await expect(page.locator('[data-fig="F366"]'), 'nothing of it is there before').toHaveCount(0);
  await press(page, 'Show as table');
  const table = page.getByRole('region', { name: 'AAPL, as a table' }), rows = table.locator('tbody tr');
  await expect(page.locator('[data-fig="F365"]')).toBeInViewport();
  await expect(rows).toHaveCount(60);
  const { bars } = await (await page.request.get(MAIN + '/api/chart?symbol=AAPL&interval=1d')).json() as { bars: { t: number; o: number; h: number; l: number; c: number; v: number }[] };
  const cells = await rows.evaluateAll(all => all.map(row => [...row.querySelectorAll<HTMLElement>('[data-raw]')].map(cell => [cell.dataset.part ?? 'volume', Number(cell.dataset.row), Number(cell.dataset.raw)])));
  expect(cells).toEqual(bars.slice(-60).reverse().map(b => [['open', b.t, b.o], ['high', b.t, b.h], ['low', b.t, b.l], ['close', b.t, b.c], ['volume', b.t, b.v]]));
  await expect(rows.first()).toHaveText(/^19 May 2026\s*283\.10\s*285\.34\s*281\.95\s*285\.00\s*64\.64M$/);
  await expect(page.getByTitle(/^Trend line/), 'what is under it cannot be reached').not.toBeFocused();
  await panel(page, 'KO').click();
  await expect(page.getByRole('region', { name: 'KO, as a table' }).locator('tbody tr')).toHaveCount(60);
  await press(page, 'Show as chart');
  await expect(page.locator('[data-fig="F366"]')).toHaveCount(0);
  await expect(canvas(page)).toBeVisible();
});

test('the settings of the zones can be applied, and their labels turned on and off again', async ({ page }) => {
  await open(page, CHART);
  await press(page, 'Indicators');
  await page.getByLabel('Filter the indicators').fill('zones');
  await press(page, 'Supply & Demand Zones (FluidTrades SMC Lite)');
  const labels = page.getByRole('checkbox', { name: 'Swing labels' }), kept = async () => (await saved<{ id: string; params: Record<string, number> }[]>(page, 'inds')).find(i => i.id === 'smc')!.params;
  for (const [turn, value] of [['check', 1], ['uncheck', 0]] as const) {
    await page.getByTitle('Settings').nth(2).click();
    await labels[turn]();
    await press(page, 'Apply');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    expect(await kept()).toEqual({ swing: 10, keep: 20, width: 2.5, labels: value });
  }
});

test('an indicator can be added, changed and removed, from the chart and from the list', async ({ page }) => {
  await open(page, CHART);
  const ids = async () => (await saved<{ id: string }[] | null>(page, 'inds'))?.map(i => i.id);
  await press(page, 'Indicators');
  await expect(page.getByRole('dialog', { name: 'Indicators' }).getByRole('button', { name: /^(?!Close|Settings of|Remove)/ })).toHaveCount(26);
  await press(page, 'MACD');
  expect(await ids()).toEqual(['vol', 'sma', 'rsi', 'macd']);
  await page.getByTitle('Settings').nth(1).click();
  await page.getByRole('spinbutton', { name: 'Length' }).fill('0');
  await press(page, 'Apply');
  await expect(page.locator('dialog[open]'), 'no average has a length of 0').toHaveCount(1);
  await page.getByRole('spinbutton', { name: 'Length' }).fill('100');
  await press(page, 'Apply');
  await expect(page.locator('main').getByText('SMA 100', { exact: true })).toBeVisible();
  await page.getByTitle('Remove', { exact: true }).nth(1).click();
  await press(page, 'Indicators');
  await press(page, 'Remove Volume');
  expect(await ids()).toEqual(['rsi', 'macd']);
});

test('when the browser does not keep a drawing, that is said once and in words, and the drawing stays', async ({ page }) => {
  await page.addInitScript(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (key, value) { if (key === 'vc.drawings') throw new DOMException('full', 'QuotaExceededError'); set.call(this, key, value); }; });
  await open(page, '/markets/chart/AAPL');
  const alert = page.locator('main').getByRole('alert');
  await expect(alert).toHaveCount(0);
  await line(page, 200);
  await expect(alert).toContainText('Your drawings could not be saved: this browser’s storage is full or blocked.');
  await alert.getByRole('button', { name: 'Close' }).click();
  await line(page, 260);
  await expect(page.getByRole('group', { name: 'Horizontal line, selected' })).toBeVisible();
  await expect(alert, 'not again for the next one').toHaveCount(0);
});

test('two windows that are open at once keep the drawings of both', async ({ page, context }) => {
  await open(page, '/markets/chart/AAPL');
  const other = await context.newPage();
  await other.goto(MAIN + '/markets/chart/AAPL');
  await shown(other);
  await line(page, 200); await line(other, 260); await line(page, 320);
  expect(await drawings(page, 'AAPL')).toBe(3);
  await other.keyboard.press('Control+z');
  await expect.poll(() => drawings(page, 'AAPL'), 'only its own is taken back').toBe(2);
  await line(other, 380);
  expect(await drawings(other, 'AAPL')).toBe(3);
});

test('two windows that are open at once keep the indicators of both', async ({ page, context }) => {
  await open(page, CHART);
  const other = await context.newPage(), add = async (page: Page, name: string) => { await press(page, 'Indicators'); await press(page, name); };
  await other.goto(MAIN + CHART);
  await shown(other);
  await add(page, 'MACD');
  await expect(other.locator('main').getByText('MACD 12, 26, 9', { exact: true })).toBeVisible();
  await add(other, 'Commodity Channel Index');
  expect((await saved<{ id: string }[]>(page, 'inds')).map(i => i.id)).toEqual(['vol', 'sma', 'rsi', 'macd', 'cci']);
});

test('what is typed right after a text is placed are its words, and Enter ends them', async ({ page }) => {
  await open(page, CHART);
  await page.getByTitle(/^Text: click/).click();
  await canvas(page).click({ position: { x: 400, y: 200 } });
  const field = page.getByRole('textbox', { name: 'Text', exact: true });
  await expect(field).toBeFocused();
  await page.keyboard.type('KO');
  await page.keyboard.press('Enter');
  await expect(field).not.toBeFocused();
  expect((await saved<Record<string, { style: { text: string } }[]>>(page, 'drawings')).AAPL.map(d => d.style.text)).toEqual(['KO']);
  expect([at(page), await box(page).inputValue()]).toEqual(['/markets/chart/AAPL 1d', '']);
  await box(page).focus();
  await canvas(page).click({ position: { x: 600, y: 400 } });
  await expect(box(page), 'any other press on the chart takes the focus as before').not.toBeFocused();
});

test('drawings kept in the form of the first version are still there', async ({ page }) => {
  await setStored(page, { drawings: { AAPL: [{ type: 'hline', p: 260 }, { type: 'trend', a: { t: 1768000000, p: 260 }, b: { t: 1778000000, p: 280 } }] } });
  await open(page, '/markets/chart/AAPL');
  await line(page, 200);
  expect((await saved<Record<string, { type: string; pts: { p: number }[] }[]>>(page, 'drawings')).AAPL.slice(0, 2).map(d => [d.type, d.pts.map(p => p.p)])).toEqual([['hline', [260]], ['trend', [260, 280]]]);
});

test('the side panel has a chart and a page for every holding, what is held behind its gain, and a watchlist that can be changed', async ({ page }) => {
  await open(page, '/markets/chart/SPY');
  const aside = page.getByRole('complementary', { name: 'Holdings and watchlist' });
  for (const name of ['AAPL', 'AAPL80', 'BTC-USD', 'DEMOEQ', 'KO', 'NVDA', 'TSLA', 'V', 'VT']) await expect.soft(aside.getByRole('link', { name: `Open ${name} as a holding`, exact: true })).toBeVisible();
  await aside.getByRole('button', { name: /AAPL: what you hold$/ }).click();
  await expect(page.getByRole('group', { name: 'AAPL: what you hold' })).toContainText('14.2 held at an average cost of 239.87 USD');
  await page.keyboard.press('Escape');
  await expect(aside.getByRole('link', { name: /^SPY / })).toHaveAttribute('aria-current', 'true');
  await expect(aside.getByRole('button', { name: 'Remove SPY' })).toHaveCount(1);
  await aside.getByRole('button', { name: 'Remove SPY' }).focus();
  await page.keyboard.press('Enter');
  expect(await saved<string[]>(page, 'watch')).not.toContain('SPY');
  await aside.getByRole('button', { name: '+ Add' }).click();
  expect((await saved<string[]>(page, 'watch')).at(-1)).toBe('SPY');
  await expect(aside.getByRole('button', { name: '+ Add' }), 'it is there already').toBeHidden();
});

for (const [when, answer, says, gone] of [['there are none', { positions: [], warnings: [], latest_trade: '', generated: '2026-05-20' }, '', true], ['they cannot be read', { error: 'no answer' }, 'Your holdings could not be read.', false]] as const)
  test(`beside the chart, when ${when}, the holdings say so or take no room`, async ({ page }) => {
    await page.route('**/api/holdings*', route => route.fulfill({ json: answer }));
    await open(page, '/markets/chart/SPY');
    const aside = page.locator('aside');
    await expect(aside.getByRole('link', { name: /^SPY / })).toBeVisible();
    await expect(aside.getByRole('status')).toHaveCount(gone ? 0 : 1);
    if (says) await expect(aside.getByRole('status')).toContainText(says);
    await expect(aside.getByRole('heading', { name: 'Holdings' })).toHaveCount(0);
  });

const WORDS = { 'Log scale': 'Logarithmic price scale', 'My trades': 'Mark your own buys and sales on the chart', 'Entry levels': 'Mark up to three planned entry prices: demand zones, long-term averages and the valuation model\'s prices',
  'Extended hours': 'Show pre-market and after-hours trading: extra bars on intraday charts, and the latest extended price on every chart' };
test('the options show and hide what is on the chart, and the tools and the options say what they do', async ({ page }) => {
  await open(page, CHART);
  for (const title of [/^Trend line: click two points/, /^Text: click where it should go/, /^Magnet: snap/, /^Remove all drawings/]) await expect.soft(page.getByTitle(title)).toBeVisible();
  await expect(page.getByRole('group', { name: 'Drawing tools' }).getByRole('button')).toHaveCount(18);
  await press(page, 'Chart options');
  for (const [name, key] of [['Log scale', 'log'], ['My trades', 'showTrades'], ['Entry levels', 'showLevels'], ['Extended hours', 'showExt']] as const) {
    const button = page.getByRole('button', { name, exact: true }), was = await button.getAttribute('aria-pressed') === 'true';
    await expect.soft(button).toHaveAccessibleDescription(WORDS[name]);
    await expect.soft(page.getByText(WORDS[name]), 'not only under the pointer').toBeInViewport();
    await button.click();
    await expect.soft(button).toHaveAttribute('aria-pressed', String(!was));
    expect.soft(await saved(page, key), name).toBe(!was);
  }
  await page.getByRole('button', { name: 'Zoom in' }).click();
  expect(await saved<number>(page, 'barW')).toBe(10);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  expect(await saved<number>(page, 'barW')).toBe(8);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Snapshot' }).click();
  expect((await download).suggestedFilename()).toBe('AAPL-1d.png');
  await page.keyboard.press('Escape');
  for (const [name, id] of [['Heikin Ashi', 'ha'], ['Bars', 'bars'], ['Line', 'line'], ['Area', 'area'], ['Candles', 'candles']]) { await page.getByRole('combobox', { name: 'Chart type' }).selectOption({ label: name }); expect.soft(await saved(page, 'type')).toBe(id); }
});

test('the Watchlist says in view that its prices were not read again, and since when', async ({ page }) => {
  await open(page, '/markets');
  await expect(page.locator('[data-fig="F264"]').first()).toHaveText(/\d/);
  await page.route('**/api/watch?*', route => route.fulfill({ json: { error: 'Could not reach Yahoo Finance' } }));
  await take(page, ['choose', 'List', 'Watchlist']);
  const alert = page.locator('main').getByRole('alert');
  await expect(alert).toHaveText('Update failed: Could not reach Yahoo Finance');
  await expect(alert).toBeInViewport();
  await expect(page.locator('main')).toContainText(/updated \d+:\d\d/);
  await page.getByRole('button', { name: '+ New list' }).click();
  await page.getByPlaceholder('List name').fill('Empty');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText('This list is empty.')).toBeVisible();
  await expect(alert, 'nothing is asked for an empty list').toHaveCount(0);
  await page.unroute('**/api/watch?*');
  await take(page, ['choose', 'List', 'Holdings']);
  await expect(alert).toHaveCount(0);
});

// ----- the parts around the chart -----
const beside = (page: Page) => page.getByRole('complementary', { name: 'Holdings and watchlist' });
test('the watchlist beside the chart and the other windows keep what each other changed, and show it', async ({ page, context }) => {
  await open(page, '/markets/chart/AAPL');
  const [list, other] = [await context.newPage(), await context.newPage()], row = (at: Page, symbol: string) => beside(at).locator(`[data-fig="F316"][data-row="${symbol}"][data-part="price"]`);
  for (const [window, path] of [[list, '/markets?list=Watchlist'], [other, '/markets/chart/VT']] as const) { await window.goto(MAIN + path); await shown(window); }
  await list.getByRole('textbox', { name: 'Add symbol' }).fill('KO');
  await list.getByRole('button', { name: 'Add stock' }).click();
  for (const window of [page, other]) await expect(row(window, 'KO'), 'with its price').toHaveText('66.00', { timeout: 5000 });
  await beside(page).getByRole('button', { name: 'Remove QQQ' }).click();
  expect(await saved(page, 'watch')).toEqual(['SPY', 'AAPL', 'MSFT', 'NVDA', 'BTC-USD', 'EURUSD=X', 'GC=F', 'KO']);
  await beside(other).getByRole('button', { name: '+ Add' }).click();
  expect(await saved(page, 'watch')).toEqual(['SPY', 'AAPL', 'MSFT', 'NVDA', 'BTC-USD', 'EURUSD=X', 'GC=F', 'KO', 'VT']);
  await expect(row(page, 'VT')).toHaveText('148.00');
  await expect(row(other, 'QQQ')).toHaveCount(0);
});

test('a symbol without prices cannot be added to the watchlist', async ({ page }) => {
  await page.route(url => /^\/api\/(chart|levels)$/.test(url.pathname) && url.searchParams.get('symbol') === 'ZZZZ', route => route.fulfill({ json: { error: 'No data found, symbol may be delisted' } }));
  await open(page, '/markets/chart/ZZZZ');
  await expect(page.getByText('Could not load ZZZZ')).toBeVisible();
  await expect(beside(page).getByRole('button', { name: '+ Add', includeHidden: true })).toBeDisabled();
  await panel(page, 'KO').click();
  await expect(beside(page).getByRole('button', { name: '+ Add' })).toBeEnabled();
});

test('a chart that did not come has a way to ask again where it says so, also in place of the table', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  const fail = () => page.route('**/api/chart?*', route => route.fulfill({ json: { error: 'no answer' } })), failed = page.getByText('Could not load AAPL');
  await fail();
  await open(page, CHART);
  await expect(failed).toBeVisible();
  await page.unroute('**/api/chart?*');
  await page.getByRole('button', { name: 'Try again' }).click({ timeout: 5000 });
  await expect(failed).toHaveCount(0);
  await expect(page).toHaveTitle('AAPL 285.00 · Vaultchart');
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await press(page, 'Show as table');
  await fail();
  await take(page, ['choose', 'Interval', 'W']);
  await expect(failed).toBeVisible();
  await page.unroute('**/api/chart?*');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('[data-bars] tbody tr')).toHaveCount(60);
});

test('what the date of the trades tells opens for the keyboard as well', async ({ page }) => {
  await open(page, '/markets/chart/AAPL');
  await expect(page.locator('[data-fig="F311"]')).toHaveText('trades to 18 May 2026');
  await beside(page).getByRole('button', { name: /^trades to 18 May 2026/ }).focus();
  const told = page.getByRole('group', { name: 'Where the holdings come from' });
  for (const words of ['From the holdings Sheet: trades up to 2026-05-18, read 2026-05-20.', 'GE: 1.25 units were sold with no matching purchase.', 'Sheet row 2026-05-12 VT was left out']) await expect(told).toContainText(words);
});

test('the bar of a selected drawing stays inside the chart at every width, in one row where there is room', async ({ page }) => {
  await open(page, CHART);
  await page.getByTitle(/^Rectangle/).click();
  for (const [x, y] of [[300, 200], [340, 260]]) await canvas(page).click({ position: { x, y } });
  const bar = page.getByRole('group', { name: 'Rectangle, selected' });
  for (const width of [720, 740, 760, 800, 900, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const [of, at] = [(await canvas(page).boundingBox())!, (await bar.boundingBox())!];
    expect.soft(at.x, `${width} px: its left`).toBeGreaterThanOrEqual(of.x + 7.5);
    expect.soft(at.x + at.width, `${width} px: its right`).toBeLessThanOrEqual(of.x + of.width - 7.5);
    expect.soft(Math.abs(at.x + at.width / 2 - of.x - of.width / 2), `${width} px: in the middle`).toBeLessThan(1);
    if (width >= 900) expect.soft(at.height, `${width} px: one row`).toBeLessThan(60);
  }
});

test('beside the chart a price has the decimals it is quoted with, as on the Watchlist', async ({ page }) => {
  await open(page, '/markets/chart/EURUSD=X');
  for (const [symbol, text] of [['EURUSD=X', '1.1618'], ['SPY', '741.00'], ['BTC-USD', '97,250.00']]) await expect.soft(beside(page).locator(`[data-fig="F316"][data-row="${symbol}"][data-part="price"]`)).toHaveText(text);
});

test('beside the chart what has no price says so in words, in its row and behind its gain', async ({ page }) => {
  await setStored(page, { watch: ['SPY', 'ZZZZ'] });
  await open(page, '/markets/chart/AAPL80.BK', SHORT);
  await expect(beside(page).getByRole('link', { name: /^DEMOGONE — No price found$/ })).toBeVisible();
  await expect(beside(page).getByRole('link', { name: /^ZZZZ — No price found$/ })).toBeVisible();
  await beside(page).getByRole('button', { name: 'DEMOGONE: what you hold' }).click();
  await expect(page.getByRole('group', { name: 'DEMOGONE: what you hold' })).toContainText('No price of DEMOGONE was found, so there is no gain.');
});

test('the buttons beside each indicator say which one they are for', async ({ page }) => {
  await open(page, CHART);
  for (const name of ['Vol 20', 'SMA 50', 'RSI 14']) for (const does of ['Edit', 'Remove']) await expect.soft(page.getByRole('button', { name: `${does} ${name}`, exact: true })).toHaveCount(1);
  await press(page, 'Remove SMA 50');
  expect((await saved<{ id: string }[]>(page, 'inds')).map(i => i.id)).toEqual(['vol', 'rsi']);
});

test('at a width where a holding lies over the chart, the bar of the chart is under it', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await open(page, '/markets/chart/AAPL');
  await page.getByRole('link', { name: 'Open KO as a holding' }).click();
  await page.locator('[data-panel]').getByRole('button', { name: 'Close' }).click({ timeout: 5000 });
  await expect(page.locator('[data-panel]')).toHaveCount(0);
});
