// The lower half of the page of the returns: its chart, the grid by month with its bars, and the parts that are closed at first (docs/vaultchart/spec.md, 8.5).
// Its figures are checked in registry.spec.ts and figures.spec.ts; here is what the parts do, and the index that has no expected values.
import type { Page, Route } from '@playwright/test';
import type { Answers, GridAnswer, GridRow } from '../../src/data/api';
import { MAIN, SHORT, expect, open, setStored, shown, take, test } from './support';
import { sideways, sound } from './sound';

const PHONE = { width: 390, height: 844 }, OPEN = { 'open.returns.companies': true, 'open.returns.recent': true };
const part = (page: Page, name: string) => page.getByRole('region', { name, exact: true }), chart = (page: Page) => part(page, 'Day by day'), grid = (page: Page) => page.getByRole('region', { name: /^(Month by month|Quarter by quarter|Year by year)$/ });
const raws = (page: Page, id: string, more = '') => grid(page).locator(`[data-fig="${id}"]${more}`).evaluateAll(all => all.map(el => [(el as HTMLElement).dataset.row!, Number((el as HTMLElement).dataset.raw)] as const));
const ask = async <T>(page: Page, path: string): Promise<T> => (await page.request.get(MAIN + path)).json();
const answer = <T>(page: Page, path: string, change: (said: T) => unknown) => page.route(url => url.pathname === path, async (route: Route) => { const real = await route.fetch(); await route.fulfill({ response: real, json: change(await real.json()) }); });
/** Holds back the answers to the requests `which` picks, until `go` is called. */
async function hold(page: Page, path: string, which: (q: URLSearchParams) => boolean) {
  let go = () => {}, asked = () => {};
  const free = new Promise<void>(done => { go = done; }), started = new Promise<void>(done => { asked = done; });
  await page.route(url => url.pathname === path && which(url.searchParams), async route => { const real = await route.fetch(); asked(); await free; await route.fulfill({ response: real }); });
  return { go, started };
}

test.describe('every form of the parts', () => {
  test.beforeEach(({ page }) => setStored(page, OPEN));
  sound(['/performance', '/performance?view=gain&cols=gap', '/performance?view=cash&cols=realized', '/performance?view=investments_fall&cols=bars', '/performance?r=1W&m=time&cols=bars&by=years', '/performance?bm=none&cols=gap']);
});

