// Home (docs/vaultchart/spec.md, 8.1 and 8.2): what is on it and in which order, the card of what needs attention in each of its states, and the way
// from each part of it. That its figures are right is checked by registry.spec.ts and figures.spec.ts.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import type { AttentionAnswer, AttentionRow, PortfolioAnswer } from '../../src/data/api';
import { MAIN, expect, open, setStored, shown, test } from './support';

const main = (page: Page) => page.locator('main'), card = (page: Page) => main(page).locator('section').filter({ has: page.getByRole('heading', { name: 'Needs attention' }) });
const panel = (page: Page) => page.locator('[data-panel]');
const said = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);
const row = (over: Partial<AttentionRow>): AttentionRow => ({ rank: 1, verdict: 'sell', tickers: ['TSLA'], name: 'Tesla', weight: { value: .1 }, reason: 'Sales fell for two years. Your rule says sell.', date: null, days: null, ...over });
const CALM: AttentionAnswer = { today: '2026-05-20', state: 'calm', text: 'Nothing needs doing. 9 memos checked, no breaker fired. Next check: Feb 2027.', warning: '', rows: [], first: 5, more: 0, lines: [], count: 0, unsure: false,
  portfolios: { Total: 0, Quality: 0, Growth: 0, 'World index': 0, Bitcoin: 0 } };
/** What the server says needs attention, in place of the fixture's own. */
const attention = (page: Page, answer: Partial<AttentionAnswer> | { error: string }) => page.route(url => url.pathname === '/api/attention', route => route.fulfill({ json: 'error' in answer ? answer : { ...CALM, ...answer } }));
/** The server's own main answer, changed. */
const changed = (page: Page, change: (D: PortfolioAnswer) => void) => page.route(url => url.pathname === '/api/portfolio', async route => { const answer = await route.fetch(), D = await answer.json(); change(D); await route.fulfill({ response: answer, json: D }); });
const details = (page: Page) => page.locator('[data-layer], :popover-open').filter({ visible: true }).last();
const reviews = (page: Page) => page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: /^Reviews/ });

test('Home reads from the whole to the parts, in a column of at most 1120 px', async ({ page }) => {
  await open(page, '/');
  const tops = await main(page).evaluate(main => {
    const top = (el: Element | null) => el ? Math.round(el.getBoundingClientRect().top) : NaN, fig = (id: string) => main.querySelector(`[data-fig="${id}"]`), titled = (name: string) => [...main.querySelectorAll('h2')].find(h => h.textContent === name) ?? null;
    return [fig('F005'), fig('F006'), fig('F010'), fig('F009'), titled('Needs attention'), fig('F012'), fig('F011'), titled('Portfolios')].map(top);
  });
  expect(tops.every(Number.isFinite), String(tops)).toBe(true);
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  const { width } = (await card(page).boundingBox())!;
  expect(width).toBeLessThanOrEqual(1120);
  await expect(main(page).getByText(/^Latest trade \d{1,2} \w{3} \d{4}\. Prices from Yahoo Finance/)).toBeVisible();
});

test('the sentence covers the whole history, whatever period the chart shows, and names the portfolio', async ({ page }) => {
  await open(page, '/');
  const sentence = main(page).getByText(/^Since \d{1,2} \w{3} \d{4} you are .*(ahead of|behind) the same money in the S&P 500\.$/), text = await sentence.innerText();
  await page.getByRole('group', { name: 'Period', exact: true }).getByRole('button', { name: '1M', exact: true }).click();
  await shown(page);
  expect(await sentence.innerText()).toBe(text);
  await main(page).getByRole('button', { name: /^Quality/ }).first().click();
  await expect.poll(() => said(page, 'p')).toBe('Quality');
  await expect(main(page).getByText(/^Since \d{1,2} \w{3} \d{4}, Quality is .*(ahead of|behind) the same money in the S&P 500\.$/)).toBeVisible();
});

test('today is written small and in no colour of gain or loss', async ({ page }) => {
  await open(page, '/');
  for (const id of ['F006', 'F007']) {
    const marked = main(page).locator(`[data-fig="${id}"]`);
    expect(await marked.count()).toBeGreaterThan(0);
    expect(await marked.evaluateAll(all => all.map(el => [!!el.closest('.up, .down'), parseFloat(getComputedStyle(el).fontSize)])), id).toEqual(Array(await marked.count()).fill([false, 13]));
  }
});

