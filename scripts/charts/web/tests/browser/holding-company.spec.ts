// The Company block of a holding (docs/vaultchart/spec.md, 8.3): every figure is the server's own, what is not known of that kind of holding is
// left out, nothing is asked for before it is shown, and what waits or fails leaves the rest where it is.
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { check } from './figures';
import { MAIN, SHORT, expect, open, shown, test } from './support';

const block = (page: Page) => page.getByRole('region', { name: 'Company', exact: true });
const panel = (page: Page) => page.locator('[data-panel]');
const isWatch = (url: URL) => url.pathname === '/api/watch', isDetails = (url: URL) => url.pathname === '/api/details';
const labels = (page: Page) => block(page).locator('dt').allInnerTexts().then(all => all.map(text => text.toLowerCase()));
const again = (page: Page) => block(page).getByRole('button', { name: 'Try again' });
/** The value of one figure as the page has it, and its text. */
const fig = (page: Page, id: string, more = '') => block(page).locator(`[data-fig="${id}"]${more}`);
const raw = async (of: Locator) => Number(await of.getAttribute('data-raw'));
const answers = async (page: Page, symbol: string, site = MAIN) => ({
  quote: (await (await page.request.get(`${site}/api/watch?symbols=${symbol}`)).json())[symbol], about: await (await page.request.get(`${site}/api/details?symbol=${symbol}`)).json() });
/** Opens a holding over the holdings, as a click on its row does. */
async function beside(page: Page, ticker: string) {
  await open(page, '/holdings');
  await page.locator('main tbody tr').filter({ has: page.locator(`[data-holding="${ticker}"]`) }).first().locator('td').nth(1).click({ position: { x: 4, y: 4 } });
  await expect(panel(page).getByRole('button', { name: 'Company', exact: true })).toBeVisible();
}
/** Holds back the answers of one route until `go`. */
async function hold(page: Page, which: (url: URL) => boolean) {
  let go = () => {}, asked = () => {};
  const free = new Promise<void>(done => { go = done; }), started = new Promise<void>(done => { asked = done; });
  await page.route(which, async route => { asked(); await free; await route.fallback(); });
  return { go, started };
}

test('a company has every figure that the server knows, as it came, and none of them green or red', async ({ page }) => {
  await open(page, '/h/AAPL');
  const { quote, about } = await answers(page, 'AAPL');
  await expect(block(page)).toContainText('Apple Inc. · NasdaqGS');
  expect(await labels(page)).toEqual(['market cap', 'p/e', 'forward p/e', 'ev/ebitda', 'revenue growth', 'analysts', 'last price', 'from 52-week high', '52-week range', 'next earnings', 'eps estimate', 'revenue estimate']);
  const said: [id: string, more: string, value: number, text: string][] = [
    ['F285', '', about.market_cap, '4.21T'], ['F287', '', about.pe, '34.6'], ['F334', '', about.forward_pe, '30.2'], ['F289', '', about.ev_ebitda, '25.7'], ['F290', '', about.growth, '+8.3%'],
    ['F280', '', quote.spark_change, '+18.6%'], ['F282', '', quote.last, '285.00'], ['F283', '[data-part="amount"]', quote.change, '+1.49'], ['F283', '[data-part="pct"]', quote.pct, '+0.5%'],
    ['F284', '[data-part="price"]', quote.ext.price, '286.35'], ['F284', '[data-part="pct"]', quote.ext.pct, '+0.5%'], ['F286', '', quote.from_high, '−0.1%'],
    ['F291', '[data-part="low"]', quote.year_low, '182.34'], ['F291', '[data-part="high"]', quote.year_high, '285.38'], ['F292', '[data-view="Price to earnings"]', about.valuation[0].now, '34.6'],
    ['F293', '[data-view="Price to earnings"][data-part="low"]', about.valuation[0].low, '24.8'], ['F293', '[data-view="Price to free cash flow"][data-part="high"]', about.valuation[1].high, '38.8'],
    ['F295', '', about.earnings.eps, '1.71'], ['F296', '', about.earnings.revenue, '102.00B']];
  for (const [id, more, value, text] of said) { await expect.soft(fig(page, id, more), id).toHaveText(text); expect.soft(await raw(fig(page, id, more)), id).toBe(value); }
  await expect(fig(page, 'F288')).toHaveText('Buy');
  await expect(fig(page, 'F294')).toHaveText('30 Jul 2026');          // the day in New York, where the calendar of Reviews has it too; in Bangkok it is the 31st by then
  await expect(fig(page, 'F281')).toHaveCount(1);
  await expect(fig(page, 'F297')).toHaveCount(3);
  await expect(block(page).locator('.up, .down, [class*="text-up"], [class*="text-down"]')).toHaveCount(0);
  const own = new Set(await block(page).locator('[data-fig]').evaluateAll(all => all.map(el => (el as HTMLElement).dataset.fig)));
  own.delete('F334');      // until the registry has it
  const { wrong } = await check(page);
  expect(wrong.filter(what => own.has(what.slice(0, 4)))).toEqual([]);
});

