// Allocation: a measure and a grouping, drawn as a map, a ring and a list, and what a group holds; how concentrated it all is; how the holdings move together (docs/vaultchart/spec.md, 8.5).
import type { Page } from '@playwright/test';
import { check } from './figures';
import { sound } from './sound';
import { SHORT, expect, open, shown, take, test } from './support';

const PHONE = { width: 390, height: 844 }, PATH = '/holdings/allocation';
const MEASURES = [['value', 'Value'], ['cost', 'Cost'], ['gain', 'Unrealized gain'], ['loss', 'Unrealized loss']] as const;
const GROUPINGS = [['sector', 'Sector'], ['holding', 'Holding'], ['industry', 'Industry'], ['country', 'Country'], ['kind', 'Type'], ['currency', 'Currency'], ['broker', 'Broker']] as const;
const map = (page: Page) => page.getByRole('list', { name: /^Map: / }), ring = (page: Page) => page.getByRole('group', { name: /^Ring: / }), list = (page: Page) => page.locator('main [data-main]').getByRole('table');
const trail = (page: Page) => page.getByRole('navigation', { name: 'Where you are' }), said = (page: Page, key: string) => new URL(page.url()).searchParams.get(key), entries = (page: Page) => page.evaluate(() => history.length);
const group = (page: Page, id: string) => list(page).locator(`tbody tr[data-key="${id}"]`), slice = (page: Page, id: string) => ring(page).locator(`path[data-key="${id}"]`), tile = (page: Page, id: string) => map(page).locator(`li[data-tile="${id}"]`);
const rows = (page: Page) => list(page).locator('tbody tr').evaluateAll(all => all.map(tr => (tr as HTMLElement).dataset.key!));
/** The rows that a figure stands for in the list, in its order. */
const inList = (page: Page, id: string) => list(page).locator(`tbody [data-fig="${id}"]`).evaluateAll(all => all.map(el => (el as HTMLElement).dataset.row));
const isOpen = async (page: Page, name: string, holdings: string[]) => { await expect(trail(page)).toContainText(name); await expect.poll(() => rows(page)).toEqual(holdings); };
const TECHNOLOGY = ['AAPL', 'AAPL80.BK', 'NVDA'];

// In two halves, as one test has a minute for all of its addresses.
test.describe('every measure and grouping it can show', () => sound([PATH, `${PATH}?by=holding`, `${PATH}?view=gain&by=country`, `${PATH}?view=loss&by=currency`]));
test.describe('every other form of the page', () => sound([`${PATH}?by=industry&path=${encodeURIComponent('Consumer Electronics')}`, `${PATH}?by=broker&p=Quality`, `${PATH}?view=gain&p=Bitcoin`]));

test('every measure by every grouping has its own figures, and the heading says both', async ({ page }) => {
  test.slow();
  await open(page, PATH);
  for (const [view, measure] of MEASURES) {
    await take(page, ['choose', 'Show', measure]);
    for (const [by, word] of GROUPINGS) {
      await take(page, ['choose', 'Group by', word]);
      await expect(page.getByRole('heading', { name: `${measure} by ${word.toLowerCase()}`, exact: true })).toBeVisible();
      const { wrong, all } = await check(page), ids = by === 'holding' ? ['F335', 'F118'] : ['F121', 'F122'], own = all.filter(f => ids.includes(f.id));
      expect.soft(wrong, `${measure} by ${word}`).toEqual([]);
      expect.soft(new Set(own.map(f => f.part)), `${measure} by ${word}`).toEqual(new Set([view]));
      if (by !== 'holding') expect.soft(new Set(own.map(f => f.view)), `${measure} by ${word}`).toEqual(new Set([by]));
      const shown = await rows(page);
      expect.soft(await inList(page, ids[0]), 'an amount in each row').toEqual(shown);
      expect.soft(await inList(page, ids[1]), 'and a share').toEqual(shown);
    }
  }
});

