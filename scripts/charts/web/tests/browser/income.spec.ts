// Performance, Income: what is projected, when, and by whom, beside what was received (docs/vaultchart/spec.md, 8.5). Its figures are checked in registry.spec.ts and figures.spec.ts.
import type { Page } from '@playwright/test';
import type { Income, IncomeBar } from '../../src/data/api';
import { SHORT, expect, faint, hand, open, setStored, shown, test } from './support';
import { sideways, small, sound } from './sound';

const PHONE = { width: 390, height: 844 };
const main = (page: Page) => page.locator('main'), part = (page: Page, name: string) => page.getByRole('region', { name, exact: true }), isAt = (page: Page, path: string) => expect.poll(() => new URL(page.url()).pathname).toBe(path);
const press = (page: Page, control: string, option: string) => page.getByRole('group', { name: control, exact: true }).getByRole('button', { name: option, exact: true }).click();
/** The values of a figure in one part of the page, in its order. */
const values = (page: Page, name: string, id: string) => part(page, name).locator(`[data-fig="${id}"][data-raw]`).evaluateAll(all => all.map(el => Number((el as HTMLElement).dataset.raw)));
const sum = (all: number[]) => all.reduce((a, b) => a + b, 0), down = (all: number[]) => [...all].sort((a, b) => b - a);
/** The page with another income than the fixture has. */
const given = (page: Page, change: (income: Income) => Income) => page.route(url => url.pathname === '/api/portfolio', async route => { const answer = await route.fetch(), json = await answer.json(); await route.fulfill({ response: answer, json: { ...json, income: change(json.income) } }); });

test.describe('every form of the page', () => sound(['/performance/income?view=M', '/performance/income?view=Y', '/performance/income?p=Bitcoin']));

test('the income projected is the headline, and is an estimate in words and in form, as all that comes from it', async ({ page }) => {
  await open(page, '/performance/income');
  const head = main(page).locator('header').first();
  await expect(head).toContainText('Projected income, next 12 months', { ignoreCase: true });
  for (const id of ['F132', 'F051', 'F134', 'F135', 'F136']) await expect.soft(head.locator(`[data-fig="${id}"]`), id).toHaveClass(/vc-est/);
  expect((await head.innerText()).match(/est\. ·/g)).toHaveLength(5);
  const sizes = await head.locator('[data-fig]').evaluateAll(all => all.map(el => parseFloat(getComputedStyle(el).fontSize)));
  expect(Math.max(...sizes.slice(1))).toBeLessThan(sizes[0]);
});

test.describe('the calendar', () => {
  test('has every month from this one to that of the last payment, and the payments of each make its amount and all of them the year', async ({ page }) => {
    await open(page, '/performance/income');
    const months = await part(page, 'Calendar').locator('[data-month]').evaluateAll(all => all.map(li => {
      const raws = (id: string) => [...li.querySelectorAll<HTMLElement>(`[data-fig="${id}"]`)].map(el => Number(el.dataset.raw));
      return { id: (li as HTMLElement).dataset.month!, days: [...li.querySelectorAll<HTMLElement>('[data-fig="F138"]')].map(el => el.dataset.row!.split('|')[1]), paid: raws('F138'), total: raws('F140'), says: (li as HTMLElement).innerText };
    }));
    expect(months.map(m => m.id)).toEqual(['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05']);
    for (const m of months) {
      expect.soft(m.days.every(day => day.startsWith(m.id)), m.id).toBe(true);
      expect.soft(m.days, m.id).toEqual([...m.days].sort());
      if (m.paid.length) expect.soft(Math.abs(sum(m.paid) - m.total[0]), m.id).toBeLessThan(1e-6); else expect.soft(m.says).toMatch(/Nothing/);
    }
    expect(Math.abs(sum(months.flatMap(m => m.paid)) - Number(await main(page).locator('[data-fig="F132"]').getAttribute('data-raw')))).toBeLessThan(1e-6);
    expect(months[0].says).toContain('Nothing recorded so far');
  });

  test('tells what was received from what is projected in words and in form', async ({ page }) => {
    await given(page, income => ({ ...income, bars: { ...income.bars, M: [...income.bars.M.filter(b => b.id < '2026-05'), { id: '2026-05', received: { value: 123.4 }, projected: null }, ...income.bars.M.filter(b => b.id > '2026-05')] } }));
    await open(page, '/performance/income');
    const calendar = part(page, 'Calendar'), received = calendar.locator('[data-month="2026-05"] li'), projected = calendar.locator('[data-month="2026-06"] li').first();
    await expect(received).toHaveText('Received so far ฿123');
    await expect(received.locator('.vc-est')).toHaveCount(0);
    await expect(received).toHaveCSS('border-top-style', 'solid');
    await expect(projected).toHaveCSS('border-top-style', 'dashed');
    await expect(projected.locator('.vc-est')).toHaveCount(1);
    await expect(calendar).toContainText('a dashed frame is a projected payment, an estimate');
  });
});

