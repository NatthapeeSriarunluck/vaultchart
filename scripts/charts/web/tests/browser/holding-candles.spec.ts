// The price of a holding as candles (docs/vaultchart/spec.md, 6.4, 8.3 and 9.4): the engine of the chart page, which here can be moved, zoomed and read, and nothing else.
import type { Page } from '@playwright/test';
import { MAIN, expect, hand, open, setStored, shown, test } from './support';

const price = (page: Page) => page.getByRole('region', { name: 'Price', exact: true }), as = (page: Page, name: string) => price(page).getByRole('group', { name: 'Price as', exact: true }).getByRole('button', { name, exact: true });
const canvas = (page: Page) => price(page).getByRole('img', { name: /^Candle chart of / }), words = (page: Page) => price(page).locator('[data-fig="F365"]');
const first = (page: Page) => words(page).textContent().then(text => Date.parse(text!.match(/ from (.*?) to /)![1]));
/** What was asked of the server, and which files with the engine came. */
function heard(page: Page) {
  const charts: string[] = [], code: string[] = [];
  page.on('request', r => { const { pathname, searchParams: q } = new URL(r.url()); if (pathname === '/api/chart') charts.push(`${q.get('symbol')} ${q.get('interval')}`); if (/\/assets\/candle-/.test(pathname)) code.push(pathname); });
  return { charts, code };
}
async function candles(page: Page, path = '/h/AAPL', view = 'Daily candles') {
  await open(page, path);
  await as(page, view).click();
  await expect(words(page)).toContainText('The last price');
}
const kept = (page: Page) => page.evaluate(() => Object.fromEntries(['symbol', 'interval', 'i', 'type', 'inds', 'barW', 'drawings'].map(key => [key, localStorage.getItem('vc.' + key)])));

test('the engine comes when candles are asked for, draws the holding, and the choice stays for the next one', async ({ page }) => {
  const { charts, code } = heard(page);
  await setStored(page, { symbol: 'KO', interval: '1h', type: 'line', barW: 30 });
  await open(page, '/h/AAPL');
  await expect(as(page, 'Line')).toHaveAttribute('aria-pressed', 'true');
  expect([charts, code]).toEqual([[], []]);
  const before = await kept(page), title = await page.title();
  await as(page, 'Daily candles').click();
  await expect(words(page)).toHaveText(/^AAPL, .*: daily bars from .* The last price, of .* Your average cost is 239\.87 USD; .* No indicators\./);
  expect(charts).toEqual(['AAPL 1d']);
  expect(code.length).toBeGreaterThan(0);
  await as(page, 'Weekly').click();
  await expect(words(page)).toContainText('weekly bars');
  expect(charts).toEqual(['AAPL 1d', 'AAPL 1w']);
  await expect(page).toHaveTitle(title);
  expect(await kept(page), 'what the chart page remembers is its own').toEqual(before);
  await open(page, '/h/KO');
  await expect(as(page, 'Weekly')).toHaveAttribute('aria-pressed', 'true');
  await expect(words(page)).toContainText('KO');
  expect(charts.at(-1)).toBe('KO 1w');
});

test('in the panel J goes on to the candles of the next holding, and no letter is taken by the chart', async ({ page }) => {
  await setStored(page, { 'holding.price': '1d' });
  await open(page, '/holdings');
  await page.locator('main tbody tr').filter({ has: page.locator('[data-holding="AAPL"]') }).first().locator('td').nth(1).click();
  const panel = page.locator('[data-panel]'), heading = panel.getByRole('button', { name: 'Price', exact: true });
  await heading.click();
  await expect(words(page)).toContainText('AAPL');
  await page.keyboard.press('a'); await page.keyboard.press('+');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(words(page)).toContainText('AAPL');
  await page.keyboard.press('j');
  await expect(panel.getByRole('heading', { level: 2 })).not.toHaveText(/AAPL(?!80)/);
  const ticker = new URL(page.url()).pathname.split('/').at(-1)!;
  await expect(canvas(page)).toHaveAccessibleName(`Candle chart of ${ticker.replace(/\.BK$/, '')}`);
  await expect(words(page)).toContainText('The last price');
});