test('what is in a group has its own figures for every grouping, under them those of the group', async ({ page }) => {
  test.slow();
  for (const [by] of GROUPINGS.filter(([by]) => by !== 'holding')) {
    await open(page, `${PATH}?by=${by}`);
    const ids = await rows(page);
    for (const id of new Set([ids[0], ids[1], ids.at(-1)!])) {      // the largest two and the smallest: each group is worked out in the same way
      await open(page, `${PATH}?by=${by}&path=${encodeURIComponent(id)}`);
      const { wrong, all } = await check(page), of = (fig: string) => all.filter(f => f.id === fig);
      expect.soft(wrong, `${by}, ${id}`).toEqual([]);
      expect.soft(await inList(page, 'F336'), `${by}, ${id}`).toEqual((await rows(page)).map(ticker => `${id}|${ticker}`));
      const parts = await list(page).locator('tbody [data-fig="F336"]').evaluateAll(all => all.map(el => Number((el as HTMLElement).dataset.raw)));
      expect.soft(of('F121').map(f => f.row), `${by}, ${id}`).toEqual([id]);
      expect.soft(Math.abs(parts.reduce((sum, v) => sum + v, 0) - Number(of('F121')[0].raw)), `${by}, ${id}: the parts add up to the group`).toBeLessThan(1e-6);
    }
  }
});

test.describe('the map, the ring and the list', () => {
  test('a tile is as large as its share and a slice as long', async ({ page }) => {
    for (const path of ['', '?view=gain&by=holding', '?path=Technology']) {
      await open(page, PATH + path);
      const tiles = await map(page).locator('[data-tile]').evaluateAll(all => all.map(li => ({ id: (li as HTMLElement).dataset.tile, area: (li.clientWidth + 2) * (li.clientHeight + 2), share: Number((li.firstElementChild as HTMLElement).dataset.raw) })));
      const area = tiles.reduce((sum, t) => sum + t.area, 0), whole = tiles.reduce((sum, t) => sum + t.share, 0);
      expect(tiles.length).toBeGreaterThan(2);
      for (const t of tiles) expect.soft(Math.abs(t.area / area - t.share / whole), `${path} ${t.id}`).toBeLessThan(0.005);
      const slices = await ring(page).locator('path[data-key]').evaluateAll(all => all.map(el => ({ long: (el as SVGPathElement).getTotalLength(), share: Number((el as SVGElement).dataset.raw) })));
      const per = (slices[0].long - slices.at(-1)!.long) / (slices[0].share - slices.at(-1)!.share);      // the two straight sides are as long for every slice
      for (const s of slices) expect.soft(Math.abs(s.long - slices[0].long - (s.share - slices[0].share) * per), path).toBeLessThan(0.5);
    }
  });

  test('a group has one colour in all three, and keeps it when the measure changes', async ({ page }) => {
    const colours = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll<HTMLElement>('main [data-main] tbody tr')].map(tr => {
      const id = tr.dataset.key!, at = (what: string) => document.querySelector(`${what}[data-${what === 'li' ? 'tile' : 'key'}="${CSS.escape(id)}"]`)!;
      return [id, [getComputedStyle(tr.querySelector('i')!).backgroundColor, getComputedStyle(at('path')).fill, getComputedStyle(at('li').firstElementChild!).boxShadow.match(/^rgba?\([^)]*\)/)?.[0] ?? '']];
    })));
    await open(page, PATH);
    const value = await colours(), named = Object.entries(value).filter(([id]) => id !== 'Cash');
    expect(named.length).toBe(6);
    for (const [id, of] of named) expect.soft(new Set(of).size, `${id}: ${of}`).toBe(1);
    expect(new Set(named.map(([, [colour]]) => colour)).size, 'and no two have the same').toBe(6);
    for (const measure of ['Cost', 'Unrealized gain', 'Unrealized loss']) {
      await take(page, ['choose', 'Show', measure]);
      for (const [id, of] of Object.entries(await colours())) expect.soft(of, `${measure}: ${id}`).toEqual(value[id]);
    }
  });

  test('the cash is hatched and opens nothing', async ({ page }) => {
    for (const [by, id] of [['sector', 'Cash'], ['currency', 'THB + USD'], ['holding', 'Cash']]) {
      await open(page, `${PATH}?by=${by}`);
      expect.soft(await tile(page, id).locator('> *').evaluate(el => getComputedStyle(el).backgroundImage), by).toContain('repeating-linear-gradient');
      expect.soft(await group(page, id).locator('i').evaluate(el => getComputedStyle(el).backgroundImage), by).toContain('repeating-linear-gradient');
      await expect.soft(group(page, id)).toContainText('Cash');
      await expect.soft(tile(page, id).locator('a, button').or(group(page, id).locator('a, button')), by).toHaveCount(0);
      const before = page.url();
      await group(page, id).click();
      await tile(page, id).click();
      expect.soft(page.url(), by).toBe(before);
    }
    await open(page, `${PATH}?by=sector`);
    expect(await slice(page, 'Cash').getAttribute('fill')).toMatch(/^url\(#/);
  });

  test('there is a ring for eight groups or fewer, and always a list', async ({ page }) => {
    for (const [query, groups] of [['by=industry', 8], ['by=holding', 10], ['by=holding&view=gain', 6], ['by=currency&view=loss', 1]] as const) {
      await open(page, `${PATH}?${query}`);
      expect.soft((await rows(page)).length, query).toBe(groups);
      await expect.soft(map(page).locator('[data-tile]'), query).toHaveCount(groups);
      await expect.soft(ring(page), query).toHaveCount(groups > 8 ? 0 : 1);
    }
  });

  test('what the pointer or the focus is on is marked in the two others as well', async ({ page }) => {
    await open(page, PATH);
    const near = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main [data-near]')].map(el => `${el.localName} ${el.dataset.tile ?? el.dataset.key}`));
    await group(page, 'ETFs').hover();
    expect(await near()).toEqual(['li ETFs', 'path ETFs', 'tr ETFs']);
    await tile(page, 'Crypto').hover();
    expect(await near()).toEqual(['li Crypto', 'path Crypto', 'tr Crypto']);
    expect(await slice(page, 'ETFs').evaluate(el => getComputedStyle(el).opacity)).toBe('0.3');
    await page.mouse.move(5, 5);
    expect(await near()).toEqual([]);
    await group(page, 'US stocks').getByRole('button').focus();
    expect(await near()).toEqual(['li US stocks', 'path US stocks', 'tr US stocks']);
  });
});

