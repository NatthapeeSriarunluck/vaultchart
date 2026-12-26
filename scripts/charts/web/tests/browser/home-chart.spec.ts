// Home's chart (docs/vaultchart/spec.md, 7.2, 7.7, 7.8 and 8.1): what it says, how it is read without a mouse, its table, the transactions of a day, and what moves.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { SeriesAnswer, TradesAnswer } from '../../src/data/api';
import { MAIN, SHORT, expect, hand, open, shown, test } from './support';

type Expected = { contexts: Record<string, Record<string, Record<string, number>>> };
const expected = JSON.parse(readFileSync(new URL('../../../../../tests/charts/fixtures/main/expected.json', import.meta.url), 'utf8')) as Expected;
const SCOPE = 'base=THB&basis=average&p=Total', PLOT = { left: 8, right: 62 };      // the room around the lines
const series = async (page: Page, q = 'kind=value&r=ALL'): Promise<SeriesAnswer> => (await page.request.get(`${MAIN}/api/series?${SCOPE}&${q}`)).json();
const trades = async (page: Page): Promise<TradesAnswer> => (await page.request.get(`${MAIN}/api/trades?${SCOPE}`)).json();
const named = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const chart = (page: Page) => page.getByRole('slider', { name: /^(Value|Simple return)$/ });
const canvas = (page: Page) => page.locator('main canvas[data-fig]');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** The chart stands under the figures and the card, so it is brought into sight before the pointer goes to it. */
const sight = (page: Page) => chart(page).evaluate(el => el.scrollIntoView({ block: 'center' }));
/** Where a day of the chart is on the screen. */
async function spot(page: Page, a: SeriesAnswer, date: string) {
  await sight(page);
  const box = (await chart(page).boundingBox())!, i = a.dates.indexOf(date);
  expect(i, `${date} is in the chart`).toBeGreaterThanOrEqual(0);
  return { x: box.x + PLOT.left + i / (a.dates.length - 1) * (box.width - PLOT.left - PLOT.right), y: box.y + box.height / 2 };
}
const part = (page: Page) => page.getByRole('region', { name: 'Chart of value and return' });
const layer = (page: Page) => page.getByRole('dialog', { name: /^Transactions on / });
/** The words beside the crosshair. */
const said = (page: Page) => canvas(page).locator('xpath=following-sibling::div');
const picture = (page: Page) => canvas(page).evaluate(el => (el as HTMLCanvasElement).toDataURL());

test('the chart has a name, a sentence that sums it up, and a legend with the last value of each line', async ({ page }) => {
  await open(page, '/');
  const a = await series(page), text = async (id: string) => page.locator('li', { hasText: id }).locator('[data-fig="F012"]').innerText();
  await expect(chart(page)).toHaveAccessibleName('Value');
  await expect(chart(page)).toHaveAccessibleDescription(new RegExp(`^From ${named(a.dates[0])} to ${named(a.dates.at(-1)!)} the value went from ฿[\\d,]+ to ${await text('Total')}; the same money in the S&P 500 would be ${await text('Same money')}, and net invested is ${await text('Net invested')}\\.`));
  const last = `row=${a.dates.at(-1)}`, F012 = expected.contexts['THB|average|Total'].F012;
  for (const [name, part] of [['Total', 'value'], ['Same money', 'index'], ['Net invested', 'invested']]) {
    const raw = await page.locator('li', { hasText: name }).locator('[data-fig="F012"]').getAttribute('data-raw');
    expect(Number(raw), name).toBeCloseTo(Object.entries(F012).find(([k]) => k.includes(last) && k.includes(`part=${part}`))![1], 6);
  }
});

test('each line has its own stroke in the legend, so that no colour is needed to tell them apart', async ({ page }) => {
  await open(page, '/');
  const strokes = await part(page).locator('li svg').evaluateAll(all => all.map(svg => { const el = svg.firstElementChild!; return [el.tagName, el.getAttribute('stroke-dasharray')]; }));
  expect(strokes).toEqual([['line', null], ['line', '6 4'], ['rect', null]]);
});

