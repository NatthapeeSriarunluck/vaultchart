// Every page of the app opens without errors or broken text, and has no serious accessibility findings in either theme.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { PAGES, sectionOf } from '../../src/app/routes';
import { BROKEN, SHORT, expect, open, shown, test } from './support';

const MONEY = PAGES.filter(p => sectionOf(p).name !== 'Markets');      // the short fixture has nothing for the two pages under Markets

/** Something is there, and none of it is what a figure that went wrong looks like. */
async function reads(page: Page) {
  const text = await page.locator('main').innerText();
  expect.soft(text.trim().length).toBeGreaterThan(40);
  expect.soft(text.match(BROKEN) ?? []).toEqual([]);
}

// The main fixture is read in the tests of accessibility below, which open the same pages.
for (const { path } of MONEY) test(`${path} opens on the short fixture`, async ({ page }) => { await open(page, path, SHORT); await reads(page); });

for (const look of ['dark', 'light'] as const) test.describe(`accessibility, ${look} theme`, () => {
  test.use({ look });
  for (const { path } of PAGES)
    test(`${path} opens and has no serious accessibility findings`, async ({ page }) => {
      await open(page, path);
      await reads(page);
      // Logos further down load only when scrolled to, and a missing one becomes a letter: load them all first.
      await page.evaluate(() => Promise.all([...document.images].map(img => { img.loading = 'eager'; return img.decode().catch(() => {}); })).then(() => undefined));
      await shown(page);
      const { violations } = await (look === 'dark' ? new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']) : new AxeBuilder({ page }).withRules('color-contrast')).analyze();      // all else is the same in either look
      expect(violations.filter(v => v.impact === 'serious' || v.impact === 'critical').flatMap(v => v.nodes.map(n => `${v.id}: ${n.html.slice(0, 160)} ${n.any[0]?.message ?? ''}`))).toEqual([]);
    });
});