test.describe('a group opens in place', () => {
  test('from its tile, its slice and anywhere in its row, each time as a step that Back undoes', async ({ page }) => {
    await open(page, PATH);
    const usual = await rows(page), count = await entries(page), address = page.url();
    for (const [i, press] of [() => tile(page, 'Technology').getByRole('button').click(), async () => { const box = (await slice(page, 'Technology').boundingBox())!; await page.mouse.click(box.x + box.width - 8, box.y + box.height * 0.6); }, () => group(page, 'Technology').getByText('฿172,480').click(), () => group(page, 'Technology').getByRole('button', { name: 'Technology', exact: true }).click()].entries()) {
      await press();
      await isOpen(page, 'Technology', TECHNOLOGY);
      expect(said(page, 'path')).toBe('Technology');
      await expect(map(page).getByRole('link')).toHaveCount(3);
      expect.soft(await entries(page), `way ${i + 1}`).toBe(count + 1);
      await page.goBack();
      await expect(page).toHaveURL(address);
      await expect.poll(() => rows(page)).toEqual(usual);
    }
    await expect(trail(page).getByRole('button')).toHaveCount(0);
    await expect(trail(page)).toHaveText('All sectors');
  });

  test('its trail leads back to all of them, and a holding in it opens the holding', async ({ page }) => {
    await open(page, `${PATH}?by=country&path=${encodeURIComponent('United States')}`);
    await expect(trail(page)).toHaveText(/^All countries\s*›\s*United States$/);
    await tile(page, 'NVDA').getByRole('link').click();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/h/NVDA');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-panel]')).toHaveCount(0);
    await expect(tile(page, 'NVDA').getByRole('link'), 'the focus is back where it was').toBeFocused();
    await isOpen(page, 'United States', ['AAPL', 'AAPL80.BK', 'NVDA', 'TSLA']);
    await group(page, 'TSLA').locator('td').first().click();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/h/TSLA');
    await page.keyboard.press('Escape');
    await expect(group(page, 'TSLA'), 'and on the row that was pressed').toBeFocused();
    await trail(page).getByRole('button', { name: 'All countries' }).click();
    await expect.poll(() => said(page, 'path')).toBe(null);
    expect((await rows(page)).length).toBe(4);
  });

  test('with the keyboard, and the focus is never lost', async ({ page }) => {
    await open(page, PATH);
    const back = trail(page).getByRole('button', { name: 'All sectors' });
    await tile(page, 'Technology').getByRole('button').press('Enter');
    await isOpen(page, 'Technology', TECHNOLOGY);
    await expect(back).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(group(page, 'Technology').getByRole('button')).toBeFocused();
    await page.keyboard.press('Escape');
    await page.locator('body').evaluate(() => (document.activeElement as HTMLElement).blur());
    for (let i = 0; i < 3; i++) await page.keyboard.press('j');      // Technology, the cash, ETFs
    await page.keyboard.press('Enter');
    await isOpen(page, 'ETFs', ['VT']);
    await page.goBack();
    await expect(group(page, 'ETFs').getByRole('button')).toBeFocused();
    await page.keyboard.press('k');
    await page.keyboard.press('Enter');      // on the cash
    expect(said(page, 'path')).toBe(null);
  });

  test('it stays open for another measure, and closes with another grouping or portfolio', async ({ page }) => {
    await open(page, `${PATH}?path=Technology`);
    await take(page, ['choose', 'Show', 'Unrealized gain']);
    await isOpen(page, 'Technology', ['AAPL', 'NVDA', 'AAPL80.BK']);
    await take(page, ['choose', 'Group by', 'Type']);
    expect(said(page, 'path')).toBe(null);
    await expect(trail(page)).toHaveText('All types');
    await open(page, `${PATH}?view=value&by=sector&path=Technology`);
    await page.getByTitle('Portfolio and currency', { exact: true }).click();
    await page.getByRole('group', { name: 'Portfolio', exact: true }).getByRole('button', { name: /^Growth/ }).click();
    await shown(page);
    expect(said(page, 'path')).toBe(null);
    await expect(trail(page)).toHaveText('All sectors');
  });

  test('an address that names no group shows the whole', async ({ page }) => {
    for (const query of ['path=Nonsense', 'by=holding&path=AAPL', 'by=sector&view=loss&path=Technology']) {
      await open(page, `${PATH}?${query}`);
      await expect.soft(trail(page).getByRole('button'), query).toHaveCount(0);
      expect.soft((await rows(page)).length, query).toBeGreaterThan(2);
    }
  });
});

