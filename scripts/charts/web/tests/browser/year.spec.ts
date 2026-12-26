// The Year in review (docs/vaultchart/spec.md, 8.6): how one gets there and away again, how its pages are turned, and what each of them shows.
// Its figures are compared with the expected ones in registry.spec.ts, and hidden.spec.ts hides them.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { check } from './figures';
import { sound } from './sound';
import { BROKEN, SHORT, expect, open, shown, test } from './support';

const at = (page: Page) => new URL(page.url()), slide = (page: Page) => at(page).searchParams.get('slide');
const said = (page: Page) => page.getByRole('main').getByRole('heading', { level: 2 }), steps = (page: Page) => page.getByRole('navigation', { name: 'Slides' }).getByRole('button');
const turn = (page: Page, name: 'Next' | 'Previous') => page.getByRole('button', { name, exact: true }).click();
const past = '/year/2025', now = '/year/2026';

sound([1, 3, 4, 6, 7, 8].map(n => `${now}?slide=${n}`));
test.describe('its other slides, and the year before', () => sound([`${now}?slide=2`, `${now}?slide=5`, `${past}?slide=3`, `${past}?slide=5`, `${past}?slide=6`, '/year/2019']));

// ----- there and back -----
const title = 'Year in review 2026';
test('it opens from Performance, and the cross leads back there', async ({ page }) => {
  await open(page, '/performance?p=Growth');
  await page.getByRole('link', { name: title }).click();
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  await expect(page).toHaveTitle(`${title} · Vaultchart`);
  await expect(page.getByRole('navigation', { name: 'Main' }), 'it fills the window').toHaveCount(0);
  await turn(page, 'Next'); await turn(page, 'Next');
  await expect.poll(() => slide(page)).toBe('3');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect.poll(() => at(page).pathname, 'turning pages leaves nothing to go back through').toBe('/performance');
  expect(at(page).searchParams.get('p')).toBe('Growth');
});
test('it opens from the account menu and from the search, and Esc closes it', async ({ page }) => {
  await open(page, '/holdings');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('link', { name: title }).click();
  await expect(said(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect.poll(() => at(page).pathname).toBe('/holdings');
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('review 2025');
  await page.getByRole('option', { name: 'Year in review 2025' }).click();
  await expect.poll(() => at(page).pathname).toBe(past);
});
test('it covers every portfolio, whichever is chosen, and says so on every slide', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, '/performance?p=Quality');
  await page.getByRole('link', { name: title }).click();
  for (let n = 1; n <= 8; n++) {
    await expect.poll(() => slide(page)).toBe(String(n));
    await expect(page.locator('header').getByText('Covers every portfolio', { exact: true })).toBeVisible();
    expect(await page.locator('header').evaluate(el => el.scrollWidth - el.clientWidth), 'it has its room beside the buttons').toBe(0);
    if (n < 8) await turn(page, 'Next');
  }
});
test('opened by its address, it closes to Home', async ({ page }) => {
  await open(page, now);
  await page.keyboard.press('Escape');
  await expect.poll(() => at(page).pathname).toBe('/');
});
test('on a phone it is under More', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, '/');
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('link', { name: title }).click();
  await expect(said(page)).toBeVisible();
});
test('Home names it from 15 December to 31 January, and in January it is the year before', async ({ page }) => {
  await open(page, '/');
  const link = page.getByRole('main').getByRole('link', { name: /year in review/ });
  await expect(link).toHaveCount(0);
  let day = '';
  await page.route(url => url.pathname === '/api/portfolio', async route => { const real = await route.fetch(); await route.fulfill({ response: real, json: { ...await real.json(), as_of: day } }); });
  for (const [on, year] of [['2026-12-15', '2026'], ['2027-01-31', '2026']]) {
    day = on;
    await open(page, '/');
    await expect(link).toHaveText(`Your year in review, ${year}`);
  }
  day = '2027-02-01';
  await open(page, '/');
  await expect(link).toHaveCount(0);
});
test('a year with no entries says so, and leads to Home', async ({ page }) => {
  await open(page, '/year/2019');
  await expect(said(page)).toHaveText('Nothing here');
  await expect(page.getByRole('main')).toContainText('There is nothing to look back on in 2019: the first entry is from 15 Jan 2025.');
  await page.getByRole('link', { name: 'Go to Home' }).click();
  await expect.poll(() => at(page).pathname).toBe('/');
});
test('another year takes the place of this one, at the same slide', async ({ page }) => {
  await open(page, '/performance');
  await page.getByRole('link', { name: title }).click();
  await expect(said(page)).toContainText('So far in 2026');
  await page.keyboard.press('End');
  await page.getByRole('navigation', { name: 'Years' }).getByRole('button', { name: '2025' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Year in review 2025', level: 1 })).toBeVisible();
  await expect(page.getByRole('main'), 'as when the page is opened').toBeFocused();
  expect(slide(page)).toBe('8');
  await page.keyboard.press('Escape');
  await expect.poll(() => at(page).pathname).toBe('/performance');
});

// ----- turning the pages -----
test('arrows and space turn the pages, no page turns by itself, and the pieces at the top say how far one is', async ({ page }) => {
  await open(page, now);
  await expect(steps(page)).toHaveCount(8);
  for (const [key, to] of [['ArrowRight', '2'], [' ', '3'], ['Shift+ ', '2'], ['ArrowLeft', '1'], ['ArrowLeft', '1'], ['End', '8'], ['ArrowRight', '8'], [' ', '8'], ['Home', '1']]) {
    await page.keyboard.press(key);
    await expect.poll(() => slide(page), `after ${key}`).toBe(to);
    await expect(steps(page).nth(+to - 1)).toHaveAttribute('aria-current', 'step');
  }
  await page.waitForTimeout(1500);
  expect(slide(page)).toBe('1');
});
test('a piece at the top opens its slide, and space goes on from there', async ({ page }) => {
  await open(page, now);
  await page.getByRole('button', { name: '5 of 8: What the holdings made' }).click();
  await expect(said(page)).toContainText('of the gains');
  await page.keyboard.press(' ');
  await expect(said(page)).toContainText('You opened');
  await page.getByRole('button', { name: 'Previous', exact: true }).focus();
  await page.keyboard.press(' ');
  await expect(said(page), 'a button that has the focus keeps the key').toContainText('of the gains');
});

// ----- the slides -----
const WORDS: [year: string, slide: number, words: RegExp][] = [
  [now, 1, /^So far in 2026 you are at ฿[\d,]+, up [\d.]+%\.$/], [now, 2, /^The same money in the S&P 500 would be ฿[\d,]+\. You are behind by ฿[\d,]+\.$/], [now, 3, /^You put in ฿[\d,]+\. Prices added .*, currency added .*, income added .*, and account fees took ฿[\d,]+\.$/],
  [now, 4, /^Your investments fell [\d.]+% from 20 Jan 2026 to 11 Feb 2026\. In that stretch you bought 1 time and sold 0 times\.$/], [now, 5, /^Three holdings made \d+% of the gains\. Three lost, and the worst cost ฿[\d,]+\.$/],
  [now, 6, /^You opened 1 holding, closed 0, and made 9 trades\. Fees were ฿[\d,]+ in all\.$/], [now, 7, /^1 breaker fired\. You acted on 0\. Of your purchases, 1 had no memo\.$/],
  [past, 1, /^You ended 2025 at ฿[\d,]+, up [\d.]+%\.$/], [past, 2, /^The same money in the S&P 500 would have been ฿[\d,]+\. You were behind by ฿[\d,]+\.$/], [past, 3, /currency took away ฿[\d,]+ and income added ฿[\d,]+\.$/],
];
for (const [year, n, words] of WORDS) test(`${year}, slide ${n}: one sentence says what it found, and a line under it how`, async ({ page }) => {
  await open(page, `${year}?slide=${n}`);
  await expect(said(page)).toHaveText(words);
  expect((await check(page)).wrong).toEqual([]);
});
test('the parts of the year stand between the level of its start and that of its end', async ({ page }) => {
  await open(page, `${now}?slide=3`);
  const parts = page.locator('[data-stage] li');
  await expect(parts).toHaveCount(5);
  expect(await parts.locator('> span:first-child').allInnerTexts()).toEqual(['Put in', 'Prices', 'Currency', 'Income', 'Fees']);
  const bars = await page.locator('[data-stage] rect.fill-dim, [data-stage] rect.fill-up, [data-stage] rect.fill-down').evaluateAll(all => all.map(el => { const { top, bottom } = el.getBoundingClientRect(); return [top, bottom]; }));
  for (let i = 1; i < 3; i++) expect(Math.abs(bars[i][1] - bars[i - 1][0]), 'each begins where the one before it ends').toBeLessThan(1);
});
test('on a narrow phone the names under the bars stay apart', async ({ page }) => {
  for (const width of [390, 375, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await open(page, `${now}?slide=3`);
    const names = await page.locator('[data-stage] li > span:first-child').evaluateAll(all => all.map(el => { const range = document.createRange(); range.selectNodeContents(el); const { left, right } = range.getBoundingClientRect(); return { name: el.textContent, left, right }; }));
    expect(names).toHaveLength(5);
    for (let i = 1; i < names.length; i++) expect.soft(names[i].left - names[i - 1].right, `${names[i - 1].name} and ${names[i].name} at ${width} px`).toBeGreaterThan(5);
  }
});
test('what brought nothing has no colour of a gain', async ({ page }) => {
  await open(page, `${now}?slide=3`, SHORT);
  const names = await page.locator('[data-stage] li > span:first-child').allInnerTexts(), bars = page.locator('[data-stage] rect[rx]');
  await expect(page.locator('[data-stage] li [data-fig="F377"]')).toHaveAttribute('data-raw', '0');
  await expect(bars.nth(names.indexOf('Income'))).toHaveClass('fill-dim');
  await expect(bars.nth(names.indexOf('Currency'))).toHaveClass('fill-up');
  await open(page, `${now}?slide=5`, SHORT);
  const rows = page.locator('main ol li'), bar = '.bg-up, .bg-down';
  await expect(rows.filter({ has: page.locator('[data-fig="F387"][data-raw="0"]') }).locator(bar)).toHaveCount(0);
  await expect(rows.filter({ hasNot: page.locator('[data-fig="F387"][data-raw="0"]') }).first().locator(bar)).toHaveCount(1);
});
test('what the holdings made stands on one line of nought and one scale, on a phone as well', async ({ page }) => {
  for (const [width, path, site] of [[390, now, SHORT], [360, past, undefined], [1440, now, undefined]] as const) {
    await page.setViewportSize({ width, height: 844 });
    await open(page, `${path}?slide=5`, site);
    const lines = await page.locator('main ol li > span[aria-hidden]').evaluateAll(all => all.map(el => [el.getBoundingClientRect().width, el.firstElementChild!.getBoundingClientRect().left].map(x => x.toFixed(1)).join(' from ')));
    expect(lines.length).toBeGreaterThan(1);
    expect(new Set(lines).size, `${path} at ${width} px: ${lines.join(', ')}`).toBe(1);
  }
});
test('the cash has the sign of its currency and not the logo of a company', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', r => { if (r.url().includes('/api/logo')) asked.push(new URL(r.url()).searchParams.get('symbol')!); });
  await open(page, `${now}?slide=6`);
  await expect(page.getByRole('row', { name: /Cash/ })).toContainText('฿');
  expect(asked).toContain('AAPL');
  expect(asked).not.toContain('Cash');
});
test('the chart goes near to the fall and marks its two ends and what was bought in it', async ({ page }) => {
  await open(page, `${now}?slide=4`);
  await expect(page.locator('circle[data-fig="F390"]')).toHaveCount(2);
  const ends = await page.locator('circle[data-fig="F390"] title').allTextContents();
  await expect(page.locator('[data-stage]').locator('xpath=..').getByRole('listitem').first(), 'what they are is in words as well').toHaveText(`Time-weighted return since 31 Dec 2025: ${ends.map(end => end.split(': ').reverse().join(' on ')).join(', ')}`);
  await expect(page.locator('[data-trade="BUY"]')).toHaveCount(1);
  await expect(page.getByRole('img', { name: 'Chart: the deepest fall of the investments in 2026' })).toBeVisible();
});
test('the weights of the start become those of the end, and the numbers of both stay', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, `${now}?slide=5`);
  await page.keyboard.press('ArrowRight');
  const names = () => page.locator('tbody th').allInnerTexts().then(all => all.map(name => name.split('\n').at(-1)));
  expect((await names())[0], 'the largest when the year began').toBe('Cash');
  await expect.poll(async () => (await names())[0], 'the largest now').toBe('AAPL');
  expect((await check(page)).wrong).toEqual([]);
});
test('the last slide has all seven, and saves them as a picture', async ({ page }) => {
  await open(page, `${now}?slide=8`);
  await expect(page.locator('dt')).toHaveText(['The value', 'The same money in the S&P 500', 'What made the change', 'The deepest fall', 'What the holdings made', 'What you did', 'Your rules']);
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save as image' }).click()]), png = readFileSync(await file.path());
  expect(file.suggestedFilename()).toBe('year-in-review-2026.png');
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect(png.readUInt32BE(16), 'its width').toBe(2400);
  expect(png.readUInt32BE(20), 'its height').toBeGreaterThan(1200);
});
type Drawn = { text: string; x: number; y: number; wide: number };
test('in the picture nothing runs into what stands beside it, it says that it covers every portfolio, and hidden amounts are dots', async ({ page }) => {
  await page.addInitScript(() => {
    const drawn: object[] = [], fill = CanvasRenderingContext2D.prototype.fillText;
    Object.assign(window, { drawn });
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y) { drawn.push({ text, x, y, wide: this.measureText(text).width }); return fill.call(this, text, x, y); };
  });
  const save = async () => {
    await page.evaluate(() => { (window as unknown as { drawn: object[] }).drawn.length = 0; });
    await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save as image' }).click()]);
    return page.evaluate(() => (window as unknown as { drawn: Drawn[] }).drawn);
  };
  for (const year of [now, past]) {
    await open(page, `${year}?slide=8`);
    const names = await page.locator('dt').allInnerTexts(), drawn = await save(), named = drawn.filter(d => names.includes(d.text));
    expect(named).toHaveLength(7);
    for (const name of named) {
      const said = drawn.find(d => d.x > name.x && Math.abs(d.y - name.y) < 3)!;
      expect.soft(said.x - name.x - name.wide, `${name.text}: room before its sentence`).toBeGreaterThan(16);
    }
    for (const d of drawn.filter(d => d.x < 1100)) expect.soft(d.x + d.wide, `${d.text}: inside the edge`).toBeLessThanOrEqual(1128);
    expect(drawn.map(d => d.text).join(' ')).toContain('Covers every portfolio.');
    expect(drawn.some(d => /฿\d/.test(d.text))).toBe(true);
  }
  await page.keyboard.press('.');
  const hidden = await save();
  expect(hidden.some(d => d.text.includes('•••••'))).toBe(true);
  expect(hidden.filter(d => /[฿$]\s*\d/.test(d.text))).toEqual([]);
});

