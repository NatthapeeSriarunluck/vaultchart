// The page of the decisions: purchases and sales beside what the journal records, as a timeline and as a list (docs/vaultchart/spec.md, 8.5).
import type { Page } from '@playwright/test';
import type { Decision, DecisionsAnswer } from '../../src/data/api';
import { MAIN, SHORT, expect, open, shown, test } from './support';
import { sideways, sound } from './sound';

const PHONE = { width: 390, height: 844 }, PATH = '/performance/decisions', PERIODS = [['1W', '1W'], ['1M', '1M'], ['3M', '3M'], ['6M', '6M'], ['YTD', 'YTD'], ['1Y', '1Y'], ['ALL', 'All']];
const answer = async (page: Page, site = MAIN): Promise<DecisionsAnswer> => (await page.request.get(`${site}/api/decisions?base=THB&basis=average`)).json();
const table = (page: Page) => page.getByRole('table', { name: 'Decisions, the newest first' }), rows = (page: Page) => table(page).locator('tbody tr[data-key]');
const keys = (page: Page) => rows(page).evaluateAll(all => all.map(tr => (tr as HTMLElement).dataset.key));
const line = (page: Page) => page.getByRole('region', { name: 'Timeline' }), pile = (page: Page, lane: string) => line(page).locator(`[data-pile="${lane}"]`), band = (page: Page) => line(page).locator('[data-band]');
const picture = (page: Page) => line(page).getByRole('img', { name: /^Timeline from/ });
const press = async (page: Page, period: string) => { await page.getByRole('group', { name: 'Period', exact: true }).getByRole('button', { name: period, exact: true }).click(); await shown(page); };
/** The server's answer with something else in it. */
const serve = (page: Page, change: (json: DecisionsAnswer) => Partial<DecisionsAnswer>) => page.route(url => url.pathname === '/api/decisions', async route => { const response = await route.fetch(), json = await response.json(); await route.fulfill({ response, json: { ...json, ...change(json) } }); });
const isAt = (page: Page, path: string) => expect.poll(() => new URL(page.url()).pathname).toBe(path);

test.describe('every form of the page', () => sound([PATH, `${PATH}?r=3M`, `${PATH}?r=1W`]));

test.describe('the list', () => {
  test('has every entry of the period, the newest first, under its month', async ({ page }) => {
    await open(page, PATH);
    const A = await answer(page), { periods } = await (await page.request.get(`${MAIN}/api/portfolio?base=THB&basis=average&p=Total`)).json() as { periods: { id: string; start: string }[] }, sizes = new Set<number>();
    for (const [id, name] of PERIODS) {
      await press(page, name);
      const start = periods.find(p => p.id === id)!.start, due = A.items.filter(d => id === 'ALL' || d.date > start);
      expect.soft(await keys(page), name).toEqual(due.map(d => d.id));
      sizes.add(due.length);
    }
    expect(sizes.size, 'the period makes a difference').toBeGreaterThan(3);
    const dates = A.items.map(d => d.date);
    expect(dates).toEqual([...dates].sort().reverse());
    await expect(table(page).getByRole('rowheader', { name: 'May 2026' }).or(table(page).locator('th', { hasText: 'May 2026' })).first()).toBeVisible();
  });

  test('says what was recorded: the breaker, the note, and a purchase without a memo', async ({ page }) => {
    await open(page, PATH);
    const { items } = await answer(page), row = (d: Decision) => table(page).locator(`tr[data-key="${d.id}"]`);
    for (const d of items.filter(d => d.breaker || d.note)) { await expect.soft(row(d)).toContainText(d.breaker); await expect.soft(row(d)).toContainText(d.note); }
    const without = items.filter(d => d.no_memo);
    expect(without).not.toEqual([]);
    await expect(table(page).getByText('No memo at purchase')).toHaveCount(without.length);
    for (const d of without) await expect.soft(row(d)).toContainText('No memo at purchase');
    for (const width of [1440, 390]) { await page.setViewportSize({ width, height: 844 }); await expect(page.getByText('A company bought with no memo written or reviewed in the 90 days before'), `${width} px`).toBeVisible(); }
  });

  test('a row opens its holding, and the review of everything opens none', async ({ page }) => {
    await open(page, PATH);
    await rows(page).filter({ hasText: 'Every holding' }).first().click();
    await isAt(page, PATH);
    await rows(page).filter({ has: page.getByRole('cell', { name: 'Breaker fired', exact: true }) }).locator('td').last().click();
    await isAt(page, '/h/TSLA');
    await page.keyboard.press('Escape');
    await isAt(page, PATH);
  });

  test('J goes from entry to entry, past the months, and Enter opens the holding', async ({ page }) => {
    await open(page, PATH);
    const all = await keys(page);
    for (const key of all.slice(0, 7)) { await page.keyboard.press('j'); await expect(page.locator(':focus')).toHaveAttribute('data-key', key!); }      // the fifth is a review, and May ends there
    await page.keyboard.press('Enter');
    await isAt(page, `/h/${(await answer(page)).items[6].opens}`);
  });

  test('has a hundred entries at once', async ({ page }) => {
    await serve(page, ({ items }) => ({ items: Array.from({ length: 250 }, (_, i) => ({ ...items[0], id: `made-up-${i}`, date: new Date(Date.UTC(2026, 4, 18) - i * 864e5).toISOString().slice(0, 10) })) }));
    await open(page, PATH);
    await expect(rows(page)).toHaveCount(100);
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    expect((await keys(page)).at(-1)).toBe('made-up-249');
    // A mark of the timeline turns to the page its entries are on.
    await pile(page, 'buy').last().click();
    expect((await keys(page))[0]).toBe('made-up-0');
    await expect(page.locator(':focus')).toHaveAttribute('data-key', /^made-up-\d$/);
  });
});

