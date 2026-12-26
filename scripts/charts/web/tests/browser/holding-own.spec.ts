// What the owner has in one holding (docs/vaultchart/spec.md, 8.3): whether it beat the index, the position, the fair value, the price, the lots and the trades,
// on its page, in the panel and on a phone, for what is held and for what was sold.
import type { Locator, Page } from '@playwright/test';
import type { HoldingAnswer, SeriesAnswer } from '../../src/data/api';
import { MAIN, SHORT, expect, hand, open, setStored, shown, test } from './support';

const HELD = ['AAPL', 'AAPL80.BK', 'BTC-USD', 'DEMOEQ.BKFUND', 'KO', 'NVDA', 'TSLA', 'V', 'VT'], SOLD = ['MSFT', 'DIS'], FOLDED = ['Fair value', 'Price', 'Lots still held', 'Trades and dividends'];
const answer = async (page: Page, ticker: string, site = MAIN, q = 'base=THB&basis=average'): Promise<HoldingAnswer> => (await page.request.get(`${site}/api/holding?${q}&ticker=${encodeURIComponent(ticker)}`)).json();
/** The same answer with something else in it. */
const changed = (page: Page, change: (a: HoldingAnswer) => HoldingAnswer) => page.route('**/api/holding?*', async route => { const response = await route.fetch(); await route.fulfill({ response, json: change(await response.json()) }); });
const block = (page: Page | Locator, name: string) => page.getByRole('region', { name, exact: true });
const figure = (where: Locator, id: string, part?: string) => where.locator(`[data-fig="${id}"][data-raw]${part ? `[data-part="${part}"]` : ''}`);
const raw = (what: Locator) => what.evaluate(el => Number((el as HTMLElement).dataset.raw));
/** What stands beside a name in a list. */
const beside = (where: Locator, name: string) => where.locator('dt', { hasText: name }).locator('xpath=following-sibling::dd');
const named = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const baht = (v: number) => (v < 0 ? '−' : '') + '฿' + Math.round(Math.abs(v)).toLocaleString('en-US');
const line = (a: SeriesAnswer, id: string) => a.lines.find(l => l.id === id)!.values as number[];
const chart = (where: Page | Locator, name: string | RegExp = 'Gain by day') => where.getByRole('slider', { name });
const words = (where: Locator) => where.locator('canvas').locator('xpath=following-sibling::div');

/** Opens a holding beside the page it is on. */
async function panelOf(page: Page, ticker: string, site = MAIN) {
  await open(page, '/holdings', site);
  await page.locator('main tbody tr').filter({ has: page.locator(`[data-holding="${ticker}"]`) }).first().click({ position: { x: 4, y: 4 } });
  const panel = page.locator('[data-panel]');
  await expect(block(panel, 'Position')).toBeVisible();
  await shown(page);
  return panel;
}