for (const [kind, id, lines] of [['Value', 'F012', 3], ['Return', 'F013', 2]] as const)
  test(`the ${kind.toLowerCase()} chart as a table has the same figures as the expected values, to the last digit`, async ({ page }) => {
    await open(page, '/');
    await button(page, kind).click();
    await button(page, 'Show as table').click();
    await shown(page);
    await expect(canvas(page)).toHaveCount(0);
    const cells = await page.locator(`td [data-fig="${id}"]`).evaluateAll(all => all.map(el => ({ ...(el as HTMLElement).dataset })));
    expect(cells).toHaveLength(18 * lines);
    const all = expected.contexts['THB|average|Total'][id], key = (c: typeof cells[number]) => id === 'F012' ? `row=${c.row} part=${c.part}` : `row=${c.row} period=${c.period}${c.bench ? ` bench=${c.bench}` : ''}`;
    for (const c of cells) { expect(all, 'among the expected values').toHaveProperty([key(c)]); expect(Number(c.raw), key(c)).toBeCloseTo(all[key(c)], 6); }
    expect(new Set(cells.map(key)).size).toBe(cells.length);
  });

test('the table says when it leaves days out, has every day of a short period, and scrolls with the keyboard', async ({ page }) => {
  await open(page, '/');
  await button(page, 'Show as table').click();
  const table = page.getByRole('region', { name: 'Value, as a table' }), rows = table.locator('tbody tr');
  await expect(table.locator('caption')).toHaveText('The last day of each month, the first day and the latest. The chart has every day.');
  await expect(rows).toHaveCount(18);
  await button(page, '6M').click();
  await shown(page);
  await expect(rows).toHaveCount(182);
  await expect(table.locator('caption')).toHaveCount(0);
  await table.focus();
  await page.keyboard.press('End');
  await expect.poll(() => table.evaluate(el => el.scrollTop)).toBeGreaterThan(1000);
  await button(page, 'Show as chart').click();
  await expect(canvas(page)).toBeVisible();
  await expect(table).toHaveCount(0);
});

test('the pointer reads a day beside the crosshair, and the chart is not drawn again for it', async ({ page }) => {
  await open(page, '/');
  const a = await series(page), at = await spot(page, a, '2025-09-30'), before = await picture(page);
  await page.evaluate(() => {
    const all = CanvasRenderingContext2D.prototype, real = all.clearRect;
    Object.assign(window, { drawn: 0 });
    all.clearRect = function (...where) { (window as unknown as { drawn: number }).drawn++; return real.apply(this, where); };
  });
  await page.mouse.move(at.x, at.y);
  const words = canvas(page).locator('xpath=following-sibling::div');
  await expect(words).toContainText('30 Sep 2025');
  await expect(words.locator('b')).toHaveText(['me', 'SPY', 'invested'].map(id => '฿' + Math.round(a.lines.find(l => l.id === id)!.values[a.dates.indexOf('2025-09-30')]!).toLocaleString('en-US')));
  for (let i = 0; i < 20; i++) await page.mouse.move(at.x + i * 9, at.y);
  await expect(words).not.toContainText('30 Sep 2025');
  expect(await page.evaluate(() => (window as unknown as { drawn: number }).drawn)).toBe(0);
  await page.mouse.move(5, 5);
  await expect(words).toHaveCount(0);
  expect(await picture(page)).toBe(before);
});

test('the words beside the crosshair stay inside the chart from its first day to its last', async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, '/');
    await chart(page).focus();
    for (const key of ['Home', 'PageUp', 'PageUp', 'PageUp', 'PageUp', 'PageUp', 'PageUp', 'PageUp', 'End']) {
      await page.keyboard.press(key);
      const box = (await chart(page).boundingBox())!, words = (await canvas(page).locator('xpath=following-sibling::div').boundingBox())!;
      expect(words.x, `${key} at ${width}`).toBeGreaterThanOrEqual(box.x - 0.5);
      expect(words.x + words.width, `${key} at ${width}`).toBeLessThanOrEqual(box.x + box.width + 0.5);
    }
  }
});

