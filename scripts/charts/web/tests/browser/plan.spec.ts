// The pages of Plan: targets and the trades that lead to them, and the goal (docs/vaultchart/spec.md, 8.5). Their figures as the pages open are checked in registry.spec.ts and figures.spec.ts;
// here they are checked after each thing that can be typed, against the second calculation in figures.ts.
import type { Page, Route } from '@playwright/test';
import { check, USUAL, type Typed } from './figures';
import { SHORT, expect, open, setStored, shown, test } from './support';
import { small, sideways, sound } from './sound';

const PHONE = { width: 390, height: 844 }, TOTAL = { AAPL: 10, KO: 20, Cash: 10 };
const targets = (page: Page) => page.getByRole('table', { name: 'Your targets' }), trades = (page: Page) => page.getByRole('table', { name: 'What to buy and sell' }), result = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'What to buy and sell' }) });
const field = (page: Page, name: string) => page.getByRole('spinbutton', { name, exact: true }), button = (page: Page, name: string) => page.locator('main').getByRole('button', { name, exact: true });
const figure = (page: Page, id: string, row?: string) => page.locator(`main [data-fig="${id}"]${row ? `[data-row="${row}"]` : ''}`), raw = async (page: Page, id: string, row?: string) => Number(await figure(page, id, row).first().getAttribute('data-raw'));
const saved = (page: Page, key: string) => page.evaluate(key => JSON.parse(localStorage.getItem('vc.' + key) ?? 'null'), key);
/** What is typed is sent after a pause, and the page is busy from the first key on. */
const type = async (page: Page, name: string, value: string) => { await field(page, name).fill(value); await shown(page); };
const right = async (page: Page, newMoney: number, typed: Typed, p = 'Total', what = '') => expect.soft((await check(page, { ...USUAL, p }, newMoney, typed)).wrong, what).toEqual([]);

for (const [name, stored, paths] of [
  ['as it opens', {}, ['/plan', '/plan?p=Quality']], ['with trades', { 'targets.Total': TOTAL, 'targets.Quality': { KO: 40 }, 'newMoney.THB': 60000 }, ['/plan', '/plan?p=Quality']], ['with targets over 100%', { 'targets.Total': { AAPL: 80, KO: 40 } }, ['/plan']],
  ['the goal', {}, ['/plan/goal', '/plan/goal?view=growth']],
] as [string, Record<string, unknown>, string[]][]) test.describe(`every form of the page: ${name}`, () => { test.beforeEach(({ page }) => setStored(page, stored)); sound(paths); });