test.describe('against the index', () => {
  for (const [ticker, word] of [['KO', 'behind'], ['NVDA', 'ahead'], ['MSFT', 'ahead'], ['DIS', 'behind']] as const)
    test(`${ticker}: its gain, that of the same money and what is between them, in words as well`, async ({ page }) => {
      await open(page, '/h/' + ticker);
      const a = await answer(page, ticker), of = block(page, 'Against the index'), { index } = (a.now ?? a.sold)!;
      expect(await raw(figure(of, 'F084'))).toBe(a.now ? a.now.total.amount.value : a.sold!.total.value);
      expect(await raw(figure(of, 'F324'))).toBe(index.gain.value);
      expect(await raw(figure(of, 'F332', 'amount'))).toBe(index.ahead.amount.value);
      expect(await raw(figure(of, 'F332', 'pct'))).toBe(index.ahead.pct.value);
      await expect(of.getByText(word, { exact: true })).toBeVisible();
      await expect(of).toContainText('Since your first purchase, in THB');
    });

  test('a gap too small to speak of is level', async ({ page }) => {
    await changed(page, a => ({ ...a, now: { ...a.now!, index: { ...a.now!.index, ahead: { amount: { value: -12 }, pct: { value: -0.00042 } } } } }));
    await open(page, '/h/KO');
    const of = block(page, 'Against the index');
    await expect(of.getByText('level', { exact: true })).toBeVisible();
    await expect(of).not.toContainText(/ahead|behind/);
  });

  test('without a price of the index the comparison says why, and its own line stays', async ({ page }) => {
    const none = { value: null, missing: 'There is no price for the S&P 500 fund.' };
    await changed(page, a => ({ ...a, now: { ...a.now!, index: { value: none, gain: none, ahead: { amount: none, pct: none } } }, against: { ...a.against, lines: a.against.lines.slice(0, 1) } }));
    await open(page, '/h/KO');
    const of = block(page, 'Against the index');
    await expect(figure(of, 'F332', 'amount')).toHaveText('—');
    await expect(of.getByText(none.missing)).toBeVisible();
    await expect(figure(of, 'F324')).toHaveCount(0);
    await expect(of.locator('li')).toHaveText(['KO', 'Bought']);
    await expect(chart(of)).toHaveAccessibleDescription(/ and there is no comparison with the S&P 500\./);
    await expect(of.locator('canvas')).toBeVisible();
    await expect(of).not.toContainText(/ahead|behind|level/);
  });

  test('the chart has a name and a sentence, names its lines, and marks the trades', async ({ page }) => {
    await open(page, '/h/NVDA');
    const a = await answer(page, 'NVDA'), of = block(page, 'Against the index'), dates = a.against.dates;
    await expect(chart(of)).toHaveAccessibleDescription(new RegExp(`^From ${named(dates[0])} to ${named(dates.at(-1)!)} the total gain of NVDA came to ฿12,893, and that of the same money in the S&P 500 to ฿4,471: ahead by ฿8,422\\.`));
    await expect(of.locator('li')).toHaveText(['NVDA', 'The same money in the S&P 500', 'Bought', 'Sold']);
    await expect(of.locator('[data-trade="BUY"]')).toHaveCount(1);
    await expect(of.locator('[data-trade="SELL"]')).toHaveCount(1);
  });

  test('the arrow keys and the pointer read a day, with the trade of that day', async ({ page }) => {
    await open(page, '/h/NVDA');
    const a = (await answer(page, 'NVDA')).against, of = block(page, 'Against the index'), says = () => chart(of).getAttribute('aria-valuetext'), day = (i: number) => `${named(a.dates[i])}: NVDA ${baht(line(a, 'me')[i])}, The same money in the S&P 500 ${baht(line(a, 'SPY')[i])}`;
    await chart(of).focus();
    expect(await says()).toBe(day(a.dates.length - 1));
    await page.keyboard.press('Home');
    expect(await says()).toBe(day(0) + '. Bought');
    await page.keyboard.press('ArrowRight');
    expect(await says()).toBe(day(1));
    await expect(words(of)).toContainText(named(a.dates[1]));
    const sold = a.dates.indexOf(a.marks.find(m => m.action === 'SELL')!.date), box = (await chart(of).boundingBox())!;
    await page.mouse.move(box.x + 8 + sold / (a.dates.length - 1) * (box.width - 70), box.y + box.height / 2);
    await expect(words(of)).toContainText(named(a.dates[sold]));
    await expect(words(of)).toContainText('Sold');
    await expect(words(of).locator('b')).toHaveText([baht(line(a, 'me')[sold]), baht(line(a, 'SPY')[sold])]);
  });

  test('as a table it has the same figures', async ({ page }) => {
    await open(page, '/h/KO');
    const a = (await answer(page, 'KO')).against, of = block(page, 'Against the index');
    await of.getByRole('button', { name: 'Show as table' }).click();
    const cells = await of.locator('td [data-fig="F324"]').evaluateAll(all => all.map(el => ({ ...(el as HTMLElement).dataset }))), last = a.dates.length - 1;
    expect(cells.length).toBeGreaterThan(20);
    for (const c of cells) expect(Number(c.raw)).toBe(line(a, c.bench ?? 'me')[a.dates.indexOf(c.row!.split('|')[1])]);
    expect(cells.slice(0, 2).map(c => c.row)).toEqual([`KO|${a.dates[last]}`, `KO|${a.dates[last]}`]);
  });

  test('a fund that keeps nothing of a sold holding is not said to move on', async ({ page }) => {
    await open(page, '/h/MSFT');
    await expect(block(page, 'Against the index')).toContainText('It is fully sold, so its gain stays as it was.');
    await expect(block(page, 'Against the index')).not.toContainText('still moves');
    await open(page, '/h/DIS');
    await expect(block(page, 'Against the index')).toContainText('What the same sales left in the index still moves.');
  });
});

