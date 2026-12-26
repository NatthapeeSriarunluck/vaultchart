// Performance, Risk: the three groups, the chart and the table of all periods (docs/vaultchart/spec.md, 8.5). Its figures are checked in registry.spec.ts and figures.spec.ts.
import type { Page } from '@playwright/test';
import { SHORT, expect, faint, open, shown, test } from './support';
import { sideways, small, sound } from './sound';

const PHONE = { width: 390, height: 844 }, PERIODS = ['1W', '1M', '3M', '6M', 'YTD', '1Y', 'All'], YEARLY = 'Needs a period of at least 181 days.';
const main = (page: Page) => page.locator('main'), part = (page: Page, name: string) => page.getByRole('region', { name, exact: true }), table = (page: Page) => page.getByRole('table', { name: 'Every measure, period by period' });
const choose = async (page: Page, control: string, option: string) => { await page.getByRole('group', { name: control, exact: true }).getByRole('button', { name: option, exact: true }).click(); await shown(page); };
const raw = (page: Page, group: string, id: string, rest = ':not([data-bench])') => part(page, group).locator(`[data-fig="${id}"]${rest}`).first().getAttribute('data-raw');
/** Every value of the table, with its measure and its period. */
const cells = (page: Page) => table(page).locator('[data-raw]').evaluateAll(all => all.map(el => { const d = (el as HTMLElement).dataset; return `${d.fig} ${d.period} ${d.raw}`; }));
const times = async (page: Page, words: string) => (await main(page).innerText()).split(words).length - 1;

test.describe('every form of the page', () => sound(['/performance/risk?r=ALL', '/performance/risk?r=3M&view=volatility', '/performance/risk?p=Bitcoin&r=1Y']));

test.describe('the three groups', () => {
  test('follow the one choice of a period, and the table of all periods does not', async ({ page }) => {
    await open(page, '/performance/risk?r=ALL');
    await expect(page.getByRole('group', { name: 'Period', exact: true })).toHaveCount(1);
    const before = await cells(page), falls = new Set<string | null>();
    expect(before.length).toBe(13 * 7);
    for (const period of PERIODS) {
      await choose(page, 'Period', period);
      const id = period === 'All' ? 'ALL' : period, fall = await raw(page, 'Pain', 'F174');
      falls.add(fall);
      expect.soft(await cells(page), period).toEqual(before);
      expect.soft(before, `the table has the deepest fall of ${period} as well`).toContain(`F174 ${id} ${fall}`);
      await expect.soft(table(page).locator('thead th').filter({ hasText: 'the chosen period' })).toHaveText(new RegExp(`^${period}`));
    }
    expect(falls.size).toBeGreaterThan(4);
  });

  test('each figure that the S&P 500 has as well stands beside it, and those about the S&P 500 stand alone', async ({ page }) => {
    await open(page, '/performance/risk?r=1Y');
    for (const [group, ids, alone] of [['Pain', ['F174', 'F049', 'F338', 'F175', 'F176'], []], ['Efficiency', ['F177', 'F178', 'F179'], []], ['Exposure', ['F180', 'F196', 'F197', 'F199'], ['F181', 'F182', 'F340']]] as const) {
      for (const id of [...ids, ...alone]) await expect.soft(part(page, group).locator(`[data-fig="${id}"][data-period="1Y"]:not([data-bench])`), id).toHaveCount(1);
      for (const id of ids) await expect.soft(part(page, group).locator(`[data-fig="${id}"][data-bench="SPY"]`), `${id} of the S&P 500`).toHaveCount(1);
      for (const id of alone) await expect.soft(part(page, group).locator(`[data-fig="${id}"][data-bench]`), id).toHaveCount(0);
    }
    await expect(part(page, 'Pain')).toContainText('89 days, from 14 Nov 2025 to 11 Feb 2026');
    await expect(main(page).locator('.up, .down').and(page.locator(':not([data-method])')), 'a colour only for a return').toHaveCount(0);
  });

  test('say the same since the first trade when another period is chosen, and the highest value always', async ({ page }) => {
    await open(page, '/performance/risk?r=ALL');
    await expect(main(page)).not.toContainText('Since the first trade');
    await expect(part(page, 'Pain')).toContainText(/Highest value of the portfolio: ฿[\d,]+ since the first trade, ฿[\d,]+ in the last year\./);
    const deepest = await raw(page, 'Pain', 'F174');
    await choose(page, 'Period', '3M');
    await expect(part(page, 'Pain')).toContainText(/Since the first trade: deepest fall −19\.67%, 83 days from 15 Jan 2025 to 8 Apr 2025\. Now −0\.72% from the high\./);
    expect(await raw(page, 'Pain', 'F050')).toBe(deepest);
    expect(await raw(page, 'Pain', 'F174')).not.toBe(deepest);
    await expect(part(page, 'Pain')).toContainText('Highest value of the portfolio');
  });

  test('a reason that several measures share is said once beside the period, and once under the table', async ({ page }) => {
    await open(page, '/performance/risk?r=3M');
    await expect(page.getByRole('status').filter({ hasText: YEARLY })).toHaveText(`—Sharpe ratio, Sortino ratio, Calmar ratio, Volatility, Alpha: ${YEARLY}`);
    expect(await times(page, YEARLY)).toBe(2);
    for (const [group, id] of [['Efficiency', 'F177'], ['Efficiency', 'F179'], ['Exposure', 'F180'], ['Exposure', 'F182']]) await expect(part(page, group).locator(`[data-fig="${id}"]`)).toHaveText('—');
    await expect(part(page, 'Period by period')).toContainText(`1W, 1M, 3M, YTD · Sharpe ratio, Sortino ratio, Calmar ratio, Volatility, Alpha: ${YEARLY}`);
    await choose(page, 'Period', '1W');
    await expect(part(page, 'Pain')).toContainText('Not yet back at the high it fell from.');      // it is alone with its reason, so it says it itself
    await choose(page, 'Period', '1Y');
    expect(await times(page, YEARLY)).toBe(1);
  });

  test('a period that begins before the first trade has no groups and no chart, but a way back, and the table still has it', async ({ page }) => {
    await open(page, '/performance/risk?p=Bitcoin&r=1Y');
    await expect(main(page)).toContainText('There are no figures of risk for this period. The first entry was on 20 Aug 2025, after this period starts.');
    for (const name of ['Pain', 'Efficiency', 'Exposure', 'Over time']) await expect(part(page, name)).toHaveCount(0);
    await expect(main(page)).toContainText('Since the first trade: deepest fall');
    await expect(part(page, 'Period by period')).toContainText('1Y · every measure: The first entry was on 20 Aug 2025');
    await page.getByRole('button', { name: 'Show all time' }).click();
    await shown(page);
    expect(new URL(page.url()).searchParams.get('r')).toBe('ALL');
    await expect(part(page, 'Pain')).toBeVisible();
  });
});

