// The page of the holdings: a table in six sets of columns, bars and a map (docs/vaultchart/spec.md, 8.5). Its figures are checked in registry.spec.ts and figures.spec.ts.
import { readFileSync } from 'node:fs';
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

test.describe('every form of the page', () => sound([...SETS.map(set => `/holdings?cols=${set}`), '/holdings?view=bars&r=1Y', '/holdings?view=map&r=1Y', '/holdings?view=pie']));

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

test.describe('the pie', () => {
  const PIE = '/holdings?view=pie', labels = (page: Page) => page.getByRole('list', { name: 'Holdings by value' }).getByRole('listitem');

  test('has a label with the ticker and the share for every slice, and offers no period', async ({ page }) => {
    await open(page, PIE);
    const said = await labels(page).evaluateAll(all => all.map(li => ({ id: li.dataset.key, text: (li as HTMLElement).innerText, share: Number(li.querySelector<HTMLElement>('[data-fig="F021"]')!.dataset.raw) })));
    const slices = await page.getByRole('group', { name: 'Ring: holdings by value' }).locator('path[data-key]').evaluateAll(all => all.map(el => (el as SVGElement).dataset.key));
    expect(said.map(l => l.id)).toEqual(slices);
    expect(said.map(l => l.share)).toEqual(down(said.map(l => l.share)));
    expect(Math.abs(said.reduce((sum, l) => sum + l.share, 0) - 1)).toBeLessThan(1e-6);
    for (const { id, text } of said) { expect.soft(text).toContain(id!.replace(/\.BK(FUND)?$/, '')); expect.soft(text).toMatch(/\d\.\d%/); }
    await expect(page.getByRole('group', { name: 'Period', exact: true })).toHaveCount(0);
  });

  test('no label is cut, lies on another or on the ring, at any width', async ({ page }) => {
    for (const width of [1440, 800, 390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      await open(page, PIE);
      const boxes = await labels(page).evaluateAll(all => all.map(li => { const { left, right, top, bottom } = li.getBoundingClientRect(), ticker = li.querySelector('b')!; return { left, right, top, bottom, cut: ticker.scrollWidth > ticker.clientWidth + 1 && getComputedStyle(ticker).display !== 'inline' || li.firstElementChild!.scrollHeight > li.clientHeight + 1 }; }));
      const ring = (await page.getByRole('group', { name: 'Ring: holdings by value' }).boundingBox())!;
      expect.soft(ring.width, `${width} px`).toBeGreaterThan(90);
      expect.soft(boxes.filter(b => b.cut), `${width} px: cut`).toEqual([]);
      const meet = (a: typeof boxes[number], b: { left: number; right: number; top: number; bottom: number }) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      expect.soft(boxes.filter((a, i) => boxes.slice(i + 1).some(b => meet(a, b)) || meet(a, { left: ring.x, right: ring.x + ring.width, top: ring.y, bottom: ring.y + ring.height })), `${width} px: on another`).toEqual([]);
    }
  });

  test('a label has the logo of its company, and the first letter where there is none', async ({ page }) => {
    await page.route(url => url.pathname === '/api/logo' && url.searchParams.get('symbol') === 'KO', route => route.fulfill({ status: 404, json: { error: 'No logo' } }));
    await open(page, PIE);
    const label = (id: string) => page.locator(`main li[data-key="${id}"]`);
    await expect.poll(() => label('AAPL').locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
    for (const [id, letter] of [['KO', 'K'], ['DEMOEQ.BKFUND', 'D']]) { await expect(label(id).getByText(letter, { exact: true })).toBeVisible(); await expect(label(id).locator('img')).toHaveCount(0); }
    await expect(label('Cash').locator('img')).toHaveCount(0);
  });

  test('is saved as a picture with every ticker, share and logo in it, from a phone as well', async ({ page }) => {
    await page.addInitScript(() => {
      const drawn: string[] = [], proto = CanvasRenderingContext2D.prototype, fill = proto.fillText, image = proto.drawImage;
      Object.assign(window, { drawn });
      proto.fillText = function (text, x, y) { drawn.push(text); return fill.call(this, text, x, y); };
      proto.drawImage = function (this: CanvasRenderingContext2D, ...all: unknown[]) { drawn.push('a logo'); return (image as (...all: unknown[]) => void).apply(this, all); } as typeof image;
    });
    for (const size of [{ width: 1440, height: 900 }, PHONE]) {
      await page.setViewportSize(size);
      await open(page, PIE);
      const said = await labels(page).evaluateAll(all => all.map(li => [li.querySelector('b')!.textContent, li.querySelector('[data-fig]')!.textContent])), logos = await labels(page).locator('img').count();
      const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save as image' }).click()]), png = readFileSync(await file.path());
      expect(file.suggestedFilename()).toMatch(/^holdings-\d{4}-\d\d-\d\d\.png$/);
      expect(png.subarray(1, 4).toString()).toBe('PNG');
      expect(png.readUInt32BE(16), 'its width').toBe(2400);
      const drawn = await page.evaluate(() => (window as unknown as { drawn: string[] }).drawn);
      for (const text of said.flat()) expect.soft(drawn).toContain(text);
      expect.soft(logos).toBeGreaterThan(3);
      expect.soft(drawn.filter(d => d === 'a logo')).toHaveLength(logos);
    }
    await open(page, '/holdings?view=map');
    await expect(page.getByRole('button', { name: 'Save as image' })).toHaveCount(0);
  });

  test('a label and a slice open the holding, and the cash opens nothing', async ({ page }) => {
    await open(page, PIE);
    await expect(labels(page).filter({ hasText: 'Cash' }).getByRole('link')).toHaveCount(0);
    await labels(page).getByRole('link', { name: /^NVDA/ }).click();
    await isOpen(page, 'NVDA');
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    const ring = (await page.getByRole('group', { name: 'Ring: holdings by value' }).boundingBox())!;
    await page.mouse.click(ring.x + ring.width * 0.62, ring.y + ring.height * 0.1);      // just right of the top: the largest
    await isOpen(page, 'AAPL');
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
  for (const view of ['table', 'bars', 'map', 'pie']) { await open(page, `/holdings?view=${view}&r=1Y`, SHORT); await expect(page.locator('main')).not.toContainText(/NaN|undefined/); }
});
