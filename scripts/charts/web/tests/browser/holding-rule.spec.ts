// The rule of one holding (docs/vaultchart/spec.md, 8.3): the verdict in its header, its memo and its breakers, as a page and in the panel, in each of
// their states. Where the parts of a plot stand is checked by tests/unit/breakers.test.ts; here, that nothing in it touches once it is drawn.
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import type { Breaker, JournalAnswer, KeptMemo, Memo, MemosAnswer } from '../../src/data/api';
import { MAIN, expect, open, shown, test } from './support';

const main = (page: Page) => page.locator('main'), panel = (page: Page) => page.locator('[data-panel]');
const head = (page: Page) => main(page).locator('header').filter({ has: page.getByRole('heading', { level: 1 }) });
const block = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const breaker = (page: Page, name: string) => block(page, 'Breakers').getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) });
/** What an element says, without the marks that are only drawn. */
const said = (where: Locator) => where.evaluate(el => { const copy = el.cloneNode(true) as HTMLElement; copy.querySelectorAll('[aria-hidden="true"]').forEach(x => x.remove()); return copy.textContent!.trim(); });
/** The sentence with the verdict. */
const finding = (page: Page) => said(head(page).locator('p.font-serif'));
/** The server's own answer about the memos, changed. */
const memos = (page: Page, change: (all: MemosAnswer) => void) => page.route(url => url.pathname === '/api/memos', async route => { const answer = await route.fetch(), all = await answer.json(); change(all); await route.fulfill({ response: answer, json: all }); });
const memoOf = (page: Page, ticker: string, over: Partial<Memo>) => memos(page, all => { Object.assign(all.memos.find(m => m.tickers.includes(ticker))!, over); });
const journal = (page: Page, answer: Partial<JournalAnswer>) => page.route(url => url.pathname === '/api/journal', route => route.fulfill({ json: { available: true, reason: '', first: null, entries: [], ...answer } }));
const inPanel = async (page: Page, ticker: string, from = '/holdings') => {
  await open(page, from);
  await main(page).locator(`[data-holding="${ticker}"]`).first().click();
  await expect(panel(page).getByRole('heading', { level: 2 })).toBeVisible();
  await shown(page);
};

const QUARTERS = (n: number) => Array.from({ length: n }, (_, i) => `${2020 + Math.floor(i / 4)} Q${i % 4 + 1}`);
const LONG = ['Six months to September 2025', 'Year to March 2026', 'Trading update of 4 May 2026', 'Six months to September 2026 (interim report)'];
const read = (values: number[], periods = QUARTERS(values.length), source = 'Invented filing') => values.map((value, i) => ({ period: periods[i], value, text: `${value}%`, source }));
const own = (name: string, over: Partial<Breaker> = {}): Breaker => ({ kind: 'hard', measure: `${name}, %`, name, rule: 'Fires below 1% for two quarters', limit: '1%', op: '<', value: 1, periods: 2, readings: read([5, 4]), state: 'ok', next_check: '2026-07-01', due: false, note: '', ...over });

// ----- the header -----
for (const [ticker, name, about, words] of [
  ['KO', 'Coca-Cola', 'KO · Quality · US stocks · broker not recorded', 'Hold. No add: proof, price, “wrong if” not yet answered.'],
  ['NVDA', 'NVIDIA', 'NVDA · Growth · US stocks · Webull', 'Review. A soft breaker fired. Re-read the memo.'],
  ['TSLA', 'Tesla', 'TSLA · Growth · US stocks · Webull', 'Sell. Automotive gross margin below 15% for two quarters.'],
  ['AAPL80.BK', 'Apple', 'AAPL80 · Quality · Thai DRs on US stocks · Dime', 'Buy. All five questions answered and the price is at or below your buy price.'],
  ['V', 'Visa Inc.', 'V · Quality · US stocks · Webull', 'No memo. Write one or exit by 30 Jan 2027.'],
  ['VT', 'Vanguard Total World Stock ETF', 'VT · World index · ETFs · Dime', 'No memo is needed for this holding.'],
] as const) test(`the header of ${ticker} says what it is and what the rule says, and shows no price`, async ({ page }) => {
  await open(page, '/h/' + ticker);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  await expect(head(page).getByText(about, { exact: true })).toBeVisible();
  expect(await finding(page)).toBe(words);
  await expect(head(page).locator('[data-fig]')).toHaveCount(0);
  await expect(head(page).getByRole('link', { name: 'Open chart' })).toHaveAttribute('href', new RegExp(`^/markets/chart/${ticker}\\?p=`));
});