test.describe('received and projected', () => {
  const bars = (page: Page) => part(page, 'Received and projected').locator('i[data-fig]').evaluateAll(all => all.map(el => { const box = el.getBoundingClientRect(), { fig, row, raw } = (el as HTMLElement).dataset; return { fig, row, v: Number(raw), high: box.height, left: box.left, foot: box.bottom, hatched: getComputedStyle(el).backgroundImage.includes('gradient') }; }));

  test('a bar is as high as its amount, whole when it was received and hatched when it is projected, and time runs evenly', async ({ page }) => {
    for (const [view, step] of [['M', 1], ['Q', 3], ['Y', 12]] as const) {
      await open(page, `/performance/income?view=${view}`);
      const all = await bars(page), per = Math.max(...all.map(b => b.high / b.v));
      expect(all.length).toBeGreaterThan(3);
      for (const b of all) { expect.soft(Math.abs(b.high - b.v * per), `${b.row} ${b.fig}`).toBeLessThan(1.6); expect.soft(b.hatched, `${b.row} ${b.fig}`).toBe(b.fig === 'F140'); expect.soft(Math.abs(b.foot - all[0].foot)).toBeLessThan(1); }
      const month = (id: string) => (+id.slice(0, 4) * 12 + (id[5] === 'Q' ? (+id[6] - 1) * 3 : id.length > 4 ? +id.slice(5) - 1 : 0)) / step, single = all.filter(b => all.filter(x => x.row === b.row).length === 1), [a, z] = [single[0], single.at(-1)!], band = (z.left - a.left) / (month(z.row!) - month(a.row!));
      for (const b of single) expect.soft(Math.abs(b.left - a.left - (month(b.row!) - month(a.row!)) * band), `${b.row} is in its place`).toBeLessThan(1.5);
    }
  });

  test('a year with both has them beside each other, and nowhere their sum', async ({ page }) => {
    await open(page, '/performance/income?view=Y');
    const year = (await bars(page)).filter(b => b.row === '2026');
    expect(year.map(b => b.fig)).toEqual(['F139', 'F140']);
    expect(year[1].left).toBeGreaterThan(year[0].left + 5);
    await expect(part(page, 'Received and projected')).toContainText('never added up');
  });

  test('a pointer and the arrow keys read each one', async ({ page }) => {
    await open(page, '/performance/income?view=Q');
    const box = part(page, 'Received and projected'), chart = box.getByRole('slider', { name: 'Dividends received and projected' }), second = box.locator('i[data-row="2026-Q3"]');
    await second.hover();
    await expect(chart).toContainText('Q3 2026Projected, est.฿626');
    await page.mouse.move(0, 0);
    await expect(chart).not.toContainText('฿626');
    await chart.focus();
    await page.keyboard.press('Home');
    await expect(chart).toHaveAttribute('aria-valuetext', 'Q2 2025: received ฿170');
    await expect(chart).toContainText('Q2 2025Received฿170');
    await page.keyboard.press('ArrowRight');
    await expect(chart).toHaveAttribute('aria-valuetext', 'Q3 2025: nothing');
    await page.keyboard.press('End');
    await expect(chart).toHaveAttribute('aria-valuetext', 'Q2 2027: projected, an estimate, ฿155');
  });

  test.describe('under a finger', () => {
    test.use({ viewport: PHONE, hasTouch: true });
    test('a tap reads the bar until something else is touched, and a scroll that begins there leaves nothing', async ({ page }) => {
      await open(page, '/performance/income?view=Q');
      const box = part(page, 'Received and projected'), chart = box.getByRole('slider', { name: 'Dividends received and projected' }), over = async () => { await chart.evaluate(el => el.scrollIntoView({ block: 'center' })); return hand(page, chart); };
      const finger = await over(), at = (await chart.boundingBox())!, bar = (await box.locator('i[data-row="2026-Q3"]').boundingBox())!, x = bar.x - at.x + bar.width / 2;
      await finger.down([x, 100]); await finger.up();
      await page.evaluate(() => new Promise(done => setTimeout(done, 700)));
      await expect(chart).toContainText('Q3 2026Projected, est.฿626');
      await box.getByRole('heading').tap();
      await expect(chart).not.toContainText('฿626');
      const next = await over(), top = await page.evaluate(() => scrollY);
      await next.down([x, 180]); await next.to([x + 4, 40]); await next.up();
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(top);
      await expect(chart).not.toContainText('฿626');
    });
  });

  test('says when dividends were received and when they are projected, and only what there is', async ({ page }) => {
    const chart = page.getByRole('slider', { name: 'Dividends received and projected' });
    await open(page, '/performance/income?view=Q');
    await expect(chart).toHaveAccessibleDescription(/^Received from Q2 2025 to Q1 2026\. Projected from Q2 2026 to Q2 2027\. The arrow keys/);
    await open(page, '/performance/income?p=World%20index&view=Q');
    await expect(chart).toHaveAccessibleDescription(/^Projected from Q2 2026 to Q1 2027\. The arrow keys/);
  });

  test('small amounts have an axis that tells them apart', async ({ page }) => {
    await setStored(page, { currency: 'USD' });
    await open(page, '/performance/income?p=Growth&view=Q');
    const ticks = await page.getByRole('slider', { name: 'Dividends received and projected' }).locator('span.absolute.left-full').allInnerTexts();
    expect(ticks.length).toBeGreaterThan(2);
    expect(new Set(ticks).size, ticks.join(' ')).toBe(ticks.length);
  });

  test('the table has the same amounts as the bars', async ({ page }) => {
    await open(page, '/performance/income?view=M');
    const drawn = (await bars(page)).map(b => `${b.fig} ${b.row} ${b.v}`).sort(), box = part(page, 'Received and projected');
    await box.getByRole('button', { name: 'Show as table' }).click();
    expect(await box.locator('td [data-fig]').evaluateAll(all => all.map(el => { const { fig, row, raw } = (el as HTMLElement).dataset; return `${fig} ${row} ${Number(raw)}`; }).sort())).toEqual(drawn);
    await expect(box.getByRole('columnheader')).toHaveText(['Period', 'Received', 'Projected, est.']);
    await press(page, 'Period length', 'Quarterly');
    expect(await box.getByRole('region', { name: 'Dividends received and projected, as a table' }).evaluate(el => el.scrollHeight - el.clientHeight), 'the quarters are all in sight').toBeLessThanOrEqual(0);
    await box.getByRole('button', { name: 'Show as chart' }).click();
    await expect(box.getByRole('slider')).toBeVisible();
  });

  test('the length of a period is in the address', async ({ page }) => {
    await open(page, '/performance/income');
    await press(page, 'Period length', 'Yearly');
    expect(new URL(page.url()).searchParams.get('view')).toBe('Y');
    await open(page, '/performance/income');
    expect(new URL(page.url()).searchParams.get('view')).toBe('Y');
  });
});