test.describe('the position', () => {
  test('what is held, what it brought, and what the figures cover', async ({ page }) => {
    await open(page, '/h/KO');
    const h = (await answer(page, 'KO')).now!, of = block(page, 'Position');
    for (const [id, part, value] of [['F250', '', h.value], ['F079', '', h.weight], ['F251', 'amount', h.unrealized.amount], ['F251', 'pct', h.unrealized.pct], ['F252', 'price', h.from_prices], ['F252', 'currency', h.from_currency], ['F253', '', h.realized], ['F034', 'recorded', h.income], ['F254', '', h.dividends], ['F249', 'shares', h.shares]] as const)
      expect(await raw(figure(of, id, part || undefined)), `${id} ${part}`).toBe(value.value);
    await expect(of).toContainText('Simple return, all time · average cost');
    await expect(of).toContainText('of the Total');
    await expect(beside(of, 'Average cost a share')).toHaveText('71.09USD');
    await expect(beside(of, 'First buy')).toHaveText('24 Feb 2025');
    await expect(beside(of, 'Trades')).toHaveText('1');        // its two dividends are no trades
    await expect(beside(of, 'Fees')).toHaveText('฿38');
    await expect(of.locator('dt', { hasText: 'Fees' })).toContainText('inside the gains already');
    for (const part of ['price', 'currency']) await expect(figure(of, 'F252', part), 'a part of a gain has no colour').not.toHaveClass(/up|down/);
  });

  test('the other cost basis is named, and the lots then need no note', async ({ page }) => {
    await setStored(page, { costBasis: 'fifo' });
    await open(page, '/h/V');
    await expect(block(page, 'Position')).toContainText('Simple return, all time · first in, first out');
    await expect(block(page, 'Lots still held')).not.toContainText('average cost');
  });

  test('a small number of coins is written as the list of trades has it', async ({ page }) => {
    await open(page, '/h/BTC-USD');
    await expect(beside(block(page, 'Position'), 'Shares held')).toHaveText('0.00845');
    await expect(figure(block(page, 'Lots still held'), 'F258')).toHaveText('0.00845');
  });

  test('a value at an old price says so', async ({ page }) => {
    await open(page, '/h/DEMOGONE.BKFUND', SHORT);
    await expect(block(page, 'Position')).toContainText('at the price of your last trade');
  });

  test('hidden amounts leave the percentages and the prices', async ({ page }) => {
    await setStored(page, { hideAmounts: true });
    await open(page, '/h/KO');
    const of = block(page, 'Position');
    for (const [id, part] of [['F250'], ['F251', 'amount'], ['F252', 'price'], ['F034', 'recorded'], ['F249', 'shares'], ['F323']]) await expect(figure(of, id, part)).toHaveText('•••••');
    await expect(figure(of, 'F251', 'pct')).toHaveText('−9.6%');
    await expect(beside(of, 'Average cost a share')).toHaveText('71.09USD');
    await expect(block(page, 'Against the index')).not.toContainText(/฿\d/);
    await expect(figure(block(page, 'Lots still held'), 'F258')).toHaveText('•••••');
  });
});