// ----- what needs attention -----
test('with nothing to do the card is one line, and says so only then', async ({ page }) => {
  await attention(page, {});
  await open(page, '/');
  await expect(card(page).getByText(CALM.text, { exact: true })).toBeVisible();
  await expect(card(page).getByRole('listitem')).toHaveCount(0);
  await expect(reviews(page)).toHaveAccessibleName('Reviews');
});

for (const [name, answer] of [
  ['a breaker without a reading', { state: 'calm_with_gaps', text: 'No rule has fired, but 3 breakers have no reading.' }],
  ['memos that could not be checked', { state: 'unknown', text: 'Memos could not be checked (they were last updated on 1 Jan 2026), so this is not an all-clear.', portfolios: { Total: null, Quality: null, Growth: null, 'World index': null, Bitcoin: null } }],
] as const) test(`with ${name} the card never says that nothing needs doing`, async ({ page }) => {
  await attention(page, answer);
  await open(page, '/');
  await expect(card(page).getByText(answer.text, { exact: true })).toBeVisible();
  await expect(card(page)).not.toContainText('Nothing needs doing');
  const counts = await main(page).locator('[data-fig="F319"]').evaluateAll(all => all.map(el => (el as HTMLElement).innerText));
  expect(counts).toEqual(Array(5).fill(answer.state === 'unknown' ? '—' : '0'));
  await expect(reviews(page)).toHaveAccessibleName(answer.state === 'unknown' ? 'Reviews. Memos could not be read' : 'Reviews');
});

test('a server that cannot answer about the memos is no all-clear either', async ({ page }) => {
  await attention(page, { error: 'The memo files cannot be read' });
  await open(page, '/');
  await expect(card(page)).toContainText('Memos could not be checked (The memo files cannot be read), so this is not an all-clear.');
  await expect(main(page).locator('[data-fig="F319"]').first()).toHaveText('—');
  await expect(reviews(page)).toHaveAccessibleName('Reviews. Memos could not be read');
});

for (const [name, answer, count, called] of [
  ['an all-clear', {}, '—', 'Reviews. Memos could not be read'],
  ['a list', { state: 'attention', text: '', rows: [row({})], count: 1, portfolios: { Total: 1, Quality: 1, Growth: 0, 'World index': 0, Bitcoin: 0 } }, '1', 'Reviews, at least 1 needs attention'],
] as const) test(`${name} from before does not pass for a new one when the memos can no longer be read`, async ({ page }) => {
  let fails = false;
  await page.route(url => url.pathname === '/api/attention', route => route.fulfill({ json: fails ? { error: 'The memos could not be read.' } : { ...CALM, ...answer } }));
  await open(page, '/');
  await expect(card(page).getByRole('status')).toHaveCount(0);
  fails = true;
  await page.getByRole('button', { name: 'Read the Sheet again', exact: true }).click();
  await expect(card(page).getByRole('status')).toHaveText('Memos could not be checked again (The memos could not be read). This is from 19:30, so it is not an all-clear.');
  await expect(reviews(page)).toHaveAccessibleName(called);
  await expect(main(page).locator('[data-fig="F319"][data-row="Total"]')).toHaveText(count);
});