test('a verdict that is not known says why, and one that may hide more says so', async ({ page }) => {
  await memos(page, all => {
    Object.assign(all.memos.find(m => m.id === 'KO')!, { verdict: null, unsure: true, reason: 'The last close of KO could not be read.' });
    Object.assign(all.memos.find(m => m.id === 'TSLA')!, { unsure: true });
  });
  await open(page, '/h/KO');
  await expect(head(page)).toContainText('No verdict. The last close of KO could not be read.');
  await expect(block(page, 'Breakers')).toContainText('No breaker has fired.');
  await open(page, '/h/TSLA');
  await expect(head(page)).toContainText('Sell. Automotive gross margin below 15% for two quarters.');
  await expect(head(page)).toContainText('Part of its memo could not be read, so there may be more to say.');
});

test('nothing of the page moves when the memos come after the rest', async ({ page }) => {
  let go = () => {};
  const held = new Promise<void>(done => { go = done; });
  await page.route(url => url.pathname === '/api/memos', async route => { await held; await route.fallback(); });
  await page.goto(MAIN + '/h/KO');
  const places = () => Promise.all([block(page, 'Memo'), block(page, 'Against the index'), block(page, 'Position')].map(async b => { const { x, y } = (await b.boundingBox())!; return [x, y]; }));
  await expect(block(page, 'Memo').locator('[aria-busy="true"]')).toBeVisible();
  await expect(block(page, 'Breakers')).toHaveCount(0);
  const before = await places();
  go();
  await shown(page);
  await expect(head(page)).toContainText('Hold.');
  expect(await places()).toEqual(before);
});

for (const [name, answer, why] of [
  ['the file cannot be read', { json: { today: '2026-05-20', available: false, reason: 'the memo file is not in the form it should have', as_of: null, old: false, exit_by: null, legacy_deadline: null, memos: [], unneeded: [] } }, 'The memo file is not in the form it should have.'],
  ['the server gives an error', { json: { error: 'The memos are out of reach.' } }, 'The memos are out of reach.'],
] as const) test(`when ${name} there is no verdict, with the reason, and Retry asks again`, async ({ page }) => {
  let broken = true;
  await page.route(url => url.pathname === '/api/memos', route => broken ? route.fulfill(answer) : route.fallback());
  await open(page, '/h/KO');
  await expect(head(page)).toContainText('The memo could not be read, so there is no verdict.');
  await expect(head(page).getByText(why, { exact: true })).toBeVisible();
  await expect(block(page, 'Breakers')).toHaveCount(0);
  await expect(main(page)).not.toContainText('No breaker has fired');
  await expect(main(page)).not.toContainText('No memo');
  broken = false;
  await block(page, 'Memo').getByRole('button', { name: 'Retry' }).click();
  await expect(head(page)).toContainText('Hold.');
});

