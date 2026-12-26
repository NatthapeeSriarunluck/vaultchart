// The candle chart under real fingers (Input.dispatchTouchEvent of the DevTools protocol): a pinch zooms the chart and not the page, one finger pans it,
// and nothing is drawn by accident. The arithmetic of a pinch is in tests/unit/engine.test.ts.
import type { Page } from '@playwright/test';
import { MAIN, expect, hand, open, setStored, shown, test } from './support';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const CHART = '/markets/chart/AAPL?i=1d', saved = <T>(page: Page, key: string) => page.evaluate(key => JSON.parse(localStorage.getItem('vc.' + key) ?? 'null') as T, key);
const lines = async (page: Page) => (await saved<Record<string, { type: string; pts: { t: number; p: number }[] }[]> | null>(page, 'drawings'))?.AAPL ?? [];
const zoomed = (page: Page) => page.evaluate(() => ({ scale: window.visualViewport!.scale, x: scrollX, y: scrollY }));
const span = (page: Page) => page.locator('[data-fig="F365"]').innerText().then(text => text.match(/ from (.*?) to (.*?)\./)!.slice(1, 3).map(day => Date.parse(day)));

test('two fingers zoom the chart around the point between them, the page stays as it is, and the one that is left goes on panning', async ({ page }) => {
  await open(page, CHART);
  const fingers = await hand(page), words = page.locator('[data-fig="F365"]'), before = await words.innerText(), still = await zoomed(page);
  await fingers.down([130, 250], [190, 250]);
  await fingers.to([70, 250], [250, 250]);
  await fingers.up(false);
  expect(await saved<number>(page, 'barW'), 'three times as far apart').toBeCloseTo(24, 0);
  await expect(words).not.toHaveText(before);
  const [from] = await span(page);
  await fingers.to([240, 250]);
  await fingers.up();
  await expect.poll(async () => (await span(page))[0], 'older bars came in from the left').toBeLessThan(from);
  expect(await saved<number>(page, 'barW'), 'one finger does not zoom').toBeCloseTo(24, 0);
  expect(await zoomed(page)).toEqual(still);
  expect(await lines(page)).toEqual([]);
});

test('fingers that come together show more bars', async ({ page }) => {
  await open(page, CHART);
  const fingers = await hand(page), [from] = await span(page);
  await fingers.down([40, 250], [240, 250]);
  await fingers.to([90, 250], [190, 250]);
  await fingers.up();
  expect(await saved<number>(page, 'barW')).toBeCloseTo(4, 0);
  await expect.poll(async () => (await span(page))[0]).toBeLessThan(from);
});

test('one finger pans the chart and does not scroll the page', async ({ page }) => {
  await open(page, CHART);
  const fingers = await hand(page), [from] = await span(page), still = await zoomed(page);
  await fingers.down([80, 250]);
  await fingers.to([260, 330]);
  await fingers.up();
  await expect.poll(async () => (await span(page))[0]).toBeLessThan(from);
  expect(await zoomed(page)).toEqual(still);
});

test('with a tool in hand a pinch draws nothing, and a tap then places the line where the finger was lifted', async ({ page }) => {
  await open(page, CHART);
  const tools = page.getByRole('button', { name: 'Drawing tools', exact: true });
  await tools.click();
  await page.getByTitle(/^Horizontal line/).click();
  await expect(page.getByTitle(/^Horizontal line/), 'the tools close once one is in hand').toBeHidden();
  const fingers = await hand(page);
  await fingers.down([130, 250]);
  await fingers.down([190, 250]);
  await fingers.to([70, 250], [250, 250]);
  await fingers.up(false);
  await fingers.up();
  expect(await lines(page)).toEqual([]);
  expect(await saved<number>(page, 'barW')).toBeCloseTo(24, 0);
  await fingers.down([130, 200]);
  await fingers.to([130, 260]);
  expect(await lines(page), 'not while the finger is still down').toEqual([]);
  await fingers.up();
  expect((await lines(page)).map(d => d.type)).toEqual(['hline']);
  const placed = (await lines(page))[0].pts[0].p;
  await page.getByRole('group', { name: 'Horizontal line, selected' }).getByRole('button', { name: 'Delete' }).click();
  await tools.click();
  await page.getByTitle(/^Horizontal line/).click();
  await fingers.down([130, 200]);
  await fingers.up();
  expect((await lines(page))[0].pts[0].p, 'sixty pixels higher').toBeGreaterThan(placed);
});

