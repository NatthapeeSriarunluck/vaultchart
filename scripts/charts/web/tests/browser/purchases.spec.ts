// The page of the purchases: four figures, a chart with the days of buying and selling, and a table of every purchase (docs/vaultchart/spec.md, 8.5).
// Its figures are checked in registry.spec.ts and figures.spec.ts.
import type { Page } from '@playwright/test';
import type { LotRow, LotStats, SeriesAnswer } from '../../src/data/api';
import { EXPECTED } from './figures';
import { MAIN, SHORT, expect, open, shown, test } from './support';
import { sideways, sound } from './sound';

const PHONE = { width: 390, height: 844 }, PATH = '/performance/purchases';
const table = (page: Page) => page.getByRole('table', { name: 'Every purchase' }), rows = (page: Page) => table(page).locator('tbody tr'), chart = (page: Page) => page.getByRole('slider');
/** The value beside the name of the line, which says what the line is of. */
const value = (page: Page) => page.locator('main [data-fig="F201"][data-part]');
const lots = async (page: Page, site = MAIN, p = 'Total'): Promise<{ lots: LotRow[]; stats: LotStats }> => (await page.request.get(`${site}/api/lots?base=THB&basis=average&p=${encodeURIComponent(p)}`)).json();
const values = (page: Page, id: string, part?: string) => table(page).locator(`tbody [data-fig="${id}"]${part ? `[data-part="${part}"]` : ''}`).evaluateAll(all => all.map(el => Number((el as HTMLElement).dataset.raw)));
const down = (values: number[]) => [...values].sort((a, b) => b - a), address = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);
const press = (page: Page, group: string, name: string) => page.getByRole('group', { name: group, exact: true }).getByRole('button', { name, exact: true }).click();
const search = (page: Page) => page.getByRole('textbox', { name: 'Search purchases' }), pickOf = (page: Page) => page.getByRole('combobox', { name: 'Chart of' });

test.describe('every form of the page', () => sound([PATH, `${PATH}?of=NVDA&view=off&r=1Y&sort=-pct`, `${PATH}?of=DEMOEQ.BKFUND&r=1W`]));

test.describe('the figures', () => {
  test('say how many of how many beside each rate', async ({ page }) => {
    await open(page, PATH);
    const { stats: s } = await lots(page), four = page.getByRole('region', { name: 'All purchases together' });
    await expect(four).toContainText(`${s.closed} sold completely`);
    await expect(four).toContainText(`${s.winners} won, ${s.losers} lost`);
    await expect(four).toContainText(`${s.beat} of ${s.judged} did better`);
    await expect(four).toContainText('all time, without dividends');
  });
});

