// Reviews (docs/vaultchart/spec.md, 8.5): the queue, every holding and the calendar, in each of their states, and the way from a line to its holding.
// That their figures are right is checked by registry.spec.ts.
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import type { AttentionAnswer, AttentionRow, Dated, MemosAnswer, ReviewsAnswer } from '../../src/data/api';
import { MAIN, SHORT, expect, open, shown, test } from './support';

const PAGES = [['/reviews', '/api/reviews'], ['/reviews/all', '/api/memos'], ['/reviews/calendar', '/api/reviews']] as const;
const main = (page: Page) => page.locator('main'), panel = (page: Page) => page.locator('[data-panel]');
const part = (page: Page, name: string) => main(page).locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) }).last();
const figure = (of: Locator, id: string, row = '') => of.locator(`[data-fig="${id}"]${row && `[data-row="${row}"]`}`);
const row = (page: Page, ticker: string) => main(page).locator('tbody tr').filter({ has: page.locator(`[data-holding="${ticker}"]`) }).first();
const popped = (page: Page) => page.locator(':popover-open');
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const get = async <T>(page: Page, path: string, site = MAIN): Promise<T> => (await page.request.get(site + path)).json();
/** The server's own answer, changed. */
const changed = <T>(page: Page, path: string, change: (answer: T) => void) => page.route(url => url.pathname === path, async route => { const answer = await route.fetch(), json = await answer.json(); change(json); await route.fulfill({ response: answer, json }); });
const reviews = (page: Page, change: (R: ReviewsAnswer) => void) => changed(page, '/api/reviews', change), memos = (page: Page, change: (M: MemosAnswer) => void) => changed(page, '/api/memos', change);
const attention = (page: Page, change: (A: AttentionAnswer) => void) => changed(page, '/api/attention', change);
const calm = (A: AttentionAnswer, state: AttentionAnswer['state'], text: string) => Object.assign(A, { state, text, rows: [], lines: [], more: 0, count: 0 });
/** From where to where the words and marks in each cell go, without those only a screen reader gets, and the cell itself. */
const cells = (page: Page) => main(page).locator('tbody tr:has(td)').evaluateAll(all => all.map(tr => [...tr.children].map(td => {
  const seen: DOMRect[] = [...td.querySelectorAll('svg')].map(el => el.getBoundingClientRect()), texts = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) if (texts.currentNode.textContent!.trim() && !texts.currentNode.parentElement!.closest('.sr-only, .truncate')) { const range = document.createRange(); range.selectNodeContents(texts.currentNode); seen.push(range.getBoundingClientRect()); }
  const at = td.getBoundingClientRect(), own = seen.filter(r => r.width);
  return { text: (td as HTMLElement).innerText, from: Math.min(...own.map(r => r.left)), to: Math.max(...own.map(r => r.right)), left: at.left, right: at.right };
})));
const spilled = async (page: Page) => (await cells(page)).flat().filter(c => c.from < c.left - 1 || c.to > c.right + 1).map(c => c.text);
/** What a reader sees of the table, a line for each row. A heading is its name between dashes. */
const listed = (page: Page) => main(page).locator('tbody tr').evaluateAll(all => all.map(tr => tr.querySelector('[data-holding]') ? (tr.querySelector('[data-holding]') as HTMLElement).innerText : `- ${tr.textContent} -`));
const opened = async (page: Page, ticker: string) => { await expect(panel(page)).toHaveCount(1); await expect.poll(() => new URL(page.url()).pathname).toBe('/h/' + ticker); };
/** Where each piece is, and how it looks without its hue: its pattern, its edge and the tone it is filled with. */
const looks = (of: Locator) => of.evaluateAll(all => all.map(el => {
  const { left, right, width } = el.getBoundingClientRect(), s = getComputedStyle(el), fill = s.backgroundColor === 'rgba(0, 0, 0, 0)' ? 'empty' : s.backgroundColor;
  return { left, right, width, look: [s.backgroundImage.replace(/(rgb|oklch|oklab|lab|color)\([^)]*\)/g, 'c'), s.borderTopStyle, s.borderTopWidth, fill].join() };
}));