test('there are no candles of a fund with one price a day, nor of a holding that lies over the chart page', async ({ page }) => {
  const { charts } = heard(page);
  await setStored(page, { 'holding.price': '1d' });
  await open(page, '/h/DEMOEQ.BKFUND');
  await expect(price(page).getByRole('slider', { name: /^Price in / })).toBeVisible();
  await expect(price(page).getByRole('group', { name: 'Price as' })).toHaveCount(0);
  expect(charts).toEqual([]);
  await open(page, '/markets/chart/NVDA');
  const { width } = (await page.locator('main canvas[role="img"]').first().boundingBox())!;
  await page.getByRole('link', { name: 'Open KO as a holding' }).click();
  await price(page).getByRole('button', { name: 'Price', exact: true }).click();
  await expect(price(page).getByRole('slider', { name: /^Price in / })).toBeVisible();
  await expect(price(page).getByRole('group', { name: 'Price as' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect((await page.locator('main canvas[role="img"]').first().boundingBox())!.width).toBe(width);
  await expect(page.locator('main [data-fig="F365"]')).toContainText('NVDA');
  expect(new Set(charts.map(c => c.split(' ')[0]))).toEqual(new Set(['NVDA']));
});

test('from its candles one goes to the chart page and back, and each has its own chart', async ({ page }) => {
  await candles(page);
  await price(page).getByRole('link', { name: 'Open chart' }).click();
  await expect(page).toHaveURL(/\/markets\/chart\/AAPL/);
  await expect(page.locator('main [data-fig="F365"]')).toContainText('Indicators: ');
  await page.goBack();
  await expect(words(page)).toContainText('No indicators.');
  await expect(page).toHaveTitle('AAPL · Vaultchart');
});

test('its buttons zoom, a drag moves it, and a wheel over it scrolls the page', async ({ page }) => {
  await candles(page);
  const from = await first(page);
  await price(page).getByRole('button', { name: 'Zoom out' }).click();
  await expect.poll(() => first(page)).toBeLessThan(from);
  await price(page).getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(() => first(page)).toBe(from);
  await canvas(page).scrollIntoViewIfNeeded();
  const at = (await canvas(page).boundingBox())!, [x, y] = [at.x + 200, at.y + 100];
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 160, y, { steps: 4 }); await page.mouse.up();
  await expect.poll(() => first(page)).toBeLessThan(from);
  const moved = await first(page), scrolled = await page.evaluate(() => scrollY);
  await page.mouse.wheel(0, -200);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(scrolled);
  expect(await first(page)).toBe(moved);
});

test('as a table it has the latest bars, and the chart is back where it was', async ({ page }) => {
  await candles(page);
  const before = await words(page).textContent();
  await price(page).getByRole('button', { name: 'Show as table' }).click();
  await expect(price(page).getByRole('region', { name: 'AAPL, as a table' }).getByRole('row')).toHaveCount(61);
  await expect(canvas(page)).toHaveCount(0);
  await price(page).getByRole('button', { name: 'Show as chart' }).click();
  await expect(canvas(page)).toBeVisible();
  await expect(words(page)).toHaveText(before!);
});

test('they have the average cost that the rest of the holding has, whichever way it is counted', async ({ page }) => {
  await setStored(page, { costBasis: 'fifo', 'holding.price': '1d' });
  await open(page, '/h/AAPL80.BK');
  const cost = page.getByRole('region', { name: 'Position', exact: true }).locator('dt', { hasText: 'Average cost a share' }).locator('xpath=following-sibling::dd');
  await expect(cost).toHaveText(/^23\.80/);
  await expect(words(page)).toContainText('Your average cost is 23.80 THB; the last price is 20.82% above it');
});

test('of a holding that was sold they promise the trades and no average cost', async ({ page }) => {
  await setStored(page, { 'holding.price': '1d' });
  for (const [ticker, said] of [['MSFT', 'With your trades, in USD'], ['KO', 'With your trades and average cost, in USD']] as const) {
    await open(page, '/h/' + ticker);
    await expect(price(page).locator('header')).toContainText(said);
    await expect(words(page)).toContainText('The last price');
    expect((await words(page).textContent())!.includes('average cost'), ticker).toBe(said.includes('average cost'));
  }
});

test('the line under them can be read to its end at any width, says since when the prices were not read again, and has its room before it comes', async ({ page }) => {
  await setStored(page, { 'holding.price': '1w' });
  for (const width of [1440, 800, 390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    let land = () => {};
    const held = new Promise<void>(done => { land = done; });
    await page.route(url => url.pathname === '/api/chart', async route => { await held; await route.continue(); });
    await page.goto(MAIN + '/h/AAPL');
    const line = price(page).locator('p', { hasText: /^(Loading|Live|Not updated)/ }), under = price(page).getByRole('link', { name: 'Open chart' });
    await expect(line).toContainText('Loading AAPL…');
    const before = await under.boundingBox();
    land();
    await expect(line).toContainText(/^Live, updated 19:30 · prices may be delayed · .* · data from Yahoo Finance$/);
    expect(await under.boundingBox(), `${width} px`).toEqual(before);
    expect(await line.evaluate(el => [el, ...el.querySelectorAll('*')].filter(e => e.scrollWidth > e.clientWidth + 1 && e.clientWidth || e.scrollHeight > e.clientHeight + 1 && e.clientHeight).length), `${width} px`).toBe(0);
    await page.unrouteAll({ behavior: 'wait' });
    await page.route(url => url.pathname === '/auth/me', route => route.fulfill({ status: 404 }));
  }
  await page.route(url => url.pathname === '/api/chart', route => route.fulfill({ json: { error: 'busy' } }));
  await expect(price(page).locator('p', { hasText: /^Not updated/ })).toContainText('Not updated since 19:30 · prices may be delayed', { timeout: 15_000 });
});

test('when the engine does not come the rest of the holding stands, and the line is there again', async ({ browser }) => {
  // In a context of its own: with the `page` of the other tests the errors in the console, which are expected here, would fail it.
  const context = await browser.newContext(), page = await context.newPage();
  await page.route('**/assets/candle-*', route => route.abort());
  await page.goto(MAIN + '/h/AAPL');
  await as(page, 'Daily candles').click();
  await expect(price(page).getByRole('alert')).toContainText('The candle chart could not be shown.');
  await expect(page.getByRole('region', { name: 'Position', exact: true })).toBeVisible();
  await as(page, 'Line').click();
  await expect(price(page).getByRole('slider', { name: /^Price in / })).toBeVisible();
  await context.close();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('a finger that goes down the page scrolls it, one that goes sideways moves the chart, and two zoom it', async ({ page }) => {
    await candles(page);
    await canvas(page).evaluate(el => el.scrollIntoView({ block: 'center' }));
    await shown(page);
    const from = await first(page), top = await page.evaluate(() => scrollY), up = await hand(page, canvas(page));
    await up.down([150, 150]); await up.to([155, 20]); await up.up();
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(top);
    expect(await first(page), 'the chart stays').toBe(from);
    await page.evaluate(async () => { for (let last = -1; last !== scrollY;) { last = scrollY; await new Promise(done => setTimeout(done, 200)); } });      // the page goes on for a moment
    await canvas(page).evaluate(el => el.scrollIntoView({ block: 'center' }));
    const still = await page.evaluate(() => scrollY), side = await hand(page, canvas(page));
    await side.down([80, 100]); await side.to([240, 104]); await side.up();
    await expect.poll(() => first(page)).toBeLessThan(from);
    const moved = await first(page);
    await side.down([130, 100], [170, 100]); await side.to([60, 100], [240, 100]); await side.up();
    await expect.poll(() => first(page), 'fewer bars, wider').toBeGreaterThan(moved);
    expect(await page.evaluate(() => [scrollY, window.visualViewport!.scale])).toEqual([still, 1]);
  });

  test('a tap reads the bar under it until something else is touched', async ({ page }) => {
    await candles(page, '/h/TSLA', 'Weekly');
    await canvas(page).evaluate(el => el.scrollIntoView({ block: 'center' }));
    const reading = price(page).getByText(/^O /).locator('xpath=..'), latest = await reading.innerText(), finger = await hand(page, canvas(page));
    await finger.down([120, 130]); await finger.up();
    await expect(reading).not.toHaveText(latest);
    await page.evaluate(() => new Promise(done => setTimeout(done, 700)));      // as long as the browser takes to be sure that it was a tap
    expect(await reading.innerText()).not.toBe(latest);
    await price(page).getByRole('heading').tap();
    await expect.poll(() => reading.innerText()).toBe(latest);
  });

  test('in the table of bars the date stays, and the edge that goes on fades, so that no number seems cut', async ({ page }) => {
    for (const [ticker, width] of [['AAPL', 390], ['BTC-USD', 360]] as const) {
      await page.setViewportSize({ width, height: 844 });
      await candles(page, '/h/' + ticker, 'Weekly');
      await price(page).getByRole('button', { name: 'Show as table' }).click();
      const table = price(page).getByRole('region', { name: `${ticker}, as a table` }), left = () => table.evaluate(el => [...el.querySelectorAll('thead th:first-child, tbody tr:first-child th')].map(th => Math.round(th.getBoundingClientRect().left - el.getBoundingClientRect().left)));
      const fades = () => table.evaluate(el => getComputedStyle(el).maskImage !== 'none');
      expect([await left(), await fades()], ticker).toEqual([[0, 0], true]);
      await table.evaluate(el => { el.scrollLeft = el.scrollWidth; });
      await expect.poll(fades, ticker).toBe(false);
      expect(await left(), ticker).toEqual([0, 0]);
      const last = await table.evaluate(el => el.getBoundingClientRect().right - el.querySelector('tbody td:last-child')!.getBoundingClientRect().right);
      expect(last, `${ticker}: the last column is there to its end`).toBeGreaterThanOrEqual(-1);
      await table.evaluate(el => { el.scrollTop = 600; });
      expect(await table.evaluate(el => Math.round(el.querySelector('thead th')!.getBoundingClientRect().top - el.getBoundingClientRect().top)), 'the heading stays as well').toBe(0);
    }
  });
});