test('each page of a long list has the months of its own entries, and no page jumps', async ({ page }) => {
  await serve(page, ({ items }) => ({ first: '2025-10-15', items: Array.from({ length: 700 }, (_, i) => ({ ...items[0], id: `made-up-${i}`, date: new Date(Date.UTC(2026, 4, 18) - i * 864e5).toISOString().slice(0, 10) })) }));
  await open(page, PATH);
  const heads = () => table(page).locator('th[scope="colgroup"]').filter({ hasText: /^[A-Z][a-z]{2} \d{4}$/ }).allInnerTexts(), months = () => rows(page).evaluateAll(all => all.map(tr => (tr as HTMLElement).dataset.key));
  const nameOf = (key: string | undefined) => new Date(Date.UTC(2026, 4, 18) - Number(key!.split('-').at(-1)) * 864e5).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('Sept', 'Sep');
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  for (let n = 0; n < 6; n++) {
    await page.getByRole('button', { name: 'Next' }).click();
    const seen = [...new Set((await months()).map(nameOf))];
    expect.soft([...new Set(await heads())], `page ${n + 2}`).toEqual(seen);
    expect.soft(await page.evaluate(() => scrollY), `page ${n + 2}`).toBeGreaterThan(1500);
  }
});

test.describe('the timeline', () => {
  test('has a mark for each entry in its lane, those on one another as one with their number, and nothing for the keyboard', async ({ page }) => {
    await open(page, PATH);
    const { items } = await answer(page), counts = (lane: string) => pile(page, lane).evaluateAll(all => all.reduce((sum, el) => sum + Number((el as HTMLElement).innerText.match(/\d+/)?.[0] ?? 1), 0));
    for (const lane of ['buy', 'sale', 'memo_written', 'memo_reviewed', 'breaker_fired', 'acted', 'review'] as const) {
      const n = items.filter(d => d.lane === lane).length;
      expect.soft(n, lane).toBeGreaterThan(0);
      expect.soft(await counts(lane), lane).toBe(n);
    }
    expect(await pile(page, 'buy').count(), 'some lie on one another').toBeLessThan(items.filter(d => d.lane === 'buy').length);
    for (const lane of ['buy', 'sale']) {
      const boxes = await pile(page, lane).evaluateAll(all => all.map(el => el.getBoundingClientRect()).map(({ left, right }) => ({ left, right })));
      for (const [i, b] of boxes.slice(1).entries()) expect.soft(b.left, `${lane} ${i + 1}`).toBeGreaterThan(boxes[i].left);
    }
    expect(await line(page).locator('a, button, [tabindex]:not([tabindex="-1"])').count(), 'the list has it all').toBe(0);
    await expect(picture(page)).toHaveAccessibleName(/^Timeline from 15 Jan 2025 to 20 May 2026: purchases 18, sales \d+, memo written 1, memo reviewed 1, breaker fired 1, acted 1, review 1\. Not recorded before 28 Oct 2025\. The list has each of them\.$/);
  });

  test('says beside the pointer what a mark is, and opens its holding', async ({ page }) => {
    await open(page, `${PATH}?r=1Y`);
    const words = line(page).locator('[data-words]');
    await pile(page, 'breaker_fired').hover();
    await expect(words).toContainText('Breaker fired');
    await expect(words).toContainText('TSLA 28 Apr 2026');
    await page.mouse.move(0, 0);
    await expect(words).toHaveCount(0);
    await pile(page, 'buy').first().hover();
    await expect(words.locator('[data-fig="F240"]')).toHaveCount(1);
    const [said, mark] = [(await words.boundingBox())!, (await pile(page, 'buy').first().boundingBox())!];
    expect(said.y, 'the other marks of the lane stay in sight').toBeGreaterThanOrEqual(mark.y + mark.height);
    await pile(page, 'breaker_fired').click();
    await isAt(page, '/h/TSLA');
  });

  test('the words go with their mark, and have the amount of the currency that is shown', async ({ page }) => {
    await open(page, PATH);
    const words = line(page).locator('[data-words]'), first = pile(page, 'buy').first();
    await first.hover();
    await expect(words).toHaveCount(1);
    const { items } = await (await page.request.get(`${MAIN}/api/decisions?base=USD&basis=average`)).json() as DecisionsAnswer, id = await words.locator('[data-fig="F240"]').last().getAttribute('data-row');
    await page.evaluate(() => { localStorage.setItem('vc.currency', '"USD"'); dispatchEvent(new StorageEvent('storage', { key: 'vc.currency', newValue: '"USD"' })); });
    await expect(table(page)).toContainText('$');
    await expect(words.locator('[data-fig="F240"]').last()).toHaveAttribute('data-raw', String(items.find(d => d.id === id)!.amount!.value));
    await page.keyboard.press('2');
    await expect(words, 'the month has no such mark').toHaveCount(0);
    await page.keyboard.press('7');
    await expect.poll(() => pile(page, 'buy').count()).toBeGreaterThan(3);
  });

  test('a holding that was opened from a mark gives the focus back to that mark, and the page stays where it was', async ({ page }) => {
    await open(page, PATH);
    const { items } = await answer(page), many = items.filter(d => d.lane === 'buy').map(d => d.opens), marks = pile(page, 'buy').and(page.locator('[data-holding]')), names = await marks.evaluateAll(all => all.map(el => (el as HTMLElement).dataset.holding!));
    const again = names.findIndex((name, i) => names.indexOf(name) < i && many.filter(t => t === name).length > 1), i = again < 0 ? names.length - 1 : again;
    await marks.nth(i).click();
    await isAt(page, `/h/${names[i]}`);
    await page.keyboard.press('Escape');
    await isAt(page, PATH);
    await expect(marks.nth(i)).toBeFocused();
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });

  test('a mark for several leads to the newest of them in the list', async ({ page }) => {
    await open(page, PATH);
    const { items } = await answer(page), many = pile(page, 'buy').filter({ hasText: /\d/ }).first(), n = Number(await many.innerText());
    await many.click();
    await isAt(page, PATH);
    const oldest = items.filter(d => d.lane === 'buy').reverse();
    await expect(page.locator(':focus')).toHaveAttribute('data-key', oldest[n - 1].id);
    await expect(page.locator(':focus')).toBeInViewport();
  });

  test('hatches the lanes of the journal until its first entry, and says since when it is kept', async ({ page }) => {
    await open(page, PATH);
    await expect(band(page)).toHaveText('Not recorded before 28 Oct 2025');
    await expect(table(page)).toContainText('The journal begins on 28 Oct 2025.');
    const at = await band(page).boundingBox(), acted = await pile(page, 'acted').boundingBox();
    expect(Math.abs(at!.x + at!.width - (acted!.x + acted!.width / 2)), 'the band ends at the first entry').toBeLessThan(3);
    await press(page, '3M');
    await expect(band(page)).toHaveCount(0);
    await expect(table(page)).not.toContainText('The journal begins');
  });

  test('purchases and sales have no colour of gain or loss', async ({ page }) => {
    await open(page, PATH);
    const tint = (name: string) => page.evaluate(name => { const el = document.createElement('i'); el.style.color = `var(--color-${name})`; document.body.append(el); const seen = getComputedStyle(el).color; el.remove(); return seen; }, name);
    const [up, dn] = [await tint('up'), await tint('down')], used = await line(page).locator('[data-pile="buy"] *, [data-pile="sale"] *').evaluateAll(all => [...new Set(all.flatMap(el => { const s = getComputedStyle(el); return [s.color, s.fill, s.stroke]; }))]);
    expect(up, 'the two colours are known here').not.toBe(dn);
    expect(used.filter(c => c === up || c === dn)).toEqual([]);
  });

  test('is left out on a phone, where the list says the same', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await open(page, PATH);
    await expect(line(page)).toBeHidden();
    await expect(rows(page)).toHaveCount((await answer(page)).items.length);
    await expect(table(page)).toContainText('The journal begins on 28 Oct 2025.');
    expect(await sideways(page)).toBeLessThanOrEqual(0);
  });
});