// ----- the memo -----
test('the memo has its claim, its date and age in words, its Power, and each question with its answer', async ({ page }) => {
  await open(page, '/h/KO');
  const memo = block(page, 'Memo');
  await expect(memo.getByText('Invented: shelf space and habit keep prices ahead of costs.')).toBeVisible();
  await expect(memo.getByText('Written 11 Feb 2026, 98 days ago', { exact: true })).toBeVisible();
  await expect(memo.locator('[data-fig="F329"]')).toHaveAttribute('data-raw', '98');
  await expect(memo.getByText('Due for review: it is read again after 90 days')).toBeVisible();
  await expect(memo.getByText('Power: Unproven, the evidence does not tell yet', { exact: true })).toBeVisible();
  expect(await memo.getByRole('list', { name: 'The five questions' }).getByRole('listitem').evaluateAll(all => all.map(li => (li as HTMLElement).innerText.replace(/\s+/g, ' ')))).toEqual([
    'Why can’t rivals take the profits? Answered', 'How long will that stay true? Answered', 'What proves it today? Not answered', 'What do I see that the price does not? Not answered', 'What would show me I am wrong? Not answered']);
  await expect(memo).not.toContainText('Draft');
  await open(page, '/h/TSLA');
  await expect(memo.getByText('Written 16 Mar 2026, 65 days ago', { exact: true })).toBeVisible();
  await expect(memo).not.toContainText('Due for review');
});

test('a draft says that it is one, a memo of today has no age, and a memo without a date or a Power says no more than it knows', async ({ page }) => {
  await memoOf(page, 'KO', { draft: true, date: '2026-05-20', age: 0 });
  await open(page, '/h/KO');
  await expect(block(page, 'Memo')).toContainText('Draft');
  await expect(block(page, 'Memo').getByText('Written 20 May 2026, today', { exact: true })).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await memoOf(page, 'KO', { date: null, age: null, power: '', breakers: [] });
  await open(page, '/h/KO');
  await expect(block(page, 'Memo')).not.toContainText('Written');
  await expect(block(page, 'Memo').getByText('Power: not claimed', { exact: true })).toBeVisible();
  await expect(block(page, 'Breakers')).toHaveCount(0);
  await expect(block(page, 'Memo')).toContainText('The price is below your cost. A lower price alone is not a reason to sell.');
});

test('without a memo it says so once, with the deadline, and names the questions', async ({ page }) => {
  await open(page, '/h/V');
  const memo = block(page, 'Memo');
  await expect(memo.getByText('No memo. Five questions unanswered.', { exact: true })).toBeVisible();
  await expect(memo.getByText('The deadline is 30 Jan 2027.', { exact: true })).toBeVisible();
  await expect(memo.getByRole('listitem')).toHaveCount(5);
  await expect(memo.getByText('Not answered').locator('visible=true').filter({ hasNot: page.locator('.sr-only') })).toHaveCount(5);      // for a screen reader, beside each mark
  await expect(memo).not.toContainText('Power');
  await expect(block(page, 'Breakers')).toHaveCount(0);
});

test('after the deadline the sentence says it once', async ({ page }) => {
  await memos(page, all => { all.exit_by = '2026-04-30'; Object.assign(all.memos.find(m => m.id === 'V')!, { verdict: 'sell', reason: 'No memo, and the deadline of 30 Apr 2026 has passed. Your rule says sell.' }); });
  await open(page, '/h/V');
  expect(await finding(page)).toBe('Sell. No memo, and the deadline of 30 Apr 2026 has passed.');
  await expect(block(page, 'Memo')).toContainText('The deadline was 30 Apr 2026.');
});

test('a memo that may be there but cannot be read is not called missing', async ({ page }) => {
  await memoOf(page, 'KO', { written: false, unsure: true, verdict: null, claim: '', breakers: [], questions: [], reason: 'The entry of KO in the memo file could not be read.' });
  await open(page, '/h/KO');
  await expect(block(page, 'Memo')).toContainText('Whether it has a memo, and what it says, is not known.');
  await expect(main(page)).not.toContainText('No memo');
  await expect(main(page)).not.toContainText('A lower price alone');
});

test('a question that cannot be answered now is neither answered nor open', async ({ page }) => {
  await memos(page, all => { all.memos.find(m => m.id === 'AAPL')!.questions.find(q => q.id === 'price misses')!.answered = null; });
  await open(page, '/h/AAPL');
  const asked = block(page, 'Memo').getByRole('list', { name: 'The five questions' }).getByRole('listitem').filter({ hasText: 'What do I see that the price does not?' });
  await expect(asked.getByText('Not known', { exact: true }).last()).toBeVisible();
  await expect(asked).not.toContainText(/answered/i);
});