test('each row says which holding, how large it is and why; a row opens the holding, one of several memos opens Reviews', async ({ page }) => {
  await attention(page, { state: 'attention', text: '', count: 5, more: 2, warning: 'Some memos could not be checked (no price for KO), so this list may be incomplete.', unsure: true, portfolios: { Total: 7, Quality: 4, Growth: 2, 'World index': 1, Bitcoin: 0 },
    rows: [row({}), row({ rank: 2, verdict: 'exit', tickers: ['KO'], name: 'Coca-Cola', weight: { value: .034 }, reason: 'No memo. Write one or exit by 30 Jan 2027', date: '2027-01-30', days: 255 }), row({ rank: 5, verdict: 'due', tickers: ['AAPL', 'MSFT'], name: '', weight: null, reason: '2 memos are due for review.' })],
    lines: [{ kind: 'not_read', text: '3 breakers have no reading. They are not counted as passed.', tickers: ['KO'] }] });
  await open(page, '/');
  const rows = card(page).getByRole('list').first().getByRole('listitem');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Tesla · 10.0% · Sales fell for two years. Your rule says sell.');
  await expect(rows.nth(1)).toContainText('255 days');
  await expect(rows.nth(2)).toContainText('2 memos are due for review.');
  for (const [i, word] of [[0, /^Sell\b/], [1, /^Exit\b/], [2, /^Due\b/]] as const) await expect(rows.nth(i).getByRole('link'), 'the mark has a word of its own').toHaveAccessibleName(word);
  await expect(card(page)).toContainText('so this list may be incomplete');
  await expect(card(page)).toContainText('3 breakers have no reading. They are not counted as passed.');
  await expect(reviews(page)).toHaveAccessibleName('Reviews, at least 7 need attention');
  expect(await main(page).locator('[data-fig="F319"]').allInnerTexts(), 'each portfolio its own').toEqual(['7', '4', '2', '1', '0']);

  await rows.nth(1).getByRole('link').press('Enter');
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Coca-Cola' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(rows.nth(1).getByRole('link'), 'the way back').toBeFocused();
  await card(page).getByRole('link', { name: '2 more' }).click();
  await expect(page).toHaveURL(/\/reviews\?/);
  await page.goBack();
  await rows.nth(2).getByRole('link').click();
  await expect(page).toHaveURL(/\/reviews\?/);
});

test('what needs attention is the same whichever portfolio is chosen', async ({ page }) => {
  await open(page, '/');
  const all = await card(page).innerText();
  await open(page, '/?p=Bitcoin');
  expect(await card(page).innerText()).toBe(all);
});

// ----- the figures and their details -----
test('a row opens its holding also when that is in another portfolio than the one chosen', async ({ page }) => {
  await open(page, '/?p=Bitcoin');
  await card(page).getByRole('link', { name: /Tesla|TSLA/ }).click();
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Tesla' })).toBeVisible();
  await expect(page).toHaveURL(/\/h\/TSLA\?p=Bitcoin/);
});

test('each of the four figures says what it covers, and leads to the page that explains it', async ({ page }) => {
  for (const [p, gain, put] of [['Total', 'value minus net invested', 'deposits minus withdrawals'], ['Quality', 'value minus net invested', 'bought, less sold and paid out']]) {
    await open(page, `/?p=${p}`);
    const all = main(page).getByRole('region', { name: 'Since the start' });
    await expect(all.getByText('simple · since 15 Jan 2025', { exact: true }), p).toHaveCount(1);
    await expect(all.getByText(/^simple · same dates · ฿[\d,]+ today$/)).toHaveCount(1);
    await expect(all.getByText(gain, { exact: true })).toHaveCount(1);
    await expect(all.getByText(put, { exact: true })).toHaveCount(1);
    expect(await all.getByRole('link').evaluateAll(links => links.map(a => [a.textContent!.trim(), new URL((a as HTMLAnchorElement).href).pathname]))).toEqual(
      [['Your return', '/performance'], ['Same money in the S&P 500', '/performance'], ['Total gain', '/performance'], ['Net invested', '/ledger']]);
  }
});

test('the arrow before the move of today goes the way of its sign', async ({ page }) => {
  let by = 1;
  await changed(page, D => { D.summary.today.amount.value = 1234 * by; });
  for (by of [1, -1]) {
    await open(page, '/');
    await expect(main(page).getByRole('button', { name: /Today$/ })).toContainText(by > 0 ? /▲ \+฿1,234/ : /▼ [−-]฿1,234/);
  }
});

test('the parts of the total gain add up to it, for the Total and for a portfolio', async ({ page }) => {
  for (const p of ['Total', 'Quality']) {
    await open(page, `/?p=${p}`);
    const total = main(page).locator('[data-fig="F067"]').first();
    await total.click();
    const value = async (id: string, part = '') => { const mark = page.locator(`[data-fig="${id}"]${part && `[data-part="${part}"]`}`).filter({ visible: true }); return await mark.count() ? Number(await mark.first().getAttribute('data-raw')) : 0; };
    await expect(details(page)).toContainText('Realized gain');
    expect(await value('F059') + await value('F062') + await value('F063') + await value('F066') - await value('F065', 'account'), p).toBeCloseTo(Number(await total.getAttribute('data-raw')), 4);
    await expect(details(page).getByText('Account fees, taken off as well')).toHaveCount(p === 'Total' ? 1 : 0);
  }
});