test('the arrow keys move from day to day, and only they have it read out', async ({ page }) => {
  await open(page, '/?r=1M');
  const a = await series(page, 'kind=value&r=1M'), says = () => chart(page).getAttribute('aria-valuetext'), day = (n: number) => new RegExp(`^${named(a.dates.at(n)!)}: Total ฿`);
  await chart(page).focus();
  expect(await says()).toMatch(day(-1));
  await page.keyboard.press('ArrowLeft'); expect(await says()).toMatch(day(-2));
  await page.keyboard.press('PageDown'); expect(await says()).toMatch(day(-5));
  await page.keyboard.press('ArrowRight'); expect(await says()).toMatch(day(-4));
  await page.keyboard.press('Home'); expect(await says()).toMatch(day(0));
  await page.keyboard.press('ArrowLeft'); expect(await says()).toMatch(day(0));
  await page.keyboard.press('End'); expect(await says()).toMatch(day(-1));
  await expect(chart(page)).toHaveAttribute('aria-valuenow', String(a.dates.length - 1));
  await page.keyboard.press('Home');
  const at = await spot(page, a, a.dates[12]);
  await page.mouse.move(at.x, at.y);
  await expect(canvas(page).locator('xpath=following-sibling::div')).toContainText(named(a.dates[12]));
  expect(await says(), 'a moving pointer says nothing').toMatch(day(0));
});

test('a click on a day shows its transactions, and Esc or a click elsewhere closes them', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', r => { if (r.url().includes('/api/trades')) asked.push(r.url()); });
  await open(page, '/');
  const a = await series(page), all = (await trades(page)).rows, wanted = all.find(r => r.action === 'BUY' && all.filter(o => o.date === r.date).length === 1)!;
  expect(asked, 'nobody asked for transactions yet').toEqual([]);
  const at = await spot(page, a, wanted.date);
  await page.mouse.click(at.x, at.y);
  await expect(layer(page)).toHaveAccessibleName(`Transactions on ${named(wanted.date)}`);
  await expect(layer(page).getByRole('listitem')).toHaveCount(1);
  await expect(layer(page).getByRole('listitem')).toHaveText(new RegExp(`^Bought .+ at [\\d,.]+\\s?${wanted.currency}$`));
  await expect(layer(page).locator('[data-fig="F237"]')).toHaveAttribute('data-raw', String(wanted.shares!.value));
  await page.keyboard.press('Escape');
  await expect(layer(page)).toHaveCount(0);
  await expect(chart(page)).toBeFocused();
  const quiet = a.dates.find(d => d > '2025-10-01' && !all.some(r => r.date === d))!, there = await spot(page, a, quiet);
  await page.mouse.click(there.x, there.y);
  await expect(layer(page)).toContainText(`No transactions on ${named(quiet)}`);
  await part(page).getByRole('listitem').filter({ hasText: 'Net invested' }).click();
  await expect(layer(page)).toHaveCount(0);
  await page.mouse.click(there.x, there.y);
  await layer(page).getByRole('button', { name: 'Close' }).click();
  await expect(layer(page)).toHaveCount(0);
  await expect(chart(page), 'as with Esc').toBeFocused();
});

test('a transaction that the app worked out, or left out of the figures, says so', async ({ page }) => {
  await open(page, '/');
  const a = await series(page), { rows } = await trades(page), inferred = rows.find(r => r.inferred)!, left = rows.find(r => r.amount.value === null)!;
  for (const [row, words, other] of [[inferred, 'worked out', 'not counted'], [left, 'not counted', 'worked out']] as const) {
    const at = await spot(page, a, row.date);
    await page.mouse.click(at.x, at.y);
    const item = layer(page).getByRole('listitem').filter({ has: page.locator(`[data-row="${row.id}"]`) });
    await expect(item).toContainText(words, { ignoreCase: true });
    await expect(item).not.toContainText(other, { ignoreCase: true });
    await page.keyboard.press('Escape');
  }
});