test('who pays is ranked by the share that is chosen, with a bar for each', async ({ page }) => {
  await open(page, '/performance/income');
  const rows = () => part(page, 'Who pays').locator('tbody tr').evaluateAll(all => all.map(tr => { const el = tr.querySelector<HTMLElement>('[data-fig="F137"]')!, bar = tr.querySelector('[data-share]')!; return { id: (tr as HTMLElement).dataset.key, v: Number(el.dataset.raw), part: el.dataset.part, wide: bar.getBoundingClientRect().width, hatched: getComputedStyle(bar).backgroundImage.includes('gradient') }; }));
  const orders: unknown[] = [];
  for (const [option, of] of [['Income', undefined], ['Value', 'value']] as const) {
    await press(page, 'Share of', option);
    const all = await rows();
    orders.push(all.map(r => r.id));
    expect(all.map(r => r.v)).toEqual(down(all.map(r => r.v)));
    expect(Math.abs(sum(all.map(r => r.v)) - 1)).toBeLessThan(1e-9);
    for (const r of all) { expect.soft(Math.abs(r.wide - all[0].wide * r.v / all[0].v), r.id).toBeLessThan(2.1); expect.soft(r.part).toBe(of); expect.soft(r.hatched, 'a share of an estimate is hatched').toBe(!of); }
  }
  expect(orders[0]).not.toEqual(orders[1]);
  await part(page, 'Who pays').locator('tr[data-key="KO"] td').first().click();
  await isAt(page, '/h/KO');
});

