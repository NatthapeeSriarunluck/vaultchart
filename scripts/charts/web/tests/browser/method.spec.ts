// How the figures are worked out, in words (docs/vaultchart/spec.md, 8.5): the definitions, the notes and the rows of the Sheet. That the words fit the server is checked in tests/unit/method.test.ts.
import type { Page } from '@playwright/test';
import { GLOSSARY } from '../../src/pages/ledger/glossary';
import { notes } from '../../src/pages/ledger/notes';
import { FORMATS } from '../../src/pages/ledger/sheetFormats';
import { expect, open, setStored, test } from './support';
import { sound } from './sound';

const PAGE = '/ledger/method', PHONE = { width: 390, height: 844 }, PARTS = ['Definitions', 'How the figures are worked out', 'Rows of the Google Sheet'];
const main = (page: Page) => page.locator('main'), list = (page: Page) => page.getByRole('navigation', { name: 'On this page' });
const heading = (page: Page, name: string, level = 3) => main(page).getByRole('heading', { name, exact: true, level });
/** How far the top of a heading is under the bar. The browser leaves 76 px, so that the bar does not cover it. */
const under = async (page: Page, name: string, level = 3) => Math.round((await heading(page, name, level).boundingBox())!.y);
const hash = (page: Page) => new URL(page.url()).hash;

test.describe('every form of the page', () => sound([PAGE, `${PAGE}#sheet-the-portfolios-tab`]));

test('it has the definitions, then the notes, then the rows of the Sheet, and the list beside them names every part in that order', async ({ page }) => {
  await open(page, PAGE);
  expect(await main(page).getByRole('heading', { level: 2 }).allInnerTexts()).toEqual(PARTS);
  const names = [GLOSSARY.map(group => group.title), notes('THB').map(note => note.name), FORMATS.map(format => format.name)];
  expect(await main(page).getByRole('heading', { level: 3 }).allInnerTexts()).toEqual(names.flat());
  expect(await list(page).getByRole('link').allInnerTexts()).toEqual(PARTS.flatMap((part, i) => [part, ...names[i]]));
  for (const { name, text } of GLOSSARY.flatMap(group => group.terms)) await expect.soft(main(page).locator(`#${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`)).toHaveText(name + text.replaceAll('**', ''));
});

test('every link on it leads to a place that is there once, and no asterisk is left', async ({ page }) => {
  await open(page, PAGE);
  const { links, lost, twice } = await main(page).evaluate(main => {
    const ids = [...main.querySelectorAll('[id]')].map(el => el.id), links = [...main.querySelectorAll('a')].map(a => a.getAttribute('href')!);
    return { links: links.length, lost: links.filter(to => !ids.includes(to.slice(1))), twice: ids.filter((id, i) => ids.indexOf(id) !== i) };
  });
  expect([links > 90, lost, twice]).toEqual([true, [], []]);
  await expect(main(page)).not.toContainText('*');
});

test('an address with the name of a note opens there and keeps it, also after a reload', async ({ page }) => {
  await open(page, `${PAGE}#note-how-cash-is-followed`);
  expect([hash(page), await under(page, 'How cash is followed')]).toEqual(['#note-how-cash-is-followed', 76]);
  expect(new URL(page.url()).searchParams.get('p')).toBe('Total');
  await page.reload();
  await expect.poll(() => under(page, 'How cash is followed')).toBe(76);
  await open(page, `${PAGE}#nothing-here`);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('a link in the list or among the words goes there and is in the address, and Back returns', async ({ page }) => {
  await open(page, PAGE);
  await list(page).getByRole('link', { name: 'Balance', exact: true }).click();
  await expect.poll(() => under(page, 'Balance')).toBe(76);
  expect(hash(page)).toBe('#sheet-balance');
  await main(page).locator('#sheet-balance + div').getByRole('link', { name: 'How cash is followed' }).click();
  await expect.poll(() => under(page, 'How cash is followed')).toBe(76);
  await page.goBack();
  await expect.poll(() => under(page, 'Balance')).toBe(76);
  await page.goBack();
  await expect(heading(page, 'Definitions', 2)).toBeInViewport();
  expect(hash(page)).toBe('');
});

test('the list stays in reach on a wide window, stands above the page on a narrow one, and opens with a button on a phone', async ({ page }) => {
  const seen = (page: Page) => list(page).getByRole('link', { name: 'Definitions' });
  await open(page, PAGE);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(seen(page)).toBeInViewport({ ratio: 1 });
  await list(page).getByRole('link', { name: 'What stops the reading' }).scrollIntoViewIfNeeded();
  await expect(list(page).getByRole('link', { name: 'What stops the reading' })).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(seen(page)).not.toBeInViewport();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(seen(page)).toBeInViewport();
  await page.setViewportSize(PHONE);
  await expect(seen(page)).toBeHidden();
  await list(page).getByRole('button', { name: 'On this page' }).click();
  await list(page).getByRole('link', { name: 'Goal', exact: true }).click();
  await expect.poll(() => under(page, 'Goal')).toBe(76);
});

test('no line of text is too long to read, and an example fits a phone', async ({ page }) => {
  await open(page, PAGE);
  expect(await main(page).locator('p, dd, li').evaluateAll(all => Math.max(...all.map(el => el.getBoundingClientRect().width)))).toBeLessThan(640);
  await page.setViewportSize({ width: 360, height: 780 });
  expect(await main(page).locator('dl dd, dl dt').evaluateAll(all => all.filter(el => el.scrollWidth > el.clientWidth).map(el => el.textContent))).toEqual([]);
});

test('the notes speak in the currency that is shown', async ({ page }) => {
  await setStored(page, { currency: 'USD' });
  await open(page, `${PAGE}#note-currency`);
  await expect(main(page)).toContainText('Every row is converted to USD');
  await expect(main(page)).not.toContainText('converted to THB');
});

test('the way to it from Home lands on it', async ({ page }) => {
  await open(page, '/');
  await main(page).getByRole('link', { name: 'How the figures are worked out' }).click();
  await expect(heading(page, 'Definitions', 2)).toBeInViewport();
});
