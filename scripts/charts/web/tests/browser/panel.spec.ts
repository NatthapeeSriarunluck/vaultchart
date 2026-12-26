// One holding, beside the page it is opened from and as a page of its own: the address, the browser's history, the keys, the focus,
// and what a phone makes of it (docs/vaultchart/spec.md, 6.2, 6.4 and 7.5).
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { MAIN, expect, faint, open, shown, test } from './support';

const panel = (page: Page) => page.locator('[data-panel]');
const main = (page: Page) => page.locator('main');
const row = (page: Page, ticker: string) => main(page).locator('tbody tr').filter({ has: page.locator(`[data-holding="${ticker}"]`) }).first();
const at = (page: Page) => page.evaluate(() => location.pathname + location.search);
const entries = (page: Page) => page.evaluate(() => history.length);
/** The holdings of the page's table, from the top. */
const listed = (page: Page) => main(page).locator('tbody [data-holding]').evaluateAll(all => all.map(el => (el as HTMLElement).dataset.holding!));
/** The panel shows this holding, with its figures. */
async function opened(page: Page, ticker: string) {
  await expect(panel(page)).toHaveCount(1);
  await expect.poll(() => at(page).then(a => a.split('?')[0])).toBe('/h/' + ticker);
  await expect(panel(page).getByRole('heading', { level: 2 }).first()).toBeVisible();
}
const press = (what: Locator) => what.click({ position: { x: 4, y: 4 } });