test.describe('what is not there', () => {
  test('a journal that cannot be read is said, with its reason, and the purchases and sales stay', async ({ page }) => {
    await serve(page, ({ items }) => ({ available: false, reason: 'entry 3 of the journal could not be read', first: null, items: items.filter(d => d.lane === 'buy' || d.lane === 'sale').map(d => ({ ...d, no_memo: false })) }));
    await open(page, PATH);
    await expect(page.locator('main')).toContainText('Entry 3 of the journal could not be read, so only purchases and sales are here.');
    await expect(band(page)).toHaveText('Not known: the journal could not be read');
    await expect(pile(page, 'buy')).not.toHaveCount(0);
    await expect(rows(page).filter({ hasText: 'Sale' })).not.toHaveCount(0);
  });

  test('with nothing bought and a journal that cannot be read, neither is passed off as the other', async ({ page }) => {
    await serve(page, () => ({ available: false, reason: 'the journal could not be read', first: null, items: [] }));
    await open(page, PATH);
    await expect(page.getByText('Nothing has been bought or sold yet, and the journal could not be read.')).toBeVisible();
    await expect(page.getByText('No decisions recorded yet.')).toHaveCount(0);
  });

  test('a journal with nothing in it yet is not one that could not be read', async ({ page }) => {
    await serve(page, ({ items }) => ({ first: null, items: items.filter(d => d.lane === 'buy' || d.lane === 'sale') }));
    await open(page, PATH);
    await expect(band(page)).toHaveText('Nothing recorded yet');
    await expect(page.locator('main')).not.toContainText('could not be read');
  });

  test('a period with nothing in it leads to all of them', async ({ page }) => {
    await serve(page, ({ items }) => ({ items: items.filter(d => d.date < '2026-01-01') }));
    await open(page, `${PATH}?r=1M`);
    await expect(table(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Show all time' }).click();
    await expect(rows(page)).not.toHaveCount(0);
    expect(new URL(page.url()).searchParams.get('r')).toBe('ALL');
  });

  test('with nothing at all it says that nothing is recorded yet', async ({ page }) => {
    await serve(page, () => ({ items: [], first: null }));
    await open(page, PATH);
    await expect(page.getByText('No decisions recorded yet.')).toBeVisible();
    await expect(page.locator('main').getByRole('link', { name: 'Open the transactions' })).toBeVisible();
  });

  test('a young portfolio has a journal older than its first trade, and none of it is hatched', async ({ page }) => {
    await open(page, PATH, SHORT);
    const A = await answer(page, SHORT);
    expect(A.first! < A.first_trade).toBe(true);
    await expect(rows(page)).toHaveCount(A.items.length);
    await expect(band(page)).toHaveCount(0);
  });
});

test('is about every portfolio, whichever is chosen, and its amounts are in the chosen currency', async ({ page }) => {
  await open(page, `${PATH}?p=Quality`);
  await expect(rows(page)).toHaveCount((await answer(page)).items.length);
  await expect(page.getByText('Covers every portfolio').filter({ visible: true })).toHaveCount(1);
  await page.evaluate(() => localStorage.setItem('vc.currency', '"USD"'));
  await page.reload();
  await shown(page);
  await expect(table(page).locator('[data-fig="F240"]').first()).toContainText('$');
});