test.describe('what stands under it', () => {
  test('a portfolio has no cash, and says where that is counted', async ({ page }) => {
    await open(page, PATH);
    await expect(page.locator('main dl')).toContainText('Cash on hand');
    await open(page, `${PATH}?p=Quality`);
    await expect(page.locator('main dl')).toContainText('Cash belongs only to the Total.');
    await expect(page.locator('main [data-fig="F125"], main [data-fig="F126"]')).toHaveCount(0);
    expect(await rows(page)).not.toContain('Cash');
    await open(page, PATH, SHORT);
    await expect(page.locator('main dl'), 'a Total without cash says nothing of it').not.toContainText('Cash');
  });

  test('how spread out it is is said of more than one name', async ({ page }) => {
    await open(page, PATH);
    await expect(page.locator('main')).toContainText('your money is as spread out as over');
    await open(page, `${PATH}?p=Bitcoin`);
    await expect(page.getByRole('heading', { name: 'How concentrated' })).toBeVisible();
    await expect(page.locator('main')).not.toContainText('spread out as over');
  });

  test('where nothing gained or lost it says so, with a way on, and the rest of the page stands', async ({ page }) => {
    await open(page, `${PATH}?p=Bitcoin&view=gain`);
    await expect(page.locator('main')).toContainText('No holding stands above its cost.');
    await expect(page.locator('main')).toContainText('This needs at least two holdings');
    await expect(page.locator('main [data-fig="F123"]')).toBeVisible();
    await page.getByRole('button', { name: 'Show the value' }).click();
    expect(await rows(page)).toEqual(['Crypto']);
    await open(page, `${PATH}?p=World%20index&view=loss`);
    await expect(page.locator('main')).toContainText('No holding stands below its cost.');
  });

  test('without anything held it says so', async ({ page }) => {
    const none = { value: [], cost: [], gain: [], loss: [] };
    await page.route(url => url.pathname === '/api/portfolio', async route => { const answer = await route.fetch(), json = await answer.json();
      await route.fulfill({ response: answer, json: { ...json, holdings: [], cash: null, concentration: null, correlation: null, allocation: { holdings: none, groups: Object.fromEntries(Object.keys(json.allocation.groups).map(g => [g, none])) } } }); });
    await open(page, PATH);
    await expect(page.locator('main')).toContainText('Nothing is held now.');
    await expect(page.getByRole('heading', { name: 'How concentrated' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Open what was sold' }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/holdings/closed');
  });

  test('the matrix has every pair twice, as strong for one way as for the other, in no colour of a gain or a loss', async ({ page }) => {
    await page.route(url => url.pathname === '/api/portfolio', async route => { const answer = await route.fetch(), json = await answer.json();
      await route.fulfill({ response: answer, json: { ...json, correlation: { ...json.correlation, labels: ['A', 'B', 'C'], matrix: [[1, 0.8, -0.8], [0.8, 1, 0], [-0.8, 0, 1]] } } }); });
    await open(page, PATH);
    const cells = await page.getByRole('table', { name: 'How your holdings move together' }).locator('[data-fig="F247"]').evaluateAll(all => all.map(td => ({ v: Number((td as HTMLElement).dataset.raw), text: td.textContent, style: (td as HTMLElement).style.background })));
    expect(cells.map(c => c.text)).toEqual(['0.80', '−0.80', '0.80', '0.00', '−0.80', '0.00']);
    const part = (v: number) => cells.find(c => c.v === v)!.style.match(/--color-(\w+)\)?\s*(\d+)%/)!.slice(1);
    expect([part(0.8)[1], part(-0.8)[1], part(0)[1]]).toEqual(['42', '42', '0']);
    expect(new Set([part(0.8)[0], part(-0.8)[0], 'up', 'down']).size).toBe(4);
  });

  test('on a phone the matrix scrolls by itself with the names in sight, and the two choices are lists', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await open(page, PATH);
    const strip = page.getByRole('group', { name: 'How your holdings move together' });
    await strip.evaluate(el => { el.scrollLeft = 200; });
    const [box, name] = await Promise.all([strip.boundingBox(), strip.getByRole('rowheader', { name: 'KO' }).boundingBox()]);
    expect(Math.abs(name!.x - box!.x)).toBeLessThan(4);
    await page.getByRole('combobox', { name: 'Group by' }).selectOption({ label: 'Broker' });
    await page.getByRole('combobox', { name: 'Show' }).selectOption({ label: 'Cost' });
    await expect(page.getByRole('heading', { name: 'Cost by broker' })).toBeVisible();
    await group(page, 'Webull').getByRole('button').click();
    await isOpen(page, 'Webull', ['AAPL', 'V', 'TSLA', 'NVDA']);
  });
});

