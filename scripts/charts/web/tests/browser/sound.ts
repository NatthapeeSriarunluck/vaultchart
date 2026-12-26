// What holds for every page that has been redesigned (docs/vaultchart/spec.md, 7.8, 7.9 and 10): axe finds no fault in either look, nothing is wider than the window,
// text can be read on the colour under it, and on a phone everything to tap is 44 px.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, faint, open, shown, test } from './support';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'], TAP = 44, main = (page: Page) => page.locator('main');
const size = (width: number) => ({ width, height: width < 720 ? 844 : 900 });
/** By how many pixels the page can be scrolled sideways. */
export const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
/** What is too small for a finger, with its size. Left out: a link among words, and a tile, whose size is what it says (the list beside a map, or another view of the page, opens the same).
 *  A tap anywhere in a row opens its holding, so there the row counts, and one on the words beside a checkbox is one on the box. */
export const small = (page: Page) => main(page).locator('a, button, select, input').evaluateAll((all, TAP) => all.filter(el => el.checkVisibility() && getComputedStyle(el).display !== 'inline' && !el.closest('[data-tile]'))
  .map(el => ({ name: (el as HTMLElement).innerText || el.getAttribute('aria-label'), at: (el.matches('[data-holding]') && el.closest('tbody tr') || el.matches('[type="checkbox"]') && el.closest('label') || el).getBoundingClientRect() }))
  .filter(({ at }) => at.width && (at.height < TAP - 0.5 || at.width < TAP - 0.5)).map(({ name, at }) => `${name} ${Math.round(at.width)}x${Math.round(at.height)}`), TAP);

async function fits(page: Page, path: string, width: number) {
  await expect.soft.poll(() => sideways(page), { message: `${path} at ${width} px`, timeout: 2000 }).toBeLessThanOrEqual(0);      // a chart follows the window in the next frame
  if (width < 720) expect.soft(await small(page), `${path} at ${width} px: too small to tap`).toEqual([]);
}

/** The same tests for each of `paths`, the ways a page can look. Every page is opened in the light look in smoke.spec.ts; here the look changes under the page,
 *  and only what depends on it is looked at again. */
export function sound(paths: string[]) {
  for (const width of [1440, 390]) test(`axe finds no fault, all text can be read in both looks and it fits, at ${width} px`, async ({ page }) => {
    await page.setViewportSize(size(width));
    for (const path of paths) {
      await open(page, path);
      await fits(page, path, width);
      for (const look of ['dark', 'light'] as const) {
        await page.evaluate(look => { document.documentElement.dataset.theme = look; }, look);
        const axe = new AxeBuilder({ page }).include('main'), { violations } = await (look === 'dark' ? axe.withTags(TAGS) : axe.withRules('color-contrast')).analyze();
        expect.soft(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' ')}`), `${path}, ${look}`).toEqual([]);
        expect.soft(await faint(main(page)), `${path}, ${look}: too faint`).toEqual([]);
      }
    }
  });
  test('from 360 to 1024 px it fits, and everything to tap is 44 px on a phone', async ({ page }) => {
    for (const path of paths) {
      await page.setViewportSize(size(360));      // the narrowest is the one that is opened, and the others are the same page in a wider window
      await open(page, path);
      await fits(page, path, 360);
      for (const width of [800, 1024]) { await page.setViewportSize(size(width)); await shown(page); await fits(page, path, width); }
    }
  });
}