// ----- when something is not there -----
test('a slide with nothing to say gives the reason and keeps its place', async ({ page }) => {
  await page.route(url => url.pathname === '/api/year', async route => {
    const real = await route.fetch(), year = await real.json();
    await route.fulfill({ response: real, json: { ...year, line: { ...year.line, index: null }, fired: [], no_memo: [], slides: year.slides.map((s: { id: string }) => s.id === 'index' ? { ...s, say: [], missing: 'There are no prices for SPY.' } : s.id === 'discipline' ? { ...s, say: [], missing: 'The journal has no entries yet.' } : s) } });
  });
  await open(page, `${now}?slide=2`);
  await expect(said(page)).toHaveText('There are no prices for SPY.');
  await expect(page.locator('[data-stage="index"]'), 'the owner\'s own line is there').toBeVisible();
  await open(page, `${now}?slide=7`);
  await expect(said(page)).toHaveText('The journal has no entries yet.');
  await open(page, `${now}?slide=8`);
  await expect(page.locator('dd').nth(1)).toHaveText('There are no prices for SPY.');
});
test('when the server does not answer it says so, and asks again', async ({ page }) => {
  let down = true;
  await page.route(url => url.pathname === '/api/year', route => down ? route.fulfill({ status: 200, json: { error: 'The Google Sheet could not be read' } }) : route.continue());
  await open(page, now);
  await expect(said(page)).toHaveText('This year could not be read');
  down = false;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(said(page)).toContainText('So far in 2026');
});
test('what was read before stays when it cannot be read again, and says from when it is', async ({ page }) => {
  let down = false;
  await page.route(url => url.pathname === '/api/year', route => down ? route.fulfill({ json: { error: 'The Google Sheet could not be read' } }) : route.continue());
  await open(page, `${now}?slide=2`);
  const words = await said(page).innerText(), bar = page.getByRole('main').getByRole('status').filter({ hasText: 'could not be read' });
  down = true;
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('Read the Sheet');
  await page.getByRole('option', { name: 'Read the Sheet again' }).click();
  await expect(bar).toHaveText(/^This could not be read again \(The Google Sheet could not be read\)\. It is from 19:30\.Retry$/);
  await expect(said(page)).toHaveText(words);
  down = false;
  await bar.getByRole('button', { name: 'Retry' }).click();
  await expect(bar).toHaveCount(0);
  await expect(said(page)).toHaveText(words);
});
test('amounts keep the sign of the currency they came in until those in the new one are here', async ({ page }) => {
  await open(page, `${now}?slide=3`);
  const before = await page.getByRole('main').innerText();
  let go = () => {}, asked = () => {};
  const free = new Promise<void>(done => { go = done; }), started = new Promise<void>(done => { asked = done; });
  await page.route(url => url.pathname === '/api/year' && url.searchParams.get('base') === 'USD', async route => { const answer = await route.fetch(); asked(); await free; await route.fulfill({ response: answer }); });
  const other = page.waitForResponse(r => { const { pathname, searchParams } = new URL(r.url()); return pathname === '/api/portfolio' && searchParams.get('base') === 'USD'; });
  await page.evaluate(() => { localStorage.setItem('vc.currency', '"USD"'); dispatchEvent(new StorageEvent('storage', { key: 'vc.currency', newValue: '"USD"' })); });
  await other; await started;      // the year is asked for in dollars once the portfolio has come in them
  expect(await page.getByRole('main').innerText()).toBe(before);
  go();
  await expect(said(page)).toHaveText(/^You put in \$/);
  expect((await check(page, { base: 'USD', basis: 'average', p: 'Total' })).wrong).toEqual([]);
});
test('the short fixture has a year as well', async ({ page }) => {
  for (let n = 1; n <= 8; n++) {
    await open(page, `${now}?slide=${n}`, SHORT);
    const slide = page.locator('main section[aria-label]');      // one that says that the year could not be read has no name
    await expect(slide).toHaveCount(1);
    expect((await slide.innerText()).match(BROKEN) ?? [], `slide ${n}`).toEqual([]);
  }
});