test('while the chart of another portfolio is on its way the old one is gone, and with it the amounts on its axis', async ({ page }) => {
  let go = () => {};
  const free = new Promise<void>(done => { go = done; });
  await page.route(url => url.pathname === '/api/series' && url.searchParams.get('p') === 'Growth', async route => { await free; await route.fallback(); });
  await open(page, '/');
  await page.waitForTimeout(300);                                             // the main answers of the other portfolios are fetched ahead
  await page.locator('main tbody').getByRole('button', { name: /^Growth/ }).first().click();
  await expect(part(page).getByRole('listitem').first()).toContainText('Growth');
  const drawn = page.locator('main canvas');
  expect(await drawn.evaluate(el => getComputedStyle(el).opacity), 'at once').toBe('0');
  await expect(part(page).getByText('Loading the chart…')).toBeAttached();
  go();
  await expect(canvas(page)).toBeVisible();
  await expect.poll(() => drawn.evaluate(el => getComputedStyle(el).opacity)).toBe('1');
  await expect(part(page).getByText('Loading the chart…')).toHaveCount(0);
});

test('a day of the old chart cannot be opened while the next one is on its way', async ({ page }) => {
  let go = () => {};
  const free = new Promise<void>(done => { go = done; });
  await page.route(url => url.pathname === '/api/series' && url.searchParams.get('r') === '1M', async route => { await free; await route.fallback(); });      // it is also fetched ahead
  await page.goto(MAIN + '/');
  await expect(canvas(page)).toBeVisible();
  const at = await spot(page, await series(page), '2025-05-30');
  await button(page, '1M').click();
  await page.mouse.click(at.x, at.y);
  await expect(layer(page)).toHaveCount(0);
  go();
  await expect(canvas(page)).toHaveAttribute('data-period', '1M');
  await expect(part(page).locator('[aria-busy="true"]')).toHaveCount(0);
  await page.mouse.click(at.x, at.y);
  await expect(layer(page)).toBeVisible();
});

test('a chart that could not be updated says so and from when it is, under itself', async ({ page }) => {
  let broken = false;
  await page.route('**/api/series?*', route => broken ? route.fulfill({ json: { error: 'The prices could not be read.' } }) : route.fallback());
  await open(page, '/');
  broken = true;
  await button(page, 'Read the Sheet again').click();
  const late = part(page).getByRole('status').filter({ hasText: 'The chart could not be updated. It is from 19:30.' });
  await expect(late).toBeVisible();
  await expect(canvas(page)).toBeVisible();
  broken = false;
  await late.getByRole('button', { name: 'Try again' }).click();
  await expect(late).toHaveCount(0);
});

test('on a phone the words beside the crosshair stand above the chart, not over its lines', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, '/');
  await chart(page).focus();
  await page.keyboard.press('PageDown');
  const words = (await said(page).boundingBox())!, box = (await chart(page).boundingBox())!;
  expect(words.y + words.height).toBeLessThanOrEqual(box.y + 1);
});

test.describe('under a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('a tap shows the values of the day beside its transactions, until these are closed', async ({ page }) => {
    await open(page, '/');
    const a = await series(page);
    await sight(page);
    const { width } = (await chart(page).boundingBox())!, finger = await hand(page, chart(page)), i = Math.round((190 - PLOT.left) / (width - PLOT.left - PLOT.right) * (a.dates.length - 1));
    await finger.down([190, 100]); await finger.up();
    await expect(layer(page)).toHaveAccessibleName(`Transactions on ${named(a.dates[i])}`);
    await expect(said(page)).toContainText(named(a.dates[i]));
    await expect(said(page).locator('b')).toHaveText(['me', 'SPY', 'invested'].map(id => '฿' + Math.round(a.lines.find(l => l.id === id)!.values[i]!).toLocaleString('en-US')));
    await layer(page).getByRole('button', { name: 'Close' }).tap();
    await expect(said(page)).toHaveCount(0);
  });
});

for (const width of [390, 320])
  test(`at ${width} px the words beside the crosshair are as wide on the last day as on the first, and never under the bar`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page, '/');
    const size = async () => (await said(page).boundingBox())!, bar = (await page.getByRole('banner').boundingBox())!;
    await chart(page).focus();
    await page.keyboard.press('Home');
    const first = await size();
    await page.keyboard.press('End');
    const last = await size();
    expect(Math.abs(last.width - first.width)).toBeLessThan(40);      // the amounts differ
    expect(last.height).toBeLessThan(130);
    expect(last.x + last.width).toBeLessThanOrEqual(width);
    for (const down of [0, 60, 120]) {                                // the chart further and further up, until its top is under the bar
      await chart(page).evaluate((el, down) => window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 160 + down), down);
      await page.keyboard.press('ArrowLeft');
      expect((await size()).y, `${down} px on`).toBeGreaterThanOrEqual(bar.y + bar.height);
    }
  });

