// The page of the holdings: a table in six sets of columns, bars and a map (docs/vaultchart/spec.md, 8.5). Its figures are checked in registry.spec.ts and figures.spec.ts.
import type { Page } from '@playwright/test';
import { SHORT, expect, open, shown, test } from './support';
import { sound } from './sound';

const PHONE = { width: 390, height: 844 }, SETS = ['overview', 'cost', 'gain', 'price', 'detail', 'valuation'];
const table = (page: Page) => page.getByRole('table', { name: 'Holdings' }), heading = (page: Page, name: string) => table(page).getByRole('button', { name: new RegExp(`^${name}\\b`) });
const panel = (page: Page) => page.locator('[data-panel]');
const order = (page: Page) => table(page).locator('tbody tr').evaluateAll(all => all.map(tr => (tr as HTMLElement).dataset.key));
const values = (page: Page, id: string, part?: string) => table(page).locator(`tbody [data-fig="${id}"]${part ? `[data-part="${part}"]` : ''}`).evaluateAll(all => all.map(el => Number((el as HTMLElement).dataset.raw)));
const down = (values: number[]) => [...values].sort((a, b) => b - a), address = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);
const isOpen = async (page: Page, ticker: string) => { await expect.poll(() => new URL(page.url()).pathname).toBe('/h/' + ticker); await expect(panel(page)).toHaveCount(1); };

test.describe('every form of the page', () => sound([...SETS.map(set => `/holdings?cols=${set}`), '/holdings?view=bars&r=1Y', '/holdings?view=map&r=1Y']));