test.describe('the targets', () => {
  test('today\'s weights are the targets at first: there is nothing to do, and the page says so in words', async ({ page }) => {
    await open(page, '/plan');
    await expect(result(page)).toContainText('Nothing to do. Every holding is at its target.');
    for (const id of ['F225', 'F226', 'F233', 'F339', 'F344']) await expect(figure(page, id), `${id}: no noughts`).toHaveCount(0);
    await expect(targets(page).getByText('shares the rest')).toHaveCount(9);      // eight companies and the cash
    expect(await targets(page).locator('tbody tr').evaluateAll(all => all.map(tr => tr.querySelector('th')!.textContent))).toEqual(['AAPL', 'VT', 'DEMOEQ', 'BTC-USD', 'KO', 'NVDA', 'V', 'TSLA']);
    await expect(button(page, 'Back to today\'s weights')).toBeDisabled();
  });

  test('a typed target holds, the others share the rest, and it can be let go again', async ({ page }) => {
    await open(page, '/plan');
    await type(page, 'Target for AAPL', '10');
    await right(page, 0, { targets: { AAPL: 10 } });
    await expect(targets(page).getByText('shares the rest')).toHaveCount(8);
    await expect(figure(page, 'F224')).toHaveText('100.0%');
    await type(page, 'Target for KO', '20.5');
    await right(page, 0, { targets: { AAPL: 10, KO: 20.5 } });
    expect(await saved(page, 'targets.Total')).toEqual({ AAPL: 10, KO: 20.5 });
    await button(page, 'Clear: Target for AAPL').click();
    await shown(page);
    await right(page, 0, { targets: { KO: 20.5 } });
    await type(page, 'Target for KO', '');      // an emptied field lets go as well
    await expect(field(page, 'Target for KO')).toHaveValue('');      // and does not write into what is being typed
    await field(page, 'Target for KO').blur();
    await expect(field(page, 'Target for KO')).toHaveValue('5.1');
    expect(await saved(page, 'targets.Total')).toEqual({});
    await expect(result(page)).toContainText('Nothing to do');
  });

  test('a nought is a target too, and nothing goes under 0 or over 100', async ({ page }) => {
    await open(page, '/plan');
    await type(page, 'Target for V', '0');
    await right(page, 0, { targets: { V: 0 } });
    await expect(figure(page, 'F232', 'V')).toHaveText('Sell ฿16,601');      // all of it
    await expect(figure(page, 'F339', 'V')).toHaveText('1.5');
    for (const [typed, kept] of [['250', 100], ['-5', 0]] as const) { await type(page, 'Target for V', typed); expect(await saved(page, 'targets.Total')).toEqual({ V: kept }); await field(page, 'Target for V').blur(); await expect(field(page, 'Target for V')).toHaveValue(String(kept)); }
  });

  test('a target that nobody typed looks different from a typed one', async ({ page }) => {
    await setStored(page, { 'targets.Total': { KO: 20 } });
    await open(page, '/plan');
    const colour = (name: string) => field(page, name).evaluate(el => getComputedStyle(el).color), token = (name: string) => page.evaluate(name => { const el = document.body.appendChild(document.createElement('i')); el.style.color = `var(--color-${name})`; const { color } = getComputedStyle(el); el.remove(); return color; }, name);
    expect(await colour('Target for KO')).toBe(await token('ink'));
    for (const name of ['Target for AAPL', 'Target for VT', 'Cash to keep (%)']) expect(await colour(name), name).toBe(await token('dim'));
    await type(page, 'Target for VT', '30');
    expect(await colour('Target for VT')).toBe(await token('ink'));
  });

  test('while there is no answer to what was typed, the sum says so and nothing is worked out from the one before', async ({ page }) => {
    await setStored(page, { 'targets.Total': { AAPL: 80, VT: 40 } });
    await open(page, '/plan');
    const sum = figure(page, 'F224').locator('xpath=ancestor::div[1]'), isPlan = '**/api/plan/rebalance*';
    await expect(sum).not.toContainText('before your last change');
    await page.route(isPlan, route => route.fulfill({ json: { error: 'The server is resting.' } }));
    await field(page, 'Target for KO').fill('30');
    await expect(result(page)).toContainText('The server is resting.');
    await expect(sum).toContainText('Targets add up to 120.0% before your last change');
    for (const name of ['Bring them to 100%', 'Equal weights']) { await expect(button(page, name)).toBeDisabled(); await button(page, name).dispatchEvent('click'); }
    expect(await saved(page, 'targets.Total'), 'nothing that was typed is lost').toEqual({ AAPL: 80, VT: 40, KO: 30 });
    await expect(button(page, 'Back to today\'s weights'), 'this needs no answer').toBeEnabled();
    await page.unroute(isPlan);
    await button(page, 'Retry').click();
    await expect(figure(page, 'F224')).toHaveText('150.0%');
    await expect(sum).not.toContainText('before your last change');
    await button(page, 'Bring them to 100%').click();
    expect(await saved(page, 'targets.Total')).toEqual({ AAPL: 53.33, VT: 26.67, KO: 20 });
  });

  test('equal weights wait for the answer to the cash that was just typed', async ({ page }) => {
    await open(page, '/plan');
    const held: (() => void)[] = [];
    await page.route('**/api/plan/rebalance*', async (route: Route) => { if (!held.length) await new Promise<void>(go => held.push(go)); await route.continue(); });      // the first answer only
    await field(page, 'Cash to keep (%)').fill('4');
    await expect(button(page, 'Equal weights')).toBeDisabled();
    await button(page, 'Equal weights').dispatchEvent('click');
    expect(await saved(page, 'targets.Total')).toEqual({ Cash: 4 });
    await expect.poll(() => held.length).toBe(1);
    held[0]();
    await expect(button(page, 'Equal weights')).toBeEnabled();
    await button(page, 'Equal weights').press('Enter');
    await expect(button(page, 'Equal weights'), 'and it keeps the focus while the next answer is on its way').toBeFocused();
    await shown(page);
    expect(await saved(page, 'targets.Total')).toMatchObject({ Cash: 4, KO: 12, V: 12 });
    await expect(figure(page, 'F224')).toHaveText('100.0%');
  });

  test('while they are not 100% there are no trades, the reason stands there once, and one press brings the typed ones to 100%', async ({ page }) => {
    await setStored(page, { 'targets.Total': { AAPL: 80, KO: 40 }, 'newMoney.THB': 60000 });
    await open(page, '/plan');
    await expect(page.getByText('No trades yet. The targets add up to 120%, not 100%. That leaves nothing for the others.')).toHaveCount(1);
    await expect(figure(page, 'F224')).toHaveText('120.0%');
    for (const id of ['F225', 'F226', 'F232', 'F233', 'F339', 'F344', 'F347']) await expect(figure(page, id), `${id} is withheld`).toHaveCount(0);
    await right(page, 60000, { targets: { AAPL: 80, KO: 40 } });
    await button(page, 'Bring them to 100%').click();
    await shown(page);
    const now = await saved(page, 'targets.Total');
    expect(now).toEqual({ AAPL: 66.67, KO: 33.33 });
    await right(page, 60000, { targets: now });
    await expect(button(page, 'Bring them to 100%')).toHaveCount(0);
    await expect(figure(page, 'F232', 'KO')).toHaveText(/^Buy ฿/);
  });

  test('the sum stays in sight on the way down, on a phone too, and what the keyboard reaches is not under it', async ({ page }) => {
    await setStored(page, { 'targets.Total': { AAPL: 80, KO: 40 } });
    for (const [size, bar] of [[{ width: 1440, height: 420 }, 64], [PHONE, 52]] as const) {
      await page.setViewportSize(size);
      await open(page, '/plan');
      await field(page, 'Cash to keep (%)').scrollIntoViewIfNeeded();
      await page.evaluate(() => scrollBy(0, 200));
      const sum = figure(page, 'F224').locator('xpath=ancestor::div[1]'), at = (await sum.boundingBox())!;
      expect(Math.round(at.y), `at ${size.width} px`).toBe(bar);
      await field(page, 'Cash to keep (%)').focus();
      const seen = new Set<string>();
      for (let i = 0; i < 12; i++) {      // up through the fields, past those under the line
        await page.keyboard.press('Shift+Tab');
        const under = await page.evaluate(() => { const line = document.querySelector('[data-fig="F224"]')!.closest('div')!.getBoundingClientRect(), on = document.activeElement!, box = on.getBoundingClientRect(); return { inside: !!on.closest('table'), name: on.getAttribute('aria-label') ?? on.textContent!, covered: box.top < line.bottom - 1 && box.bottom > line.top }; });
        if (under.inside) { seen.add(under.name); expect.soft(under.covered, `${under.name} at ${size.width} px`).toBe(false); }
      }
      expect(seen.size).toBeGreaterThan(6);
    }
  });

  test('equal weights give every company the same and leave the cash as it is, and one press goes back to today\'s', async ({ page }) => {
    await open(page, '/plan');
    const cash = await raw(page, 'F343');
    await button(page, 'Equal weights').click();
    await shown(page);
    const equal = await saved(page, 'targets.Total') as Record<string, number>, all = Object.values(equal);
    expect(Object.keys(equal).sort()).toEqual(['AAPL', 'BTC-USD', 'DEMOEQ', 'KO', 'NVDA', 'TSLA', 'V', 'VT']);
    expect(Math.max(...all) - Math.min(...all)).toBeLessThan(0.0101);
    expect(await raw(page, 'F343')).toBeCloseTo(cash, 4);
    await right(page, 0, { targets: equal });
    await type(page, 'Cash to keep (%)', '4');      // a share that is typed for the cash stays, and the companies share the rest
    await button(page, 'Equal weights').click();
    await shown(page);
    expect(await saved(page, 'targets.Total')).toMatchObject({ Cash: 4, KO: 12, V: 12 });
    await right(page, 0, { targets: await saved(page, 'targets.Total') });
    await button(page, 'Back to today\'s weights').click();
    await shown(page);
    expect(await saved(page, 'targets.Total')).toEqual({});
    await right(page, 0, {});
  });

  test('the cash to keep is a share like the others, and a portfolio has none', async ({ page }) => {
    await open(page, '/plan');
    await type(page, 'Cash to keep (%)', '0');
    expect(await saved(page, 'targets.Total')).toEqual({ Cash: 0 });
    await right(page, 0, { targets: { Cash: 0 } });
    expect(await raw(page, 'F344'), 'all of it is spent').toBeCloseTo(0, 6);
    expect(await raw(page, 'F225')).toBeCloseTo(await raw(page, 'F342'), 6);
    await setStored(page, { 'targets.Quality': { KO: 40 } });
    await open(page, '/plan?p=Quality');
    await expect(field(page, 'Cash to keep (%)')).toHaveCount(0);
    for (const id of ['F342', 'F343', 'F344']) await expect(figure(page, id)).toHaveCount(0);
    await expect(targets(page).locator('tbody tr')).toHaveCount(3);
    await expect(page.getByText('(the holdings)')).toHaveCount(1);
    await type(page, 'New money to add (THB)', '60000');
    await expect(page.getByText('(the holdings and the new money)')).toHaveCount(1);
    await right(page, 60000, { targets: { KO: 40 } }, 'Quality');
  });

  test('each portfolio has targets of its own and each currency its own new money, and both are there on the next visit', async ({ page }) => {
    await open(page, '/plan');
    await type(page, 'Target for KO', '30');
    await type(page, 'New money to add (THB)', '12000');
    await page.reload();
    await shown(page);
    await expect(field(page, 'Target for KO')).toHaveValue('30');
    await expect(field(page, 'New money to add (THB)')).toHaveValue('12000');
    await setStored(page, { currency: 'USD' });
    await page.evaluate(() => localStorage.setItem('vc.currency', '"USD"'));
    await open(page, '/plan?p=Quality');
    await expect(field(page, 'New money to add (USD)')).toHaveValue('');
    await expect(targets(page).getByText('shares the rest')).toHaveCount(3);
  });
});