test.describe('the chart', () => {
  test('is of the S&P 500 fund at first, and of any holding ever held, also one that is sold', async ({ page }) => {
    await open(page, PATH);
    await expect(pickOf(page)).toHaveValue('');
    expect(address(page, 'of')).toBeNull();
    await expect(value(page)).toHaveCount(1);
    await expect(value(page)).not.toHaveAttribute('data-view', /./);
    for (const [group, ticker] of [['Held now', 'NVDA'], ['Sold', 'DIS']]) {
      await expect(pickOf(page).locator(`optgroup[label="${group}"] option[value="${ticker}"]`)).toHaveCount(1);
      await pickOf(page).selectOption(ticker);
      await shown(page);
      await expect(value(page)).toHaveAttribute('data-view', ticker);
      expect(address(page, 'of')).toBe(ticker);
      await expect(chart(page)).toHaveAccessibleName(`Price of ${ticker}`);
      await expect(chart(page)).toHaveAccessibleDescription(new RegExp(`^The price of ${ticker}\\. On \\d.* THB, on \\d.* THB\\.`));
    }
    await pickOf(page).selectOption('');
    await expect(value(page)).not.toHaveAttribute('data-view', /./);
  });

  test('offers what the chosen portfolio has held, and is of the fund when the address asks for something else', async ({ page }) => {
    for (const [query, value] of [['?of=NOPE', ''], ['?p=Quality&of=NVDA', ''], ['?p=Quality&of=KO', 'KO'], ['?p=Total&of=nvda', 'NVDA']]) {
      await open(page, PATH + query);
      await expect.soft(pickOf(page), query).toHaveValue(value);
      await expect.soft(chart(page), query).toHaveCount(1);
    }
    await open(page, `${PATH}?p=Quality`);
    expect(await pickOf(page).locator('option').evaluateAll(all => all.map(o => (o as HTMLOptionElement).value))).not.toContain('NVDA');
  });

  test('shows the price or how far it is below its high', async ({ page }) => {
    await open(page, PATH);
    await expect(value(page)).toHaveAttribute('data-part', 'price');
    await press(page, 'Chart', 'Below the high');
    await shown(page);
    await expect(value(page)).toHaveAttribute('data-part', 'fall');
    await expect(chart(page)).toHaveAccessibleDescription(/^How far S&P 500 fund \(SPY\) stands below its highest price/);
    expect(address(page, 'view')).toBe('off');
  });

  test('the prices of the days and scopes that the expected values leave out follow from those they have', async ({ page }) => {
    const known = EXPECTED.contexts['THB|average|Total'].F201 as Record<string, number>;
    const series = async (kind: string, scope: string, ticker: string) => { const { dates, lines: [{ values }] }: SeriesAnswer = await (await page.request.get(`${MAIN}/api/series?kind=${kind}&r=ALL&m=simple&${scope}${ticker && `&ticker=${ticker}`}`)).json(); return dates.map((day, i) => ({ day, v: values[i]! })); };
    const rates = new Map<string, number>();                                 // baht for a dollar, by day: from the fund, and then the same for every holding
    for (const ticker of ['', 'NVDA', 'KO', 'DIS']) {
      const key = (day: string) => `row=${day} ${ticker && `view=${ticker} `}part=price`, baht = await series('index', 'base=THB&basis=average&p=Total', ticker), dollars = await series('index', 'base=USD&basis=fifo&p=Total', ticker);
      expect(baht.filter(({ day }) => key(day) in known).length).toBeGreaterThan(15);
      for (const { day, v } of baht) if (key(day) in known) expect.soft(v, `${ticker} ${day}`).toBeCloseTo(known[key(day)], 6);
      for (const { day, v } of dollars) if (key(day) in known) { const rate = known[key(day)] / v; expect.soft(rate, `${ticker} ${day}: baht for a dollar`).toBeCloseTo(rates.get(day) ?? rate, 6); rates.set(day, rates.get(day) ?? rate); }
      // Every day's fall, in either currency, is the way down from the highest price so far.
      for (const [scope, prices] of [['base=THB&basis=average&p=Total', baht], ['base=USD&basis=fifo&p=Total', dollars]] as const) {
        const falls = await series('index_fall', scope, ticker);
        let high = 0;
        for (const [i, { day, v }] of prices.entries()) { high = Math.max(high, v); expect.soft(Math.abs(falls[i].v - (v / high - 1)), `${ticker} ${scope} ${day}`).toBeLessThan(1e-9); }
      }
    }
    for (const rate of rates.values()) expect.soft(rate).toBeGreaterThan(25);
    const last = (await series('index', 'base=THB&basis=fifo&p=Quality', '')).at(-1)!;
    expect(last.v, 'a price is the same in every portfolio').toBeCloseTo(known[`row=${last.day} part=price`], 6);
  });

  test('marks the purchases and the sales of what it shows until the box is empty', async ({ page }) => {
    await open(page, `${PATH}?of=KO`);
    const section = page.locator('main section').filter({ has: page.getByRole('slider') }), box = page.getByRole('checkbox', { name: 'Mark purchases and sales' });
    await expect(box).toBeChecked();
    await expect(section.getByText('Bought', { exact: true })).toBeVisible();
    await expect(section.getByText('Sold', { exact: true }), 'KO was never sold').toHaveCount(0);
    await expect(section.getByRole('heading', { name: 'Price, with your purchases and sales' })).toBeVisible();
    await box.uncheck();
    await expect(section.getByText('Bought', { exact: true })).toHaveCount(0);
    await expect(section.getByRole('heading', { level: 2 })).toHaveText('Price');
    await press(page, 'Chart', 'Below the high');
    await expect(section.getByRole('heading', { level: 2 })).toHaveText('How far below the high');
  });

  test('has the days of buying and selling in its table as well', async ({ page }) => {
    await open(page, `${PATH}?of=NVDA&r=ALL`);
    const { marks }: SeriesAnswer = await (await page.request.get(`${MAIN}/api/series?kind=index&r=ALL&m=simple&base=THB&basis=average&p=Total&ticker=NVDA`)).json();
    await page.getByRole('button', { name: 'Show as table' }).first().click();
    expect(marks.length).toBeGreaterThan(1);
    const table = page.getByRole('region', { name: 'Price of NVDA, as a table' });
    for (const word of ['BUY', 'SELL'] as const) await expect(table.getByRole('cell', { name: word === 'BUY' ? 'Bought' : 'Sold', exact: true })).toHaveCount(marks.filter(m => m.action === word).length);
    await page.getByRole('checkbox', { name: 'Mark purchases and sales' }).uncheck();
    await expect(table.getByRole('columnheader', { name: 'Trades' })).toHaveCount(0);
  });
});