test.describe('the table', () => {
  test('is in order of value at first, the cash among the holdings, and the totals under them', async ({ page }) => {
    await open(page, '/holdings');
    const seen = await values(page, 'F028');
    expect(seen).toEqual(down(seen));
    expect(await order(page)).toContain('Cash');
    await expect(table(page).locator('tfoot tr')).toHaveCount(1);
    await expect(table(page).getByRole('columnheader', { name: 'Value' })).toHaveAttribute('aria-sort', 'descending');
  });

  test('each line of a heading sorts by its own figure, and a second click turns the order round', async ({ page }) => {
    await open(page, '/holdings?cols=detail');
    await heading(page, 'Unrealized gain').click();
    expect(await values(page, 'F027')).toEqual(down(await values(page, 'F027')));
    await table(page).getByRole('columnheader', { name: /^Unrealized gain/ }).getByRole('button', { name: /^%/ }).click();
    expect(address(page, 'sort')).toBe('-upct');
    expect(await values(page, 'F025')).toEqual(down(await values(page, 'F025')));
    await table(page).getByRole('columnheader', { name: /^Unrealized gain/ }).getByRole('button', { name: /^%/ }).click();
    expect(address(page, 'sort')).toBe('upct');
    expect(await values(page, 'F025')).toEqual(down(await values(page, 'F025')).reverse());
    expect((await order(page)).at(-1), 'what has no such figure stands last either way').toBe('Cash');
  });

  test('every set of columns is in order of size at first, which a phone can turn round', async ({ page }) => {
    for (const set of SETS) {
      await open(page, `/holdings?cols=${set}`);
      await expect.soft(table(page).locator('thead [aria-sort="descending"]'), set).toHaveCount(1);
      const largest = await order(page);
      expect.soft(largest[0], set).toBe('AAPL');
      await page.setViewportSize(PHONE);
      await page.getByRole('button', { name: 'Turn the order round' }).click();
      expect.soft(await order(page), `${set}, turned`).toEqual(largest.toReversed());
      await page.getByRole('button', { name: 'Turn the order round' }).click();      // the order is kept for the next set
      await page.setViewportSize({ width: 1440, height: 900 });
    }
  });

  test('its totals say that they are of what is held now', async ({ page }) => {
    for (const [p, words] of [['Total', 'What was sold completely is in the total gain on Performance, and so are the currency gain on cash and the fees of the account.'], ['Quality', 'What was sold completely is in the total gain on Performance.']]) {
      await open(page, `/holdings?p=${p}&cols=gain`);
      await expect(table(page).locator('tfoot th')).toHaveText('Total held now');
      await expect(page.locator('main')).toContainText(words);
    }
  });

  test('a holding that nobody has a price for says at what it counts, in every view', async ({ page }) => {
    for (const path of ['/holdings', '/holdings?view=bars&r=ALL', '/performance/purchases']) { await open(page, path, SHORT); await expect.soft(page.locator('main'), path).toContainText('at the price of your last trade'); }
  });

  test('names sort from A to Z first, and an order that these columns do not have is the usual one until they do', async ({ page }) => {
    await open(page, '/holdings');
    await heading(page, 'Holding').click();
    const names = (await order(page)) as string[];
    expect(names).toEqual([...names].sort());
    await page.goto(page.url().replace('sort=ticker', 'sort=-day'));
    await shown(page);
    expect(await values(page, 'F028')).toEqual(down(await values(page, 'F028')));
    await page.getByRole('group', { name: 'Columns' }).getByRole('button', { name: 'Detail' }).click();
    expect(await values(page, 'F026')).toEqual(down(await values(page, 'F026')));
  });

  test('opens a holding from its name and from anywhere in its row, but not from the cash', async ({ page }) => {
    await open(page, '/holdings');
    await table(page).locator('tr[data-key="Cash"]').click();
    expect(new URL(page.url()).pathname).toBe('/holdings');
    await table(page).locator('tr[data-key="KO"] td').nth(1).click();
    await isOpen(page, 'KO');
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await table(page).getByRole('link', { name: 'VT', exact: true }).press('Enter');
    await isOpen(page, 'VT');
  });

  test('has cash only when the Total is shown, and then the weights and the values add up with it', async ({ page }) => {
    for (const [p, cash] of [['Total', true], ['Quality', false]] as const) {
      await open(page, `/holdings?p=${p}&cols=cost`);
      expect((await order(page)).includes('Cash'), p).toBe(cash);
      for (const id of ['F021', 'F028', 'F030', 'F032']) {
        const sum = (await values(page, id)).reduce((a, b) => a + b, 0), total = Number(await table(page).locator(`tfoot [data-fig="${id}"]`).getAttribute('data-raw'));
        expect.soft(Math.abs(sum - total) < 1e-6 * Math.max(1, total), `${p}, ${id}: ${sum} and ${total}`).toBe(true);
      }
    }
  });

  test('where it scrolls sideways the names are lit with their row, and fade what lies under them', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 900 });
    await open(page, '/holdings?cols=detail');
    const strip = page.getByRole('group', { name: 'Holdings' }), row = table(page).locator('tr[data-key="KO"]'), paint = () => row.evaluate(tr => [tr, tr.querySelector('th')!].map(el => getComputedStyle(el).backgroundColor));
    await expect(strip).not.toHaveAttribute('data-past');
    await strip.evaluate(el => { el.scrollLeft = 100; });
    await expect(strip).toHaveAttribute('data-past', 'true');
    await row.hover();
    await expect.poll(async () => new Set(await paint()).size).toBe(1);
  });

  test('where it is wider than the window it scrolls by itself, with the names and the heading in sight', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 500 });
    await open(page, '/holdings?cols=detail');
    const strip = page.getByRole('group', { name: 'Holdings' });
    await strip.focus();
    await strip.evaluate(el => { el.scrollLeft = 300; el.scrollTop = 200; });
    const at = await strip.evaluate(el => { const box = el.getBoundingClientRect(), name = el.querySelector('tbody th')!.getBoundingClientRect(), head = el.querySelector('thead th:nth-child(6)')!.getBoundingClientRect(); return { left: name.left - box.left, top: head.top - box.top }; });
    expect(Math.abs(at.left)).toBeLessThan(1);
    expect(Math.abs(at.top)).toBeLessThan(1);
  });

  test('its heading stays under the navbar while the page scrolls', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 420 });
    await open(page, '/holdings');
    await page.evaluate(() => scrollTo(0, 300));
    const [head, bar] = [await table(page).locator('thead th').nth(2).boundingBox(), await page.locator('header').first().boundingBox()];
    expect(Math.abs(head!.y - (bar!.y + bar!.height))).toBeLessThan(2);
  });

  test('on a phone it is a list of cards, put in order above it', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await open(page, '/holdings?cols=gain');
    await page.getByRole('combobox', { name: 'Order' }).selectOption({ label: 'Total gain' });
    expect(await values(page, 'F035')).toEqual(down(await values(page, 'F035')));
    await page.getByRole('button', { name: 'Turn the order round' }).click();
    expect(await values(page, 'F035')).toEqual(down(await values(page, 'F035')).reverse());
    for (const name of ['Realized gain', 'Unrealized gain', 'Total gain']) await expect(table(page).locator('tr[data-key="Cash"]'), 'no name without a figure').not.toContainText(name, { useInnerText: true });
    await expect(table(page).locator('tr[data-key="KO"]')).toContainText('Realized gain', { useInnerText: true });
  });

  test('in a card the name of a figure can be read while the reason of its dash is open', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await open(page, '/holdings?cols=valuation');
    const dash = table(page).locator('tr[data-key="VT"]').getByRole('button').first();
    await dash.click();
    await expect(dash).toHaveAttribute('aria-expanded', 'true');
    const { name, ground, high } = await dash.evaluate(el => {
      const css = getComputedStyle(el), at = el.getBoundingClientRect(), inside = css.backgroundClip === 'content-box' ? parseFloat(css.paddingTop) : 0;
      return { name: el.closest('td')!.firstElementChild!.getBoundingClientRect().bottom, ground: at.top + inside, high: at.height };
    });
    expect(ground).toBeGreaterThanOrEqual(name);
    expect(high).toBeGreaterThanOrEqual(44);
  });

  test('the file has the day of its figures in its name', async ({ page }) => {
    await open(page, '/holdings');
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
    expect(file.suggestedFilename()).toMatch(/^positions-\d{4}-\d\d-\d\d\.csv$/);
  });
});