test('the transactions of a day do not open again by themselves when one comes back to their chart', async ({ page }) => {
  await open(page, '/');
  await page.getByRole('button', { name: /^Quality/ }).first().click();
  await expect.poll(() => new URL(page.url()).searchParams.get('p')).toBe('Quality');
  await shown(page);
  await expect(canvas(page)).toBeVisible();
  await sight(page);
  const box = (await chart(page).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(layer(page)).toBeVisible();
  await page.goBack();
  await expect(layer(page)).toHaveCount(0);
  await expect(page.locator('[data-fig="F005"]')).toBeVisible();
  await page.goForward();
  await expect.poll(() => new URL(page.url()).searchParams.get('p')).toBe('Quality');
  await expect(canvas(page)).toBeVisible();
  await expect(layer(page)).toHaveCount(0);
});

test('a transaction with a long name shows all of its price, and why it is not counted', async ({ page }) => {
  await page.route(url => url.pathname === '/api/trades', async route => {
    const answer = await route.fetch(), T = await answer.json() as TradesAnswer, row = T.rows.find(r => r.action === 'SELL')!;      // of the last month
    const long = { ...row, id: 'long', ticker: 'KFGTECHRMF.BKFUND', currency: 'THB' as const, shares: { value: 234.5678 }, price: { value: 12.5 }, amount: { value: null, withheld: 'Not counted: these shares were sold with no purchase on record.' } };
    await route.fulfill({ response: answer, json: { ...T, rows: [long, ...T.rows] } });
  });
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await open(page, '/?r=1M');
    const a = await series(page, 'kind=value&r=1M'), { rows } = await trades(page), at = await spot(page, a, rows.find(r => r.action === 'SELL')!.date);
    await page.mouse.click(at.x, at.y);
    const list = layer(page).getByRole('list');
    await expect(list).toContainText('Not counted: these shares were sold with no purchase on record.');
    expect(await list.evaluate(el => el.scrollWidth - el.clientWidth), `${width} px`).toBe(0);
    const price = (await list.locator('[data-fig="F238"][data-row="long"]').boundingBox())!, edge = (await layer(page).boundingBox())!;
    expect(price.x + price.width).toBeLessThanOrEqual(edge.x + edge.width - 16);
  }
});

