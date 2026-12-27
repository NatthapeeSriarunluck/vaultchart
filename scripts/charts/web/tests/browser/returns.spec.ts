// Performance, Returns: the three choices, the finding, the period table, the same money in the benchmarks, the methods side by side and where the gain came from
// (docs/vaultchart/spec.md, 8.5). The values are checked in registry.spec.ts and figures.spec.ts, those of an added benchmark here.
import type { Page } from '@playwright/test';
import type { Answers, Method } from '../../src/data/api';
import { MAIN, SHORT, expect, open, shown, test } from './support';
import { sound } from './sound';

const PHONE = { width: 390, height: 844 }, FULL = 'Four is the most that fit in one chart. Take one away first.';
const part = (page: Page, name: string) => page.getByRole('region', { name, exact: true }), group = (page: Page, name: string) => page.getByRole('group', { name, exact: true });
const table = (page: Page) => page.getByRole('table', { name: 'Return over each period' }), add = (page: Page) => page.getByRole('button', { name: 'Add a benchmark' }), field = (page: Page) => page.getByRole('textbox', { name: 'Any share, fund, index or currency' });
const address = (page: Page, key: string) => new URL(page.url()).searchParams.get(key), chosen = (page: Page, bm: string) => expect.poll(() => address(page, 'bm')).toBe(bm);
const usual = (page: Page, name: string) => group(page, 'Benchmarks').getByRole('button', { name }), away = (page: Page, symbol: string) => page.getByRole('button', { name: `Take away ${symbol}`, exact: true });
/** The names at the head of the rows. */
const rows = (page: Page) => table(page).locator('tbody th').allInnerTexts();
const raw = (page: Page, within: string, marks: string) => part(page, within).locator(`[data-fig]${marks}`).evaluateAll(all => all.map(el => (el as HTMLElement).dataset.raw));
/** The answer that has the added benchmarks, changed or refused. The app reads an answer that says what went wrong in the same way as a refusal. */
const refuse = (page: Page) => page.route(url => url.pathname === '/api/portfolio' && url.searchParams.has('bm'), route => route.fulfill({ json: { error: 'The server is busy.' } }));

test.describe('every form of the page', () => sound(['/performance', '/performance?r=1M&m=money&bm=SPY,QQQ,VT,KO', '/performance?p=Quality&r=3M&m=time&bm=SPY,NOPE', '/performance?bm=none']));