test.describe('the chart', () => {
  test('names each of its lines with the last value there is', async ({ page }) => {
    for (const [view, fig, says] of [['return', 'F161', /^You\s*\+[\d.]+%$/], ['gain', 'F014', /^Total gain\s*\+฿[\d,]+$/], ['cash', 'F015', /^Cash\s*฿[\d,]+$/], ['investments_fall', 'F016', /^Below the high\s*−[\d.]+%$/]] as const) {
      await open(page, `/performance?view=${view}`);
      await expect(chart(page).locator(`canvas[data-fig="${fig}"]`)).toBeVisible();
      const lines = await chart(page).getByRole('listitem').allInnerTexts(), { lines: said } = await ask<{ lines: { values: number[] }[] }>(page, `/api/series?kind=${view}&r=ALL&m=simple`);
      expect(lines[0]).toMatch(says);
      expect(lines).toHaveLength(view === 'return' ? 3 : 1);
      expect(Number(await chart(page).locator('li [data-raw]').first().getAttribute('data-raw'))).toBeCloseTo(said[0].values.at(-1)!, 9);
    }
  });

  test('keeps its name, its numbers and its heading until another one has its own', async ({ page }) => {
    const { go, started } = await hold(page, '/api/series', q => q.get('kind') === 'gain'), canvas = chart(page).locator('canvas');      // held from the start, as it is also fetched ahead
    await page.goto(MAIN + '/performance');
    await expect(canvas).toBeVisible();
    await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
    const before = await chart(page).innerText();
    expect(before).toContain('Simple return, all time');
    await take(page, ['choose', 'Chart', 'Gain']);
    await started;
    await expect(chart(page).locator('[aria-busy="true"]').first()).toBeAttached();
    expect(await chart(page).innerText()).toBe(before);
    await expect(canvas).toHaveAttribute('data-fig', 'F161');
    await expect(chart(page).getByRole('slider')).toHaveAccessibleName('Simple return');
    go();
    await expect(canvas).toHaveAttribute('data-fig', 'F014');
    await expect(chart(page)).toContainText('Total gain, all time');
    await expect(chart(page)).not.toContainText('Simple return');
  });

  test('keeps its method and its period in words until the next answer is there', async ({ page }) => {
    await open(page, '/performance');
    const before = await chart(page).innerText(), { go, started } = await hold(page, '/api/series', q => q.get('m') === 'time' && q.get('r') === '1M');
    await take(page, ['choose', 'Period', '1M']);
    await shown(page);
    const month = await chart(page).innerText();
    expect(month).toContain('Simple return, 1 month');
    expect(month).not.toBe(before);
    await take(page, ['choose', 'How the return is measured', 'Time-weighted']);
    await started;
    expect(await chart(page).innerText()).toBe(month);
    go();
    await expect(chart(page)).toContainText('Time-weighted return, 1 month');
  });

  test('has only the benchmarks that are chosen, and none beside a gain', async ({ page }) => {
    await open(page, '/performance?bm=VT,SPY');
    await expect(chart(page).getByRole('listitem')).toHaveCount(3);
    await expect(chart(page).getByRole('listitem').nth(1)).toContainText('(VT)');
    await open(page, '/performance?bm=none');
    await expect(chart(page).getByRole('listitem')).toHaveCount(1);
  });

  test('offers the cash only where there is cash', async ({ page }) => {
    await open(page, '/performance?p=Quality&view=cash');
    const offers = chart(page).getByRole('group', { name: 'Chart', exact: true }).getByRole('button');
    await expect(offers).toHaveText(['Return', 'Gain', 'Below the high']);
    await expect(offers.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(chart(page).locator('canvas')).toHaveAttribute('data-fig', 'F161');
    await expect(chart(page).getByRole('listitem').first()).toContainText('Quality');
  });
});

test.describe('the grid by month', () => {
  test('has a tile for each month of the history, as green or as red as it is large, and the latest year first', async ({ page }) => {
    await open(page, '/performance?m=time');
    const { months, years } = await ask<GridAnswer>(page, '/api/grid'), seen = new Map(await raws(page, 'F158')), tiles = grid(page).locator('tbody [data-tint][data-fig="F158"]');
    expect(seen.size).toBe(months.length + years.length);
    for (const r of [...months, ...years]) expect(seen.get(r.id), r.id).toBeCloseTo(r.returns.time.value!, 9);
    await expect(grid(page).locator('tbody th')).toHaveText([/^2026/, /^2025/]);
    const drawn = await tiles.evaluateAll(all => all.map(el => ({ v: Number((el as HTMLElement).dataset.raw), way: (el as HTMLElement).dataset.tint, strong: Number(/(\d+)%/.exec((el as HTMLElement).style.background)![1]) })));
    for (const { v, way } of drawn) expect(way, String(v)).toBe(v > 0 ? 'up' : 'down');
    const sorted = drawn.sort((a, b) => Math.abs(a.v) - Math.abs(b.v)).map(d => d.strong);
    expect(sorted).toEqual([...sorted].sort((a, b) => a - b));
    expect(new Set(sorted).size).toBeGreaterThan(2);
  });

  test('shows the first benchmark that is chosen, from the answer that has it', async ({ page }) => {
    const said = await ask<GridAnswer>(page, '/api/grid');
    for (const [cols, id, of] of [['returns', 'F159', (r: GridRow) => r.index.QQQ.simple], ['gap', 'F160', (r: GridRow) => r.gap.QQQ.simple]] as const) {
      await open(page, `/performance?bm=QQQ&cols=${cols}`);
      await expect(grid(page)).toContainText('Nasdaq 100 (QQQ)');
      const seen = new Map(await raws(page, id, '[data-bench="QQQ"]'));
      expect(seen.size).toBe(said.months.length + said.years.length);
      for (const r of [...said.months, ...said.years]) expect(seen.get(r.id), `${id} ${r.id}`).toBeCloseTo(of(r).value!, 9);
    }
    expect(said.months[3].gap.QQQ.simple.value, 'another index has other figures').not.toBeCloseTo(said.months[3].gap.SPY.simple.value!, 6);
  });

  test('never shows the figures of one benchmark under the name of another', async ({ page }) => {
    const { months } = await ask<GridAnswer>(page, '/api/grid?bm=VT'), right = async () => { const seen = new Map(await raws(page, 'F159')); for (const r of months) expect(seen.get(r.id), r.id).toBeCloseTo(r.index.VT.simple.value!, 9); };
    await open(page, '/performance?bm=SPY,VT');
    await expect(grid(page).locator('[data-fig="F159"]:not([data-bench])').first()).toBeVisible();
    const { go, started } = await hold(page, '/api/grid', q => q.get('bm') === 'VT');
    await take(page, ['choose', 'Benchmarks', 'S&P 500 (SPY)']);
    await started;
    await expect(grid(page)).toContainText('(VT)');
    await expect(grid(page).locator('[data-fig="F159"]:not([data-bench="VT"])')).toHaveCount(0);
    await right();
    go();
    await shown(page);
    await right();
  });

  test('says what to do when there is no benchmark to differ from, and shows the returns alone', async ({ page }) => {
    await open(page, '/performance?bm=none&cols=gap');
    await expect(grid(page)).toContainText('Choose a benchmark at the top of the page');
    await expect(grid(page).getByRole('table')).toHaveCount(0);
    await take(page, ['choose', 'Show', 'Returns']);
    await expect(grid(page).locator('[data-fig="F158"]').first()).toBeVisible();
    await expect(grid(page).locator('[data-fig="F159"]')).toHaveCount(0);
    await take(page, ['choose', 'Show', 'Bars']);
    await expect(grid(page).getByRole('slider')).toBeVisible();
    await expect(grid(page).locator('[data-fig="F160"]')).toHaveCount(0);
  });

  test('has a dash for a month without a sale, and the sum of a year beside its months', async ({ page }) => {
    await open(page, '/performance?cols=realized');
    const { months, years } = await ask<GridAnswer>(page, '/api/grid'), sold = months.filter(r => r.realized);
    expect(new Map(await raws(page, 'F170')).size).toBe(sold.length);
    expect(new Map(await raws(page, 'F171')).size).toBe(years.filter(r => r.realized).length);
    await expect(grid(page).getByText('nothing was sold')).toHaveCount(months.length - sold.length);
  });

  test('turns round on a phone, and with many years only the grid scrolls', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await open(page, '/performance');
    await expect(grid(page).locator('thead th')).toHaveText(['Month', '2026', '2025']);
    await expect(grid(page).locator('tbody tr')).toHaveCount(13);
    await answer<GridAnswer>(page, '/api/grid', said => { const all = (rows: GridRow[]) => Array.from({ length: 8 }, (_, n) => rows.filter(r => r.id.startsWith('2025')).map(r => ({ ...r, id: r.id.replace('2025', String(2019 + n)) }))).flat(); return { ...said, months: all(said.months), quarters: all(said.quarters), years: all(said.years) }; });
    await open(page, '/performance');
    const strip = grid(page).getByRole('group', { name: 'Returns, month by month' }), first = grid(page).locator('tbody th').first();
    await expect(strip).toHaveAttribute('tabindex', '0');
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    const at = (await first.boundingBox())!.x;
    await strip.evaluate(el => { el.scrollLeft = 200; });
    expect((await first.boundingBox())!.x).toBeCloseTo(at, 0);
    await expect(grid(page).locator('[data-fig="F158"][data-row="2019-01"]')).toBeAttached();
  });

  test('keeps the room of its months while it waits, and promises none that is not there', async ({ page }) => {
    const { go, started } = await hold(page, '/api/grid', () => true);
    await page.goto(MAIN + '/performance');
    await started;
    const tiles = grid(page).locator('tbody [data-waiting]'), high = async () => (await grid(page).getByRole('table').boundingBox())!.height;
    await expect(tiles).toHaveCount(17);                      // from January 2025 to May 2026
    await expect(grid(page).locator('[data-raw]')).toHaveCount(0);
    await expect(grid(page).getByText(/^[−+]\d+%$/).filter({ visible: true })).toHaveCount(0);      // nor a scale of nothing
    const before = await high();
    go();
    await shown(page);
    await expect(tiles).toHaveCount(0);
    expect(Math.abs(await high() - before)).toBeLessThanOrEqual(1);
  });

  test('opens the reason of a dash', async ({ page }) => {
    await answer<GridAnswer>(page, '/api/grid', said => ({ ...said, months: said.months.map((r, i) => i ? r : { ...r, returns: { ...r.returns, simple: { value: null, missing: 'There was no money in it.' } } }) }));
    await open(page, '/performance');
    await grid(page).getByRole('button', { name: /Why there is no figure/ }).click();
    await expect(page.getByText('There was no money in it.')).toBeVisible();
  });

  test('says that it could not be read, and reads it again', async ({ page }) => {
    let broken = true;
    await page.route(url => url.pathname === '/api/grid', async route => broken ? route.fulfill({ json: { error: 'The server is busy' } }) : route.continue());
    await open(page, '/performance');
    await expect(grid(page).getByRole('alert')).toContainText('The server is busy');
    broken = false;
    await grid(page).getByRole('button', { name: 'Retry' }).click();
    await expect(grid(page).locator('[data-fig="F158"]').first()).toBeVisible();
    await expect(grid(page).getByRole('alert')).toHaveCount(0);
  });
});