test('Enter shows the transactions of the day that the keys have reached, and another chart closes them', async ({ page }) => {
  await open(page, '/?r=1M');
  const a = await series(page, 'kind=value&r=1M');
  await chart(page).focus();
  await page.keyboard.press('Home'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter');
  await expect(layer(page)).toHaveAccessibleName(`Transactions on ${named(a.dates[1])}`);
  await expect(layer(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(chart(page)).toBeFocused();
  expect(await chart(page).getAttribute('aria-valuetext')).toContain(named(a.dates[1]));
  await page.keyboard.press('Enter');
  await expect(layer(page)).toBeVisible();
  await button(page, 'Return').click();
  await expect(layer(page)).toHaveCount(0);
});

test('hidden amounts are hidden in the axis, the legend, the crosshair, what is read out, the table and the transactions', async ({ page }) => {
  await open(page, '/');
  const a = await series(page), all = (await trades(page)).rows, buy = all.find(r => r.action === 'BUY')!, money = /[฿$]|\d,\d{3}/;
  const seen = await picture(page);
  await page.getByRole('button', { name: /^Hide amounts/ }).click();
  await expect.poll(() => picture(page)).not.toBe(seen);
  await chart(page).focus();
  await page.keyboard.press('ArrowLeft');
  expect(await part(page).innerText()).not.toMatch(money);
  for (const name of ['aria-valuetext', 'aria-label']) expect(await chart(page).getAttribute(name)).not.toMatch(money);
  await expect(chart(page)).not.toHaveAccessibleDescription(money);
  const at = await spot(page, a, buy.date);
  await page.mouse.click(at.x, at.y);
  await expect(layer(page).locator('[data-fig="F237"]').first()).toHaveText('•••••');
  await page.keyboard.press('Escape');
  await button(page, 'Show as table').click();
  expect(await page.getByRole('region', { name: 'Value, as a table' }).innerText()).not.toMatch(money);
});

test('one line under the chart says how far the investments are below their high', async ({ page }) => {
  for (const [who, says] of [['Total', /^The investments are 0\.7% below their high$/], ['Quality', /^The investments are at their high$/], ['Growth', /^The investments are 24\.8% below their high$/]] as const) {
    await open(page, `/?p=${who}`);
    const line = page.locator('p', { has: page.locator('[data-fig="F011"]') });
    await expect(line).toHaveText(says);
    expect(Number(await line.locator('[data-fig="F011"]').getAttribute('data-raw')), 'the mark keeps the value of the server').toBeCloseTo(expected.contexts[`THB|average|${who}`].F011[''] ?? Object.values(expected.contexts[`THB|average|${who}`].F011)[0], 6);
  }
});

test('a period that cannot be shown says why', async ({ page }) => {
  await open(page, '/?r=1Y', SHORT);
  await expect(page.getByText(/^—The first entry was on 11 Mar 2026/)).toBeVisible();
  await expect(canvas(page)).toHaveCount(0);
});

test('a chart that could not be read offers to try again', async ({ page }) => {
  let broken = true;
  await page.route('**/api/series?*r=3M*', route => broken ? route.fulfill({ status: 200, json: { error: 'The prices could not be read.' } }) : route.fallback());
  await open(page, '/');
  await button(page, '3M').click();
  await expect(page.getByText('The prices could not be read.')).toBeVisible();
  await expect(canvas(page), 'not the chart of another period under this name').toHaveCount(0);
  broken = false;
  await button(page, 'Try again').click();
  await expect(canvas(page)).toHaveAttribute('data-period', '3M');
});

test('the code of the chart comes after the figures, and its place is kept as high as it will be', async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    let go = () => {};
    const free = new Promise<void>(done => { go = done; });
    await page.route('**/assets/HomeChart-*', async route => { await free; await route.continue(); });
    await page.goto(MAIN + '/');
    const portfolios = page.getByRole('region', { name: 'Portfolios' }), top = () => portfolios.evaluate(el => Math.round(el.getBoundingClientRect().top + scrollY));
    await expect(portfolios).toBeVisible();
    await expect(part(page)).toHaveCount(0);
    const before = await top();
    go();
    await expect(chart(page)).toBeVisible();
    await shown(page);
    expect(await top(), `${width} px`).toBe(before);
    await page.unroute('**/assets/HomeChart-*');
  }
});

test('when the code of the chart does not come, the rest of Home stands', async ({ browser }) => {
  // In a context of its own: with the `page` of the other tests the errors in the console, which are expected here, would fail it.
  const context = await browser.newContext(), page = await context.newPage();
  await page.route('**/auth/me', route => route.fulfill({ status: 404 }));
  await page.route('**/assets/HomeChart-*', route => route.fulfill({ status: 404 }));
  await page.goto(MAIN + '/');
  await expect(page.getByRole('alert')).toContainText('The chart could not be shown.');
  await expect(page.getByRole('region', { name: 'Portfolios' })).toBeVisible();
  await expect(page.locator('[data-fig="F005"]').first()).toBeVisible();
  await context.close();
});

test('without the library the page stands, says so, and has the table', async ({ page }) => {
  await page.route('**/assets/echarts-*.js', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: 'throw new Error("no library")' }));
  await page.goto('/');
  await expect(page.getByText('The chart could not be loaded. The table has the same figures.')).toBeVisible();
  await button(page, 'Show as table').click();
  await expect(page.locator('td [data-fig="F012"]').first()).toBeVisible();
});

test('the chart is drawn again for another theme and another width, sharp and in its box', async ({ page }) => {
  await open(page, '/');
  const dark = await picture(page);
  await button(page, 'Switch theme').first().click();
  await expect.poll(() => picture(page)).not.toBe(dark);
  for (const width of [1000, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => canvas(page).evaluate(el => { const c = el as HTMLCanvasElement, box = c.parentElement!; return [c.clientWidth - box.clientWidth, c.clientHeight - box.clientHeight, c.width - Math.floor(box.clientWidth * devicePixelRatio)]; })).toEqual([0, 0, 0]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `sideways at ${width}`).toBeLessThanOrEqual(0);
  }
});

