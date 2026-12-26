// The design pieces on a page of their own (docs/vaultchart/spec.md, 7.3 to 7.8): what opens on hover, focus and tap, figures of every kind, and what moves.
// ds.page.tsx is built here, in memory, and served from an address that only these tests answer. It is in no build of the app.
import AxeBuilder from '@axe-core/playwright';
import tailwind from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Locator, Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { build, type Rolldown } from 'vite';
import { MAIN, expect, open, test as base } from './support';

const HERE = '/ds-page/', TYPES: Record<string, string> = { js: 'text/javascript', css: 'text/css', woff2: 'font/woff2' };
let files: Map<string, string | Uint8Array>;
const test = base.extend<{ at: (width?: number, look?: 'dark' | 'light') => Promise<void> }>({
  at: async ({ page }, use) => {
    await page.route(url => url.pathname.startsWith(HERE), route => {
      const name = new URL(route.request().url()).pathname.slice(HERE.length);
      if (!name) return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><title>Pieces</title><meta name="viewport" content="width=device-width, initial-scale=1">${[...files.keys()].map(f => f.endsWith('.css') ? `<link rel="stylesheet" href="${HERE}${f}">` : f.endsWith('.js') ? `<script type="module" src="${HERE}${f}"></script>` : '').join('')}<div id="root"></div></html>` });
      return files.has(name) ? route.fulfill({ contentType: TYPES[name.split('.').at(-1)!], body: typeof files.get(name) === 'string' ? files.get(name) as string : Buffer.from(files.get(name) as Uint8Array) }) : route.fulfill({ status: 404 });
    });
    await use(async (width = 1440, look = 'dark') => {
      await page.setViewportSize({ width, height: width < 720 ? 844 : 900 });
      await page.goto(`${MAIN}${HERE}?look=${look}`);
      await expect(trigger(page, 'Total')).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
    });
  },
});
test.beforeAll(async () => {
  const made = await build({ configFile: false, root: fileURLToPath(new URL('../..', import.meta.url)), base: HERE, logLevel: 'error', publicDir: false, plugins: [react(), tailwind()],
    build: { write: false, rolldownOptions: { input: 'tests/browser/ds.page.tsx' } } }) as Rolldown.RolldownOutput;
  files = new Map(made.output.map(f => [f.fileName, f.type === 'chunk' ? f.code : f.source]));
});

const trigger = (page: Page, text: string) => page.locator('main, [data-at]').getByRole('button', { name: new RegExp(`^${text} `) }).and(page.locator('[aria-expanded]')).first();
const popover = (page: Page) => page.locator('[popover]');
const box = async (what: Locator) => (await what.boundingBox())!;
const drawn = (page: Page) => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
/** The popover is inside the window and not over what opened it. */
async function fits(page: Page, of: Locator) {
  await expect(popover(page)).toHaveCount(1);
  await drawn(page);
  const at = await box(popover(page)), from = await box(of), { width, height } = page.viewportSize()!;
  expect.soft([at.x >= 7.5, at.y >= 7.5, at.x + at.width <= width - 7.5, at.y + at.height <= height - 7.5], `inside the window: ${JSON.stringify(at)}`).toEqual([true, true, true, true]);
  expect.soft(at.y >= from.y + from.height || at.y + at.height <= from.y, `not over what opened it: ${JSON.stringify([at, from])}`).toBe(true);
  return { at, from };
}

// ----- the popover -----
test('it opens when the pointer rests on it, stays while the pointer is in it, and closes when the pointer leaves', async ({ page, at }) => {
  await at();
  await expect(popover(page)).toHaveCount(0);
  await expect(page.getByText('Cash and holdings')).toHaveCount(0);          // what is in it is in the page only while it is open
  await trigger(page, 'Total').hover();
  await expect(popover(page)).toContainText('Cash and holdings');
  await expect(trigger(page, 'Total')).toHaveAttribute('aria-expanded', 'true');
  const { at: panel } = await fits(page, trigger(page, 'Total'));
  await page.mouse.move(panel.x + 20, panel.y + 20, { steps: 8 });
  await page.waitForTimeout(400);
  await expect(popover(page)).toHaveCount(1);
  await page.mouse.move(700, 850);
  await expect(popover(page)).toHaveCount(0);
  await expect(trigger(page, 'Total')).toHaveAttribute('aria-expanded', 'false');
});

test('one that the pointer only passes over does not open', async ({ page, at }) => {
  await at();
  const from = await box(trigger(page, 'Total'));
  await page.mouse.move(from.x + 5, from.y + 5);
  await page.mouse.move(700, 850);
  await page.waitForTimeout(400);
  await expect(popover(page)).toHaveCount(0);
});

test('a click keeps it open when the pointer leaves, and a click on it again or beside it closes it', async ({ page, at }) => {
  await at();
  for (const close of [() => trigger(page, 'Total').click(), () => page.mouse.click(700, 850)]) {
    await trigger(page, 'Total').click();
    await page.mouse.move(700, 850);
    await page.waitForTimeout(400);
    await expect(popover(page)).toHaveCount(1);
    await close();
    await page.mouse.move(700, 850);
    await expect(popover(page)).toHaveCount(0);
  }
});

test('with the keyboard it opens on focus, Tab goes into it and out of it, and there is one at a time', async ({ page, at }) => {
  await at();
  await page.keyboard.press('Tab');
  await expect(trigger(page, 'Total')).toBeFocused();
  await expect(popover(page)).toContainText('Cash and holdings');
  await page.keyboard.press('Tab');
  await expect(popover(page).getByRole('link')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(trigger(page, 'Today')).toBeFocused();
  await expect(popover(page)).toHaveText('The session before');
  await page.keyboard.press('Shift+Tab');
  await expect(popover(page)).toContainText('Cash and holdings');
  await page.keyboard.press('Enter');
  await expect(popover(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(popover(page)).toHaveCount(1);
  await trigger(page, 'Strip').scrollIntoViewIfNeeded();
  await trigger(page, 'Corner').hover();                       // the pointer opens another
  await expect(popover(page)).toHaveText(/In sight/);
});

test('Escape closes it and the focus stays, also when it was on a link in it; one opened by the pointer leaves the focus alone', async ({ page, at }) => {
  await at();
  await page.keyboard.press('Tab');
  await expect(popover(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(popover(page)).toHaveCount(0);
  await expect(trigger(page, 'Total')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(popover(page).getByRole('link')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(popover(page)).toHaveCount(0);
  await expect(trigger(page, 'Total')).toBeFocused();
  await trigger(page, 'Today').hover();
  await expect(popover(page)).toHaveText('The session before');
  await page.keyboard.press('Escape');
  await expect(popover(page)).toHaveCount(0);
  await expect(trigger(page, 'Total')).toBeFocused();
});

test('the page has its keys while one is open', async ({ page, at }) => {
  await at();
  await trigger(page, 'Total').hover();
  await expect(popover(page)).toHaveCount(1);
  await page.keyboard.press('Shift+Slash');
  await expect(page.getByText('Listed 1 times')).toBeVisible();
  await page.mouse.move(700, 850);
  await expect(popover(page)).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(popover(page)).toHaveCount(1);
  await page.keyboard.press('Shift+Slash');
  await expect(page.getByText('Listed 2 times')).toBeVisible();
});

test('it closes when another page or portfolio is asked for', async ({ page, at }) => {
  await at();
  for (const left of ['vc-visit', 'popstate']) {
    await trigger(page, 'Total').click();
    await expect(popover(page)).toHaveCount(1);
    await page.evaluate(left => { dispatchEvent(new Event(left)); }, left);
    await expect(popover(page), left).toHaveCount(0);
    await page.mouse.move(700, 850);
  }
});

test('in a window it is over the window, and Escape closes it first and then the window; one left under a window or a menu does not take their Escape', async ({ page, at }) => {
  await at();
  await page.getByRole('button', { name: 'Sort' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Inside/ }).click();
  await expect(popover(page).getByRole('link')).toBeVisible();
  await popover(page).getByRole('link').click({ trial: true });      // nothing lies over it, and it can be used
  await page.keyboard.press('Escape');
  await expect(popover(page)).toHaveCount(0);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Menu' }).click();
  await trigger(page, 'Total').hover();
  await expect(popover(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByText('In the menu')).toHaveCount(0);
  await expect(popover(page)).toHaveCount(0);
});

test('it stays in the window: beside the edge, above when there is no room below, scrolling when it is taller than its room', async ({ page, at }) => {
  for (const width of [1440, 390]) {
    await at(width);
    await trigger(page, 'Corner').click();
    const { at: panel, from } = await fits(page, trigger(page, 'Corner'));
    expect.soft(panel.y + panel.height, 'above it').toBeLessThanOrEqual(from.y);
    await trigger(page, 'Long one').click();
    await expect(popover(page)).toContainText('Line 80');
    await fits(page, trigger(page, 'Long one'));
    await popover(page).getByText('Line 80').scrollIntoViewIfNeeded();
    await expect(popover(page).getByText('Line 80')).toBeInViewport();
    await expect(popover(page)).toHaveAttribute('tabindex', '0');           // for the arrow keys
  }
});

test('in a strip that scrolls it is seen whole, follows what it belongs to, and closes when that is scrolled out of sight', async ({ page, at }) => {
  await at(390);
  const strip = page.locator('[data-at="strip"]');
  await trigger(page, 'Strip').click();
  await fits(page, trigger(page, 'Strip'));
  const before = await box(popover(page));
  expect(before.width).toBeGreaterThan(200);
  await strip.evaluate(el => { el.scrollLeft = 90; });
  await drawn(page);
  expect((await box(popover(page))).x).toBeCloseTo((await box(trigger(page, 'Strip'))).x, 0);
  expect((await box(popover(page))).x).toBeLessThan(before.x);
  await strip.evaluate(el => { el.scrollLeft = 500; });
  await expect(popover(page)).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true });
  test('a tap opens it and another closes it, a tap on the next one or beside it closes it as well, and it is large enough to tap', async ({ page, at }) => {
    await at(390);
    await trigger(page, 'Total').tap();
    await expect(popover(page)).toContainText('Cash and holdings');
    await fits(page, trigger(page, 'Total'));
    await popover(page).getByText('Cash and holdings').tap();
    await expect(popover(page)).toHaveCount(1);
    await trigger(page, 'Total').tap();
    await expect(popover(page)).toHaveCount(0);
    await trigger(page, 'Total').tap();
    await trigger(page, 'Today').tap();
    await expect(popover(page)).toHaveText('The session before');
    await page.touchscreen.tap(200, 320);
    await expect(popover(page)).toHaveCount(0);
    for (const target of await page.locator('[aria-expanded], [data-at="figures"] a, [role="group"] button').all()) { const { width, height } = await box(target); expect.soft(Math.min(width, height), await target.innerText()).toBeGreaterThanOrEqual(43.9); }
  });
});

// ----- figures -----
const figure = (page: Page, id: string) => page.locator(`[data-at="figures"] [data-fig="${id}"]`);
test('a figure of any length stays in its place and on one line, at every width', async ({ page, at }) => {
  for (const [width, display] of [[1440, 72], [390, 52]] as const) {
    await at(width);
    expect(await figure(page, 'F005').evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeCloseTo(display, 0);
    for (const [id, text] of [['F005', '฿1,234,567'], ['F067', '+฿12,345,678'], ['F011', '−฿123,456,789,012']]) {
      await expect(figure(page, id)).toHaveText(text);
      expect(await figure(page, id).evaluate((el: HTMLElement) => el.innerText)).toBe(text);
      const wrong = await figure(page, id).evaluate(el => { const range = document.createRange(); range.selectNodeContents(el); const place = el.closest('.vc-fit')!.getBoundingClientRect(), at = range.getBoundingClientRect(); return { over: at.right - place.right, lines: new Set([...range.getClientRects()].map(r => Math.round(r.bottom / 12))).size > 2 }; });
      expect.soft(wrong.over, `${id} at ${width} px`).toBeLessThanOrEqual(0.5);
      expect.soft(wrong.lines, `${id} at ${width} px`).toBe(false);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  }
});

test('a dash has its reason in sight, or opens it in a table; an estimate and an old price say so', async ({ page, at }) => {
  await at();
  await expect(page.getByText('Needs 6 months of history; there are 4.')).toBeVisible();
  await expect(page.getByText('from 12 Dec · est.')).toBeVisible();
  await expect(figure(page, 'F064')).toHaveCSS('text-decoration-style', 'dotted');
  const dash = page.getByRole('button', { name: '— Why there is no figure' });
  await dash.focus();
  await dash.hover();
  await expect(popover(page)).toHaveText('No price in the last days.');
  expect(await page.locator('[title]').count()).toBe(0);              // nothing for the pointer alone
});

test('a figure keeps its place until it is there', async ({ page, at }) => {
  await at();
  await page.getByRole('button', { name: 'Answer' }).scrollIntoViewIfNeeded();
  const place = page.locator('[data-at="figures"] > div').nth(5), before = await box(place);
  await expect(place).toContainText('On its way', { ignoreCase: true });
  await page.getByRole('button', { name: 'Answer' }).click();
  await expect(figure(page, 'F010')).toHaveText('฿38,000');
  expect(await box(place)).toEqual(before);
});

for (const look of ['dark', 'light'] as const) test(`nothing serious is wrong for people who need more help, ${look}`, async ({ page, at }) => {
  await at(1440, look);
  await trigger(page, 'Total').click();
  await expect(popover(page)).toHaveCount(1);
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.filter(v => v.impact === 'serious' || v.impact === 'critical').flatMap(v => v.nodes.map(n => `${v.id}: ${n.html.slice(0, 160)} ${n.any[0]?.message ?? ''}`))).toEqual([]);
});

test('Newsreader arrives without moving anything', async ({ page, at: _ }) => {
  let go = () => {};
  const free = new Promise<void>(done => { go = done; });
  await page.route(/newsreader-latin-wght/, async route => { await free; await route.fallback(); });
  const sentence = page.locator('[data-at="sentence"]'), ready = page.goto(`${MAIN}${HERE}`).catch(() => {});
  await expect(sentence).toBeVisible();
  test.skip(!await page.evaluate(() => document.fonts.load('16px "Newsreader stand-in"').then(all => all.length > 0, () => false)), 'neither Georgia nor Gelasio is installed here');
  const lines = () => sentence.evaluate(el => { const range = document.createRange(); range.selectNodeContents(el.firstChild!); return { height: el.getBoundingClientRect().height, wide: range.getBoundingClientRect().width, top: range.getBoundingClientRect().top }; });
  expect(await page.evaluate(() => document.fonts.check('28px "Newsreader Variable"'))).toBe(false);
  const before = await lines();
  go();
  await ready;
  await page.evaluate(() => document.fonts.load('28px "Newsreader Variable"'));
  await drawn(page);
  expect(await page.evaluate(() => document.fonts.check('28px "Newsreader Variable"'))).toBe(true);
  const after = await lines();
  expect(after.height).toBe(before.height);
  expect(Math.abs(after.top - before.top)).toBeLessThan(1);
  expect(Math.abs(after.wide / before.wide - 1)).toBeLessThan(0.03);
});

// ----- what moves -----
/** But for the colour of a button under the pointer. */
const moving = (page: Page) => page.evaluate(() => document.getAnimations().filter(a => !(a instanceof CSSTransition && /color/.test(a.transitionProperty))).map(a => { const e = a.effect as KeyframeEffect; return { ms: Number(e.getComputedTiming().duration), what: Object.keys(e.getKeyframes()[0]).filter(k => !/offset|easing|composite/i.test(k)).join() }; }));
test.describe('for those who have nothing against movement', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });
  test('a figure that changes with a choice fades from the old to the new, and never shows a third value', async ({ page, at }) => {
    await at();
    await page.getByRole('button', { name: 'Quality' }).scrollIntoViewIfNeeded();
    const held = page.locator('[data-at="figures"] > div').first(), before = await box(held), texts = await page.evaluate(() => {
      const place = document.querySelector('[data-at="figures"] .vc-fit')!, seen = new Set<string>();
      Object.assign(window, { seen, watching: setInterval(() => place.querySelectorAll('button span').forEach(e => (e as HTMLElement).innerText.split('\n').forEach(t => { if (/\d/.test(t)) seen.add(t); })), 5) });
      return [...seen];
    });
    expect(texts).toEqual([]);
    await page.evaluate(() => { const animate = Element.prototype.animate, faded: string[] = []; Object.assign(window, { faded }); Element.prototype.animate = function (frames, how) { if (this.closest('[data-at="figures"]')) faded.push(`${(frames as PropertyIndexedKeyframes).opacity} in ${(how as KeyframeAnimationOptions).duration}`); return animate.call(this, frames, how); }; });
    await page.getByRole('button', { name: 'Quality' }).click();
    await expect(figure(page, 'F005')).toHaveText('฿98,765', { timeout: 100 });      // the new one is there at once
    expect((await moving(page)).every(m => m.ms <= 200 && m.what !== 'transform')).toBe(true);
    await expect.poll(() => moving(page)).toEqual([]);
    expect(await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen].sort())).toEqual(['฿1,234,567', '฿98,765']);
    expect(await page.evaluate(() => [...new Set((window as unknown as { faded: string[] }).faded)].sort())).toEqual(['0,1 in 200', '1,0 in 200']);
    await expect(held.locator('[aria-hidden="true"]')).toHaveCount(0);                // the old one is gone
    expect(await box(held)).toEqual(before);
  });
  test('a new price, a choice made with a key and amounts that are hidden change at once', async ({ page, at }) => {
    await at();
    await page.getByRole('button', { name: 'A new price' }).click();
    await expect(figure(page, 'F005')).toHaveText('฿1,235,567');
    expect(await moving(page)).toEqual([]);
    await page.getByRole('button', { name: 'Quality' }).focus();
    await page.keyboard.press('Enter');
    await expect(figure(page, 'F005')).toHaveText('฿99,765');
    expect(await moving(page)).toEqual([]);
    await page.getByRole('button', { name: 'Total', exact: true }).last().click();
    await page.getByRole('button', { name: 'Hide' }).click();
    expect(await page.locator('main').innerText()).not.toMatch(/99,765|1,235,567/);
  });
  test('a page rises into place after a click, and not when it is the first or was asked for with a key', async ({ page, at }) => {
    await at();
    expect(await moving(page)).toEqual([]);
    // Noted as it starts: on a busy machine it is over before one can ask for it.
    await page.evaluate(() => { const animate = Element.prototype.animate, risen: unknown[] = []; Object.assign(window, { risen }); Element.prototype.animate = function (frames, how) { if (this.matches('[data-at="page"]')) risen.push((how as KeyframeAnimationOptions).duration); return animate.call(this, frames, how); }; });
    const risen = () => page.evaluate(() => (window as unknown as { risen: number[] }).risen);
    await page.getByRole('button', { name: 'Quality' }).click();
    await expect(page.locator('[data-at="page"]')).toContainText('The page of Quality');
    expect(await risen()).toEqual([200]);
    await expect.poll(() => moving(page)).toEqual([]);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-at="page"]')).toContainText('The page of Total');
    expect(await risen()).toEqual([200]);
  });
  test('the line under the tabs slides after a click and is there at once with a key', async ({ page }) => {
    await open(page, '/performance');
    const tabs = page.getByRole('navigation', { name: 'Performance pages' }), line = tabs.locator('[aria-current] i'), under = async (name: string) => { const a = await box(line), b = await box(tabs.getByRole('link', { name })); return Math.abs(a.x - b.x) + Math.abs(a.width - b.width); };
    await tabs.getByRole('link', { name: 'Income' }).click();
    await expect(tabs.getByRole('link', { name: 'Income' })).toHaveAttribute('aria-current', 'page');
    await expect.poll(() => under('Income')).toBeLessThan(1);
    // Slowed down, so that it can be seen on its way.
    await page.evaluate(() => { const animate = Element.prototype.animate; Element.prototype.animate = function (frames, how) { return animate.call(this, frames, { ...how as KeyframeAnimationOptions, duration: 60_000 }); }; });
    const from = await box(line);
    await tabs.getByRole('link', { name: 'Risk' }).click();
    await expect(tabs.getByRole('link', { name: 'Risk' })).toHaveAttribute('aria-current', 'page');
    expect(Math.abs((await box(line)).x - from.x), 'it starts where it was').toBeLessThan(6);
    await page.keyboard.press(']');
    await expect(tabs.getByRole('link', { name: 'Income' })).toHaveAttribute('aria-current', 'page');
    expect(await under('Income'), 'at once').toBeLessThan(1);
  });
});
test('nothing moves for those who ask for less motion', async ({ page, at }) => {
  await at();
  await page.getByRole('button', { name: 'Quality' }).click();
  await expect(figure(page, 'F005')).toHaveText('฿98,765');
  await trigger(page, 'Today').click();
  await expect(popover(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByText('In the menu')).toBeVisible();
  expect(await moving(page)).toEqual([]);
});