test.describe('the fair value', () => {
  test('the model beside the price, as an estimate with its date', async ({ page }) => {
    await open(page, '/h/AAPL80.BK');
    const h = (await answer(page, 'AAPL80.BK')).now!, of = block(page, 'Fair value');
    for (const [id, value] of [['F091', h.share_price], ['F092', h.fair_price], ['F093', h.fair_gap], ['F094', h.value], ['F095', h.fair_value]] as const) expect(await raw(figure(of, id)), id).toBe(value.value);
    await expect(of).toContainText('An estimate · model of 4 May 2026');
    await expect(of).toContainText('the price is lower');
    await expect(of.getByText(/^est\./)).toHaveCount(3);
    await expect(of).toContainText('52-week range, in THB');        // the receipt's own, and not that of the share behind it
  });

  test('the price stands at its place between the low and the high, and its words stay inside', async ({ page }) => {
    for (const ticker of ['KO', 'NVDA', 'BTC-USD', 'DEMOEQ.BKFUND']) {
      await open(page, '/h/' + ticker);
      const h = (await answer(page, ticker)).now!, of = block(page, 'Fair value'), at = (h.price.value! - h.low_52w.value!) / (h.high_52w.value! - h.low_52w.value!);
      const dot = of.locator('div[aria-hidden="true"] > i'), bar = (await dot.locator('xpath=..').boundingBox())!, mark = (await dot.boundingBox())!;
      expect((mark.x + mark.width / 2 - bar.x) / bar.width, ticker).toBeCloseTo(at, 2);
      const text = (await figure(of, 'F077').locator('xpath=..').boundingBox())!, all = (await of.boundingBox())!;
      expect(text.x).toBeGreaterThanOrEqual(all.x - 0.5);
      expect(text.x + text.width).toBeLessThanOrEqual(all.x + all.width + 0.5);
    }
  });

  test('without a model it says so in one line, and the range stays', async ({ page }) => {
    await open(page, '/h/VT');
    const of = block(page, 'Fair value');
    await expect(of).toContainText('There is no valuation model for it.');
    await expect(of).not.toContainText('An estimate');
    for (const id of ['F091', 'F093', 'F095']) await expect(figure(of, id)).toHaveCount(0);
    await expect(figure(of, 'F037')).toHaveText(['107.59', '158.65']);
    await expect(figure(of, 'F077')).toHaveText('148.00');
    await expect(figure(of, 'F038')).toHaveText('−6.7%');
  });

  test('without prices the range says why', async ({ page }) => {
    await open(page, '/h/DEMOGONE.BKFUND', SHORT);
    await expect(block(page, 'Fair value')).toContainText('No prices of the last year were found.');
  });
});

test.describe('the price', () => {
  test('it is in its own currency, with the average cost across the chart, and leads to the full chart', async ({ page }) => {
    await open(page, '/h/KO');
    const of = block(page, 'Price');
    await expect(chart(of, 'Price in USD')).toHaveAccessibleDescription(/^From 24 Feb 2025 to 20 May 2026 the price went from 71\.00 USD to 66\.00 USD; your average cost is 71\.09 USD\./);
    await expect(figure(of, 'F076')).toHaveText('71.09');
    await expect(of.locator('[data-level]')).toBeAttached();
    await expect(of.locator('[data-trade="BUY"]')).toHaveCount(1);
    await of.getByRole('link', { name: 'Open chart' }).click();
    await expect.poll(() => page.evaluate(() => location.pathname)).toBe('/markets/chart/KO');
  });

  test('without a price history it says why, and takes no more room than that', async ({ page }) => {
    await open(page, '/h/DEMOGONE.BKFUND', SHORT);
    const of = block(page, 'Price');
    await expect(of).toContainText('No price history was found for it.');
    await expect(of.getByRole('button')).toHaveCount(0);
    await expect(of.getByRole('link')).toHaveCount(0);
    expect((await of.boundingBox())!.height).toBeLessThan(180);
  });
});