test('beside an open holding the page is one column and nothing is wider than its room', async ({ page }) => {
  await open(page, `${PATH}?by=holding`);
  const wide = await map(page).boundingBox();
  await tile(page, 'KO').getByRole('link').click();
  await expect(page.locator('[data-panel]')).toHaveCount(1);
  const [beside, under] = [await map(page).boundingBox(), await list(page).boundingBox()];
  expect(beside!.width).toBeGreaterThan(wide!.width);
  expect(under!.y).toBeGreaterThan(beside!.y + beside!.height - 1);
  expect(under!.x + under!.width).toBeLessThanOrEqual(801);
});
test('hidden amounts are hidden in the tiles and the list, and the shares stay', async ({ page }) => {
  await open(page, PATH);
  await page.getByRole('button', { name: 'Hide amounts', exact: true }).click();
  await expect(tile(page, 'Technology')).toContainText('•••••');
  await expect(tile(page, 'Technology')).toContainText('34.4%');
  expect(await page.locator('main').evaluate(el => el.innerHTML)).not.toContain('฿172');
});
test('it works for an owner with a short history', async ({ page }) => {
  for (const [view] of MEASURES) { await open(page, `${PATH}?view=${view}&by=kind`, SHORT); await expect(page.locator('main')).not.toContainText(/NaN|undefined/); }
});