test.describe('what to buy and sell', () => {
  test('it says Buy below the target and Sell above it, in shares and by listing where a company is held in two ways', async ({ page }) => {
    await setStored(page, { 'newMoney.THB': 60000, 'targets.Total': TOTAL });
    await open(page, '/plan');
    await right(page, 60000, { targets: TOTAL });
    await expect(figure(page, 'F232', 'AAPL')).toHaveText(/^Sell ฿[1-9]/);
    await expect(figure(page, 'F232', 'KO')).toHaveText(/^Buy ฿[1-9]/);
    for (const ticker of ['AAPL', 'AAPL80.BK']) { await expect(figure(page, 'F339', ticker)).toHaveText(/^\d[\d,.]*$/); await expect(figure(page, 'F347', ticker)).toHaveText(/^Sell ฿[1-9]/); }
    await expect(figure(page, 'F347')).toHaveCount(2);      // the others are held in one way, and say it once
    await expect(figure(page, 'F339')).toHaveCount(9);
    expect(await raw(page, 'F347', 'AAPL') + await raw(page, 'F347', 'AAPL80.BK')).toBeCloseTo(await raw(page, 'F232', 'AAPL'), 6);
    expect(await trades(page).locator('tbody tr th').allTextContents(), 'in the order of the targets').toEqual(['AAPL', 'in AAPL', 'in AAPL80', 'VT', 'DEMOEQ', 'BTC-USD', 'KO', 'NVDA', 'V', 'TSLA']);
    expect(await result(page).locator('.up, .down').count(), 'a trade is no gain and no loss').toBe(0);
  });

  test('a company that is held only as a Thai receipt says so beside the number of units', async ({ page }) => {
    await open(page, '/plan', SHORT);
    await type(page, 'Target for AAPL', '80');
    expect(await trades(page).locator('tbody tr th').allTextContents()).toEqual(['DEMOEQ', 'KO', 'AAPL', 'in AAPL80', 'DEMOGONE']);
    await expect(figure(page, 'F339', 'AAPL80.BK')).toHaveText(/^\d[\d,.]*$/);
    await expect(trades(page).getByRole('row', { name: /^in AAPL80/ }).locator('[data-fig="F339"]'), 'the units stand beside what they are units of').toHaveCount(1);
    await expect(figure(page, 'F347', 'AAPL80.BK')).toHaveText(/^Buy ฿[1-9]/);
  });

  test('Only buy sells nothing and spends all there is to spend, the least short least', async ({ page }) => {
    await setStored(page, { 'newMoney.THB': 60000, 'targets.Total': { AAPL: 1, KO: 40 } });
    await open(page, '/plan');
    await expect(figure(page, 'F232', 'AAPL')).toHaveText(/^Sell ฿[1-9]/);
    await page.getByRole('checkbox', { name: 'Only buy, never sell' }).check();
    await shown(page);
    await right(page, 60000, { targets: { AAPL: 1, KO: 40 }, buyOnly: true });
    await expect(figure(page, 'F232', 'AAPL'), 'what has no trade is not in the list').toHaveCount(0);
    const all = await figure(page, 'F232').evaluateAll(all => all.map(el => Number((el as HTMLElement).dataset.raw)));
    expect(Math.min(...all)).toBeGreaterThan(0);
    expect(all.reduce((a, b) => a + b, 0)).toBeCloseTo(await raw(page, 'F225'), 4);
    expect(await raw(page, 'F226')).toBe(0);
    await page.reload();
    await shown(page);
    await expect(page.getByRole('checkbox', { name: 'Only buy, never sell' })).toBeChecked();
  });

  test('with nothing to buy with, it says that, and not that all is as it should be', async ({ page }) => {
    await setStored(page, { 'targets.Quality': { KO: 40 }, 'last.rebalance.buyOnly': true });
    await open(page, '/plan?p=Quality');
    await expect(result(page)).toContainText('Nothing to buy. There is no new money to buy with.');
    await expect(trades(page)).toHaveCount(0);
  });

  test('a row opens its holding, from its name, from anywhere in it, and for each listing its own', async ({ page }) => {
    await setStored(page, { 'targets.Total': TOTAL });
    const at = async (path: string) => { await expect.poll(() => new URL(page.url()).pathname).toBe(path); await expect(page.locator('[data-panel]')).toHaveCount(1); await page.keyboard.press('Escape'); await expect(page.locator('[data-panel]')).toHaveCount(0); };
    await open(page, '/plan');
    await trades(page).getByRole('row', { name: /^in AAPL80/ }).getByRole('cell').first().click();
    await at('/h/AAPL80.BK');
    await trades(page).getByRole('link', { name: 'KO', exact: true }).click();
    await at('/h/KO');
    await targets(page).getByRole('row', { name: /^DEMOEQ/ }).getByRole('cell').first().click();
    await at('/h/DEMOEQ.BKFUND');
    await field(page, 'Target for V').click();      // a field in the row is for typing
    await expect(page.locator('[data-panel]')).toHaveCount(0);
    expect(await raw(page, 'F343'), 'and what was typed is still there').toBeCloseTo(0.1, 9);
  });

  test('when an answer does not come, what was typed stays and can be changed, and the page says that the trades are missing', async ({ page }) => {
    await open(page, '/plan');
    await page.route('**/api/plan/rebalance*', route => route.fulfill({ json: { error: 'The server is resting.' } }));
    await field(page, 'Target for KO').fill('30');
    await expect(result(page)).toContainText('The server is resting.');
    await expect(field(page, 'Target for KO')).toHaveValue('30');
    await page.unroute('**/api/plan/rebalance*');
    await type(page, 'Target for KO', '31');
    await expect(figure(page, 'F232', 'KO')).toHaveText(/^Buy ฿/);
    await right(page, 0, { targets: { KO: 31 } });
  });

  test('the two stand side by side, and on a phone the result comes under the fields', async ({ page }) => {
    await setStored(page, { 'targets.Total': TOTAL });
    const box = async (name: string) => (await page.getByRole('heading', { name, exact: true }).boundingBox())!;
    await open(page, '/plan');
    let [inputs, out] = [await box('Your targets'), await box('What to buy and sell')];
    expect(out.x).toBeGreaterThan(inputs.x + 400);
    expect(Math.abs(out.y - inputs.y)).toBeLessThan(8);
    await page.setViewportSize(PHONE);
    [inputs, out] = [await box('Your targets'), await box('What to buy and sell')];
    expect(out.y).toBeGreaterThan(inputs.y);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    expect(await small(page)).toEqual([]);
  });

  test('the field that one types in stays where it is while the result grows, also in a browser that does not hold the page still by itself', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await open(page, '/plan');
    await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });      // as in Safari
    for (const [name, value] of [['New money to add (THB)', '60000'], ['Target for AAPL', '20'], ['Target for TSLA', '20'], ['Cash to keep (%)', '5']]) {
      await field(page, name).click();
      const top = async () => (await field(page, name).boundingBox())!.y, before = await top();
      for (const key of value) { await page.keyboard.press(key); await shown(page); expect.soft(Math.abs(await top() - before), `${name}, after ${key}`).toBeLessThan(30); }
    }
    await expect(trades(page).locator('tbody tr')).not.toHaveCount(0);
  });

  test('with amounts hidden the amounts and the shares to trade are dots, and the percentages and the words stay', async ({ page }) => {
    await setStored(page, { hideAmounts: true, 'targets.Total': TOTAL, 'newMoney.THB': 73910 });
    await open(page, '/plan');
    for (const id of ['F225', 'F226', 'F233', 'F342', 'F344', 'F346', 'F228', 'F339']) await expect.soft(figure(page, id).first(), id).toHaveText('•••••');
    await expect(figure(page, 'F232', 'KO')).toHaveText('Buy •••••');
    await expect(figure(page, 'F347', 'AAPL80.BK')).toHaveText('Sell •••••');
    await expect(figure(page, 'F229', 'KO')).toHaveText(/^\d+\.\d%$/);
    await expect(page.getByLabel('New money to add (THB)')).toHaveValue('•••••');
    await expect(page.getByLabel('New money to add (THB)')).not.toBeEditable();
    await expect(field(page, 'Target for KO')).toBeEditable();
  });

  test('a field that cannot be changed while amounts are hidden says why, in words that are there without a mouse', async ({ page }) => {
    await setStored(page, { hideAmounts: true });
    for (const [path, name] of [['/plan', 'New money to add (THB)'], ['/plan/goal', 'Deposit each month THB']]) {
      await open(page, path);
      const locked = page.getByRole('textbox', { name, exact: true });      // the reason is no part of its name
      await expect(locked).toHaveAccessibleDescription('Show amounts to change this');
      await expect(page.locator('main').getByText('Show amounts to change this')).toBeVisible();
      await page.getByRole('button', { name: 'Hide amounts' }).click();
      await expect(page.locator('main').getByText('Show amounts to change this')).toHaveCount(0);
      await expect(page.getByRole('spinbutton', { name, exact: true })).toBeEditable();
      await page.getByRole('button', { name: 'Hide amounts' }).click();
    }
  });
});