test.describe('lots and trades', () => {
  test('the purchases still held stand oldest first, each at its own price', async ({ page }) => {
    await open(page, '/h/VT');
    const a = await answer(page, 'VT'), of = block(page, 'Lots still held');
    await expect(of.locator('thead th')).toHaveText(['Bought ▲, sorted/Held', 'Shares left', 'Price/Cost a share', 'Gain a share', 'Against the S&P 500/%']);
    await expect(of.locator('[data-fig="F257"]')).toHaveText(['15 Jan 2025', '11 May 2026']);
    expect(a.lots.map(l => l.open)).toEqual(['2025-01-15', '2026-05-11']);
    for (const [id, part, field] of [['F208', '', 'price'], ['F259', '', 'cost'], ['F260', '', 'gain'], ['F261', '', 'held']] as const)
      expect(await figure(of, id, part || undefined).evaluateAll(all => all.map(el => Number((el as HTMLElement).dataset.raw))), id).toEqual(a.lots.map(l => l[field].value));
    for (const part of ['amount', 'pct'] as const) expect(await figure(of, 'F213', part).evaluateAll(all => all.map(el => Number((el as HTMLElement).dataset.raw)))).toEqual(a.lots.map(l => l.index[part].value));
    await expect(of).toContainText('Gains elsewhere on this page use average cost.');
  });

  test('a long list of trades has the newest first, ten at a time, and its order is of all of them', async ({ page }) => {
    const day = (i: number) => `2026-0${1 + Math.floor(i / 28)}-${String(1 + i % 28).padStart(2, '0')}`;
    await changed(page, a => { const paid = a.trades.find(t => t.action === 'DIVIDEND')!, bought = a.trades.find(t => t.action === 'BUY')!; return { ...a, trades: Array.from({ length: 23 }, (_, i) => ({ ...(i % 4 ? bought : paid), id: `t${i}`, date: day(i) })).reverse() }; });
    await open(page, '/h/KO');
    const of = block(page, 'Trades and dividends'), dates = () => of.locator('[data-fig="F234"]').allInnerTexts();
    await expect(of).toContainText('17 trades, 6 dividends recorded');
    expect(await dates()).toEqual(Array.from({ length: 10 }, (_, i) => named(day(22 - i))));
    await expect(of.getByRole('status')).toHaveText('1 to 10 of 23');
    await expect(of.getByRole('button', { name: 'Previous' })).toBeDisabled();
    for (const _ of [1, 2]) await of.getByRole('button', { name: 'Next' }).click();
    await expect(of.getByRole('status')).toHaveText('21 to 23 of 23');
    await expect(of.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(await dates()).toEqual([2, 1, 0].map(i => named(day(i))));
    await of.getByRole('button', { name: 'Date' }).click();
    expect(await dates()).toEqual(Array.from({ length: 10 }, (_, i) => named(day(i))));
  });

  test('a short one is all there, with the tax that was taken from a dividend', async ({ page }) => {
    await open(page, '/h/KO');
    const paid = block(page, 'Trades and dividends').locator('tbody tr').filter({ hasText: 'Dividend' });
    await expect(paid).toHaveCount(2);
    for (const line of await paid.all()) await expect(line).toContainText(/tax 0\.91\s?USD/);
    await expect(block(page, 'Trades and dividends')).toContainText('1 trade, 2 dividends recorded');
    await expect(block(page, 'Trades and dividends').getByRole('button', { name: /^(Next|Previous)$/ })).toHaveCount(0);
  });
});

test('a price from outside the trading hours says so, and one that could not be read makes no loss of its own', async ({ page }) => {
  for (const [session, words] of [['pre', 'before the market opens'], ['post', 'after hours']] as const) {
    await changed(page, a => ({ ...a, now: { ...a.now!, session, price: { value: a.now!.price.value } } }));
    await open(page, '/h/KO');
    await expect(block(page, 'Fair value')).toContainText(words);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
  await open(page, '/h/KO');
  await expect(block(page, 'Fair value')).not.toContainText(/after hours|before the market opens/);
  const why = 'Its dividends could not be read.';
  await changed(page, a => ({ ...a, now: { ...a.now!, price_date: null, dividends: { value: null, missing: why } } }));
  await open(page, '/h/KO');
  await expect(page.locator('main')).not.toContainText('A lower price alone');
  await expect(figure(block(page, 'Position'), 'F254')).toHaveText('—');
  await expect(block(page, 'Position')).toContainText(why);
});

test('trades from before a split say whose shares they count', async ({ page }) => {
  await open(page, '/h/NVDA');
  await expect(block(page, 'Trades and dividends')).toContainText('Shares and prices are those of the day of each trade.');
  await open(page, '/h/KO');
  await expect(block(page, 'Trades and dividends')).not.toContainText('Shares and prices are those of the day');
});

test('of a sold holding only what still means something is shown', async ({ page }) => {
  for (const ticker of SOLD) {
    await open(page, '/h/' + ticker);
    const a = await answer(page, ticker), c = a.sold!, of = block(page, 'Position');
    for (const gone of ['Fair value', 'Lots still held']) await expect(block(page, gone)).toHaveCount(0);
    for (const [id, value] of [['F253', c.realized.amount], ['F113', c.realized.pct], ['F114', c.cost], ['F254', c.dividends], ['F117', c.days]] as const) expect(await raw(figure(of, id)), id).toBe(value.value);
    for (const id of ['F250', 'F079', 'F251', 'F249']) await expect(figure(of, id)).toHaveCount(0);
    await expect(beside(of, 'First buy')).toHaveText(named(c.first));
    await expect(beside(of, 'Last sale')).toHaveText(named(c.last));
    await expect(block(page, 'Price').locator('[data-level]')).toHaveCount(0);
    await expect(chart(block(page, 'Price'), 'Price in USD')).toHaveAccessibleDescription(/ USD\. The arrow/);
  }
});

test.describe('while there are no figures', () => {
  const BLOCKS = ['Against the index', 'Position', ...FOLDED];

  test('nothing is shown of it before its answer is here', async ({ page }) => {
    let go = () => {};
    const free = new Promise<void>(done => { go = done; });
    await page.route('**/api/holding?*', async route => { await free; await route.continue(); });
    await page.goto(MAIN + '/h/KO');
    await expect(page.getByText('Loading the holding…')).toBeAttached();
    for (const name of BLOCKS) await expect(block(page, name)).toHaveCount(0);
    await expect(page.locator('main [data-fig]')).toHaveCount(0);
    go();
    for (const name of BLOCKS) await expect(block(page, name)).toBeVisible();
  });

  for (const [where, width] of [['as a page', 1440], ['in the panel', 1440], ['in the panel on a phone', 390]] as const)
    test(`figures that could not be read again say from when they are, in one bar: ${where}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      const at = where === 'as a page' ? (await open(page, '/h/KO'), page.locator('main')) : await panelOf(page, 'KO');
      await page.route(url => ['/api/holding', '/api/memos', '/api/journal', '/api/company'].includes(url.pathname), route => route.fulfill({ json: { error: 'The Sheet could not be read' } }));
      await page.evaluate(() => (document.querySelector('button[aria-label="Read the Sheet again"]') as HTMLElement).click());
      const bar = at.getByRole('status').filter({ hasText: 'This could not be read again (The Sheet could not be read). It is from ' });
      await expect(bar).toHaveCount(1);
      await expect(bar).toBeInViewport();
      await expect(figure(block(at, 'Position'), 'F250')).toBeVisible();
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await bar.getByRole('button', { name: 'Retry' }).click();
      await expect(bar).toHaveCount(0);
    });

  test('an answer that fails says so, and asking again brings the blocks', async ({ page }) => {
    let fails = true;
    await page.route('**/api/holding?*', route => fails ? route.fulfill({ status: 200, contentType: 'application/json', body: '{"error":' }) : route.continue());
    await page.goto(MAIN + '/h/KO');
    const said = page.locator('main').getByRole('alert');
    await expect(said).toBeVisible();
    for (const name of BLOCKS) await expect(block(page, name)).toHaveCount(0);
    fails = false;
    await said.getByRole('button', { name: 'Retry' }).click();
    for (const name of BLOCKS) await expect(block(page, name)).toBeVisible();
    await expect(said).toHaveCount(0);
  });

  test('without any trade or lot the tables do not stand there empty', async ({ page }) => {
    await changed(page, a => ({ ...a, trades: [], lots: [], against: { ...a.against, marks: [] }, price: { ...a.price, marks: [] } }));
    await open(page, '/h/KO');
    await expect(block(page, 'Lots still held')).toHaveCount(0);
    await expect(block(page, 'Trades and dividends')).toContainText('None are recorded.');
    await expect(block(page, 'Trades and dividends').locator('table')).toHaveCount(0);
    await expect(block(page, 'Against the index').locator('li')).toHaveText(['KO', 'The same money in the S&P 500']);
  });
});

test.describe('in the panel', () => {
  test('the first two are open, the others open from their headings', async ({ page }) => {
    const panel = await panelOf(page, 'KO');
    await expect(figure(block(panel, 'Against the index'), 'F332', 'amount')).toBeVisible();
    await expect(figure(block(panel, 'Position'), 'F250')).toBeVisible();
    for (const name of FOLDED) {
      const heading = panel.getByRole('button', { name, exact: true });
      await expect(heading).toHaveAttribute('aria-expanded', 'false');
      await expect(block(panel, name).locator('[data-fig]')).toHaveCount(0);
      await heading.click();
      await expect(block(panel, name).locator('[data-fig]').first()).toBeVisible();
    }
    await expect(chart(panel, 'Price in USD')).toBeVisible();
  });

  for (const ticker of HELD)
    test(`the lots of ${ticker} fit without scrolling sideways`, async ({ page }) => {
      const panel = await panelOf(page, ticker);
      await panel.getByRole('button', { name: 'Lots still held', exact: true }).click();
      expect(await block(panel, 'Lots still held').locator('table').evaluate(el => el.scrollWidth - el.parentElement!.clientWidth)).toBeLessThanOrEqual(0);
    });

  for (const width of [1440, 390])
    test(`the words beside the crosshair stay clear of the bar at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      const panel = await panelOf(page, 'NVDA'), of = block(panel, 'Against the index'), box = async (what: Locator) => (await what.boundingBox())!;
      const bar = await box(panel.locator(':scope > div').first()), edge = await box(panel);
      for (const top of [bar.y + bar.height + 200, bar.y + bar.height + 40, bar.y + bar.height, bar.y - 60]) {
        await chart(of).evaluate((el, top) => { const all = el.closest('[data-panel]')!; all.scrollTop += el.getBoundingClientRect().top - top; }, top);
        await chart(of).focus();
        for (const key of ['Home', 'PageUp', 'PageUp', 'End']) {
          await page.keyboard.press(key);
          const at = await box(words(of));
          expect(at.y, `${key}, the chart at ${top}`).toBeGreaterThanOrEqual(bar.y + bar.height - 0.5);
          expect(at.x).toBeGreaterThanOrEqual(edge.x);
          expect(at.x + at.width).toBeLessThanOrEqual(edge.x + edge.width);
        }
        await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      }
    });
});

test('the rule goes up with the page until its end shows, and stays there; it never scrolls by itself', async ({ page }) => {
  await open(page, '/h/KO');
  const rule = block(page, 'Memo').locator('xpath=..'), at = () => rule.evaluate(el => { const { top, bottom } = el.getBoundingClientRect(); return { top: Math.round(top), bottom: Math.round(bottom) }; });
  for (const height of [900, 600, 1400]) {
    await page.setViewportSize({ width: 1440, height });
    expect(await rule.evaluate(el => el.scrollHeight - el.clientHeight), `${height}: nothing is hidden in it`).toBe(0);
    await block(page, 'Price').evaluate(el => el.scrollIntoView());
    const here = await at(), tall = here.bottom - here.top;
    expect(here.top, `${height}: it stays`).toBe(Math.min(80, height - 16 - tall));
    await page.evaluate(() => scrollBy(0, 200));
    expect(await at(), `${height}: and stays`).toEqual(here);
  }
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('nothing but a table scrolls sideways, as a page and in the panel', async ({ page }) => {
    const wide = (where: string) => page.evaluate(where => [...document.querySelectorAll<HTMLElement>(`${where}, ${where} section, ${where} section *`)].filter(el => !el.closest('.vc-strip, .sr-only') && el.getClientRects().length && el.getBoundingClientRect().right > innerWidth + 0.5).map(el => el.outerHTML.slice(0, 120)), where);
    for (const ticker of [...HELD, ...SOLD]) {
      await open(page, '/h/' + ticker);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), ticker).toBeLessThanOrEqual(0);
      expect(await wide('main'), ticker).toEqual([]);
    }
    const panel = await panelOf(page, 'BTC-USD');
    for (const name of FOLDED) await panel.getByRole('button', { name, exact: true }).click();
    await shown(page);
    expect(await wide('[data-panel]')).toEqual([]);
  });
});