test.describe('the bars and the map', () => {
  test('the bars are as long as what they stand for, to the right for a gain and to the left for a loss', async ({ page }) => {
    await open(page, '/holdings?view=bars&r=3M');
    for (const [measure, id] of [['Gain', 'F017'], ['Simple return', 'F018']]) {
      await page.getByRole('columnheader', { name: measure }).getByRole('button').click();
      await expect(page.getByRole('columnheader', { name: measure })).toHaveAttribute('aria-sort', 'descending');
      const rows = await page.locator('table tbody tr').evaluateAll((all, id) => all.map(tr => { const bar = tr.querySelector('[data-tint]')!.getBoundingClientRect(), line = tr.querySelector('i')!.getBoundingClientRect(); return { v: Number((tr.querySelector(`[data-fig="${id}"]`) as HTMLElement).dataset.raw), width: bar.width, right: bar.left >= line.left - 1 }; }), id);
      expect(rows.map(r => r.v)).toEqual(down(rows.map(r => r.v)));
      const per = rows[0].width / rows[0].v;
      for (const { v, width, right } of rows) { expect.soft(Math.abs(width - Math.abs(v) * per), `${measure} ${v}`).toBeLessThan(2.1); expect.soft(right).toBe(v > 0); }
    }
  });

  test('a tile is as large as its share, says it, and opens its holding', async ({ page }) => {
    await open(page, '/holdings?view=map&r=1Y');
    const map = page.getByRole('list', { name: /^Holdings by value/ }), tiles = await map.locator('[data-tile]').evaluateAll(all => all.map(li => ({ id: (li as HTMLElement).dataset.tile, area: (li.clientWidth + 2) * (li.clientHeight + 2), says: li.firstElementChild!.getAttribute('aria-label')! })));
    const all = tiles.reduce((sum, t) => sum + t.area, 0);
    for (const { id, area, says } of tiles) expect.soft(Math.abs(area / all - Number(says.match(/: ([\d.]+)%/)![1]) / 100), `${id}: ${says}`).toBeLessThan(0.004);
    await map.getByRole('link', { name: /^NVDA: / }).click();
    await isOpen(page, 'NVDA');
  });

  test('a ticker on the map is whole or not there at all, so that no holding looks like another', async ({ page }) => {
    for (const path of ['/holdings?view=map', '/holdings/allocation?by=holding']) {
      await open(page, path);
      const tiles = page.locator('[data-tile] a');
      for (const width of [1440, 800, 430, 414, 390, 375, 360]) {
        await page.setViewportSize({ width, height: 844 });
        await shown(page);
        expect.soft(await tiles.locator('span:first-child').evaluateAll(all => all.filter(el => el.scrollWidth > el.clientWidth).map(el => el.textContent)), `${path} at ${width} px`).toEqual([]);
        expect.soft(await tiles.evaluateAll(all => all.filter(el => el.textContent && !el.textContent.startsWith(el.getAttribute('aria-label')!.split(':')[0])).length), 'no figure without its name').toBe(0);
        if (width === 390) await expect.soft(tiles.filter({ hasText: /^(AAPL80|TSLA)/ }), path).toHaveCount(2);
      }
    }
  });

  test('on a phone each row of the bars has the height of a finger', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await open(page, '/holdings?view=bars&r=1Y');
    const high = await page.locator('main tbody tr').evaluateAll(all => all.map(tr => tr.getBoundingClientRect().height));
    expect(high.length).toBeGreaterThan(5);
    expect(Math.min(...high)).toBeGreaterThanOrEqual(44);
  });

  test('keep the view and the period when the page is opened again', async ({ page }) => {
    await open(page, '/holdings?view=map&r=6M');
    await open(page, '/holdings');
    expect([address(page, 'view'), address(page, 'r')]).toEqual(['map', '6M']);
  });
});

test('a portfolio in which nothing is held now says so', async ({ page }) => {
  await page.route(url => url.pathname === '/api/portfolio', async route => { const answer = await route.fetch(), json = await answer.json(); await route.fulfill({ response: answer, json: { ...json, holdings: [] } }); });
  await open(page, '/holdings');
  await expect(page.locator('main')).toContainText('Nothing is held now.');
  await page.getByRole('link', { name: 'Open what was sold' }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/holdings/closed');
});
test('it works for an owner with a short history', async ({ page }) => {
  for (const view of ['table', 'bars', 'map']) { await open(page, `/holdings?view=${view}&r=1Y`, SHORT); await expect(page.locator('main')).not.toContainText(/NaN|undefined/); }
});