test('what is typed right after a tap has placed a text are its words', async ({ page }) => {
  await open(page, CHART);
  await page.getByRole('button', { name: 'Drawing tools', exact: true }).click();
  await page.getByTitle(/^Text: click/).click();
  await page.locator('main canvas[role="img"]').tap({ position: { x: 130, y: 250 } });
  await expect(page.getByRole('textbox', { name: 'Text', exact: true })).toBeFocused();
  await page.keyboard.type('Hi');
  expect((await saved<Record<string, { style: { text: string } }[]>>(page, 'drawings')).AAPL.map(d => d.style.text)).toEqual(['Hi']);
});

for (const width of [390, 360]) test(`the line under the chart is there to its end at ${width} px, and has its room before it comes`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  let land = () => {};
  const held = new Promise<void>(done => { land = done; });
  await page.route(url => url.pathname === '/api/chart', async route => { await held; await route.continue(); });
  await page.goto(MAIN + CHART);
  const line = page.locator('main footer'), chart = page.locator('main canvas[role="img"]');
  await expect(line).toContainText('Loading AAPL…');
  const before = await chart.boundingBox();
  land();
  await expect(line).toContainText('exchange time (America/New_York)');
  expect(await chart.boundingBox()).toEqual(before);
  expect(await line.evaluate(el => [el, ...el.querySelectorAll('*')].filter(e => e.scrollWidth > e.clientWidth + 1 && e.clientWidth || e.scrollHeight > e.clientHeight + 1 && e.clientHeight).map(e => e.outerHTML.slice(0, 80)))).toEqual([]);
});

test('a pinch over a drawing leaves it where it is', async ({ page }) => {
  await setStored(page, { drawings: { AAPL: [{ id: 'a', type: 'rect', style: { color: '#e8a33d', width: 2, dash: 'solid', fill: true, text: 'Text', size: 14 }, pts: [{ t: 1776700000, p: 262 }, { t: 1779100000, p: 280 }] }] } });
  await open(page, CHART);
  const before = await lines(page), fingers = await hand(page);
  await fingers.down([180, 180]);
  await fingers.to([184, 184]);
  await fingers.down([230, 200]);
  await fingers.to([120, 184], [270, 200]);
  await fingers.up();
  expect(await saved<number>(page, 'barW')).toBeGreaterThan(12);
  expect(await lines(page)).toEqual(before);
});

test('the lists open over the whole chart, and a pinch on them does not reach the chart', async ({ page }) => {
  await open(page, CHART);
  await page.getByRole('button', { name: 'Holdings and watchlist', exact: true }).click();
  await shown(page);
  const list = page.locator('aside'), at = (await list.boundingBox())!, chart = (await page.locator('main canvas[role="img"]').first().boundingBox())!;
  expect([at.x, at.width]).toEqual([0, 390]);
  expect(at.y).toBeLessThanOrEqual(chart.y);
  expect(at.y + at.height).toBeGreaterThanOrEqual(chart.y + chart.height);
  const fingers = await hand(page);
  await fingers.down([130, 250], [190, 250]);
  await fingers.to([70, 250], [250, 250]);
  await fingers.up();
  await expect(list).toBeVisible();
  expect(await saved<number>(page, 'barW')).toBeNull();
});

test('a pinch on a trackpad zooms the chart, and never the page, also over what lies on the chart', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, CHART);
  const stopped = (selector: string) => page.locator(selector).first().evaluate(el => { const e = new WheelEvent('wheel', { ctrlKey: true, deltaY: -5, bubbles: true, cancelable: true, clientX: 500, clientY: 300 }); el.dispatchEvent(e); return e.defaultPrevented; });
  expect(await stopped('main canvas[role="img"]')).toBe(true);
  await expect.poll(() => saved<number>(page, 'barW')).toBeGreaterThan(8);
  for (const over of ['main [title="Settings"]', 'main [aria-label="Drawing tools"] button', 'aside li a']) expect.soft(await stopped(over), over).toBe(true);
});

test('the search and the options open over the lists, and the lists close when another chart is chosen', async ({ page }) => {
  await open(page, CHART);
  const lists = page.getByRole('button', { name: 'Holdings and watchlist', exact: true }), search = page.getByRole('combobox', { name: 'Search symbol' }), aside = page.locator('aside');
  await lists.click();
  await search.fill('KO');
  await page.getByRole('listbox', { name: 'Symbols found' }).getByRole('option').first().tap({ timeout: 5000 });
  await expect(page).toHaveURL(/\/markets\/chart\/KO\?/);
  await expect(aside).toBeHidden();
  await lists.click();
  await search.fill('MSFT');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/markets\/chart\/MSFT\?/);
  await expect(aside).toBeHidden();
  await lists.click();
  await page.getByRole('button', { name: 'Chart options', exact: true }).click();
  await page.getByRole('button', { name: 'Log scale', exact: true }).tap({ timeout: 5000 });
  expect(await saved(page, 'log')).toBe(true);
});