test('the wheel over a field that was just typed in moves the page and not the number', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  for (const [path, name, value, key, kept] of [['/plan', 'New money to add (THB)', '60000', 'newMoney.THB', 60000], ['/plan', 'Target for AAPL', '12.5', 'targets.Total', { AAPL: 12.5 }], ['/plan/goal', 'Deposit each month THB', '50500', 'goal.THB', { monthly: 50500, rate: 8, years: 10 }]] as const) {
    await open(page, path);
    await type(page, name, value);
    await field(page, name).hover();
    const from = await page.evaluate(() => scrollY);
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, 60);
    await expect.poll(() => page.evaluate(() => scrollY), `${name}: the page goes down`).toBeGreaterThan(from);
    await expect(field(page, name)).toHaveValue(value);
    expect(await saved(page, key)).toEqual(kept);
  }
});

test('a portfolio with nothing in it has nothing to divide, and shows where to go', async ({ page }) => {
  await page.route(/\/api\/portfolio\?/, async route => { const answer = await (await route.fetch()).json(); await route.fulfill({ json: { ...answer, holdings: [] } }); });
  await open(page, '/plan');
  await expect(page.locator('main')).toContainText('Nothing is held now, so there is nothing to divide.');
  await page.getByRole('link', { name: 'Open what was sold' }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/holdings/closed');
});

test.describe('the goal', () => {
  const grid = (page: Page) => page.getByRole('table', { name: /, month by month$/ });

  test('what is typed is what the goal, the chart and the months are worked out with', async ({ page }) => {
    await open(page, '/plan/goal');
    const before = await raw(page, 'F219');
    await page.getByLabel('Deposit each month').fill('0');
    await page.getByLabel('Expected return').fill('0');
    await page.getByLabel('For').fill('2');
    await shown(page);
    expect(await raw(page, 'F219'), 'nothing in and nothing gained: what there is now').toBeCloseTo(await raw(page, 'F218'), 6);
    expect(await raw(page, 'F219')).not.toBeCloseTo(before, 0);
    await expect(figure(page, 'F220')).toHaveText('100.0%');
    await expect(figure(page, 'F222')).toHaveCount(24);
    await expect(page.getByText('My goal, in May 2028')).toBeVisible();
    await page.reload();
    await shown(page);
    await expect(page.getByLabel('For')).toHaveValue('2');
    expect(await saved(page, 'goal.THB')).toEqual({ monthly: 0, rate: 0, years: 2 });
  });

  test('the goal and the progress look like estimates, and the value now does not', async ({ page }) => {
    await open(page, '/plan/goal');
    for (const [id, estimate] of [['F219', true], ['F220', true], ['F218', false]] as const) expect.soft((await figure(page, id).locator('xpath=ancestor::div[contains(@class, "row-span-3")]').innerText()).includes('est.'), id).toBe(estimate);
  });

  test('the value now names the cash only where cash is followed', async ({ page }) => {
    const now = figure(page, 'F218').locator('xpath=ancestor::div[contains(@class, "row-span-3")]');
    await open(page, '/plan/goal');
    await expect(now).toContainText('every holding, and the cash');
    await open(page, '/plan/goal', SHORT);
    await expect(now).toContainText('every holding');
    await expect(now).not.toContainText('cash');
  });

  test('a month that is over is marked by whether it met the plan, in a sign, a fill and words, never in green or red', async ({ page }) => {
    for (const view of ['value', 'paid', 'growth']) {
      await open(page, `/plan/goal?view=${view}`);
      const months = await grid(page).locator('td:has([data-fig="F223"])').evaluateAll(all => all.map(td => {
        const raw = (id: string) => Number((td.querySelector(`[data-fig="${id}"]`) as HTMLElement).dataset.raw), tile = td.querySelector('[data-fig="F223"]')!.parentElement!;
        return { month: (td.querySelector('[data-fig="F223"]') as HTMLElement).dataset.row, met: tile.dataset.met, right: raw('F223') >= raw('F345') - 0.005 ? 'yes' : 'no', sign: tile.querySelector('path')?.getAttribute('d') ?? '', words: tile.textContent, fill: getComputedStyle(tile).backgroundColor };
      }));
      expect(months).toHaveLength(17);
      const running = months.pop()!;
      expect(running).toMatchObject({ month: '2026-05', sign: '' });
      expect(running.met, 'the month that is not over has no verdict').toBeUndefined();
      for (const m of months) { expect.soft(m.met, `${view}, ${m.month}`).toBe(m.right); expect.soft(m.words).toContain(m.met === 'yes' ? ', met the plan' : ', did not meet the plan'); }
      for (const key of ['sign', 'fill'] as const) { const of = (met: string) => new Set(months.filter(m => m.met === met).map(m => m[key])); expect([of('yes').size, of('no').size], `${view}: one ${key} for each`).toEqual([1, 1]); expect([...of('yes')]).not.toEqual([...of('no')]); }
      expect(await grid(page).locator('.up, .down, .bg-up, .bg-down, [data-tint]').count()).toBe(0);
    }
  });

  test('the three figures of the months are one control, and it stands in the address', async ({ page }) => {
    await open(page, '/plan/goal');
    for (const [name, view] of [['Net invested', 'paid'], ['Total gain', 'growth'], ['Value', 'value']]) {
      await page.getByRole('group', { name: 'Figure' }).getByRole('button', { name, exact: true }).click();
      await expect(page.getByRole('table', { name: `${name}, month by month` })).toBeVisible();
      expect(new URL(page.url()).searchParams.get('view')).toBe(view);
      await right(page, 0, {}, 'Total', view);
    }
  });

  test('the chart goes from month to month with the keys, says it in words, and turns into a table', async ({ page }) => {
    await open(page, '/plan/goal');
    const plot = page.locator('main [tabindex="0"]').filter({ has: page.locator('canvas') }).or(page.locator('main [role="slider"]')).first();
    await plot.focus();
    await page.keyboard.press('End');
    await expect(page.locator('main')).toContainText('31 May 2036');
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('main')).toContainText('30 Apr 2036');
    await page.keyboard.press('Home');
    await expect(page.locator('main')).toContainText('31 Jan 2025');
    await button(page, 'Show as table').click();
    await expect(figure(page, 'F221').first()).toBeVisible();
    await expect(page.locator('main table').first().locator('tbody tr')).toHaveCount(137);
  });

  test('the pointer reads the month that is nearest', async ({ page }) => {
    await open(page, '/plan/goal');
    const canvas = (await page.locator('main canvas').first().boundingBox())!, plot = { left: canvas.x + 8, width: canvas.width - 70 }, days = (iso: string) => Date.parse(iso) / 864e5, first = days('2025-01-31'), last = days('2036-05-31');
    await page.locator('main canvas').first().scrollIntoViewIfNeeded();
    const y = (await page.locator('main canvas').first().boundingBox())!.y + 100, over = async (iso: string) => page.mouse.move(plot.left + (days(iso) - first) / (last - first) * plot.width, y);
    for (const [at, reads] of [['2030-01-20', '31 Jan 2030'], ['2030-01-08', '31 Dec 2029'], ['2036-05-31', '31 May 2036']]) { await over(at); await expect(page.locator('main'), at).toContainText(reads); }
  });
});

test('with less than half a year of history the pages are whole', async ({ page }) => {
  await open(page, '/plan', SHORT);
  await expect(result(page)).toContainText('Nothing to do');
  await type(page, 'New money to add (THB)', '5000');
  await expect(figure(page, 'F225')).toHaveText(/^฿[1-9]/);
  await open(page, '/plan/goal', SHORT);
  await expect(figure(page, 'F219')).toHaveText(/^฿[1-9]/);
  await expect(figure(page, 'F223').first()).toBeVisible();
});