test.describe('the bars', () => {
  const bar = (page: Page, id: string, row: string) => grid(page).locator(`rect[data-fig="${id}"][data-row="${row}"]`), words = (page: Page) => grid(page).getByRole('listitem').first();

  test('are as long as what they stand for, over the line of nought for a gain and under it for a loss', async ({ page }) => {
    for (const by of ['months', 'quarters', 'years'] as const) {
      await open(page, `/performance?cols=bars&by=${by}`);
      const rows = (await ask<GridAnswer>(page, '/api/grid'))[by], drawn = await grid(page).locator('rect[data-raw]').evaluateAll(all => all.map(el => ({ v: Number((el as SVGElement).dataset.raw), y: Number(el.getAttribute('y')), h: Number(el.getAttribute('height')) })));
      expect(drawn).toHaveLength(rows.length * 2);
      const zero = drawn.find(d => d.v > 0)!, line = zero.y + zero.h, unit = Math.max(...drawn.map(d => d.h / Math.abs(d.v)).filter(Number.isFinite).slice(0, 1));
      for (const { v, y, h } of drawn) { expect(v > 0 ? y + h : y, `${v}`).toBeCloseTo(line, 1); if (h > 1.5) expect(h / Math.abs(v) / unit, `${v}`).toBeCloseTo(1, 2); }
    }
  });

  test('tell their values to a pointer and to the arrow keys', async ({ page }) => {
    await open(page, '/performance?cols=bars');
    const slider = grid(page).getByRole('slider');
    await expect(words(page)).toHaveText('May 2026');
    await slider.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(words(page)).toHaveText('Apr 2026');
    await expect(slider).toHaveAttribute('aria-valuetext', /^Apr 2026: You \+[\d.]+%, S&P 500 \(SPY\) \+[\d.]+%, Difference −[\d.]+ pp$/);
    await page.keyboard.press('Home');
    await expect(words(page)).toHaveText('Jan 2025');
    const { x, width } = (await bar(page, 'F158', '2025-04').boundingBox())!, box = (await slider.boundingBox())!;
    await page.mouse.move(x + width, box.y + 20);
    await expect(words(page)).toHaveText('Apr 2025');
    await expect(grid(page).locator('li [data-fig="F158"]')).toHaveAttribute('data-raw', (await bar(page, 'F158', '2025-04').getAttribute('data-raw'))!);
    await page.mouse.move(2, 2);
    await expect(words(page)).toHaveText('May 2026');
  });

  test('are a table as well, the latest first, with every period', async ({ page }) => {
    await open(page, '/performance?cols=bars&by=quarters');
    await grid(page).getByRole('button', { name: 'Show as table' }).click();
    const { quarters } = await ask<GridAnswer>(page, '/api/grid'), table = grid(page).getByRole('table');
    await expect(table.locator('tbody tr')).toHaveCount(quarters.length);
    expect(await table.locator('tbody [data-fig="F157"]').allInnerTexts()).toEqual(quarters.map(q => `${q.id.slice(5)} ${q.id.slice(0, 4)}`).reverse());
    await take(page, ['choose', 'Period length', 'Months']);
    await expect(table.locator('tbody tr')).toHaveCount(12);
    await grid(page).getByRole('button', { name: 'Next' }).click();
    await expect(table.locator('tbody [data-fig="F157"]').last()).toHaveText('Jan 2025');
    await table.getByRole('button', { name: 'Difference' }).click();
    expect((await raws(page, 'F160')).map(r => r[1])).toEqual((await raws(page, 'F160')).map(r => r[1]).sort((a, b) => b - a));
  });

  test('are the latest that fit where there is no room for all, and it says so', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await answer<GridAnswer>(page, '/api/grid', said => ({ ...said, months: Array.from({ length: 5 }, (_, n) => said.months.filter(r => r.id.startsWith('2025')).map(r => ({ ...r, id: r.id.replace('2025', String(2021 + n)) }))).flat() }));
    await open(page, '/performance?cols=bars');
    const count = await grid(page).locator('rect[data-fig="F158"]').count();
    expect(count).toBeLessThan(60);
    expect(count).toBeGreaterThan(12);
    await expect(grid(page)).toContainText(`The latest ${count} of 60 months.`);
    await expect(words(page)).toHaveText('Dec 2025');
  });
});