test('a drawing that was deleted, or all of them, can be brought back without a keyboard', async ({ page }) => {
  await open(page, CHART);
  const tools = page.getByRole('button', { name: 'Drawing tools', exact: true }), undo = page.getByRole('button', { name: /^Undo the last change to the drawings/ });
  await tools.click();
  await page.getByTitle(/^Horizontal line/).click();
  await page.locator('main canvas[role="img"]').tap({ position: { x: 130, y: 250 } });
  await page.getByRole('group', { name: 'Horizontal line, selected' }).getByRole('button', { name: 'Delete' }).tap();
  expect(await lines(page)).toEqual([]);
  await tools.click();
  await undo.tap({ timeout: 5000 });
  expect((await lines(page)).map(d => d.type)).toEqual(['hline']);
  let asked = '';
  page.once('dialog', dialog => { asked = dialog.message(); return dialog.accept(); });
  await page.getByTitle(/^Remove all drawings/).tap();
  expect(asked).toBe('Remove all 1 drawing(s) on AAPL? Undo brings them back.');
  expect(await lines(page)).toEqual([]);
  await undo.tap();
  expect(await lines(page)).toHaveLength(1);
});

test('every tool has its name in sight, and says how it is used', async ({ page }) => {
  await open(page, CHART);
  await page.getByRole('button', { name: 'Drawing tools', exact: true }).click();
  const tools = page.getByRole('group', { name: 'Drawing tools' }).getByRole('button');
  await expect(tools).toHaveCount(18);
  for (const tool of await tools.all()) {
    const [title, text] = [await tool.getAttribute('title'), await tool.innerText()];
    expect.soft(text.replace(/\W+/g, ' '), title!).toBe(title!.replace(/ \((Esc|Ctrl\+Z)\)$/, '').replace(/\W+/g, ' '));      // a phone has no such keys
  }
});

test('a tap on the date of the trades opens what it tells', async ({ page }) => {
  await open(page, CHART);
  await page.getByRole('button', { name: 'Holdings and watchlist', exact: true }).click();
  await page.locator('[data-fig="F311"]').tap();
  await expect(page.getByRole('group', { name: 'Where the holdings come from' })).toContainText('GE: 1.25 units were sold with no matching purchase.', { timeout: 5000 });
});

test('the line of an indicator with many values stays clear of the price scale, and moves what is under it down', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page, '/markets/chart/BTC-USD?i=1d');
  for (const name of [/^Ichimoku Cloud/, /^Supertrend/]) {
    await page.getByRole('button', { name: 'Chart options', exact: true }).click();
    await page.getByRole('button', { name: 'Indicators', exact: true }).first().click();
    await page.getByRole('dialog', { name: 'Indicators' }).getByRole('button', { name }).click();
  }
  const row = (name: RegExp) => page.locator('main section').getByText(name).locator('xpath=..'), line = row(/^Ichimoku/), scale = (await page.locator('main canvas[role="img"]').boundingBox())!;
  await expect(line.locator('i')).toHaveCount(5);
  for (const value of await line.locator('span:has(> i)').all()) { const at = (await value.boundingBox())!; expect.soft(at.x + at.width, await value.innerText()).toBeLessThanOrEqual(scale.x + scale.width - 74); }
  const above = (await line.boundingBox())!;
  expect(above.height, 'it has more than one row').toBeGreaterThan(24);
  expect((await row(/^Supertrend/).boundingBox())!.y).toBeGreaterThanOrEqual(above.y + above.height);
});

test('going from row to row with a finger reads no chart that was not chosen', async ({ page }) => {
  await open(page, '/markets/chart/SPY?i=1d');
  const charts: string[] = [];
  page.on('request', r => { const { pathname, searchParams: q } = new URL(r.url()); if (pathname === '/api/chart' && !q.has('recent')) charts.push(q.get('symbol')!); });
  for (const symbol of ['QQQ', 'AAPL']) {
    await page.getByRole('button', { name: 'Holdings and watchlist', exact: true }).click();
    await page.locator('aside li.group').filter({ hasText: symbol }).getByRole('link').tap();
    await expect(page).toHaveTitle(new RegExp(`^${symbol} [\\d,.]+ · `));
    await shown(page);
  }
  expect(charts).toEqual(['QQQ', 'AAPL']);
});
