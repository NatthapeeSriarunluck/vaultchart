// A letter that is typed stands in its field at once, also where much hangs on it: what follows from it is drawn when there is time, and never holds up the next key.
import type { Page } from '@playwright/test';
import { expect, open, shown, test } from './support';

const DOTS = '•••••', hide = (page: Page) => page.getByRole('button', { name: 'Hide amounts' }).click();

for (const [path, field, table, find] of [['/performance/purchases', 'Search purchases', 'Every purchase', 'nvda'], ['/ledger', 'Search transactions', 'Transactions', 'nvda']] as const) test.describe(path, () => {
  const rows = (page: Page) => page.getByRole('table', { name: table, exact: true }).locator('tbody tr[data-key]');

  test('the letter is there first and the table follows it, together with the count over it', async ({ page }) => {
    await open(page, path);
    const all = await rows(page).count();
    const [text, then] = await page.getByRole('textbox', { name: field }).evaluate(async (input: HTMLInputElement, [name, find]) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, find);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await null;      // by now everything is drawn that the letter waits for
      return [input.value, document.querySelectorAll(`table[aria-label="${name}"] tbody tr[data-key]`).length] as const;
    }, [table, find] as const);
    expect([text, then]).toEqual([find, all]);
    await expect.poll(() => rows(page).count()).toBeLessThan(all);
    await expect(page.locator('main').getByRole('status').filter({ hasText: ` of ${all}` })).toContainText(`${await rows(page).count()} of ${all}`);
  });

  test('amounts that are hidden go from a table that was searched', async ({ page }) => {
    await open(page, path);
    const all = await rows(page).count();
    await page.getByRole('textbox', { name: field }).fill(find);
    await expect.poll(() => rows(page).count()).toBeLessThan(all);
    const figures = rows(page).locator('[data-kind="money"]');
    await expect(figures.first()).toHaveText(/\d/);
    await hide(page);
    for (const text of await figures.allTextContents()) expect(text).toMatch(new RegExp(`^(${DOTS}.*|—)$`));
  });
});

test.describe('/plan', () => {
  /** What React last gave to the row of a holding: another object each time that the row is drawn. */
  const drawn = (page: Page, id: string) => page.evaluateHandle(id => { const row = document.querySelector(`[data-fig="F228"][data-row="${id}"]`)!.closest('tr')!; return (row as unknown as Record<string, unknown>)[Object.keys(row).find(key => key.startsWith('__reactProps'))!]; }, id);
  const target = (page: Page, id: string) => page.getByRole('spinbutton', { name: `Target for ${id}`, exact: true });

  test('a key in the target of one holding draws that one only', async ({ page }) => {
    await page.route('**/api/plan/rebalance*targets=%7B%22*', () => {});      // no answer, which does change the others
    await open(page, '/plan');
    const [ko, v] = [await drawn(page, 'KO'), await drawn(page, 'V')];
    await target(page, 'KO').fill('30');
    await expect(page.getByRole('button', { name: 'Clear: Target for KO' })).toBeVisible();
    expect(await v.evaluate((was, now) => was === now, await drawn(page, 'V'))).toBe(true);
    expect(await ko.evaluate((was, now) => was === now, await drawn(page, 'KO'))).toBe(false);
  });

  test('targets typed one after another are all kept, and hidden amounts go', async ({ page }) => {
    await open(page, '/plan');
    for (const [id, share] of [['KO', '30'], ['V', '10'], ['AAPL', '20']]) await target(page, id).fill(share);
    await shown(page);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('vc.targets.Total')!))).toEqual({ KO: 30, V: 10, AAPL: 20 });
    const figures = page.locator('main [data-fig="F228"], main [data-fig="F232"]');
    await expect(figures.first()).toHaveText(/\d/);
    await hide(page);
    for (const text of await figures.allTextContents()) expect(text).toMatch(new RegExp(`${DOTS}|^–$`));
  });
});