test('for a Thai receipt the figures are those of the company behind it, and the price is its own', async ({ page }) => {
  await open(page, '/h/AAPL80.BK');
  await expect(block(page)).toContainText('Figures for AAPL');
  await expect(block(page).getByRole('heading', { name: 'Last 30 sessions of AAPL80' })).toBeVisible();
  await expect(fig(page, 'F282')).toHaveText('28.75');
  await expect(block(page).locator('dd').filter({ has: page.locator('[data-fig="F282"]') })).toContainText('THB');
  await expect(block(page).locator('dd').filter({ has: page.locator('[data-fig="F285"]') })).toHaveText('4.21TUSD');      // dollars, and not the baht of the receipt
  await expect(fig(page, 'F287')).toHaveText('34.6');
});

test('what a kind of holding does not have is left out, and not shown as a dash', async ({ page }) => {
  await page.route(url => isDetails(url) && url.searchParams.get('symbol') === 'BTC-USD', route => route.fulfill({ json: {      // as Yahoo has it
     symbol: 'BTC-USD', name: 'Bitcoin USD', exchange: 'CCC', market_cap: 1.94e12, pe: null, forward_pe: null, ev_ebitda: null, growth: null, consensus: '', earnings: null, valuation: [], news: [] } }));
  const price = ['last price', 'from 52-week high', '52-week range'];
  for (const [ticker, has] of [['BTC-USD', [...price, 'market cap']], ['DEMOEQ.BKFUND', price], ['V', ['market cap', 'p/e', 'forward p/e', 'ev/ebitda', 'revenue growth', 'analysts', ...price]]] as const) {
    await open(page, '/h/' + ticker);
    expect(await labels(page), ticker).toEqual(has);
    await expect(block(page), ticker).not.toContainText(/[–—]|Try again|five years|headlines/);
  }
  await open(page, '/h/DEMOEQ.BKFUND');
  await expect(fig(page, 'F282')).toHaveText('13.4207');
  await expect(block(page)).toContainText('Prices from Finnomena.');
});

test('one that was sold still has them', async ({ page }) => {
  await open(page, '/h/MSFT');
  await expect(fig(page, 'F287')).toHaveText('35.2');
});

test('when nothing at all is known one line says so, and asks again', async ({ page }) => {
  let known = false;
  await page.route(isWatch, route => known ? route.fallback() : route.fulfill({ json: { KO: null } }));
  await page.route(isDetails, route => known ? route.fallback() : route.fulfill({ json: { symbol: 'KO', partial: true, valuation: [], news: [] } }));
  await open(page, '/h/KO');
  await expect(block(page)).toContainText('No price, figures or headlines were found for KO just now.');
  await expect(block(page).locator('dt, [data-fig]')).toHaveCount(0);
  known = true;
  await again(page).click();
  await expect(fig(page, 'F287')).toHaveText('24.1');
  await expect(fig(page, 'F282')).toHaveText('66.00');
  await expect(again(page)).toHaveCount(0);
});

test('one of the two that fails says so by itself, keeps the button while it asks, and leaves the other', async ({ page }) => {
  let fails = true;
  await page.route(isDetails, route => fails ? route.fulfill({ json: { error: 'Could not reach Yahoo Finance' } }) : route.fallback());
  await open(page, '/h/KO');
  await expect(block(page)).toContainText('The company’s figures could not be read just now.');
  await expect(fig(page, 'F282')).toHaveText('66.00');
  await again(page).focus();
  await page.keyboard.press('Enter');
  await expect(again(page)).toBeFocused();
  await expect(block(page)).toContainText('could not be read');
  fails = false;
  await page.keyboard.press('Enter');
  await expect(fig(page, 'F287')).toHaveText('24.1');
  await expect(block(page)).not.toContainText('could not be read');
});

test('what was read before stays, with its time, when it cannot be read again', async ({ page }) => {
  await open(page, '/h/KO');
  await expect(fig(page, 'F282')).toHaveText('66.00');
  await page.route(isWatch, route => route.fulfill({ json: { KO: null } }));
  await page.route(isDetails, route => route.fulfill({ json: { symbol: 'KO', partial: true, valuation: [], news: [] } }));
  await page.evaluate(() => window.dispatchEvent(new Event('vc-sheet')));                 // as Refresh does
  await expect(block(page)).toContainText('The price could not be read again. This is from 19:30.');
  await expect(block(page)).toContainText('The company’s figures could not be read again. This is from 19:30.');
  await expect(fig(page, 'F282')).toHaveText('66.00');
  await expect(fig(page, 'F287')).toHaveText('24.1');
});