test('the details of the value count the prices beside their own words', async ({ page }) => {
  await changed(page, D => { D.prices = { current: 5, old: 3, none: 1 }; });
  await open(page, '/');
  await main(page).locator('[data-fig="F005"]').click();
  for (const words of [/^Prices of the last days\s*5$/, /^Prices more than four days old\s*3$/, /^No price, so the last trade's\s*1$/]) await expect(details(page).locator('div').filter({ hasText: words }).last()).toBeVisible();
});

test('the index of a portfolio is explained with what was bought and sold, not with deposits', async ({ page }) => {
  for (const [p, words] of [['Total', 'The same deposits and withdrawals'], ['Quality', 'What was spent on its holdings']]) {
    await open(page, `/?p=${p}`);
    await main(page).locator('[data-fig="F041"]').first().click();
    await expect(details(page)).toContainText(`${words}`);
  }
});

test('why there is no figure can be read without a mouse', async ({ page }) => {
  const none = (withheld: string) => ({ value: null, withheld });
  await changed(page, D => {
    // as the server withholds them: the amounts of a move always have a value, their percentages may not
    const quality = D.portfolios[1]; quality.total.pct = none('Its sales brought back more than was spent.'); quality.unrealized.pct = none('Nothing is held now.'); quality.today.pct = none('Nothing was at work.');
    D.summary.today.pct = D.summary.yesterday.pct = none('Nothing was at work.'); D.same_money.SPY.session = none('The fund has no session.');
    D.methods.time = none('Nothing was invested for a time.'); D.methods.money_whole = none('No rate solves it.');
  });
  await open(page, '/');
  for (const [button, ...reasons] of [[/Quality: its gains$/, 'Simple return: Its sales brought back more than was spent.', 'Unrealized gain: Nothing is held now.', 'Today: Nothing was at work.'], [/Today$/, 'Today and The session before: Nothing was at work.', 'S&P 500: The fund has no session.'], [/Your return$/, 'Nothing was invested for a time.', 'No rate solves it.']] as const) {
    await main(page).getByRole('button', { name: button }).focus();
    for (const reason of reasons) await expect(details(page)).toContainText(reason);
    await page.keyboard.press('Escape');
  }
});

test('the four values stand on one line at any width, however many lines their labels take', async ({ page }) => {
  await open(page, '/');
  for (const width of [1440, 900, 768, 719, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const tops = await main(page).getByRole('region', { name: 'Since the start' }).evaluate(el => ['F009', 'F041', 'F067', 'F042'].map(id => Math.round(el.querySelector(`[data-fig="${id}"]`)!.closest('.vc-fit')!.getBoundingClientRect().top)));
    expect(tops[1], `${width} px: ${tops}`).toBe(tops[0]);
    expect(tops[3], `${width} px: ${tops}`).toBe(tops[2]);
    if (width >= 720) expect(tops[2], `${width} px: ${tops}`).toBe(tops[0]);
  }
});

test('on Performance too the parts over the total gain add up to it', async ({ page }) => {
  await open(page, '/performance');
  const values = await main(page).evaluate(main => { const of = (id: string, part = '') => Number(main.querySelector<HTMLElement>(`[data-fig="${id}"]${part}`)!.dataset.raw); return { parts: of('F059') + of('F062') + of('F063') + of('F066') - of('F065', '[data-part="account"]'), total: of('F067') }; });
  expect(values.parts).toBeCloseTo(values.total, 6);
  expect(await main(page).evaluate(main => !!(main.querySelector('[data-fig="F065"][data-part="account"]')!.compareDocumentPosition(main.querySelector('[data-fig="F067"]')!) & Node.DOCUMENT_POSITION_FOLLOWING)), 'the fee stands before the total').toBe(true);
});

// ----- the portfolios -----
test('choosing a row changes the app to that portfolio, and the cash of the Total stays the last row', async ({ page }) => {
  await open(page, '/');
  const rows = main(page).getByRole('table').last().locator('tbody tr'), names = async () => (await rows.locator('th').allInnerTexts()).map(text => text.split('\n')[0]);
  const all = await names();
  expect(all).toEqual(['Total', 'Quality', 'Growth', 'World index', 'Bitcoin', 'Cash']);
  await rows.nth(1).locator('td').first().click();                              // anywhere on the row
  await expect.poll(() => said(page, 'p')).toBe('Quality');
  await shown(page);
  await expect(rows.nth(1).getByRole('button', { name: /^Quality/ })).toHaveAttribute('aria-pressed', 'true');
  expect((await names()).at(-1)).toBe('Cash');
  await page.goBack();
  await expect.poll(() => said(page, 'p')).toBe('Total');
});

test('the details of a portfolio open without choosing it', async ({ page }) => {
  await open(page, '/');
  await main(page).getByRole('button', { name: /Growth: its gains$/ }).click();
  await expect(main(page).locator('[data-fig="F003"][data-row="Growth"]').first().or(page.locator('[data-fig="F003"][data-row="Growth"]').first())).toBeVisible();
  expect(said(page, 'p')).toBe('Total');
});

// ----- on a phone -----
test('on a phone the four figures stand two by two and nothing is wider than the window', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setStored(page, { currency: 'USD' });      // with cents, so the longest amounts
  await open(page, '/');
  const boxes = await Promise.all(['F009', 'F041', 'F067', 'F042'].map(async id => (await main(page).locator(`[data-fig="${id}"]`).first().boundingBox())!));
  expect(boxes[0].y).toBeCloseTo(boxes[1].y, 0);
  expect(boxes[2].y).toBeCloseTo(boxes[3].y, 0);
  expect(boxes[2].y).toBeGreaterThan(boxes[0].y + 20);
  expect(boxes[3].x).toBeCloseTo(boxes[1].x, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const value = (await main(page).locator('[data-fig="F005"]').boundingBox())!;
  expect(value.x + value.width).toBeLessThanOrEqual(390);
});

test('on the smallest phone it fits as well, with large amounts and a long name of a portfolio', async ({ page }) => {
  const long = 'Long-term quality compounders and dividend payers';
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const answer = await route.fetch({ url: route.request().url().replaceAll(encodeURIComponent(long).replaceAll('%20', '+'), 'Quality') });
    const text = (await answer.text()).replaceAll('"Quality"', JSON.stringify(long));
    if (!route.request().url().includes('/api/portfolio')) return route.fulfill({ response: answer, body: text });
    const D = JSON.parse(text) as PortfolioAnswer;
    for (const line of D.portfolios) line.value.value = 12_345_678.9;
    await route.fulfill({ response: answer, json: D });
  });
  await setStored(page, { currency: 'USD' });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await open(page, `/?p=${encodeURIComponent(long)}`);
    await expect(main(page).getByRole('button', { name: new RegExp(`^${long}`) }).first()).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `at ${width}`).toBe(width);
    const chart = page.getByRole('slider', { name: 'Value' });
    await chart.focus();
    await page.keyboard.press('Home'); await page.keyboard.press('PageUp');
    const words = (await chart.locator('canvas ~ div').boundingBox())!;
    expect(words.x, `the words beside the crosshair at ${width}`).toBeGreaterThanOrEqual(0);
    expect(words.x + words.width).toBeLessThanOrEqual(width);
  }
});

test('on a phone the way to the other rows is large enough for a finger', async ({ page }) => {
  await attention(page, { state: 'attention', text: '', rows: [row({})], more: 2, count: 3 });
  for (const [width, least] of [[390, 44], [1440, 24]]) {
    await page.setViewportSize({ width, height: 844 });
    await open(page, '/');
    const box = (await card(page).getByRole('link', { name: '2 more' }).boundingBox())!;
    expect(box.height, `at ${width}`).toBeGreaterThanOrEqual(least);
    expect(box.width).toBeGreaterThanOrEqual(least);
  }
});

test.describe('in the light theme on a phone', () => {
  test.use({ look: 'light', viewport: { width: 390, height: 844 } });
  test('Home has no serious accessibility finding, whichever portfolio is chosen', async ({ page }) => {
    for (const p of ['Total', 'Bitcoin']) {
      await page.goto(`${MAIN}/?p=${p}`);
      await shown(page);
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
    }
  });
});