test('a check of a draft that was planned for a month gone by is not said to be next', async ({ page }) => {
  await memoOf(page, 'KO', { draft: true, breakers: [own('Gone by', { state: 'draft', readings: [], next_check: '2026-03-01' }), own('To come', { state: 'draft', readings: [], next_check: '2026-09-01' })] });
  await open(page, '/h/KO');
  await expect(breaker(page, 'Gone by')).toContainText('Its check was planned for Mar 2026');
  await expect(breaker(page, 'To come')).toContainText('Next check in Sep 2026');
});

test('a holding that needs no memo has no breakers and no questions', async ({ page }) => {
  await open(page, '/h/BTC-USD');
  await expect(page.getByText('No memo is needed for this holding.')).toHaveCount(1);
  await expect(block(page, 'Breakers')).toHaveCount(0);
  await expect(block(page, 'Memo').getByRole('listitem')).toHaveCount(0);
  await expect(block(page, 'Memo')).toContainText('The price is below your cost. A lower price alone is not a reason to sell.');
  await expect(main(page)).not.toContainText('No breaker has fired');
});

test('below its cost and with no breaker fired it says once that this is no reason to sell, and never beside one that fired', async ({ page }) => {
  await open(page, '/h/KO');
  await expect(page.getByText('The price is below your cost. No breaker has fired. A lower price alone is not a reason to sell.', { exact: true })).toHaveCount(1);
  for (const ticker of ['TSLA', 'AAPL']) {      // a loss with a breaker that fired, and a gain
    await open(page, '/h/' + ticker);
    await expect(block(page, 'Breakers')).toBeVisible();
    await expect(page.getByText('A lower price alone')).toHaveCount(0);
  }
});

// ----- the breakers -----
test('each breaker has its state, its rule in plain words, its latest reading with the source, and its next check', async ({ page }) => {
  await open(page, '/h/NVDA');
  const soft = breaker(page, 'Gross margin');
  await expect(soft.getByText('Fired', { exact: true })).toBeVisible();
  await expect(soft.getByText('Fires below 70% for two quarters. Soft: review when it fires, sell when two do.', { exact: true })).toBeVisible();
  await expect(soft.getByText('68.4% · 2026 Q1 · Invented filing', { exact: true })).toBeVisible();
  await expect(soft.getByText('Due for a reading since May 2026')).toBeVisible();
  await expect(soft.getByRole('img')).toHaveAccessibleName('Gross margin, in the order it was read: 2025 Q4 69.2%, 2026 Q1 68.4%. It fails below 70%.');
  await expect(soft.locator('[data-fig="F333"] circle')).toHaveCount(2);
  const hard = breaker(page, 'Data centre revenue growth');
  await expect(hard.getByText('Clear', { exact: true })).toBeVisible();
  await expect(hard).toContainText('Hard: sell when it fires.');
  await open(page, '/h/AAPL');
  await expect(breaker(page, 'Yearly services revenue growth')).toContainText('Next check in Jul 2026');
  const event = breaker(page, 'Installed base falls');
  await expect(event.getByText('Has not happened · 2026 Q1 · Invented filing', { exact: true })).toBeVisible();
  await expect(event.getByRole('img')).toHaveCount(0);
});

test('one with no reading does not count as passed, and what has happened stays so', async ({ page }) => {
  const law = own('The law changes', { op: 'event', limit: '', value: true, rule: 'Fires once it has happened', state: 'fired', readings: [{ period: '2025 Q4', value: true, text: '', source: 'Court ruling' }, { period: '2026 Q1', value: false, text: '', source: 'Later note' }] });
  await memos(page, all => { all.memos.find(m => m.id === 'KO')!.breakers.push(law, own('A draft', { state: 'draft', readings: [], next_check: null })); });
  await open(page, '/h/KO');
  const none = breaker(page, 'Case volume growth');
  await expect(none.getByText('Not read', { exact: true })).toBeVisible();
  await expect(none).toContainText('Fires below −2% for two readings in a row.');
  await expect(none).toContainText('No reading yet, so it does not count as passed.');
  await expect(none.getByRole('img')).toHaveCount(0);
  await expect(breaker(page, 'The law changes').getByText('Happened · 2025 Q4 · Court ruling', { exact: true })).toBeVisible();
  await expect(breaker(page, 'A draft').getByText('No reading yet.', { exact: true })).toBeVisible();
  await expect(page.getByText('A lower price alone')).toHaveCount(0);
});