test.describe('a finger on a line chart', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  /** The chart in the middle of the window, and a finger over it. */
  const over = async (page: Page, where: Locator) => { await where.evaluate(el => el.scrollIntoView({ block: 'center' })); return hand(page, where); };
  test('reads the day that it was on until something else is touched, after a tap as after a drag along the days', async ({ page }) => {
    await open(page, '/h/AAPL');
    const of = block(page, 'Against the index'), a = (await answer(page, 'AAPL')).against, { width } = (await chart(of).boundingBox())!, day = (x: number) => named(a.dates[Math.round((x - 8) / (width - 70) * (a.dates.length - 1))]);
    const tapped = await over(page, chart(of));
    await tapped.down([120, 100]); await tapped.up();
    await page.evaluate(() => new Promise(done => setTimeout(done, 700)));      // as long as the browser takes to be sure that it was a tap
    await expect(words(of)).toContainText(day(120));
    await expect(words(of).locator('b')).toHaveCount(2);
    await of.getByRole('heading').tap();
    await expect(words(of)).toHaveCount(0);
    const dragged = await over(page, chart(of));
    await dragged.down([80, 100]); await dragged.to([200, 104]); await dragged.up();
    await expect(words(of)).toContainText(day(200));
    await of.getByRole('heading').tap();
    await expect(words(of)).toHaveCount(0);
  });
  test('that scrolls the page leaves nothing on it', async ({ page }) => {
    await open(page, '/h/AAPL');
    const of = block(page, 'Against the index'), finger = await over(page, chart(of)), top = await page.evaluate(() => scrollY);
    await finger.down([120, 180]); await finger.to([124, 40]); await finger.up();
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(top);
    await expect(words(of)).toHaveCount(0);
  });
});