// ----- what moves -----
/** From now on, keep every state in which the line of the value is drawn. */
const watched = (page: Page) => page.evaluate(() => { const seen: string[] = []; Object.assign(window, { seen }); const look = () => { const d = document.querySelector('[data-stage] svg[role=img] path[stroke-width="2"]')?.getAttribute('d'); if (d && d !== seen.at(-1)) seen.push(d); requestAnimationFrame(look); }; look(); });
const states = (page: Page) => page.evaluate(() => (window as unknown as { seen: string[] }).seen.length);
test.describe('with movement', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });
  const lines = (page: Page) => page.locator('[data-stage] svg[role=img] path[stroke-width="2"]').first().getAttribute('d');
  test('the line goes from one slide to the next, and is where it belongs within a third of a second and at the next key', async ({ page }) => {
    await open(page, `${now}?slide=2`);
    const before = await lines(page);
    await watched(page);
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => states(page), 'states on the way').toBeGreaterThan(3);
    await page.waitForTimeout(400);
    const after = await lines(page);
    expect(after).not.toBe(before);
    await page.reload(); await shown(page); await page.waitForTimeout(400);
    expect(await lines(page), 'it ends where a page opened there has it').toBe(after);
  });
  test('the rows of the last slide come to rest once', async ({ page }) => {
    await page.addInitScript(() => { let moved = 0; const animate = Element.prototype.animate; Object.assign(window, { moved: () => moved }); Element.prototype.animate = function (...how) { if (this.closest('dl')) moved++; return animate.apply(this, how); }; });
    const moved = () => page.evaluate(() => (window as unknown as { moved: () => number }).moved());
    await open(page, `${now}?slide=8`);
    expect(await moved(), 'each row').toBe(7);
    await page.keyboard.press('.');
    await expect(page.locator('dd').first()).toContainText('•••••');
    await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save as image' }).click()]);
    expect(await moved(), 'and not again when amounts are hidden or the picture is saved').toBe(7);
    await page.getByRole('navigation', { name: 'Years' }).getByRole('button', { name: '2025' }).click();
    await expect.poll(moved, 'those of another year do').toBe(14);
  });
  test('no amount passes through another value on the way', async ({ page }) => {
    await open(page, `${now}?slide=2`);
    await page.evaluate(() => { const seen = new Set<string>(); Object.assign(window, { seen }); new MutationObserver(() => { for (const el of document.querySelectorAll('[data-fig]')) seen.add(`${(el as HTMLElement).dataset.fig} ${(el as HTMLElement).dataset.part ?? ''} ${(el as HTMLElement).dataset.row ?? ''} ${el.textContent}`); }).observe(document.body, { subtree: true, childList: true, characterData: true }); });
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/slide=3/);
    await page.waitForTimeout(500);
    const seen = await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen].filter(line => /^F37[4-8] /.test(line)));
    expect(new Set(seen).size, 'each amount once in the sentence and once at its bar').toBe(10);
  });
});
test('nothing moves for people who ask for less motion', async ({ page }) => {
  await open(page, `${now}?slide=2`);
  await watched(page);
  await page.keyboard.press('ArrowRight');
  await expect(said(page)).toContainText('You put in');
  await page.waitForTimeout(400);
  // Where it was and where it belongs, and for a frame in between at the height the chart had, when its longer sentence came first. On its way it has more than three, as above.
  expect(await states(page), 'the line is where it belongs at once').toBeLessThanOrEqual(3);
  for (const n of [5, 6, 8]) {      // the slides that move with animations of the browser
    await open(page, `${now}?slide=${n}`);
    expect(await page.evaluate(() => document.getAnimations().length), `slide ${n}`).toBe(0);
  }
});