test.describe('the table', () => {
  test('keeps what was chosen and searched for when the currency changes', async ({ page }) => {
    await page.route(url => url.pathname === '/api/lots' && url.searchParams.get('base') === 'USD', async route => { await new Promise(done => setTimeout(done, 300)); await route.continue(); });
    await open(page, PATH);
    await press(page, 'Status', 'Closed');
    await search(page).fill('ms');
    await expect(rows(page)).toHaveCount(1);
    await page.getByTitle('Portfolio and currency', { exact: true }).click();
    await page.getByRole('button', { name: 'USD', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(table(page)).toContainText('$');
    await expect(rows(page)).toHaveCount(1);
    await expect(search(page)).toHaveValue('ms');
  });

  test('begins with the newest, and each line of a heading sorts by its own figure', async ({ page }) => {
    await open(page, PATH);
    const { lots: all } = await lots(page), dates = await values(page, 'F210');
    expect(await rows(page).count()).toBe(all.length);
    await expect(table(page).getByRole('columnheader', { name: /^Bought/ })).toHaveAttribute('aria-sort', 'descending');
    expect(dates[0]).toBeCloseTo([...all].sort((a, b) => b.open.localeCompare(a.open))[0].cost.value!, 6);
    for (const [heading, button, key, id, part] of [[/^Gain/, /^Gain/, '-gain', 'F211', ''], [/^Gain/, /^%/, '-pct', 'F212', ''], [/^Against/, /^Against/, '-index', 'F213', 'amount'], [/^Against/, /^%/, '-indexpct', 'F213', 'pct'], [/^Shares left/, /^Shares left/, '-left', 'F209', 'left'], [/^Shares left/, /^bought/, '-qty', 'F209', 'bought'], [/^Held/, /^Held/, '-days', 'F214', '']] as const) {
      await table(page).getByRole('columnheader', { name: heading }).getByRole('button', { name: button }).click();
      expect.soft(address(page, 'sort')).toBe(key);
      const seen = await values(page, id, part);
      expect.soft(seen, key).toEqual(down(seen));
      expect.soft(new Set(seen).size, `${key}: there is an order to see`).toBeGreaterThan(1);
    }
  });

  test('the filters let through what they say, together with the search, and can be taken away', async ({ page }) => {
    await open(page, PATH);
    const { lots: all, stats: s } = await lots(page), count = async (n: number, why: string) => { await expect.soft(rows(page), why).toHaveCount(n); await expect.soft(page.getByText(`${n} of ${all.length}`, { exact: true }), why).toBeVisible(); };
    await press(page, 'Status', 'Closed');
    await count(s.closed, 'closed');
    for (const row of await rows(page).all()) await expect.soft(row).toContainText('sold out');
    await press(page, 'Status', 'Open');
    await count(s.count - s.closed, 'open');
    await press(page, 'Status', 'All');
    await press(page, 'Result', 'Winners');
    await count(s.winners, 'winners');
    expect(Math.min(...await values(page, 'F211'))).toBeGreaterThan(0);
    await press(page, 'Result', 'Losers');
    await count(s.losers, 'losers');
    expect(Math.max(...await values(page, 'F211'))).toBeLessThan(0);
    await search(page).fill('tesla');
    await count(all.filter(l => l.ticker === 'TSLA' && l.total.amount.value! < 0).length, 'losers of one company, by its name');
    await search(page).fill('nothing like it');
    await expect(table(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Show every purchase' }).click();
    await expect(rows(page)).toHaveCount(all.length);
    await expect(search(page)).toHaveValue('');
  });

  test('a row opens its holding', async ({ page }) => {
    await open(page, PATH);
    await rows(page).filter({ hasText: 'Coca-Cola' }).locator('td').nth(2).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/h/KO');
    await expect(page.locator('[data-panel]')).toHaveCount(1);
  });

  test('has a hundred rows at once, of all of them in their order', async ({ page }) => {
    await page.route(url => url.pathname === '/api/lots', async route => {
      const answer = await route.fetch(), json = await answer.json();
      await route.fulfill({ response: answer, json: { ...json, lots: Array.from({ length: 250 }, (_, i) => ({ ...json.lots[0], id: `made-up-${i}`, held: { ...json.lots[0].held, value: (i * 7) % 250 } })) } });
    });
    await open(page, `${PATH}?sort=-days`);
    await expect(rows(page)).toHaveCount(100);
    expect((await values(page, 'F214'))[0]).toBe(249);
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(rows(page)).toHaveCount(50);
    expect((await values(page, 'F214')).at(-1)).toBe(0);
  });

  test('on a phone it is a list of cards, put in order above it', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await open(page, PATH);
    await page.getByRole('combobox', { name: 'Order' }).selectOption({ label: 'Cost' });
    const seen = await values(page, 'F210');
    expect(seen).toEqual(down(seen));
    expect(await sideways(page)).toBeLessThanOrEqual(0);
  });
});

test('with nothing bought it says so, and leads to the transactions', async ({ page }) => {
  await page.route(url => url.pathname === '/api/lots', async route => { const answer = await route.fetch(), json = await answer.json(); await route.fulfill({ response: answer, json: { ...json, lots: [], stats: { ...json.stats, count: 0, closed: 0, winners: 0, losers: 0, beat: 0, judged: 0 } } }); });
  await open(page, PATH);
  await expect(page.getByText('Nothing has been bought yet.')).toBeVisible();
  await page.locator('main').getByRole('link', { name: 'Open the transactions' }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/ledger');
});

test('a young portfolio, and one of a part of the money, have the same page', async ({ page }) => {
  await open(page, PATH, SHORT);
  await expect(rows(page)).toHaveCount((await lots(page, SHORT)).lots.length);
  await expect(chart(page)).toHaveCount(1);
  await open(page, `${PATH}?p=Quality`);
  await expect(rows(page)).toHaveCount((await lots(page, MAIN, 'Quality')).lots.length);
});