test('on a phone the lots and the trades are cards: every figure with its name, nothing cut off', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const ticker of ['NVDA', 'BTC-USD', 'MSFT']) {
    await open(page, '/h/' + ticker);
    for (const name of ['Lots still held', 'Trades and dividends']) {
      const table = block(page, name).locator('table');
      if (!await table.count()) continue;
      await expect(table.locator('thead')).toBeHidden();
      const cut = await table.evaluate(el => [...el.querySelectorAll<HTMLElement>('tbody *')].filter(e => e.getClientRects().length && !e.closest('.sr-only') && (e.getBoundingClientRect().right > innerWidth - 11 || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')).map(e => e.outerHTML.slice(0, 120)));
      expect(cut, `${ticker}, ${name}`).toEqual([]);
      const edges = await table.evaluate(el => [...el.querySelectorAll('tbody td')].flatMap(td => { const under = td.querySelector('span span.block'), top = under?.parentElement!.firstChild, range = document.createRange(); if (!under || !top) return []; const left = (n: Node) => { range.selectNodeContents(n); return Math.round(range.getBoundingClientRect().left); }; return left(under) === left(top) ? [] : [`${td.textContent}: ${left(top)} and ${left(under)}`]; }));
      expect(edges, `${ticker}, ${name}: both lines begin at one edge`).toEqual([]);
      expect(await table.locator('tbody tr').first().locator('td').evaluateAll(all => all.filter(td => (td as HTMLElement).getClientRects().length).every(td => /^\p{Lu}/u.test((td.firstElementChild as HTMLElement).innerText))), `${ticker}, ${name}: names over the figures`).toBe(true);
    }
  }
});

/** What the page writes on its canvases, which is nowhere else to be read. */
const written = (page: Page) => page.addInitScript(() => {
  const all = CanvasRenderingContext2D.prototype, real = all.fillText, seen = new Set<string>();
  Object.assign(window, { seen });
  all.fillText = function (...what) { seen.add(what[0]); return real.apply(this, what); };
});
const labels = (page: Page, of: RegExp) => page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]).then(all => all.filter(text => of.test(text)).sort());

test('the axis tells its lines apart also when the gains are small', async ({ page }) => {
  await written(page);
  await setStored(page, { currency: 'USD' });
  await changed(page, a => ({ ...a, against: { ...a.against, lines: a.against.lines.map(l => ({ ...l, values: l.values.map((_, i) => l.id === 'me' ? i / 400 : -i / 800) })) } }));
  await open(page, '/h/KO');
  expect(await labels(page, /\$/)).toEqual(['$0.00', '$0.50', '$1.00', '−$0.50']);
});

test('a history of a few days is drawn', async ({ page }) => {
  for (const ticker of ['KO', 'AAPL80.BK', 'DEMOEQ.BKFUND', 'DEMOGONE.BKFUND']) {
    await open(page, '/h/' + ticker, SHORT);
    await expect(block(page, 'Against the index').locator('canvas')).toBeVisible();
    await expect(block(page, 'Against the index')).not.toContainText(/NaN|undefined/);
  }
});