test('a source is a link only when it is an address of the web', async ({ page }) => {
  const from = (name: string, source: string) => own(name, { readings: read([5, 4], undefined, source) });
  await memoOf(page, 'KO', { breakers: [from('Web', 'https://www.example.com/' + 'a-long-path/'.repeat(12)), from('Script', 'javascript:alert(1)'), from('Words', 'Page 12 of https://example.com/report')] });
  await open(page, '/h/KO');
  const link = breaker(page, 'Web').getByRole('link');
  await expect(link).toHaveText('example.com');
  await expect(link).toHaveAttribute('href', /^https:\/\/www\.example\.com\/a-long-path/);
  await expect(link).toHaveAttribute('rel', 'noreferrer');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(breaker(page, 'Script')).toContainText('javascript:alert(1)');
  await expect(block(page, 'Breakers').getByRole('link')).toHaveCount(1);
});

const HARD = [own('One', { readings: read([5]) }), own('Equal', { readings: read([5, 5, 5]) }), own('Far', { readings: read([66, 58, 61]), value: 0, limit: 'zero' }), own('Below zero', { readings: read([1.2, -0.4, -1.1, -2.6]), value: -2, limit: '-2%', state: 'watch' }),
  own('Above', { op: '>', value: 3, limit: '3%', readings: read([1.4, 1.9, 2.8, 3.4]), state: 'fired', periods: 1 }), own('Many', { readings: read(Array.from({ length: 23 }, (_, i) => 4 + i % 3)) }), own('Long', { readings: read([8, 6, 5, 7], LONG) }),
  own('A name so long that it has to go on in the next line, and then on in the one after that', { readings: read([0.1234567, 5], ['W'.repeat(70), 'w'.repeat(70)]) })];
for (const [where, width, beside] of [['on the page', 1440, false], ['in the panel', 1440, true], ['on a phone', 390, false], ['in the panel on a phone', 390, true]] as const) test(`${where} no two words of a plot touch, all of it is inside, and nothing scrolls sideways`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await memoOf(page, 'KO', { breakers: HARD, claim: 'Invented: ' + 'x'.repeat(120), draft: true });
  if (beside) await inPanel(page, 'KO'); else await open(page, '/h/KO');
  const plots = block(page, 'Breakers').locator('svg[data-fig="F333"]');
  await expect(plots).toHaveCount(HARD.length);
  const wrong = await plots.evaluateAll(all => all.flatMap(svg => {
    const name = svg.getAttribute('aria-label')!.split(',')[0], box = svg.getBoundingClientRect(), out: string[] = [];
    const words = [...svg.querySelectorAll('text')].map(t => ({ text: t.textContent!, r: t.getBoundingClientRect() }));
    for (const { text, r } of [...words, ...[...svg.querySelectorAll('circle')].map(c => ({ text: 'a dot', r: c.getBoundingClientRect() }))]) if (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 3 || r.bottom > box.bottom + 3) out.push(`${name}: ${text} is cut off`);
    words.forEach((a, i) => words.slice(i + 1).forEach(b => { if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 3 && b.r.top < a.r.bottom - 3) out.push(`${name}: ${a.text} lies on ${b.text}`); }));
    const pattern = svg.querySelector('pattern')!.id;
    if (svg.querySelector('rect')!.getAttribute('fill') !== `url(#${pattern})` || document.querySelectorAll(`#${CSS.escape(pattern)}`).length !== 1) out.push(`${name}: its hatching is not its own`);
    if (svg.querySelector('rect')!.getBoundingClientRect().height < 20) out.push(`${name}: its failing side cannot be seen`);
    return out;
  }));
  expect(wrong).toEqual([]);
  const long = plots.nth(6);
  for (const words of [LONG[0], LONG[3]]) expect((await long.locator('text').allTextContents()).join(' ')).toContain(words);
  expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('[data-panel]')].map(el => el.scrollWidth - el.clientWidth))).toEqual(beside ? [0, 0] : [0]);
});