test.describe('the benchmarks', () => {
  test('the two usual ones go off and on, and without any the page says so and offers one', async ({ page }) => {
    await open(page, '/performance');
    expect(await rows(page)).toEqual(['You', 'S&P 500 (SPY)', 'Nasdaq 100 (QQQ)', 'Against S&P 500 (SPY)', 'Against Nasdaq 100 (QQQ)', 'Total gain', 'S&P 500 gain, same money']);
    await usual(page, 'S&P 500 (SPY)').click();
    await chosen(page, 'QQQ');
    expect(await rows(page), 'the gain of the S&P 500 goes with it').toEqual(['You', 'Nasdaq 100 (QQQ)', 'Against Nasdaq 100 (QQQ)', 'Total gain']);
    await usual(page, 'Nasdaq 100 (QQQ)').click();
    await chosen(page, 'none');
    expect(await rows(page)).toEqual(['You', 'Total gain']);
    await expect(part(page, 'Same money in the index')).toContainText('No benchmark is chosen.');
    await page.getByRole('button', { name: 'Show the S&P 500' }).click();
    await chosen(page, 'SPY');
    await expect(usual(page, 'S&P 500 (SPY)')).toHaveAttribute('aria-pressed', 'true');
    await usual(page, 'Nasdaq 100 (QQQ)').click();
    await chosen(page, 'SPY,QQQ');
    expect(await raw(page, 'Same money in the index', '[data-fig="F162"]')).toHaveLength(2);
  });

  test('one is found by name, is added to every part that shows them, and can be taken away', async ({ page }) => {
    await open(page, '/performance');
    await add(page).click();
    await expect(field(page)).toBeFocused();
    await field(page).fill('world');
    await page.getByRole('button', { name: /^VT\s*Vanguard/ }).click();
    await expect(field(page)).toHaveCount(0);
    await chosen(page, 'SPY,QQQ,VT');
    await shown(page);
    expect(await rows(page)).toEqual(expect.arrayContaining(['Vanguard Total World Stock ETF (VT)', 'Against Vanguard Total World Stock ETF (VT)']));
    expect(await raw(page, 'Same money in the index', '[data-fig="F162"][data-bench="VT"]')).toHaveLength(1);
    await away(page, 'VT').click();
    await chosen(page, 'SPY,QQQ');
    await expect(add(page), 'the button that had the focus is gone').toBeFocused();
    expect(await rows(page)).not.toContain('Vanguard Total World Stock ETF (VT)');
  });

  test('the figures of an added one are those of the server, each in its place', async ({ page }) => {
    await open(page, '/performance?bm=SPY,VT');
    const A = await (await page.request.get(`${MAIN}/api/portfolio?base=THB&basis=average&p=Total&bm=SPY,VT`)).json() as Answers['/api/portfolio'], seen = await page.locator('main [data-bench="VT"][data-raw]').evaluateAll(all => all.map(el => ({ ...(el as HTMLElement).dataset })));
    const row = (id?: string) => A.periods.find(p => p.id === id)!, wanted = ({ fig, period, method }: DOMStringMap) => ({ F154: () => row(period).index.VT.returns[method as Method].value, F155: () => A.yearly.VT[method as Method].value, F168: () => row(period).index.VT.gap[method as Method].value,
      F162: () => A.same_money.VT.value.value, F163: () => A.same_money.VT.ahead.value } as Record<string, () => number | null>)[fig!]?.();
    const known = seen.filter(el => wanted(el) !== undefined);
    expect(new Set(known.map(el => el.fig))).toEqual(new Set(['F154', 'F155', 'F168', 'F162', 'F163']));
    for (const el of known) expect.soft(Number(el.raw), JSON.stringify(el)).toBeCloseTo(wanted(el)!, 6);
  });

  test('Enter before the search has answered adds the first that it finds', async ({ page }) => {
    await page.route(url => url.pathname === '/api/search', async route => { await new Promise(done => setTimeout(done, 400)); await route.continue(); });
    await open(page, '/performance');
    await add(page).click();
    await page.keyboard.type('vt');
    await page.keyboard.press('Enter');
    await chosen(page, 'SPY,QQQ,VT');
    await expect(field(page)).toHaveCount(0);
  });

  test('one is added by its symbol, with the keyboard alone', async ({ page }) => {
    await open(page, '/performance');
    await add(page).focus();
    await page.keyboard.press('Enter');
    await expect(field(page)).toBeFocused();
    await page.keyboard.type('v');
    await expect(page.getByRole('button', { name: /^NVDA/ }), 'more than one fits').toBeVisible();
    await page.keyboard.press('Enter');
    await chosen(page, 'SPY,QQQ,V');                                            // the symbol itself, not the first name with a v in it
    await expect(add(page)).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(away(page, 'V')).toBeFocused();
    await page.keyboard.press('Enter');
    await chosen(page, 'SPY,QQQ');
    await page.keyboard.press('Enter');
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveCount(0);
    await expect(add(page)).toBeFocused();
  });

  test('four are the most, and a fifth is refused in words', async ({ page }) => {
    await open(page, '/performance?bm=SPY,VT,KO,V');
    await add(page).click();
    await expect(page.locator('main [data-layer]')).toHaveText(FULL);
    await page.keyboard.press('Escape');
    await usual(page, 'Nasdaq 100 (QQQ)').click();
    await expect(page.getByText(FULL)).toBeVisible();
    expect(address(page, 'bm')).toBe('SPY,VT,KO,V');
    await expect(usual(page, 'Nasdaq 100 (QQQ)')).toHaveAttribute('aria-pressed', 'false');
    await away(page, 'KO').click();
    await expect(page.getByText(FULL)).toHaveCount(0);
    await usual(page, 'Nasdaq 100 (QQQ)').click();
    await chosen(page, 'SPY,QQQ,VT,V');
    await shown(page);
    expect(await raw(page, 'Same money in the index', '[data-fig="F162"]')).toHaveLength(4);
    await open(page, '/performance?bm=SPY,VT,KO,NOPE');
    await usual(page, 'Nasdaq 100 (QQQ)').click();
    await expect(page.getByText(`There is no price history for NOPE. ${FULL}`), 'both are said').toBeVisible();
  });

  test('a symbol without a price history is named, and the others stand', async ({ page }) => {
    await open(page, '/performance');
    await add(page).click();
    await field(page).fill('nope');
    await page.getByRole('button', { name: /^NOPE\s*as typed/ }).click();
    await expect(page.getByText('There is no price history for NOPE.')).toBeVisible();
    await shown(page);
    expect(await rows(page)).toHaveLength(7);
    expect(await raw(page, 'Same money in the index', '[data-fig="F162"]')).toHaveLength(2);
    await away(page, 'NOPE').click();
    await expect(page.getByText('There is no price history for NOPE.')).toHaveCount(0);
  });

  test('when the prices of an added one cannot be read the page says so, and the others stand', async ({ page }) => {
    await refuse(page);
    await open(page, '/performance?bm=SPY,VT');
    await expect(page.getByText('The benchmarks you added could not be read (The server is busy), so they are left out.')).toBeVisible();
    expect(await rows(page)).toEqual(['You', 'S&P 500 (SPY)', 'Against S&P 500 (SPY)', 'Total gain', 'S&P 500 gain, same money']);
    await away(page, 'VT').click();
    await expect(page.getByText(/could not be read/)).toHaveCount(0);
  });

  test('the list to add from stays inside the window at any width', async ({ page }) => {
    for (const bm of ['SPY,QQQ', 'SPY,QQQ,VT']) {
      await open(page, `/performance?bm=${bm}`);
      for (const width of [1440, 960, 800, 730, 390, 360]) {
        await page.setViewportSize({ width, height: 844 });
        await add(page).click();
        const box = (await page.locator('main [data-layer]').boundingBox())!;
        expect.soft(box.x, `${width} px, ${bm}: left`).toBeGreaterThanOrEqual(0);
        expect.soft(box.x + box.width, `${width} px, ${bm}: right`).toBeLessThanOrEqual(width);
        await page.keyboard.press('Escape');
      }
    }
  });
});