test.describe('the chart', () => {
  test('shows the measure that was chosen, and keeps it in the address', async ({ page }) => {
    await open(page, '/performance/risk?r=ALL');
    const chart = part(page, 'Over time').getByRole('slider');
    await expect(chart).toHaveAccessibleName('Below the high');
    for (const [name, view, says] of [['Volatility', 'volatility', 'Volatility over 30 days'], ['Sharpe', 'sharpe', 'Sharpe ratio over 30 days'], ['Sortino', 'sortino', 'Sortino ratio over 30 days'], ['Beta', 'beta', 'Beta over 30 days'], ['Alpha', 'alpha', 'Alpha over 30 days']]) {
      await choose(page, 'Chart', name);
      await expect.soft(chart).toHaveAccessibleName(says);
      expect.soft(new URL(page.url()).searchParams.get('view')).toBe(view);
      await expect.soft(part(page, 'Over time')).toContainText('Each day stands for the thirty days before it');
    }
  });

  test('its last value is the one of the group over it, and the arrow keys read the others', async ({ page }) => {
    await open(page, '/performance/risk?r=6M');
    const over = part(page, 'Over time');
    expect(await over.locator('[data-fig="F183"][data-raw]').getAttribute('data-raw')).toBe(await raw(page, 'Pain', 'F175'));
    const chart = over.getByRole('slider');
    await expect(chart).toHaveAttribute('aria-valuetext', '20 May 2026: Below the high −0.72%');
    await chart.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(chart).toHaveAttribute('aria-valuetext', /^19 May 2026: Below the high −[\d.]+%$/);
  });
});

test('on a phone the table scrolls by itself, with the names of the measures in sight', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await open(page, '/performance/risk?r=ALL');
  const strip = page.getByRole('group', { name: 'Every measure, period by period' });
  await strip.evaluate(el => { el.scrollLeft = el.scrollWidth; });
  const at = await strip.evaluate(el => { const box = el.getBoundingClientRect(), row = el.querySelector('tbody tr:nth-child(3)')!; return { name: row.querySelector('th')!.getBoundingClientRect().left - box.left, last: box.right - row.querySelector('td:last-child')!.getBoundingClientRect().right }; });
  expect(Math.abs(at.name)).toBeLessThan(1);
  expect(at.last).toBeGreaterThanOrEqual(-1);
});

test('every portfolio has its own figures', async ({ page }) => {
  const falls = [];
  for (const p of ['Total', 'Quality', 'Growth', 'World index', 'Bitcoin']) { await open(page, `/performance/risk?p=${encodeURIComponent(p)}&r=ALL`); falls.push(await raw(page, 'Pain', 'F174')); }
  expect(new Set(falls).size).toBe(5);
});

for (const look of ['dark', 'light'] as const) test.describe(look, () => {
  test.use({ look });
  test(`with a short history, where nearly everything is withheld, the page is still whole, in the ${look} look`, async ({ page }) => {
    await open(page, '/performance/risk?r=ALL&view=volatility', SHORT);
    await expect(part(page, 'Over time')).toContainText('Needs at least 181 days of history.');
    await expect(part(page, 'Pain').locator('[data-fig="F174"]').first()).toHaveText(/^−[\d.]+%$/);
    expect(await times(page, YEARLY)).toBe(2);
    expect((await part(page, 'Over time').boundingBox())!.height, 'no empty room where there is no chart').toBeLessThan(330);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await expect.soft.poll(() => sideways(page)).toBeLessThanOrEqual(0);      // the width of a table follows in the next frame
      expect.soft(await faint(main(page))).toEqual([]);
      if (width < 720) expect.soft(await small(page)).toEqual([]);
    }
    for (const period of PERIODS) { await choose(page, 'Period', period); await expect.soft(main(page), period).not.toContainText(/NaN|undefined/); }
  });
});