test('the months of each holding add up to the totals under them, and a row opens its holding', async ({ page }) => {
  await open(page, '/performance/income');
  const grid = page.getByRole('table', { name: 'Projected dividends by holding and month' });
  await expect(grid.getByRole('columnheader')).toHaveText(['Holding', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr']);
  const { cells, totals } = await grid.evaluate(el => { const of = (id: string) => [...el.querySelectorAll<HTMLElement>(`[data-fig="${id}"]`)].map(x => ({ view: x.dataset.view!, v: Number(x.dataset.raw) })); return { cells: of('F141'), totals: of('F142') }; });
  expect(totals).toHaveLength(12);
  for (const t of totals) expect.soft(Math.abs(sum(cells.filter(c => c.view === t.view).map(c => c.v)) - t.v), t.view).toBeLessThan(1e-6);
  await expect(part(page, 'By holding and month')).toContainText('May has what is due from today to the end of the month, and what is due in the same month next year up to 20 May.');
  await grid.locator('tr[data-key="VT"] td').nth(2).click();
  await isAt(page, '/h/VT');
});

test('the table of each holding starts with the largest income, sorts by every column, and opens a holding', async ({ page }) => {
  await open(page, '/performance/income');
  const table = page.getByRole('table', { name: 'Each holding' });
  expect(await values(page, 'Each holding', 'F150')).toEqual(down(await values(page, 'Each holding', 'F150')));
  for (const [heading, id] of [['Yield on value', 'F151'], ['Yield on cost', 'F152'], ['Paid a share, 12 months', 'F147']]) {
    await table.getByRole('button', { name: heading }).click();
    expect.soft(await values(page, 'Each holding', id), heading).toEqual(down(await values(page, 'Each holding', id)));
  }
  await table.getByRole('button', { name: 'Last paid' }).click();
  await expect(table.locator('tbody [data-fig="F149"]').first()).toHaveText('12 May 2026');
  await table.locator('tr[data-key="KO"] td').nth(1).click();
  await isAt(page, '/h/KO');
  await expect(page.locator('[data-panel]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await isAt(page, '/performance/income');
});

test('the keys walk the rows of each holding, open one and come back to it', async ({ page }) => {
  await open(page, '/performance/income');
  const rows = page.getByRole('table', { name: 'Each holding' }).locator('tbody tr');
  await page.keyboard.press('j');
  await page.keyboard.press('j');
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await isAt(page, '/h/KO');
  await page.keyboard.press('Escape');
  await isAt(page, '/performance/income');
  await expect(rows.nth(1)).toBeFocused();
});
for (const name of ['Who pays', 'By holding and month']) test(`a holding that was opened from ${name} gives the focus back to its row there`, async ({ page }) => {
  await open(page, '/performance/income');
  const row = part(page, name).locator('tr[data-key="KO"]');
  for (const from of [row.locator('td').first(), row.getByRole('link'), row.locator('td').first()]) {
    await from.click();
    await isAt(page, '/h/KO');
    await page.keyboard.press('Escape');
    await isAt(page, '/performance/income');
    await expect.soft(row).toBeFocused();
  }
});

test('a portfolio without dividends says so and leads to the Total', async ({ page }) => {
  await open(page, '/performance/income?p=Bitcoin');
  await expect(main(page)).toContainText('No income in Bitcoin: none of its holdings paid a dividend in the last twelve months, and none is recorded in the Sheet.');
  await expect(main(page).locator('[data-fig]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Show the Total' }).click();
  await expect(part(page, 'Calendar')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('p')).toBe('Total');
});

test('what was received before stays when nothing is projected any more', async ({ page }) => {
  const none = { value: 0, estimate: true as const }, past = (all: IncomeBar[]) => all.filter(b => b.received).map(b => ({ ...b, projected: null }));
  await given(page, income => ({ ...income, annual: none, monthly: none, daily: none, rows: [], calendar: [], bars: { M: past(income.bars.M), Q: past(income.bars.Q), Y: past(income.bars.Y) } }));
  await open(page, '/performance/income');
  await expect(main(page)).toContainText('Nothing is projected');
  await expect(part(page, 'Received and projected').locator('i[data-fig="F139"]').first()).toBeVisible();
  for (const name of ['Calendar', 'Who pays', 'By holding and month', 'Each holding']) await expect(part(page, name)).toHaveCount(0);
});

test('another portfolio with fewer bars can be chosen while the last bar is read', async ({ page }) => {
  await open(page, '/performance/income?view=M');
  const chart = page.getByRole('slider', { name: 'Dividends received and projected' });
  await chart.focus();
  await page.keyboard.press('End');
  await page.getByTitle('Portfolio and currency', { exact: true }).click();
  await page.getByRole('group', { name: 'Portfolio', exact: true }).getByRole('button', { name: /^World index/ }).click();
  await shown(page);
  await expect(chart).toHaveAttribute('aria-valuetext', /^Mar 2027: projected/);
});

test('on a phone the grid of months scrolls by itself, and the holdings are cards', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await open(page, '/performance/income');
  const strip = page.getByRole('group', { name: 'Projected dividends by holding and month' });
  await strip.evaluate(el => { el.scrollLeft = el.scrollWidth; });
  expect(Math.abs(await strip.evaluate(el => el.querySelector('tbody th')!.getBoundingClientRect().left - el.getBoundingClientRect().left))).toBeLessThan(1);
  await page.getByRole('combobox', { name: 'Order' }).selectOption({ label: 'Yield on value' });
  expect(await values(page, 'Each holding', 'F151')).toEqual(down(await values(page, 'Each holding', 'F151')));
});

for (const look of ['dark', 'light'] as const) test.describe(look, () => {
  test.use({ look });
  test(`with a short history and one payment to come the page is whole, in the ${look} look`, async ({ page }) => {
    await given(page, income => {
      if (!income.calendar.length) return income;      // of a portfolio without any
      const { date, ticker, amount } = income.calendar.at(-1)!, month = date.slice(0, 7), only = (all: IncomeBar[]) => all.slice(-1).map(b => ({ ...b, projected: amount }));
      return { ...income, annual: amount, calendar: [{ date, ticker, amount }], rows: income.rows.filter(r => r.ticker === ticker).map(r => ({ ...r, payments: 1, annual: amount, months: { [month]: amount } })),
        months: income.months.map(m => m.name === month ? m : { ...m, value: { value: 0, estimate: true as const } }), bars: { M: only(income.bars.M), Q: only(income.bars.Q), Y: only(income.bars.Y) } };
    });
    await open(page, '/performance/income?view=M', SHORT);
    await expect(part(page, 'Calendar').locator('[data-month]')).toHaveCount(11);
    await expect(part(page, 'Calendar').locator('[data-fig="F138"]')).toHaveCount(1);
    await expect(part(page, 'Received and projected').locator('i[data-fig]')).toHaveCount(1);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await expect.soft.poll(() => sideways(page)).toBeLessThanOrEqual(0);      // the bars follow the window in the next frame
      expect.soft(await faint(main(page))).toEqual([]);
      if (width < 720) expect.soft(await small(page)).toEqual([]);
    }
    await open(page, '/performance/income?p=ETFs %26 funds', SHORT);
    await expect(main(page)).toContainText('No income in ETFs & funds');
  });
});

test('on a phone all holdings come to stand in every table, those in view first', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await given(page, income => ({ ...income, rows: Array.from({ length: 60 }, (_, i) => ({ ...income.rows[i % income.rows.length], ticker: `MADE${i}` })) }));
  await open(page, '/performance');
  await page.evaluate(() => { const seen: number[] = Object.assign(window, { seen: [] }).seen; new MutationObserver(() => { const there = document.querySelectorAll('main tr[data-key^="MADE"]').length; if (there) seen.push(there); }).observe(document.body, { childList: true, subtree: true }); });
  await page.getByRole('navigation').getByRole('link', { name: 'Income' }).click();
  await expect(main(page).locator('tr[data-key^="MADE"]')).toHaveCount(180);
  await expect(main(page).locator('tbody tr[aria-hidden]')).toHaveCount(0);
  expect(Math.min(...await page.evaluate(() => (window as unknown as { seen: number[] }).seen)), 'the short list of payers and a few of the others').toBeLessThan(90);
});