test('the chart is sharp again after a change of zoom, or on another screen', async ({ page }) => {
  await open(page, '/');
  const to = await page.context().newCDPSession(page), sharp = () => canvas(page).evaluate(el => [(el as HTMLCanvasElement).width / el.clientWidth, devicePixelRatio]);
  for (const [ratio, width] of [[2, 1400], [1, 1440]]) {                      // the browser says nothing about a ratio that changes on its own while it is emulated
    await to.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: ratio, mobile: false });
    await expect.poll(sharp).toEqual([ratio, ratio]);
    await expect.poll(() => canvas(page).evaluate(el => (el as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, (el as HTMLCanvasElement).width, (el as HTMLCanvasElement).height).data.some(v => v > 0)), 'and drawn').toBe(true);
  }
});

test('a chart that comes in another size and another pixel ratio at once fills its box, no more', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, '/');
  await expect(canvas(page)).toBeVisible();
  const box = () => chart(page).evaluate(el => { const c = el.querySelector('canvas')!; return [c.clientWidth - el.clientWidth, document.documentElement.scrollWidth - document.documentElement.clientWidth]; });
  await page.setViewportSize({ width: 1100, height: 900 });                          // the library writes the width of this one on the canvas
  await expect.poll(() => canvas(page).evaluate(el => (el as HTMLCanvasElement).style.width)).not.toBe('');
  let go = () => {};
  const held = new Promise<void>(done => { go = done; });
  await page.route(url => url.pathname === '/api/series' && url.searchParams.get('base') === 'USD', async route => { await held; await route.fallback(); });
  await page.getByTitle('Portfolio and currency', { exact: true }).click();
  await page.getByRole('button', { name: 'USD', exact: true }).click();
  await expect(page.locator('main canvas')).toHaveCSS('opacity', '0');
  const to = await page.context().newCDPSession(page);
  await to.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 900, deviceScaleFactor: 2, mobile: false });
  await expect.poll(() => page.locator('main canvas').evaluate(el => [el.parentElement!.clientWidth < 1000, devicePixelRatio])).toEqual([true, 2]);
  expect(await page.locator('main canvas').evaluate(el => getComputedStyle(el).opacity), 'nothing is drawn yet').toBe('0');
  go();
  await expect(canvas(page)).toHaveCSS('opacity', '1');
  expect(await box()).toEqual([0, 0]);
});

test('nothing of the chart is left behind when one goes to another page and back', async ({ page }) => {
  await page.addInitScript(() => {
    const on = new Map<string, number>(), count = (el: EventTarget, type: string, by: number) => { if (el === window || el === document) on.set(type, (on.get(type) ?? 0) + by); };
    const { addEventListener, removeEventListener } = EventTarget.prototype;
    EventTarget.prototype.addEventListener = function (type: string, ...rest: [EventListener]) { count(this ?? window, type, 1); return addEventListener.call(this ?? window, type, ...rest); };
    EventTarget.prototype.removeEventListener = function (type: string, ...rest: [EventListener]) { count(this ?? window, type, -1); return removeEventListener.call(this ?? window, type, ...rest); };
    Object.assign(window, { listeners: () => Object.fromEntries(on) });
  });
  const listeners = () => page.evaluate(() => (window as unknown as { listeners: () => Record<string, number> }).listeners());
  await open(page, '/');
  await page.getByRole('link', { name: 'Holdings', exact: true }).first().click(); await shown(page);
  const before = await listeners();
  for (let i = 0; i < 3; i++) {
    await page.getByRole('link', { name: 'Home', exact: true }).first().click(); await shown(page);
    await expect(canvas(page)).toBeVisible();
    await page.getByRole('link', { name: 'Holdings', exact: true }).first().click(); await shown(page);
  }
  expect(await listeners()).toEqual(before);
});

