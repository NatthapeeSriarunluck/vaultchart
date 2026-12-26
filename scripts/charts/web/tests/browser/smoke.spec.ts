// Every page of the app opens without errors or broken text, and has no serious accessibility findings in either theme.
import AxeBuilder from '@axe-core/playwright';
import { PAGES, sectionOf } from '../../src/app/routes';
import { BROKEN, SHORT, expect, open, shown, test } from './support';

const MONEY = PAGES.filter(p => sectionOf(p).name !== 'Markets');      // the short fixture has nothing for the two pages under Markets

for (const [fixture, pages, site] of [['main', PAGES, undefined], ['short', MONEY, SHORT]] as const)
  for (const { path } of pages)
    test(`${path} opens on the ${fixture} fixture`, async ({ page }) => {
      await open(page, path, site);
      const text = await page.locator('body').innerText();
      expect(text.trim().length).toBeGreaterThan(40);
      expect(text.match(BROKEN) ?? []).toEqual([]);
    });

test('a page opens at its top, wherever the last one was left', async ({ page }) => {
  await open(page, '/performance');
  await page.getByRole('heading', { name: 'Month by month' }).evaluate(el => el.scrollIntoView());
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(200);
  await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: 'Holdings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Holdings', level: 1, exact: true })).toBeAttached();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

for (const look of ['dark', 'light'] as const) test.describe(`accessibility, ${look} theme`, () => {
  test.use({ look });
  for (const { path } of PAGES)
    test(`${path} has no serious accessibility findings`, async ({ page }) => {
      await open(page, path);
      // Logos further down load only when scrolled to, and a missing one becomes a letter: load them all first.
      await page.evaluate(() => Promise.all([...document.images].map(img => { img.loading = 'eager'; return img.decode().catch(() => {}); })).then(() => undefined));
      await shown(page);
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(violations.filter(v => v.impact === 'serious' || v.impact === 'critical').flatMap(v => v.nodes.map(n => `${v.id}: ${n.html.slice(0, 160)} ${n.any[0]?.message ?? ''}`))).toEqual([]);
    });
});