test('in the panel nothing is asked for before the block is opened', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', r => { const url = new URL(r.url()); if (isWatch(url) || isDetails(url)) asked.push(url.pathname + url.search); });
  await beside(page, 'KO');
  await shown(page);
  expect(asked).toEqual([]);
  await panel(page).getByRole('button', { name: 'Company', exact: true }).click();
  await expect(fig(page, 'F287')).toHaveText('24.1');
  expect(asked.sort()).toEqual(['/api/details?symbol=KO', '/api/watch?symbols=KO']);
});

for (const width of [1440, 390]) for (const [slow, which] of [['its figures are', isDetails], ['its price is', isWatch]] as const)
  test(`while ${slow} on the way the rest of the page is there, and nothing moves when the answer comes, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const { go, started } = await hold(page, which);
    await page.goto(MAIN + '/h/AAPL');
    await started;
    await expect(page.getByRole('region', { name: 'Position', exact: true })).toBeVisible();
    const early = fig(page, which === isDetails ? 'F282' : 'F287'), late = fig(page, which === isDetails ? 'F287' : 'F282');
    await expect(early).toBeVisible();
    await expect(late).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const top = () => block(page).evaluate((el, id) => el.querySelector(`[data-fig="${id}"]`)!.getBoundingClientRect().top - el.getBoundingClientRect().top, which === isDetails ? 'F282' : 'F292'), was = await top();
    go();
    await expect(late).toBeVisible();
    expect(await top()).toBe(was);
    await shown(page);
  });

test('headlines are plain text, and only an address on the web is a link', async ({ page }) => {
  const news = [{ title: '<img src=x onerror=alert(1)> & more', publisher: '<b>Wire</b>', link: 'https://news.fixture/1', t: null },
    { title: 'No link here', publisher: 'Wire', link: 'javascript:alert(1)', t: null }, { title: 'Nor here', publisher: '', link: 'no address', t: null }];
  await page.route(isDetails, async route => { const answer = await route.fetch(); await route.fulfill({ response: answer, json: { ...await answer.json(), news } }); });
  await open(page, '/h/KO');
  await expect(fig(page, 'F297')).toHaveCount(3);
  await expect(fig(page, 'F297').first()).toContainText('<img src=x onerror=alert(1)> & more');
  await expect(fig(page, 'F297').locator('img, b')).toHaveCount(0);
  const links = fig(page, 'F297').getByRole('link');
  await expect(links).toHaveCount(1);
  await expect(links).toHaveAttribute('href', 'https://news.fixture/1');
  await expect(links).toHaveAttribute('rel', 'noreferrer');
  await expect(links).toHaveAttribute('target', '_blank');
});

test('for a receipt whose figures could not be read, only its price is shown and nothing is said of figures for the company', async ({ page }) => {
  await page.route(isDetails, route => route.fulfill({ json: { symbol: 'AAPL', partial: true, valuation: [], news: [] } }));
  await open(page, '/h/AAPL80.BK');
  await expect(fig(page, 'F282')).toHaveText('28.75');
  await expect(block(page)).toContainText('The company’s figures could not be read just now.');
  await expect(block(page)).not.toContainText('Figures for');
});

test('the short fixture has the block as well', async ({ page }) => {
  const { holdings } = await (await page.request.get(SHORT + '/api/portfolio?p=Total&base=THB&basis=average')).json(), ticker: string = holdings[0].ticker;
  await open(page, '/h/' + ticker, SHORT);
  expect(await raw(fig(page, 'F282'))).toBe((await answers(page, ticker, SHORT)).quote.last);
});

for (const look of ['dark', 'light'] as const) test.describe(`on a phone, ${look}`, () => {
  test.use({ look, viewport: { width: 390, height: 844 }, hasTouch: true });
  test('it fits, what can be tapped is large enough, and it can be read', async ({ page }) => {
    await page.route(isWatch, route => route.fulfill({ json: { AAPL: null } }));
    await beside(page, 'AAPL');
    await panel(page).getByRole('button', { name: 'Company', exact: true }).click();
    await expect(fig(page, 'F297')).toHaveCount(3);
    expect(await panel(page).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    for (const target of await block(page).locator('a, button').all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const { violations } = await new AxeBuilder({ page }).include('[data-panel]').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => [v.id, v.nodes.map(n => n.html.slice(0, 120))])).toEqual([]);
  });
});