test.describe('what is closed at first', () => {
  const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true }), MADE = 'What made and lost money', RECENT = 'Recent days, weeks and months';
  test('opens, and is open again on the next visit', async ({ page }) => {
    await open(page, '/performance');
    for (const name of [MADE, RECENT]) await expect(button(page, name)).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('[data-fig="F169"], [data-fig="F073"]')).toHaveCount(0);
    await button(page, MADE).click();
    await open(page, '/performance');
    await expect(button(page, MADE)).toHaveAttribute('aria-expanded', 'true');
    await expect(button(page, RECENT)).toHaveAttribute('aria-expanded', 'false');
  });

  test('has every company with what it made or lost, the most first, each bar on its own side', async ({ page }) => {
    await setStored(page, OPEN);
    await open(page, '/performance');
    const { companies } = await ask<Answers['/api/portfolio']>(page, '/api/portfolio'), table = part(page, MADE).getByRole('table');
    await expect(table.locator('tbody th')).toHaveText(companies.map(c => c.name));
    const rows = await table.locator('tbody tr').evaluateAll(all => all.map(tr => { const bar = tr.querySelector<HTMLElement>('[data-tint]')!; return { v: Number(tr.querySelector<HTMLElement>('[data-raw]')!.dataset.raw), left: bar.offsetLeft, right: bar.offsetLeft + bar.offsetWidth, line: tr.querySelector<HTMLElement>('td i')!.offsetLeft }; }));
    for (const { v, left, right, line } of rows) expect(Math.abs((v > 0 ? left : right) - line), String(v)).toBeLessThanOrEqual(2);
  });

  test('has the last seven days, weeks or months, and keeps which', async ({ page }) => {
    await setStored(page, OPEN);
    await open(page, '/performance');
    const names = () => part(page, RECENT).locator('tbody th').allInnerTexts();
    expect(await names()).toEqual(['May 2026', 'Apr 2026', 'Mar 2026', 'Feb 2026', 'Jan 2026', 'Dec 2025', 'Nov 2025']);
    await take(page, ['choose', 'Each bar is one', 'Day']);
    expect((await names())[0]).toBe('Wed 20 May');
    await take(page, ['choose', 'Each bar is one', 'Week']);
    expect((await names()).slice(0, 2)).toEqual(['Week to 20 May', 'Week to 13 May']);
    expect(await page.evaluate(() => localStorage.getItem('vc.last.home.step'))).toBe('"week"');
    await open(page, '/performance');
    expect((await names())[0]).toBe('Week to 20 May');
  });
});