// ----- what moves -----
// With the fixed clock of `test` nothing would ever move, so these open a window of their own.
/** What the canvas showed at each frame after `act`, for `frames` frames. */
const film = (page: Page, name: string, how: 'pointer' | 'key' = 'pointer', frames = 40) => page.evaluate(async ([name, how, frames]) => {
  const el = document.querySelector<HTMLCanvasElement>('main canvas[data-fig]')!, all = [el.toDataURL()], press = [...document.querySelectorAll('button')].find(b => b.textContent === name || b.title === name || b.ariaLabel === name)!;
  if (how === 'pointer') press.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); else press.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
  press.click();
  for (let i = 0; i < frames; i++) { await new Promise(requestAnimationFrame); all.push(el.toDataURL()); }
  return new Set(all).size;
}, [name, how, frames] as const);
const moving = test.extend<{ still: 'reduce' | 'no-preference'; live: Page }>({
  still: ['no-preference', { option: true }],
  live: async ({ browser, still }, use) => {
    const context = await browser.newContext({ baseURL: MAIN, viewport: { width: 1440, height: 900 }, reducedMotion: still, serviceWorkers: 'block' }), page = await context.newPage();
    await context.route(url => url.origin !== new URL(MAIN).origin || url.pathname === '/auth/me', route => route.fulfill({ status: 404 }));
    await page.goto('/'); await shown(page); await expect(canvas(page)).toBeVisible();
    await expect.poll(async () => await picture(page) === await picture(page)).toBe(true);
    await use(page);
    await context.close();
  },
});
moving('another period or another series moves there, and so does the way back', async ({ live }) => {
  for (const name of ['1Y', '1W', 'All', 'Return', 'Value']) { expect(await film(live, name), name).toBeGreaterThan(4); await live.waitForTimeout(350); }
});
moving('what a key does is there at once', async ({ live }) => { expect(await film(live, '1Y', 'key')).toBe(2); });
moving('a new answer for the same chart is there at once', async ({ live }) => {
  await live.route('**/api/series?*kind=value*r=ALL*', async route => { const a = await (await route.fetch()).json(); await route.fulfill({ json: { ...a, lines: a.lines.map((l: SeriesAnswer['lines'][number]) => ({ ...l, values: l.values.map(v => v && v * 1.2) })) } }); });
  const before = await picture(live);
  const pictures = await live.evaluate(async () => {
    const el = document.querySelector<HTMLCanvasElement>('main canvas[data-fig]')!, all = [el.toDataURL()], press = document.querySelector<HTMLElement>('button[aria-label="Read the Sheet again"]')!;
    press.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); press.click();
    for (let i = 0; i < 90; i++) { await new Promise(requestAnimationFrame); all.push(el.toDataURL()); }
    return [...new Set(all)];
  });
  expect(pictures).toHaveLength(2);
  expect(pictures[0]).toBe(before);
});
moving('the next choice cuts a movement short, and the chart ends where it would have without it', async ({ live }) => {
  await film(live, '1M', 'key'); const month = await picture(live);
  await film(live, 'All', 'key'); const all = await picture(live);
  await film(live, '1M', 'pointer', 4); await film(live, 'All', 'pointer', 4); await film(live, '1M', 'pointer', 4);
  await film(live, 'All', 'pointer', 50);
  expect(await picture(live) === all).toBe(true);
  await film(live, '1M', 'pointer', 3); await film(live, 'All', 'pointer', 3);
  await film(live, '1M', 'key', 40);
  expect(await picture(live) === month).toBe(true);
});
moving('asking for the crosshair cuts it short as well, so that the dots lie on the lines', async ({ live }) => {
  await sight(live);
  await film(live, '1M'); const month = await picture(live);
  await film(live, 'All');
  await film(live, '1M', 'pointer', 2);
  const box = (await chart(live).boundingBox())!;
  await live.mouse.move(box.x + 400, box.y + 100);
  await live.evaluate(() => new Promise(requestAnimationFrame)); await live.evaluate(() => new Promise(requestAnimationFrame));
  expect(await picture(live) === month).toBe(true);
});
moving.describe('for people who ask for less motion', () => {
  moving.use({ still: 'reduce' });
  moving('the next chart is there at once', async ({ live }) => { expect(await film(live, '1Y')).toBe(2); });
});