const FROM_TABLE = '/holdings?p=Total&cols=performance&sort=-value';
test.describe('beside the page', () => {
  const FROM = FROM_TABLE;

  test('one step back closes it however many holdings were walked through, and brings back the address and the row', async ({ page }) => {
    await open(page, FROM);
    const before = await at(page), all = await listed(page), held = await entries(page);
    await row(page, all[1]).locator('td').nth(2).click();
    await opened(page, all[1]);
    expect(await entries(page)).toBe(held + 1);
    for (const ticker of all.slice(2, 5)) { await page.keyboard.press('j'); await opened(page, ticker); }
    await page.keyboard.press('k');
    await opened(page, all[3]);
    await row(page, all[6]).locator('td').nth(2).click();        // the page behind can still be used, and another row takes the place of the one that is open
    await opened(page, all[6]);
    expect(await entries(page)).toBe(held + 1);
    await page.goBack();
    await expect(panel(page)).toHaveCount(0);
    expect(await at(page)).toBe(before);
    await expect(row(page, all[6])).toBeFocused();
    await page.goForward();
    await opened(page, all[6]);
  });

  for (const [name, close] of [['Esc', (page: Page) => page.keyboard.press('Escape')], ['its button', (page: Page) => panel(page).getByRole('button', { name: 'Close' }).click()], ['the browser', (page: Page) => page.goBack()]] as const)
    test(`${name} closes it and gives back the address and the focus`, async ({ page }) => {
      await open(page, FROM);
      const before = await at(page);
      await row(page, 'KO').locator('td').nth(2).click();
      await opened(page, 'KO');
      await expect(panel(page)).toBeFocused();
      await close(page);
      await expect(panel(page)).toHaveCount(0);
      expect(await at(page)).toBe(before);
      await expect(row(page, 'KO')).toBeFocused();
    });

  test('a click on the page behind leaves it open, and a choice made there is kept when it closes', async ({ page }) => {
    await open(page, FROM);
    await row(page, 'KO').locator('td').nth(2).click();
    await opened(page, 'KO');
    await main(page).click({ position: { x: 4, y: 4 } });
    await opened(page, 'KO');
    const detail = main(page).getByRole('button', { name: 'Detail', exact: true });
    await detail.click();
    await expect(detail).toHaveAttribute('aria-pressed', 'true');
    await opened(page, 'KO');
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(() => at(page)).toContain('cols=detail');
    await expect(detail).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await shown(page);
    await expect(detail).toHaveAttribute('aria-pressed', 'true');
  });

  test('another page or another portfolio is an entry of its own, and Back returns to the panel over the page it was on', async ({ page }) => {
    await open(page, FROM);
    await row(page, 'KO').locator('td').nth(2).click();
    await opened(page, 'KO');
    await page.getByRole('link', { name: 'Allocation', exact: true }).click();
    await expect(panel(page)).toHaveCount(0);
    expect(await at(page)).toContain('/holdings/allocation');
    await page.goBack();
    await opened(page, 'KO');
    await expect(row(page, 'KO')).toBeVisible();
    await page.goBack();
    await expect(panel(page)).toHaveCount(0);
    expect(await at(page)).toContain('/holdings?');
  });

  test('Enter opens the row that J and K have reached, and Shift with Enter opens it as a page', async ({ page }) => {
    await open(page, FROM);
    const all = await listed(page), steps = 1 + await row(page, all[2]).evaluate((el: HTMLTableRowElement) => el.sectionRowIndex);      // the cash has a row as well
    for (let i = 0; i < steps; i++) await page.keyboard.press('j');
    await expect(row(page, all[2])).toBeFocused();
    await page.keyboard.press('Enter');
    await opened(page, all[2]);
    await page.keyboard.press('Escape');
    await expect(row(page, all[2])).toBeFocused();
    await page.keyboard.press('Shift+Enter');
    await expect(page.getByRole('link', { name: 'Back to Holdings' })).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    expect((await at(page)).split('?')[0]).toBe('/h/' + all[2]);
    await page.goBack();
    expect((await at(page)).split('?')[0]).toBe('/holdings');
  });

  test('J and K stop at the ends of the table and never fade or slide', async ({ page }) => {
    await open(page, FROM);
    const all = await listed(page);
    await row(page, all[0]).locator('td').nth(2).click();
    await opened(page, all[0]);
    await page.waitForFunction(() => !document.getAnimations().length);
    await page.keyboard.press('k');
    await opened(page, all[0]);
    await page.keyboard.press('j');
    expect(await page.evaluate(() => document.querySelector('[data-panel]')!.getAnimations({ subtree: true }).length)).toBe(0);
    await opened(page, all[1]);
  });

  test('it slides in for a pointer, stays still for a key, and with reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, FROM);
    const seen = () => page.evaluate(() => new Promise<number>(done => {
      const look = new MutationObserver(() => { const el = document.querySelector('[data-panel]'); if (el) { look.disconnect(); requestAnimationFrame(() => done(el.getAnimations().length)); } });
      look.observe(document.body, { childList: true, subtree: true });
    }));
    const pointer = seen();
    await row(page, 'KO').locator('td').nth(2).click();
    expect(await pointer).toBe(1);
    await page.keyboard.press('Escape');
    const key = seen();
    await page.keyboard.press('Enter');
    expect(await key).toBe(0);
    await page.keyboard.press('Escape');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const still = seen();
    await row(page, 'KO').locator('td').nth(2).click();
    expect(await still).toBe(0);
  });

  test('Esc closes what lies over it first', async ({ page }) => {
    await open(page, FROM);
    await row(page, 'KO').locator('td').nth(2).click();
    await opened(page, 'KO');
    await page.keyboard.press('Control+k');
    await expect(page.locator('dialog[open]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await opened(page, 'KO');
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
  });

  test('the palette opens a holding over the page, and another one in place of it', async ({ page }) => {
    await open(page, '/performance');
    const find = async (name: string) => { await page.keyboard.press('Control+k'); await page.getByRole('combobox', { name: /Search/ }).fill(name); await page.getByRole('option').first().click(); };
    const held = await entries(page);
    await find('KO');
    await opened(page, 'KO');
    await find('NVDA');
    await opened(page, 'NVDA');
    expect(await entries(page)).toBe(held + 1);
    await page.keyboard.press('Escape');
    expect((await at(page)).split('?')[0]).toBe('/performance');
  });

  test('at 1440 px the page makes room, and on a smaller screen the panel lies over it', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, FROM);
    await row(page, 'KO').locator('td').nth(1).click();
    await opened(page, 'KO');
    const box = async (what: Locator) => (await what.boundingBox())!;
    await expect.poll(async () => (await box(panel(page))).x).toBe(800);
    expect((await box(panel(page))).width).toBe(640);
    expect((await box(main(page))).x + (await box(main(page))).width).toBeLessThanOrEqual(800);
    await page.setViewportSize({ width: 1200, height: 900 });
    expect((await box(panel(page))).x).toBe(560);
    expect((await box(main(page))).x + (await box(main(page))).width).toBeGreaterThan(560);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});

test.describe('where the focus goes when it closes', () => {
  /** The rows of a holding, where the page has several. */
  const rows = (page: Page, ticker: string) => main(page).locator('tbody tr').filter({ has: page.locator(`[data-holding="${ticker}"]`) });

  for (const [name, width, height, path] of [['the table', 1440, 700, FROM_TABLE], ['a long list on a phone', 390, 844, '/reviews/all']] as const)
    test(`the row that J has gone to can be seen: ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, path);
      const all = await listed(page);
      await press(row(page, all[0]).locator('td').nth(1));
      await opened(page, all[0]);
      for (const ticker of all.slice(1)) { await page.keyboard.press('j'); await opened(page, ticker); }
      await page.keyboard.press('Escape');
      await expect(panel(page)).toHaveCount(0);
      await expect(row(page, all.at(-1)!)).toBeFocused();
      await page.waitForTimeout(300);                     // the browser puts the page back to where it was a moment later
      await expect(row(page, all.at(-1)!)).toBeInViewport({ ratio: 1 });
    });

  for (const path of ['/ledger', '/reviews/calendar'])
    test(`of several rows of one holding on ${path} it is the one that was pressed, by the pointer and by Enter, and J goes on from there`, async ({ page }) => {
      await open(page, path);
      const all = await listed(page), ticker = all.find((t, i) => all.indexOf(t) !== i && all.lastIndexOf(t) < all.length - 1)!, last = rows(page, ticker).last();
      const lines = main(page).locator('tbody tr:not(:has(th[scope=colgroup]))'), place = await last.evaluate((el, all) => (all as Element[]).indexOf(el), await lines.elementHandles());
      await press(last.locator('td').nth(1));
      await opened(page, ticker);
      await page.keyboard.press('Escape');
      await expect(last).toBeFocused();
      await page.keyboard.press('Enter');
      await opened(page, ticker);
      await page.keyboard.press('Escape');
      await expect(last).toBeFocused();
      await page.keyboard.press('j');
      await expect(lines.nth(place + 1)).toBeFocused();
    });

  test('another row pressed meanwhile is the one', async ({ page }) => {
    await open(page, '/ledger');
    const all = await listed(page), ticker = all.find((t, i) => all.indexOf(t) !== i)!;
    await press(rows(page, ticker).first().locator('td').nth(1));
    await opened(page, ticker);
    await press(rows(page, ticker).last().locator('td').nth(1));
    await page.keyboard.press('Escape');
    await expect(rows(page, ticker).last()).toBeFocused();
  });

  test('a row that went elsewhere because the page was sorted meanwhile can be seen', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 700 });
    await open(page, '/ledger');
    const of = rows(page, (await listed(page))[1]).first();
    await press(of.locator('td').nth(1));
    await expect(panel(page)).toHaveCount(1);
    const id = await of.evaluate(el => { el.setAttribute('data-was', ''); return el.textContent; });
    await main(page).getByRole('columnheader', { name: /^Date/ }).getByRole('button').click();
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    const now = page.locator('tr[data-was]');
    await expect(now).toBeFocused();
    expect(await now.textContent()).toBe(id);
    await expect(now).toBeInViewport({ ratio: 1 });
  });

  test('where the page has no row of the one shown last, it is the row that was pressed', async ({ page }) => {
    await open(page, '/holdings');
    await press(row(page, 'KO').locator('td').nth(1));
    await opened(page, 'KO');
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: /Search/ }).fill('MSFT');
    await page.getByRole('option').first().click();
    await opened(page, 'MSFT');
    await page.keyboard.press('Escape');
    await expect(row(page, 'KO')).toBeFocused();
  });

  test('where the page has no row of it, it is the page, and Tab goes on from its top', async ({ page }) => {
    await open(page, '/plan/goal');
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: /Search/ }).fill('KO');
    await page.getByRole('option').first().click();
    await opened(page, 'KO');
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect(main(page)).toBeFocused();
    expect(await main(page).evaluate(el => getComputedStyle(el).outlineStyle), 'without a ring round all of it').toBe('none');
  });
});

test('the page of a holding begins at its top, opened from a page that was scrolled, and loaded again', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  for (const way of ['the link', 'a reload']) {
    await open(page, '/ledger');
    await page.evaluate(() => scrollTo(0, 500));
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(500);
    await row(page, 'KO').locator('[data-holding]').evaluate((el: HTMLElement) => el.click());
    await opened(page, 'KO');
    if (way === 'a reload') await page.reload(); else await panel(page).getByRole('link', { name: 'Open full page' }).click();
    await expect(main(page).getByRole('heading', { level: 1 }), way).toBeVisible();
    await shown(page);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => scrollY), way).toBe(0);
    await page.goBack();
    if (way === 'a reload') {                              // the browser then finds the page before it empty, and has nothing to scroll
      await shown(page);
      await page.evaluate(() => scrollTo(0, 400));
      await page.goForward();
      await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => scrollY), 'and Forward finds the page of the holding where that was left').toBe(0);
      continue;
    }
    await expect.poll(() => page.evaluate(() => scrollY), 'Back finds the page where it was left').toBe(500);
  }
});

test('three pages with a holding over each are walked back through one by one, over a change of portfolio too, or left all at once', async ({ page }) => {
  await open(page, '/holdings');
  const held = await entries(page), went = [await at(page)];
  const over = async (ticker: string) => { await row(page, ticker).locator('td').nth(1).click(); await opened(page, ticker); went.push('/h/' + ticker); };
  await over('KO');
  await page.getByRole('link', { name: 'Ledger', exact: true }).first().click();
  await expect(panel(page)).toHaveCount(0);
  await shown(page);
  went.push(await at(page));
  await over('TSLA');
  await page.getByRole('link', { name: 'Holdings', exact: true }).first().click();
  await shown(page);
  went.push(await at(page));
  await page.getByTitle('Portfolio and currency', { exact: true }).click();
  await page.getByRole('group', { name: 'Portfolio', exact: true }).first().getByRole('button', { name: /^Quality/ }).click();
  await expect.poll(() => at(page)).toContain('p=Quality');
  await shown(page);
  went.push(await at(page));
  await over('KO');
  expect(await entries(page)).toBe(held + went.length - 1);
  for (const before of went.slice(0, -1).reverse()) {
    await page.goBack();
    await expect.poll(async () => { const now = await at(page); return before.startsWith('/h/') ? now.split('?')[0] : now; }).toBe(before);
    await expect(panel(page)).toHaveCount(before.startsWith('/h/') ? 1 : 0);
  }
  for (const steps of [went.length - 1, went.length - 3]) {      // to the first page, and to the second, from the holding over the last one
    await page.evaluate(by => history.go(by), went.length - 1);
    await opened(page, 'KO');
    await page.evaluate(by => history.go(by), -steps);
    await expect(panel(page)).toHaveCount(0);
    await shown(page);
    expect(await at(page)).toBe(went[went.length - 1 - steps]);
    if (steps < went.length - 1) break;
  }
});

test('Escape held down closes what lies over the panel, and not the panel as well', async ({ page }) => {
  await open(page, '/holdings');
  await row(page, 'KO').locator('td').nth(1).click();
  await opened(page, 'KO');
  await page.keyboard.press('Control+k');
  await expect(page.locator('dialog[open]')).toBeVisible();
  for (let i = 0; i < 6; i++) { await page.keyboard.down('Escape'); await page.waitForTimeout(40); }          // the same key again without letting go is a repeat
  await page.keyboard.up('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await opened(page, 'KO');
});

test('what was sold but never bought opens its chart, and J passes over it', async ({ page }) => {
  await open(page, '/ledger');
  const each = [...new Set(await listed(page))], i = each.indexOf('GE');
  expect(i).toBeGreaterThan(0);
  await row(page, each[i - 1]).locator('td').nth(1).click();
  await opened(page, each[i - 1]);
  await page.keyboard.press('j');
  await opened(page, each[i + 1]);
  await page.keyboard.press('Escape');
  await row(page, 'GE').locator('td').nth(1).click();
  await expect(page).toHaveURL(/\/markets\/chart\/GE/);
});

test.describe('as a page of its own', () => {
  test('opened directly or loaded again it is a page, with a way to the holdings', async ({ page }) => {
    await open(page, '/h/AAPL80.BK');
    await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    await page.getByRole('link', { name: 'Back to Holdings' }).click();
    await shown(page);
    expect((await at(page)).split('?')[0]).toBe('/holdings');
  });

  test('a panel that is loaded again becomes a page, and Back still leads to the page it was over', async ({ page }) => {
    await open(page, '/holdings?cols=valuation');
    const before = await at(page);
    await row(page, 'KO').locator('td').nth(1).click();
    await opened(page, 'KO');
    await page.reload();
    await shown(page);
    await expect(panel(page)).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Back to Holdings' })).toBeVisible();
    await page.goBack();
    await shown(page);
    expect(await at(page)).toBe(before);
    await expect(panel(page)).toHaveCount(0);
  });

  test('"Open full page" takes the place of the panel', async ({ page }) => {
    await open(page, '/holdings');
    const before = await at(page), held = await entries(page);
    await row(page, 'KO').locator('td').nth(1).click();
    await opened(page, 'KO');
    await panel(page).getByRole('link', { name: 'Open full page' }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Back to Holdings' })).toBeVisible();
    expect(await entries(page)).toBe(held + 1);
    await page.goBack();
    expect(await at(page)).toBe(before);
  });

  for (const asked of ['ZZZZ', 'EURUSD=X', '^GSPC', 'constructor', 'a b'])
    test(`${asked} was never held, and the page says so`, async ({ page }) => {
      await page.route('**/api/holding?*', async route => { const answer = await route.fetch(); expect(answer.status()).toBe(404); await route.fulfill({ response: answer }); });
      await page.goto(MAIN + '/h/' + encodeURIComponent(asked));
      await expect(main(page).getByRole('heading', { name: 'Nothing here' })).toBeVisible();
      await expect(main(page)).toContainText(asked.toUpperCase());
      await expect(main(page).getByRole('link', { name: 'Go to Home' })).toBeVisible();
    });

  test('without a ticker there is nothing', async ({ page }) => {
    await page.goto(MAIN + '/h');
    await expect(main(page).getByRole('heading', { name: 'Nothing here' })).toBeVisible();
  });
});

test.describe('over the chart page', () => {
  test('a holding opens from the list beside the chart, and the engine leaves the keys to it', async ({ page }) => {
    await open(page, '/markets/chart/KO');
    const before = await at(page);
    await page.getByRole('link', { name: 'Open KO as a holding' }).click();
    await opened(page, 'KO');
    await page.keyboard.press('a');                                  // on the chart a letter begins a search
    await page.keyboard.press('+');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await opened(page, 'KO');
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    expect(await at(page)).toBe(before);
  });
});

test('over the chart the tab has the name of the holding, the chart stays what it was, and its price is back when the holding closes', async ({ page }) => {
  await open(page, '/markets/chart/NVDA');
  await expect(page).toHaveTitle(/^NVDA [\d.,]+ · Vaultchart$/);
  const title = await page.title(), asked: string[] = [];
  page.on('request', r => { const url = new URL(r.url()); if (url.pathname === '/api/chart') asked.push(url.searchParams.get('symbol')!); });
  await page.getByRole('link', { name: 'Open KO as a holding' }).click();
  await opened(page, 'KO');
  await expect(page).toHaveTitle('KO · Vaultchart');
  await page.keyboard.press('j');
  await shown(page);
  await expect(page).toHaveTitle(/^[A-Z]+[\w.-]* · Vaultchart$/);
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(page).toHaveTitle(title);
  await page.getByRole('link', { name: 'Open NVDA as a holding' }).click();
  await opened(page, 'NVDA');
  await expect(page, 'also of the one whose chart it is').toHaveTitle('NVDA · Vaultchart');
  await page.keyboard.press('Escape');
  await expect(page).toHaveTitle(title);
  expect(asked.filter(symbol => symbol !== 'NVDA'), 'charts read for another symbol').toEqual([]);
});

for (const width of [1200, 390]) test(`when the sign-in has ended the panel asks for it as well, at ${width} px`, async ({ page, context }) => {
  await page.setViewportSize({ width, height: 844 });
  await open(page, '/holdings');
  await press(row(page, 'KO').locator('td').nth(1));
  await opened(page, 'KO');
  await context.newPage().then(async other => { await other.goto(MAIN + '/icon.svg'); await other.evaluate(() => { new BroadcastChannel('vc-sign-in').postMessage('ended'); }); await other.close(); });
  await expect(panel(page)).toContainText('Your sign-in has ended.');
  await expect(panel(page).getByRole('button', { name: 'Sign in again' })).toBeVisible();
  await expect(page.locator('[data-raw]')).toHaveCount(0);
});

test('a part that was opened stays open for the holdings after it, sold ones too, also when those are not here yet', async ({ page }) => {
  for (const late of ['**/api/journal?*', '**/api/journal', '**/api/holding?*']) await page.route(late, async route => { await new Promise(done => setTimeout(done, 500)); await route.continue(); });
  await open(page, '/ledger');
  const each = [...new Set(await listed(page))].filter(t => t !== 'GE'), sold = each.indexOf('DIS');
  expect(sold).toBeGreaterThan(0);
  await row(page, each[sold - 1]).locator('td').nth(1).click();
  await opened(page, each[sold - 1]);
  const heading = panel(page).getByRole('button', { name: 'Trades and dividends', exact: true });
  await heading.click();
  for (const ticker of each.slice(sold, sold + 3)) {
    await page.keyboard.press('j');
    await opened(page, ticker);
    await expect(heading, ticker).toBeVisible();
    await expect(heading, ticker).toHaveAttribute('aria-expanded', 'true');
  }
});

test('the heading of a table in the panel stays right under its bar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.route('**/api/holding?*', async route => { const response = await route.fetch(), a = await response.json(); await route.fulfill({ response, json: { ...a, trades: Array.from({ length: 10 }, (_, i) => ({ ...a.trades[0], id: `t${i}` })) } }); });
  await open(page, '/holdings');
  await row(page, 'KO').locator('td').nth(1).click();
  await opened(page, 'KO');
  await panel(page).getByRole('button', { name: 'Trades and dividends', exact: true }).click();
  const table = panel(page).getByRole('table', { name: 'Trades and dividends' });
  await table.locator('tbody tr').nth(4).evaluate(el => { const box = el.closest('[data-panel]')!; box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - 60; });
  const bar = (await panel(page).locator(':scope > div').first().boundingBox())!, head = (await table.locator('thead th').first().boundingBox())!;
  expect(Math.abs(head.y - (bar.y + bar.height))).toBeLessThanOrEqual(1);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('it fills the screen, nothing behind it can be reached, and Back closes it', async ({ page }) => {
    await open(page, '/holdings');
    const before = await at(page);
    await press(row(page, 'KO').locator('td').nth(1));
    await opened(page, 'KO');
    const box = (await panel(page).boundingBox())!;
    expect([box.x, box.y, box.width, box.height]).toEqual([0, 0, 390, 844]);
    expect(await page.evaluate(() => !!document.querySelector('main')!.closest('[inert]'))).toBe(true);
    await panel(page).getByRole('button', { name: 'Back' }).click();
    await expect(panel(page)).toHaveCount(0);
    expect(await at(page)).toBe(before);
    expect(await page.evaluate(() => !!document.querySelector('main')!.closest('[inert]'))).toBe(false);
  });

  test('a swipe from the left edge goes back, one from further in does not', async ({ page }) => {
    await open(page, '/holdings');
    await press(row(page, 'KO').locator('td').nth(1));
    await opened(page, 'KO');
    const swipe = (from: number, to: number) => panel(page).evaluate((el, [a, b]) => {
      const touch = (x: number) => new Touch({ identifier: 1, target: el, clientX: x, clientY: 400 }), send = (type: string, x: number) => el.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: type === 'touchend' ? [] : [touch(x)], changedTouches: [touch(x)] }));
      send('touchstart', a); send('touchmove', b); send('touchend', b);
    }, [from, to]);
    await swipe(120, 320);
    await page.waitForTimeout(100);
    await opened(page, 'KO');
    await swipe(8, 40);
    await page.waitForTimeout(100);
    await opened(page, 'KO');
    await swipe(8, 220);
    await expect(panel(page)).toHaveCount(0);
  });
});

for (const look of ['dark', 'light'] as const) test.describe(`${look} theme`, () => {
  test.use({ look });
  for (const width of [1440, 390]) test(`a holding has no accessibility findings and can be read, beside the page and as a page of its own, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const sound = async (where: string, said: string) => {
      const { violations } = await new AxeBuilder({ page }).include(where).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect.soft(violations.flatMap(v => v.nodes.map(n => `${v.id}: ${n.html.slice(0, 160)} ${n.any[0]?.message ?? ''}`)), said).toEqual([]);
      expect.soft(await faint(page.locator(where)), `${said}: what can hardly be read`).toEqual([]);
    };
    for (const ticker of ['KO', 'TSLA']) {
      await open(page, '/holdings');
      await press(row(page, ticker));
      await opened(page, ticker);
      const folded = panel(page).locator(':is(h2, h3, h4) > button[aria-expanded="false"]');
      while (await folded.count()) await folded.first().click();
      await shown(page);
      await sound('[data-panel]', `${ticker}, beside the page`);
    }
    for (const ticker of ['AAPL', 'V', 'MSFT']) {
      await open(page, '/h/' + ticker);
      await sound('main', `${ticker}, as a page`);
    }
  });
});