// ----- sold -----
const KEPT: KeptMemo = { claim: 'Invented: offices do not change the programs they know.', power: 'Shown', date: '2025-02-01', questions: (['why', 'how long', 'proof', 'price misses', 'wrong if'] as const).map(id => ({ id, answered: id !== 'price misses' })), breakers: [own('Cloud revenue growth', { due: true, next_check: '2025-10-01' })] };
test('a holding that was sold says when, with its realized gain, and shows the memo that was kept', async ({ page }) => {
  await journal(page, { entries: [{ date: '2025-10-28', ticker: 'MSFT', type: 'acted', breaker: '', note: 'Sold', memo: KEPT }] });
  await open(page, '/h/MSFT');
  await expect(head(page).getByText('Fully sold', { exact: true })).toBeVisible();
  await expect(head(page)).toContainText('First bought 21 Jan 2025, last sold 28 Oct 2025. Realized gain');
  await expect(head(page).locator('[data-fig="F253"][data-row="MSFT"]')).toHaveText(/^\+฿[\d,]+$/);
  await expect(block(page, 'Memo')).toContainText('as of 28 Oct 2025');
  await expect(block(page, 'Memo')).toContainText(KEPT.claim);
  await expect(block(page, 'Memo').getByText('Written 1 Feb 2025', { exact: true })).toBeVisible();
  await expect(block(page, 'Memo').locator('[data-fig="F329"]')).toHaveCount(0);
  await expect(breaker(page, 'Cloud revenue growth').getByRole('img')).toBeVisible();
  await expect(main(page)).not.toContainText(/Due for|Next check|Hold\./);
});

test('one that was sold with no memo kept says so, and one whose journal cannot be read does not', async ({ page }) => {
  await inPanel(page, 'DIS', '/holdings/closed');
  await expect(panel(page).getByText('Fully sold', { exact: true })).toBeVisible();
  await expect(block(page, 'Memo')).toContainText('No memo was kept.');
  await expect(block(page, 'Breakers')).toHaveCount(0);
  await journal(page, { available: false, reason: 'entry 2 of the journal could not be read' });
  await open(page, '/h/DIS');
  await expect(head(page).getByText('Fully sold', { exact: true })).toBeVisible();
  await expect(block(page, 'Memo')).toContainText('Whether a memo was kept is not known. Entry 2 of the journal could not be read.');
  await expect(block(page, 'Memo')).not.toContainText('No memo was kept');
});

// ----- the panel and the looks -----
test('in the panel the rule comes first: the verdict, the memo, then the breakers', async ({ page }) => {
  await inPanel(page, 'TSLA');
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Tesla');
  await expect(panel(page)).toContainText('Sell. Automotive gross margin below 15% for two quarters.');
  expect((await panel(page).getByRole('heading', { level: 3 }).allTextContents()).slice(0, 3)).toEqual(['Memo', 'Breakers', 'Against the index']);
});

for (const look of ['dark', 'light'] as const) test.describe(look, () => {
  test.use({ look });
  test('the header, the memo and the breakers can be read and used by everyone', async ({ page }) => {
    await memoOf(page, 'KO', { breakers: [...HARD.slice(0, 5), own('Web', { readings: read([5, 4], undefined, 'https://example.com/a') })], draft: true });
    for (const [ticker, ...parts] of [['KO', 'header', 'section:has([data-fig="F329"])', 'section:has([data-fig="F333"])'], ['V', 'header', 'section:has(ol)']]) {
      await open(page, '/h/' + ticker);
      const axe = parts.reduce((axe, part) => axe.include(`main ${part}`), new AxeBuilder({ page }));
      expect((await axe.analyze()).violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' | ')}`)).toEqual([]);
    }
  });
});