// ----- all three -----
for (const [path, answer] of PAGES) test.describe(path, () => {
  test('says why there is nothing to show, and Retry brings it', async ({ page }) => {
    let fails = true;
    await page.route(url => url.pathname === answer, route => fails ? route.fulfill({ json: { error: 'The Sheet could not be read' } }) : route.continue());
    await open(page, path);
    const alert = main(page).getByRole('alert');
    await expect(alert).toContainText('The Sheet could not be read');
    fails = false;
    await alert.getByRole('button', { name: 'Retry' }).click();
    await expect(alert).toHaveCount(0);
    await expect(main(page).locator('[data-fig]').first()).toBeVisible();
  });

  test('keeps the last answer when the next one fails, and says from when it is', async ({ page }) => {
    let fails = false;
    await page.route(url => url.pathname === answer, route => fails ? route.fulfill({ json: { error: 'The Sheet could not be read' } }) : route.continue());
    await open(page, path);
    const before = await main(page).locator('[data-fig]').count();
    fails = true;
    await page.getByRole('button', { name: 'Read the Sheet again', exact: true }).click();
    await expect(main(page).getByRole('status').filter({ hasText: 'The Sheet could not be read' })).toHaveText(/^This could not be read again \(The Sheet could not be read\)\. It is from 19:30\.Retry$/);
    expect(await main(page).locator('[data-fig]').count()).toBe(before);
  });

  test('shows where its parts will be while it waits', async ({ page }) => {
    let go = () => {};
    const free = new Promise<void>(done => { go = done; }), asked = page.waitForRequest(request => new URL(request.url()).pathname === answer);
    await page.route(url => url.pathname === answer, async route => { await free; await route.continue(); });
    await page.goto(path);
    await asked;                                          // until then it is the app itself that waits, for its main answer
    const waiting = main(page).locator('[aria-busy="true"]');
    await expect(waiting).toHaveCount(1);
    await expect.poll(() => waiting.evaluate(el => [...el.querySelectorAll('*')].reduce((sum, x) => sum + (x.childElementCount ? 0 : x.getBoundingClientRect().height), 0))).toBeGreaterThan(300);
    await expect(main(page).getByText(/^(No |Nothing|None)/)).toHaveCount(0);
    go();
    await shown(page);
  });

  test('covers every portfolio, whichever is chosen', async ({ page }) => {
    await open(page, path + '?p=Total');
    const all = await main(page).innerText();
    await open(page, path + '?p=Bitcoin');
    expect(await main(page).innerText()).toBe(all);
  });

  for (const look of ['dark', 'light'] as const) test.describe(look, () => {
    test.use({ look });
    test('has no fault that axe can find, wide or on a phone', async ({ page }) => {
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        for (const view of path === '/reviews/all' ? ['?view=rows', '?view=claims'] : ['']) {
          await open(page, path + view);
          const { violations } = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
          expect.soft(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' ')}`), `${width} px ${view}`).toEqual([]);
        }
      }
    });
  });

  test('fits every width, and on a phone everything to tap is 44 px', async ({ page }) => {
    for (const width of [1440, 1024, 720, 390, 360]) for (const view of path === '/reviews/all' ? ['?view=rows', '?view=claims'] : ['']) {
      await page.setViewportSize({ width, height: 900 });
      await open(page, path + view);
      const where = `${width} px ${view}`;
      expect.soft(await sideways(page), where).toBeLessThanOrEqual(0);
      expect.soft(await spilled(page), `${where}: words that do not fit their cell`).toEqual([]);
      if (width >= 720) continue;
      const small = await main(page).locator('a, button, select').evaluateAll(all => all.filter(el => getComputedStyle(el).display !== 'inline').map(el => ({ name: (el as HTMLElement).innerText || el.getAttribute('aria-label'), at: el.getBoundingClientRect() }))
        .filter(({ at }) => at.width && (at.height < 43.5 || at.width < 43.5)).map(({ name, at }) => `${name} ${Math.round(at.width)}x${Math.round(at.height)}`));
      expect.soft(small, `${where}: too small to tap`).toEqual([]);
    }
  });

  test('hides the amounts and keeps the shares and the days', async ({ page }) => {
    await open(page, path);
    await page.getByRole('button', { name: 'Hide amounts', exact: true }).click();
    await expect(main(page)).not.toContainText(/฿\s?\d/);
    await expect(main(page)).toContainText(path === '/reviews/calendar' ? /\d days/ : /\d\.\d%/);
  });
});

// ----- the queue -----
test.describe('the queue', () => {
  test('lists all that needs attention, with no more behind a link', async ({ page }) => {
    const { rows, first } = await get<AttentionAnswer>(page, '/api/attention');
    expect(rows.length).toBeGreaterThan(first);
    await open(page, '/reviews');
    const card = part(page, 'Needs attention'), lines = card.getByRole('list').first().getByRole('listitem');
    await expect(lines).toHaveCount(rows.length);
    for (const [i, r] of rows.entries()) await expect(lines.nth(i)).toContainText(r.name);
    await expect(card.getByRole('link', { name: /more$/ })).toHaveCount(0);
    await lines.nth(1).getByRole('link').click();
    await opened(page, rows[1].tickers[0]);
    await page.keyboard.press('Escape');
    await expect(lines.nth(1).getByRole('link'), 'the way back').toBeFocused();
  });

  for (const [state, text] of [['calm', 'Nothing needs doing. 9 memos checked, no breaker fired. Next check: Feb 2027.'], ['calm_with_gaps', 'No rule has fired, but 3 breakers have no reading.'], ['unknown', 'Memos could not be checked (they were last updated on 1 Jan 2026), so this is not an all-clear.']] as const)
    test(`says what there is to say when it is ${state}`, async ({ page }) => {
      await attention(page, A => calm(A, state, text));
      await open(page, '/reviews');
      await expect(part(page, 'Needs attention').getByText(text, { exact: true })).toBeVisible();
      await expect(part(page, 'Needs attention').getByRole('listitem')).toHaveCount(0);
    });

  test('is no all-clear when the memos cannot be read, and Retry reads them', async ({ page }) => {
    let fails = true;
    await page.route(url => url.pathname === '/api/attention', route => fails ? route.fulfill({ json: { error: 'The memo files cannot be read' } }) : route.continue());
    await open(page, '/reviews');
    const card = part(page, 'Needs attention');
    await expect(card).toContainText('Memos could not be checked (The memo files cannot be read), so this is not an all-clear.');
    fails = false;
    await card.getByRole('button', { name: 'Retry' }).click();
    await expect(card.getByRole('listitem').first()).toContainText('TSLA');
    await expect(card.getByRole('button', { name: 'Retry' })).toHaveCount(0);
  });

  test('a line for several memos names each, and each opens its own', async ({ page }) => {
    const several: AttentionRow = { rank: 5, verdict: 'due', tickers: ['AAPL', 'KO'], name: '', weight: null, reason: '2 memos are due for review.', date: null, days: null };
    await attention(page, A => { A.rows = [several]; });
    await open(page, '/reviews');
    const line = part(page, 'Needs attention').getByRole('listitem').first();
    await expect(line).toContainText('2 memos are due for review.');
    expect(await line.getByRole('link').allInnerTexts()).toEqual(['AAPL', 'KO']);
    await line.getByRole('link', { name: 'KO' }).click();
    await opened(page, 'KO');
  });

  test('the change since the last review is the money added and the gain, each apart', async ({ page }) => {
    const { since } = await get<ReviewsAnswer>(page, '/api/reviews?base=THB');
    await open(page, '/reviews');
    const of = part(page, 'Since your last review'), said = await figure(of, 'F326').evaluateAll(all => all.map(el => [(el as HTMLElement).dataset.part, +(el as HTMLElement).dataset.raw!]));
    expect(said).toEqual([['change', since.change.value], ['added', since.added.value], ['gain', since.gain.value]]);
    expect(Math.abs(since.change.value! - since.added.value! - since.gain.value!)).toBeLessThan(.01);
    await expect(of).toContainText('4 May 2026');
    expect(await figure(of, 'F326').evaluateAll(all => all.map(el => !!el.closest('.up, .down'))), 'only the gain is good or bad').toEqual([false, false, true]);
    await expect(figure(of, 'F235')).toHaveText(['AAPL', 'TSLA', 'VT', 'AAPL80']);
    await expect(figure(of, 'F236')).toHaveText(['Buy', 'Sell', 'Buy', 'Sell']);
    await expect(of.getByText('No new memo dates since then.', { exact: true })).toBeVisible();
    await expect(of.getByText(`${since.undated} breaker readings have no date in the memo file, so whether any of them is new is not known.`, { exact: true })).toBeVisible();
    await of.getByRole('listitem').nth(2).click({ position: { x: 600, y: 10 } });          // anywhere on the line
    await opened(page, 'VT');
  });

  test('says that there was no review yet, and what is counted instead', async ({ page }) => {
    const note = 'The journal has no review yet, so this is the last seven days.';
    await reviews(page, R => { Object.assign(R.since, { reviewed: false, note, trades: [], date: '2026-05-13', undated: 0 }); });
    await open(page, '/reviews');
    const of = part(page, 'Since your last review');
    await expect(of.getByText(note, { exact: true })).toBeVisible();
    await expect(of).toContainText('since the close of 13 May');
    await expect(of).not.toContainText('2026');
    await expect(of.getByText('No new trades, breaker readings or memo dates since then.', { exact: true })).toBeVisible();
    await expect(of.getByRole('list')).toHaveCount(0);
  });

  test('new readings and memo dates have their lines, and a long list opens on demand', async ({ page }) => {
    await reviews(page, R => {
      R.since.readings = [{ name: 'KO', tickers: ['KO'], measure: 'Case volume growth', period: '2026 Q1', text: '-1%', recorded: '2026-05-18', state: 'watch' }];
      R.since.memos = [{ name: 'AAPL', tickers: ['AAPL', 'AAPL80.BK'], date: '2026-05-12' }];
      R.since.trades = Array.from({ length: 11 }, (_, i) => ({ ...R.since.trades[i % 4], id: `t${i}` }));
    });
    await open(page, '/reviews');
    const of = part(page, 'Since your last review');
    await expect(of.getByRole('listitem').filter({ hasText: 'Case volume growth' })).toContainText(/18 May\s*Watch\s*KO\s*Case volume growth: -1% \(2026 Q1\)/);
    await expect(of.getByRole('listitem').filter({ hasText: 'Written or reviewed' })).toContainText(/12 May\s*Memo\s*AAPL/);
    await expect(of).not.toContainText('No new');
    await expect(figure(of, 'F240')).toHaveCount(8);
    await of.getByRole('button', { name: 'Show all 11' }).click();
    await expect(figure(of, 'F240')).toHaveCount(11);
    await of.getByRole('button', { name: 'Show fewer' }).click();
    await expect(figure(of, 'F240')).toHaveCount(8);
  });

  test('says whose memos could not be used in full, and then nothing about what is not new', async ({ page }) => {
    await reviews(page, R => { R.unread = ['KO', 'AAPL80.BK', 'NVDA']; Object.assign(R.since, { readings: [], memos: [], trades: [], undated: 2 }); });
    await open(page, '/reviews');
    const of = part(page, 'Since your last review');
    await expect(of.getByText('Not all that the memo file says about KO, AAPL80 and NVDA could be used, so new readings of breakers and new memo dates may be missing here.', { exact: true })).toBeVisible();
    await expect(of.getByText('No new trades since then.', { exact: true })).toBeVisible();
    await expect(of.getByText('2 breaker readings have no date in the memo file, so whether any of them is new is not known.', { exact: true })).toBeVisible();
  });

  test('what was sold but never bought leads to its chart, for there is no page of it', async ({ page }) => {
    await reviews(page, R => { R.since.trades = [{ ...R.since.trades[1], id: 'none', ticker: 'GE' }]; });
    await open(page, '/reviews');
    const line = part(page, 'Since your last review').getByRole('listitem').filter({ hasText: 'GE' });
    await expect(line.locator('[data-holding]')).toHaveCount(0);
    await line.getByRole('link', { name: 'GE' }).click();
    await expect(page).toHaveURL(/\/markets\/chart\/GE/);
  });

  test('a change that is not known is a dash with its reason', async ({ page }) => {
    const why = 'There is no price for KO on 4 May.';
    await reviews(page, R => { R.since.change = { value: null, missing: why }; R.since.gain = { value: null, missing: why }; });
    await open(page, '/reviews');
    const of = part(page, 'Since your last review');
    expect(await figure(of, 'F326').allInnerTexts()).toEqual(['—', expect.stringContaining('4,318'), '—']);
    await expect(of.getByText(why).first()).toBeVisible();
  });

  test('the index fund stands beside its target, however long that is, and leads to the fund', async ({ page }) => {
    const target = 'At least 30% of new money until the fund is 40% of the Total. ' + 'New money goes here unless a company has all five questions answered. '.repeat(5) + 'https://example.invalid/' + 'x'.repeat(120);
    await reviews(page, R => { R.fund!.target = target; });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await open(page, '/reviews');
      await expect(part(page, 'Standing conditions').getByText(target, { exact: true })).toBeVisible();
      expect(await sideways(page), `${width} px`).toBeLessThanOrEqual(0);
    }
    await expect(figure(part(page, 'Standing conditions'), 'F327')).toHaveText('16.2%');
    await part(page, 'Standing conditions').getByRole('link', { name: 'Open VT' }).click();
    await opened(page, 'VT');
  });

  test('a fund that is not held yet, or is not named, is said so', async ({ page }) => {
    await open(page, '/reviews', SHORT);
    const of = part(page, 'Standing conditions');
    await expect(figure(of, 'F327')).toHaveText('0.0%');
    await expect(of).toContainText('none held now');
    await expect(of.getByRole('link', { name: /^Open/ })).toHaveCount(0);
    await reviews(page, R => { R.fund = null; });
    await open(page, '/reviews');
    await expect(figure(part(page, 'Standing conditions'), 'F327')).toHaveCount(0);
    await expect(part(page, 'Standing conditions')).toContainText('What the Total rests on');
  });

  test('the bar has a piece as long as each share, no two alike without their colour, and the list names them', async ({ page }) => {
    await reviews(page, R => { R.resting = (['shown', 'unproven', 'contradicted', 'no_memo', 'unread', 'unneeded', 'cash'] as const).map((id, i) => ({ id, share: { value: [.3, .1, .05, .1, .05, .2, .2][i] }, names: id === 'cash' ? [] : ['AAPL80.BK', 'KO'] })); });
    await open(page, '/reviews');
    const of = part(page, 'Standing conditions'), lines = of.getByRole('listitem'), bar = of.locator('div[aria-hidden="true"]');
    await expect(lines).toHaveCount(7);
    await expect(lines).toHaveText([/^Shown\s*30\.0%\s*AAPL80, KO$/, /^Unproven\s*10\.0%/, /^Contradicted\s*5\.0%/, /^No memo\s*10\.0%/, /^Not readable\s*5\.0%/, /^Needs no memo\s*20\.0%/, /^In cash\s*20\.0%$/]);
    const pieces = await looks(bar.locator('> *'));
    expect(new Set(pieces.map(p => p.look)).size).toBe(7);
    for (const [i, p] of pieces.slice(1).entries()) expect(Math.round(p.left - pieces[i].right)).toBe(2);
    const all = pieces.reduce((sum, p) => sum + p.width, 0);
    for (const [i, share] of [.3, .1, .05, .1, .05, .2, .2].entries()) expect(Math.abs(pieces[i].width / all - share)).toBeLessThan(.01);
    const swatches = (await looks(lines.locator('i'))).map(p => p.look);
    expect(swatches, 'the list shows the same looks').toEqual(pieces.map(p => p.look));
    expect(await bar.locator('.up, .down').count()).toBe(0);
  });

  test('shares that are not known are said once in words, and no bar is drawn', async ({ page }) => {
    await reviews(page, R => { R.resting = R.resting.filter(r => r.id !== 'cash').map(r => ({ ...r, share: { value: null, missing: 'The Total is worth nothing.' } })); });
    await open(page, '/reviews');
    const of = part(page, 'Standing conditions');
    await expect(of.getByText('The Total is worth nothing.', { exact: true }).filter({ visible: true })).toHaveCount(1);
    await expect(of.locator('div[aria-hidden="true"]')).toHaveCount(0);
    await expect(figure(of, 'F328')).toHaveText(['—', '—', '—', '—']);
    await expect(of).not.toContainText('In cash');
  });

  test('without the memo file the trades and the change are still there, and what is not known is said', async ({ page }) => {
    await attention(page, A => calm(A, 'unknown', 'Memos could not be checked (there is no memo file), so this is not an all-clear.'));
    await reviews(page, R => { R.available = false; R.resting = []; R.fund = null; R.since.readings = []; R.since.memos = []; });
    await open(page, '/reviews');
    await expect(part(page, 'Needs attention')).toContainText('there is no memo file');
    const since = part(page, 'Since your last review');
    await expect(figure(since, 'F240')).toHaveCount(4);
    await expect(since).toContainText('The memos could not be read, so new readings of breakers and new memo dates are not known.');
    await expect(since).not.toContainText('No new');
    await expect(part(page, 'Standing conditions')).toContainText('The memos could not be read, so this is not known.');
  });
});

test('when nothing can be read again one bar says so, over the figures of before', async ({ page }) => {
  await open(page, '/reviews');
  await page.route(url => url.pathname.startsWith('/api/') && url.pathname !== '/api/fixture', route => route.fulfill({ json: { error: 'The Sheet could not be read' } }));
  await page.getByRole('button', { name: 'Read the Sheet again', exact: true }).click();
  await expect(main(page).getByRole('status').filter({ hasText: 'Could not read the newest figures.' })).toHaveCount(1);
  await expect(part(page, 'Needs attention'), 'that it is no all-clear is said beside it').toContainText('so it is not an all-clear');
  await expect(main(page)).not.toContainText('This could not be read again');
  await expect(main(page).getByRole('button', { name: 'Retry' })).toHaveCount(1);
  await expect(figure(part(page, 'Since your last review'), 'F326')).toHaveCount(3);
});

// ----- every holding -----
/** The fixture with a memo that needs nothing, one that could not be judged and one whose holding was sold. */
const mixed = (M: MemosAnswer) => { for (const m of M.memos) {
  if (m.id === 'NVDA') Object.assign(m, { attention: false, verdict: 'hold' });
  if (m.id === 'KO') Object.assign(m, { attention: false, verdict: null, reason: 'There is no price for KO.' });
  if (m.id === 'TSLA') Object.assign(m, { attention: false, tickers: [], weight: { value: null, missing: 'No longer held.' }, verdict: null, next: null });
} };

test.describe('every holding', () => {
  test('what needs attention comes first, then the rest in its groups', async ({ page }) => {
    await open(page, '/reviews/all');
    expect(await listed(page)).toEqual(['- Needs attention -', 'TSLA', 'DEMOEQ', 'V', 'NVDA', 'AAPL and AAPL80', 'KO', '- No memo needed -', 'VT', 'BTC-USD']);
    await memos(page, mixed);
    await open(page, '/reviews/all');
    expect(await listed(page)).toEqual(['- Needs attention -', 'DEMOEQ', 'V', 'AAPL and AAPL80', '- Could not be checked -', 'KO', '- Hold -', 'NVDA', '- No memo needed -', 'VT', 'BTC-USD', '- No longer held -', expect.stringMatching(/^- TSLA/)]);
  });

  test('a row says the weight, the verdict in words, the age, the gap and when it is checked next', async ({ page }) => {
    await open(page, '/reviews/all');
    await expect(main(page)).toContainText('Memo file of 4 May 2026. Weights are shares of the Total.');
    const said = async (ticker: string) => (await row(page, ticker).locator('td').allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim());      // each mark brings its word
    expect(await said('AAPL')).toEqual(['AAPL and AAPL80 Apple', '30.5%', 'Buy Buy', 'Answered Answered Answered Answered Answered', 'Clear Clear', '48 days', '+33.1%', 'Jul 2026']);
    expect(await said('KO')).toEqual(['KO Coca-Cola', '5.1%', 'Hold', 'Answered Answered Not answered Not answered Not answered', 'Clear Not read', '98 days', '−29.3%', 'Due Due Apr 2026']);
    expect(await said('V')).toEqual(['V Visa Inc.', '3.3%', 'Exit Exit', Array(5).fill('Not answered').join(' '), 'none', 'no memo', '—', 'none set']);
    expect(await said('VT')).toEqual(['VT Vanguard Total World Stock ETF', '16.2%', '']);
    await expect(main(page).locator('.up, .down'), 'a gap is no gain').toHaveCount(0);
    await row(page, 'V').locator('td').nth(6).getByRole('button').focus();
    await expect(popped(page)).toContainText(/\w{3,}/);
  });

  test('the marks say their words when asked, and do not open the holding', async ({ page }) => {
    await open(page, '/reviews/all');
    const cells = row(page, 'KO').locator('td');
    await cells.nth(3).getByRole('button').click();
    await expect(popped(page).getByRole('listitem')).toHaveCount(5);
    await expect(popped(page).getByRole('listitem').first()).toContainText('Why can’t rivals take the profits?');
    await expect(popped(page).getByRole('listitem').first()).toContainText(/answered/i);
    await cells.nth(4).getByRole('button').click();
    await expect(popped(page).getByRole('listitem')).toHaveText([/Clear.*Organic revenue growth/, /Not read.*Case volume growth/]);
    await cells.nth(2).getByRole('button').click();
    await expect(popped(page)).toContainText('No add');
    await expect(panel(page)).toHaveCount(0);
  });

  test('a memo on two tickers opens the first; Esc gives back the row', async ({ page }) => {
    await open(page, '/reviews/all');
    await row(page, 'AAPL').locator('td').nth(5).click();
    await opened(page, 'AAPL');
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect(row(page, 'AAPL')).toBeFocused();
    await expect(page).toHaveURL(/\/reviews\/all\?/);
  });

  test('J and K go from holding to holding over the headings, and Enter opens one', async ({ page }) => {
    await open(page, '/reviews/all');
    const order = (await listed(page)).filter(t => !t.startsWith('-')), now = () => page.evaluate(() => (document.activeElement!.querySelector('[data-holding]') as HTMLElement | null)?.innerText);
    for (const name of order) { await page.keyboard.press('j'); expect(await now()).toBe(name); }
    await page.keyboard.press('j');
    expect(await now(), 'the last one stays').toBe(order.at(-1));
    for (const name of order.slice(0, -1).reverse()) { await page.keyboard.press('k'); expect(await now()).toBe(name); }
    await page.keyboard.press('k');
    expect(await now(), 'so does the first').toBe(order[0]);
    await page.keyboard.press('Enter');
    await opened(page, 'TSLA');
    await page.keyboard.press('j');
    await opened(page, 'DEMOEQ.BKFUND');
  });

  test('sorts inside the groups, both ways, and what has no value stays last', async ({ page }) => {
    await open(page, '/reviews/all');
    const by = (name: string) => main(page).getByRole('columnheader', { name }), first = async () => (await listed(page)).slice(1, 7);
    await expect(by('Verdict')).toHaveAttribute('aria-sort', 'ascending');
    await by('Weight').getByRole('button').click();
    await expect(by('Weight')).toHaveAttribute('aria-sort', 'descending');
    await expect(by('Verdict')).toHaveAttribute('aria-sort', 'none');
    expect(await first()).toEqual(['AAPL and AAPL80', 'DEMOEQ', 'KO', 'NVDA', 'V', 'TSLA']);
    await by('Weight').getByRole('button').click();
    expect(await first()).toEqual(['TSLA', 'V', 'NVDA', 'KO', 'DEMOEQ', 'AAPL and AAPL80']);
    await by('Next check').getByRole('button').click();
    expect(await first()).toEqual(['KO', 'NVDA', 'TSLA', 'AAPL and AAPL80', 'DEMOEQ', 'V']);
    await by('Next check').getByRole('button').click();
    expect(await first()).toEqual(['AAPL and AAPL80', 'TSLA', 'NVDA', 'KO', 'DEMOEQ', 'V']);
    await expect(page, 'the address has the order').toHaveURL(/sort=-next/);
    await page.getByRole('link', { name: 'Calendar', exact: true }).click();
    await shown(page);
    await page.getByRole('link', { name: 'Every holding', exact: true }).first().click();
    await expect(by('Next check'), 'and it is the last one used').toHaveAttribute('aria-sort', 'descending');
    expect((await listed(page))[7]).toBe('- No memo needed -');
    await expect(by('Breakers').getByRole('button')).toHaveCount(0);
  });

  test('a memo that was never written has no age, whatever its entry says', async ({ page }) => {
    await memos(page, M => { Object.assign(M.memos.find(m => m.id === 'V')!, { written: false, date: '2026-05-10', age: 10 }); });
    await open(page, '/reviews/all');
    await expect(row(page, 'V')).toContainText('no memo');
    await expect(row(page, 'V')).not.toContainText('10 days');
  });

  test('an entry that could not be read is not said to be missing, in the table and among the claims', async ({ page }) => {
    await memos(page, M => { Object.assign(M.memos.find(m => m.id === 'KO')!, { written: false, unsure: true, claim: '', verdict: null, breakers: [], questions: [], date: null, age: null, next: null, reason: 'The entry of KO in the memo file could not be read.' }); });
    await open(page, '/reviews/all');
    await expect(row(page, 'KO').getByText('not known', { exact: true })).toHaveCount(4);
    await expect(row(page, 'KO')).not.toContainText(/no memo|none/);
    await open(page, '/reviews/all?view=claims');
    await expect(main(page)).toContainText(/Could not be checked: KO/);
    await expect(main(page)).toContainText(/No claim written yet: DEMOEQ, V(?!, KO)/);
  });

  test('stays a table beside an open holding, with every word in its cell', async ({ page }) => {
    await open(page, '/reviews/all');
    await row(page, 'KO').locator('td').nth(5).click();
    await opened(page, 'KO');
    expect(await spilled(page)).toEqual([]);
    for (const line of await cells(page)) for (const [i, c] of line.slice(1).entries()) if (c.text.trim()) expect(c.from - line[i].to, `between ${line[i].text} and ${c.text}`).toBeGreaterThanOrEqual(8);
  });

  test('the claims are cards in the same order, kept in the address, and one opens its holding', async ({ page }) => {
    await open(page, '/reviews/all');
    await page.getByRole('group', { name: 'View', exact: true }).getByRole('button', { name: 'Claims' }).click();
    await expect(page).toHaveURL(/view=claims/);
    const cards = main(page).getByRole('list').getByRole('listitem').filter({ has: page.locator('[data-holding]') });
    expect(await cards.locator('[data-holding]').evaluateAll(all => all.map(el => (el as HTMLElement).dataset.holding))).toEqual(['TSLA', 'NVDA', 'AAPL', 'KO']);
    const { memos: all } = await get<MemosAnswer>(page, '/api/memos');
    await expect(cards.last()).toContainText(all.find(m => m.id === 'KO')!.claim);
    await expect(main(page)).toContainText(/No claim written yet: DEMOEQ, V$/);
    await page.reload();
    await shown(page);
    await expect(cards).toHaveCount(4);
    await cards.last().getByRole('button', { name: /breakers/i }).click();
    await expect(popped(page)).toContainText('Case volume growth');
    await expect(panel(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await cards.last().click({ position: { x: 200, y: 70 } });          // on the claim
    await opened(page, 'KO');
  });

  test('a claim whose holding was sold leads nowhere and has no verdict', async ({ page }) => {
    await memos(page, mixed);
    await open(page, '/reviews/all?view=claims');
    const sold = main(page).getByRole('listitem').filter({ hasText: 'no longer held' });
    await expect(sold).toHaveCount(1);
    await expect(sold).toContainText('TSLA');
    await expect(sold.getByRole('link')).toHaveCount(0);
    await expect(sold).not.toContainText('Not known');
  });

  test('on a phone it is a list with its own order, and each number has its word', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, '/reviews/all');
    await expect(main(page).getByRole('columnheader', { name: 'Weight' })).toHaveCount(0);
    await expect(row(page, 'AAPL')).toContainText(/memo\s*48 days/);
    await expect(row(page, 'AAPL')).toContainText(/fair value\s*\+33\.1%/);
    await expect(row(page, 'AAPL')).toContainText(/next\s*Jul 2026/);
    await page.getByRole('combobox', { name: 'Order' }).selectOption({ label: 'Weight' });
    expect((await listed(page)).slice(1, 4)).toEqual(['AAPL and AAPL80', 'DEMOEQ', 'KO']);
    await row(page, 'KO').locator('td').nth(1).click();
    await opened(page, 'KO');
  });

  test('a memo file that cannot be read is said with its reason, and the way on', async ({ page }) => {
    await memos(page, M => { Object.assign(M, { available: false, reason: 'there is no memo file', memos: [], unneeded: [] }); });
    await open(page, '/reviews/all');
    await expect(main(page)).toContainText('The memos could not be read (there is no memo file), so it is not known which holdings need attention.');
    await expect(main(page).getByRole('table')).toHaveCount(0);
    await main(page).getByRole('link', { name: 'Open Holdings' }).click();
    await expect(page).toHaveURL(/\/holdings/);
  });

  test('nothing held, and a memo file that is too old, are said', async ({ page }) => {
    await memos(page, M => { M.old = true; });
    await open(page, '/reviews/all');
    await expect(main(page)).toContainText('Memo file of 4 May 2026, too old for an all-clear.');
    await page.unrouteAll();
    await page.route(url => url.pathname === '/auth/me', route => route.fulfill({ status: 404 }));
    await memos(page, M => { M.memos = []; M.unneeded = []; });
    await open(page, '/reviews/all');
    await expect(main(page).getByText('Nothing is held now.')).toBeVisible();
  });
});

// ----- the calendar -----
test.describe('the calendar', () => {
  test('has every date of the next 90 days under the week it falls in', async ({ page }) => {
    const { calendar } = await get<ReviewsAnswer>(page, '/api/reviews?base=THB');
    await open(page, '/reviews/calendar');
    await expect(main(page)).toContainText('The next 90 days, to 18 Aug 2026.');
    const day = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    const lines = await main(page).locator('tbody tr').evaluateAll(all => all.map(tr => tr.querySelector('th')?.textContent ?? (tr.firstElementChild as HTMLElement).innerText.replace(/^\w+\s/, '')));
    expect(lines).toEqual(calendar.flatMap((r, i) => [...r.week !== calendar[i - 1]?.week ? ['Week of ' + day(r.week)] : [], day(r.date)]));
    expect(await figure(main(page), 'F245').allInnerTexts()).toEqual(calendar.map(r => `${r.days} days`));
  });

  test('each kind has a word and a mark of its own shape', async ({ page }) => {
    await reviews(page, R => { R.calendar.push({ ...R.calendar[0], id: 'deadline|x', kind: 'deadline', name: '', tickers: ['DEMOEQ', 'V'], text: 'Write a memo or exit: DEMOEQ, V', eps: null, revenue: null }); });
    await open(page, '/reviews/calendar');
    const kinds = await main(page).locator('tbody tr:has(td)').evaluateAll(all => all.map(tr => [(tr.children[1] as HTMLElement).innerText, tr.children[1].querySelector('svg')!.innerHTML]));
    const shapes = new Map(kinds as [string, string][]);
    expect([...shapes.keys()].sort()).toEqual(['Breaker', 'Deadline', 'Dividend', 'Earnings', 'Memo']);
    expect(new Set(shapes.values()).size).toBe(5);
  });

  test('estimates are in dollars whatever the page is in, a dividend is in its currency', async ({ page }) => {
    await open(page, '/reviews/calendar');
    const of = main(page), nvda = of.locator('tbody tr').filter({ hasText: 'Earnings' }).first();
    await expect(nvda).toContainText(/after the market closes\s*EPS \$0\.93 · revenue \$44B/);
    const dollars = await of.locator('[data-fig="F246"], [data-fig="F331"]').allInnerTexts(), dividends = await figure(of, 'F138').allInnerTexts();
    expect(dividends.every(t => /^฿\d/.test(t)), String(dividends)).toBe(true);
    await open(page, '/reviews/calendar?ccy=USD');
    if ((await figure(of, 'F138').first().innerText()).startsWith('฿')) { await page.getByRole('button', { name: /THB/ }).first().click(); await page.getByRole('button', { name: 'USD', exact: true }).click(); await shown(page); }
    await expect(figure(of, 'F138').first()).toHaveText(/^\$/);
    expect(await of.locator('[data-fig="F246"], [data-fig="F331"]').allInnerTexts()).toEqual(dollars);
  });

  test('estimates stay when amounts are hidden, dividends do not', async ({ page }) => {
    await open(page, '/reviews/calendar');
    await page.getByRole('button', { name: 'Hide amounts', exact: true }).click();
    await expect(figure(main(page), 'F331').first()).toHaveText('$44B');
    await expect(figure(main(page), 'F138').first()).not.toHaveText(/\d/);
  });

  test('an estimate nobody gave is a dash with its reason', async ({ page }) => {
    await reviews(page, R => { const e = R.calendar.find(r => r.kind === 'earnings')!; e.revenue = { value: null, missing: 'No estimate was given.' }; });
    await open(page, '/reviews/calendar');
    const line = main(page).locator('tbody tr').filter({ hasText: 'Earnings' }).first();
    await expect(line).toContainText(/EPS \$0\.93 · revenue —/);
    await line.getByRole('button').filter({ hasText: '—' }).focus();
    await expect(popped(page)).toContainText('No estimate was given.');
  });

  test('a line opens its holding; a deadline for several is only text', async ({ page }) => {
    await reviews(page, R => { const line: Dated = { ...R.calendar[0], id: 'deadline|x', kind: 'deadline', name: '', tickers: ['DEMOEQ', 'V'], text: 'Write a memo or exit: DEMOEQ, V', eps: null, revenue: null }; R.calendar.splice(1, 0, line); });
    await open(page, '/reviews/calendar');
    const several = main(page).locator('tbody tr').filter({ hasText: 'Deadline' });
    await expect(several).toContainText('Write a memo or exit: DEMOEQ, V');
    await expect(several.getByRole('link')).toHaveCount(0);
    await several.locator('td').nth(3).click();
    await expect(panel(page)).toHaveCount(0);
    await row(page, 'KO').locator('td').first().click();
    await opened(page, 'KO');
    await page.keyboard.press('Escape');
    await expect(row(page, 'KO')).toBeFocused();
  });

  test('J goes over the weeks and Enter opens the line', async ({ page }) => {
    const { calendar } = await get<ReviewsAnswer>(page, '/api/reviews?base=THB');
    await open(page, '/reviews/calendar');
    for (const { date, tickers: [ticker] } of calendar.slice(0, 5)) {
      await page.keyboard.press('j');
      expect(await page.evaluate(() => [document.activeElement!.querySelector('[data-holding]')?.getAttribute('data-holding'), (document.activeElement!.firstElementChild as HTMLElement).innerText.replace(/\D/g, '')])).toEqual([ticker, String(+date.slice(8))]);
    }
    await page.keyboard.press('Enter');
    await opened(page, calendar[4].tickers[0]);
  });

  test('with nothing dated it says so, and to when it looked', async ({ page }) => {
    await reviews(page, R => { R.calendar = []; });
    await open(page, '/reviews/calendar');
    await expect(main(page)).toContainText('Nothing dated in the next 90 days. They end on 18 Aug 2026.');
    await expect(main(page).getByRole('table')).toHaveCount(0);
  });

  test('a day that is today is said so', async ({ page }) => {
    await reviews(page, R => { R.calendar[0].days = 0; });
    await open(page, '/reviews/calendar');
    await expect(figure(main(page), 'F245').first()).toHaveText('today');
  });

  test('without a Finnhub key it says once why there are no earnings dates', async ({ page }) => {
    await changed<{ earnings: unknown[] }>(page, '/api/portfolio', D => { D.earnings = []; });
    await reviews(page, R => { R.calendar = R.calendar.filter(r => r.kind !== 'earnings'); });
    await open(page, '/reviews/calendar');
    await expect(main(page).getByText(/FINNHUB_API_KEY/)).toHaveCount(1);
    await expect(main(page).locator('tbody tr').first()).toBeVisible();
    await page.unrouteAll();
    await page.route(url => url.pathname === '/auth/me', route => route.fulfill({ status: 404 }));
    await open(page, '/reviews/calendar');
    await expect(main(page)).not.toContainText('Finnhub');
  });

  test('says whose dates may be missing', async ({ page }) => {
    await reviews(page, R => { R.unread = ['KO', 'V']; });
    await open(page, '/reviews/calendar');
    await expect(main(page).getByText('Not all that the memo file says about KO and V could be used, so dates of theirs may be missing here.', { exact: true })).toBeVisible();
  });

  test('without the memo file it keeps the other dates and says which are missing', async ({ page }) => {
    await attention(page, A => calm(A, 'unknown', 'Memos could not be checked (there is no memo file), so this is not an all-clear.'));
    await reviews(page, R => { R.available = false; R.calendar = R.calendar.filter(r => r.kind === 'earnings' || r.kind === 'dividend'); });
    await open(page, '/reviews/calendar');
    await expect(main(page)).toContainText('(there is no memo file)');
    await expect(main(page)).toContainText('Their dates are missing here.');
    await expect(figure(main(page), 'F138').first()).toBeVisible();
  });
});