test('the finding is of the chosen period and method, with the figures of the table', async ({ page }) => {
  await open(page, '/performance');
  const say = part(page, 'The finding'), of = (bench: string, period: string, method: string) => `[data-period="${period}"][data-method="${method}"]${bench ? `[data-bench="${bench}"]` : ':not([data-bench])'}`;
  for (const [button, period, method, words] of [['1M', '1M', 'simple', /^Over the last month: you .+, the S&P 500 with the same money .+\.\s*Simple return · 1 month · 20 Apr 2026 to 20 May 2026$/],
    ['1Y', '1Y', 'money', /Money-weighted return, a year · 1 year ·/], ['6M', '6M', 'money', /Money-weighted return, not yet a full year · 6 months ·/], ['All', 'ALL', 'time', /^Since 15 Jan 2025: you [^,]+, the S&P 500 [+−][\d.]+%\.\s*Time-weighted return · all time ·/]] as const) {
    await group(page, 'Period').getByRole('button', { name: button, exact: true }).click();
    await group(page, 'How the return is measured').getByRole('button', { name: { simple: 'Simple', money: 'Money-weighted', time: 'Time-weighted' }[method], exact: true }).click();
    await expect(say).toHaveText(words);
    for (const bench of ['', 'SPY']) expect(await raw(page, 'The finding', of(bench, period, method)), `${button}, ${method}, ${bench}`).toEqual(await raw(page, 'Over each period', `[data-fig="F154"]${of(bench, period, method)}`));
  }
});

test('the period and the method leave alone what covers the whole history', async ({ page }) => {
  await open(page, '/performance');
  const whole = async () => Promise.all(['Same money in the index', 'By method', 'Where the total gain came from'].map(name => part(page, name).innerText())), before = await whole();
  await group(page, 'Period').getByRole('button', { name: '1M', exact: true }).click();
  await group(page, 'How the return is measured').getByRole('button', { name: 'Time-weighted', exact: true }).click();
  await expect(part(page, 'The finding')).toContainText('Time-weighted return · 1 month');
  expect(await whole()).toEqual(before);
});