test('hidden amounts are hidden in every part, and percentages stay', async ({ page }) => {
  await setStored(page, { ...OPEN, hideAmounts: true });
  await open(page, '/performance?view=gain&cols=realized');
  for (const id of ['F014', 'F169', 'F170', 'F171']) for (const text of await page.locator(`main [data-fig="${id}"][data-raw]`).allInnerTexts()) expect(text, id).toMatch(/^\D*•••••$/);
  await expect(grid(page)).not.toContainText(/฿\d/);
  await expect(page.locator('main [data-fig="F073"]').first()).toHaveText(/%$/);
});

test('a history of two months fills every part', async ({ page }) => {
  await setStored(page, OPEN);
  for (const q of ['', '?view=gain&cols=gap', '?view=cash&cols=realized', '?view=investments_fall&cols=bars', '?cols=bars&by=years&r=1Y']) {
    await open(page, `/performance${q}`, SHORT);
    await expect(page.locator('main')).not.toContainText(/NaN|undefined|Infinity/);
    await expect(grid(page).locator('[data-raw]').first()).toBeVisible();
  }
});

test('the bars are named after their length, and the grid is always by month', async ({ page }) => {
  for (const [by, name] of [['months', 'Month by month'], ['quarters', 'Quarter by quarter'], ['years', 'Year by year']]) {
    await open(page, `/performance?cols=bars&by=${by}`);
    await expect.soft(page.getByRole('heading', { name, exact: true }), by).toBeVisible();
  }
  await open(page, '/performance?cols=returns&by=years');
  await expect(page.getByRole('heading', { name: 'Month by month', exact: true })).toBeVisible();
});

test('the other charts and the other methods are asked for ahead, for the period on screen, so that choosing one asks for nothing it waits for', async ({ page }) => {
  await open(page, '/performance');
  await page.waitForLoadState('networkidle');
  await page.route(url => url.pathname === '/api/series', () => {});      // from here on nothing is answered: there is only what came ahead
  for (const name of ['Time-weighted', 'Gain', 'Below the high']) {
    await page.getByRole('button', { name, exact: true }).first().click();
    await expect(chart(page).locator('[data-fig]').first()).toHaveAttribute('data-period', 'ALL');
    await expect(chart(page).getByRole('heading').locator('..')).toContainText(name);
    await expect(chart(page).locator('canvas').first()).toBeVisible();
    await expect(chart(page).getByText('Loading the chart…')).toHaveCount(0);
  }
});