test.describe('the period table', () => {
  test('marks the column of the chosen period, and its heading chooses another', async ({ page }) => {
    await open(page, '/performance');
    const marked = table(page).locator('thead [aria-current]'), dark = () => table(page).locator('tr').evaluateAll(all => [...new Set(all.map(tr => [...(tr as HTMLTableRowElement).cells].flatMap((cell, i) => cell.classList.contains('bg-raised') ? [i] : []).join()))]);
    await expect(marked).toHaveText(/^All/);
    expect(await dark(), 'the same one in every row').toEqual(['7']);
    await table(page).getByRole('button', { name: /^3M/ }).click();
    await expect.poll(() => address(page, 'r')).toBe('3M');
    await expect(marked).toHaveText(/^3M/);
    expect(await dark()).toEqual(['3']);
    await expect(group(page, 'Period').getByRole('button', { name: '3M', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('a period that is pointed at, or has the focus, is shaded in the chart from its first day on', async ({ page }) => {
    await open(page, '/performance');
    const shade = page.locator('main [data-shade]'), heading = (name: string) => table(page).getByRole('button', { name: new RegExp(`^${name}`) }), wide = async () => (await shade.boundingBox())!.width;
    await expect(page.locator('main canvas[data-fig="F161"]')).toBeVisible();
    await expect(shade).toHaveCount(0);
    await heading('1Y').hover();
    const year = await wide();
    await heading('3M').hover();
    expect((await wide()) / year, '89 days of 365').toBeCloseTo(89 / 365, 2);
    await heading('All').hover();
    expect(await wide()).toBeGreaterThan(year);
    await page.mouse.move(1, 1);
    await expect(shade).toHaveCount(0);
    await heading('3M').focus();
    expect((await wide()) / year).toBeCloseTo(89 / 365, 2);
    await page.locator('main h1, body').last().click({ position: { x: 1, y: 1 } });
    await expect(shade).toHaveCount(0);
    await open(page, '/performance', SHORT);
    await heading('1M').hover();
    await expect(shade).toHaveCount(1);
    await heading('1Y').hover();
    await expect(shade, 'it began before the first trade').toHaveCount(0);
  });

  test('says what a date and a line mean, and nothing of benchmarks when there are none', async ({ page }) => {
    await open(page, '/performance?m=money');
    const periods = part(page, 'Over each period'), daily = part(page, 'Day by day');
    await expect(periods).toContainText('A period counts from the close of the day under it, and All from the first entry. The lines that begin with Against');
    await expect(daily).toContainText('Each index is given the same money, in and out on the same days. The chart has the return over the whole stretch, and the table over it a rate a year');
    await open(page, '/performance?m=money&bm=none');
    await expect(periods).toContainText('All from the first entry. Over a year or longer');
    await expect(periods).not.toContainText('benchmark');
    await expect(daily).not.toContainText('index');
  });

  test('on the narrowest phone no figure lies under the names or over the edge', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    for (const r of ['ALL', '1Y', '3M', '1W']) {
      await open(page, `/performance?r=${r}`);
      await expect.poll(() => table(page).evaluate(el => {
        const strip = el.parentElement!.getBoundingClientRect(), names = el.querySelector('tbody th')!.getBoundingClientRect().right;
        return [...el.querySelectorAll('tbody td, thead th')].flatMap(cell => { const range = document.createRange(); range.selectNodeContents(cell); const { left, right, width } = range.getBoundingClientRect(); return width && right > names + 1 && left < strip.right - 1 && (left < names - 0.5 || right > strip.right + 0.5) ? [cell.textContent] : []; });
      }), r).toEqual([]);
    }
  });

  test('on a phone it scrolls beside the names, and the chosen period is always in sight and whole', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await open(page, '/performance');
    for (const name of ['1W', '1M', '3M', '6M', 'YTD', '1Y', 'All']) {
      await group(page, 'Period').getByRole('button', { name, exact: true }).click();
      await expect.poll(() => table(page).evaluate((el, name) => {
        const names = el.querySelector('tbody th')!.getBoundingClientRect(), head = [...el.querySelectorAll('thead th')].find(th => th.textContent!.startsWith(name) && th.querySelector('[aria-current]'))?.getBoundingClientRect(), strip = el.parentElement!.getBoundingClientRect();
        return !!head && Math.abs(names.left - strip.left) < 1 && head.left >= names.right - 1 && head.right <= strip.right + 1;
      }, name), name).toBe(true);
    }
  });

  test('a period that began before the first trade has dashes that say why, and so has the rate of a year under one year', async ({ page }) => {
    await open(page, '/performance?r=3M', SHORT);
    await expect(part(page, 'The finding')).toHaveText(/^Not enough history for the last three months\.\s*The first entry was on 11 Mar 2026, after this period starts\.$/);
    const mine = table(page).locator('tbody tr').first().locator('td');
    expect(await mine.allInnerTexts()).toEqual([expect.stringMatching(/%$/), expect.stringMatching(/%$/), '—', '—', '—', '—', expect.stringMatching(/%$/), '—']);
    for (const [column, why] of [[2, 'The first entry was on 11 Mar 2026, after this period starts.'], [7, 'Needs at least a year of history.']] as const) {
      await mine.nth(column).getByRole('button').click();
      await expect(page.getByText(why).filter({ visible: true }).last()).toBeVisible();
      await page.keyboard.press('Escape');
    }
    await expect(part(page, 'By method').getByRole('row', { name: /^Money-weighted, a year/ })).toContainText('Needs at least a year of history.');
  });
});

test.describe('where the total gain came from', () => {
  /** The bars from left to right in pixels, with the figure of their row. */
  const bars = (page: Page) => page.getByRole('table', { name: 'Where the total gain came from' }).locator('[data-step]').evaluateAll(all => all.map(bar => { const { left, right } = bar.getBoundingClientRect(), row = bar.closest('tr')!; return { name: row.cells[0].innerText, v: Number(row.querySelector<HTMLElement>('[data-raw]')!.dataset.raw), left, right, tint: (bar as HTMLElement).dataset.tint }; }));
  for (const [p, names] of [['Total', ['Realized gain', 'Unrealized gain from prices', 'Unrealized gain from currency', 'Income', 'Currency gain on cash', 'Account fees, taken off', 'Total gain']], ['Quality', ['Realized gain', 'Unrealized gain from prices', 'Unrealized gain from currency', 'Income', 'Total gain']]] as const)
    test(`the bars of ${p} go on from each other and end at the total`, async ({ page }) => {
      await open(page, `/performance?p=${p}`);
      const all = await bars(page), whole = all.at(-1)!, value = (b: typeof whole) => b.name.startsWith('Account fees') ? -b.v : b.v;
      expect(all.map(b => b.name)).toEqual(names);
      expect(all.slice(0, -1).reduce((sum, b) => sum + value(b), 0)).toBeCloseTo(whole.v, 6);
      let at = all[0].left;                                                     // nothing: this fixture begins with a gain
      for (const b of all.slice(0, -1)) {
        const [from, to] = value(b) > 0 ? [b.left, b.right] : [b.right, b.left];
        expect.soft(Math.abs(from - at), `${b.name} begins where the one before ended`).toBeLessThan(2.5);      // the least a bar is drawn is 2 px
        at = to;
      }
      expect(Math.abs(whole.right - at)).toBeLessThan(2.5);
      expect(Math.abs(whole.left - all[0].left)).toBeLessThan(1);
      expect(all.map(b => b.tint)).toEqual(all.map(b => b.name.startsWith('Account fees') ? undefined : b.v > 0 ? 'up' : 'down'));
    });

  test('what is no part of the sum stands under it, without a bar', async ({ page }) => {
    await open(page, '/performance');
    const under = page.getByRole('table', { name: 'Where the total gain came from' }).locator('tbody').last();
    expect(await under.locator('th').allInnerTexts()).toEqual(['Unrealized gain, prices and currency together', 'Fees on trades, already in the gains', 'Dividends not recorded, not counted']);
    await expect(under.locator('[data-step]')).toHaveCount(0);
    await expect(under.locator('tr').last()).toContainText('est.');
  });
});

test('on a phone the way to the Year in review has the height of a finger', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await open(page, '/performance');
  expect((await page.getByRole('link', { name: /^Year in review/ }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('where cash is kept, the return of the holdings alone stands beside the one with cash', async ({ page }) => {
  for (const [p, count] of [['Total', 1], ['Quality', 1]] as const) {
    await open(page, `/performance?p=${p}`);
    await expect(part(page, 'By method').getByRole('rowheader', { name: /^Time-weighted, holdings alone/ }), p).toHaveCount(count);
  }
  await expect(part(page, 'The finding')).toContainText('Quality +');
  expect((await rows(page))[0]).toBe('Quality');
});
