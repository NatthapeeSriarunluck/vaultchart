// Hide amounts (docs/vaultchart/spec.md, 6.1 and 11.5): with it on, no amount of the owner's money and no number of shares can be read
// anywhere; percentages, market prices and average costs stay. The registry says which figures are the owner's. What stands outside a
// figure (sentences, tooltips, labels, titles) is searched for every amount and share count the fixture has.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { PAGES, sectionOf } from '../../src/app/routes';
import { figures, type Place, type Step } from '../../src/figures/registry';
import { EXPECTED } from './figures';
import { MAIN, expect, open, setStored, shown, take, test } from './support';

const DOTS = '•••••';
/** About a company or a market, so nobody's secret: volumes, a company's size and its revenue. */
const PUBLIC = ['F277', 'F278', 'F285', 'F296'];
const OWNERS = new Set(Object.keys(figures).filter(id => /money|gain|shares/.test(figures[id].format) && !PUBLIC.includes(id)));
/** What is typed in the plans, unlike any other number. */
const TYPED = { 'goal.THB': { monthly: 41370, rate: 8, years: 10 }, 'goal.USD': { monthly: 1739, rate: 8, years: 10 }, 'newMoney.THB': 73910, 'newMoney.USD': 2837 };

// ----- what is secret -----
const file = (name: string) => readFileSync(new URL(`../../../../../tests/charts/fixtures/main/${name}`, import.meta.url), 'utf8');
const WAYS = [[0, 0], [0, 2], [2, 2], [0, 4], [0, 6]].map(([least, most]) => new Intl.NumberFormat('en-US', { minimumFractionDigits: least, maximumFractionDigits: most }));
/** Every way the app may write an amount or a number of shares. One of fewer than three digits says nothing by itself: it may be any count. */
const written = (v: number) => {
  const a = Math.abs(v), short = ([[1e6, 'M'], [1e3, 'K']] as const).filter(([n]) => a >= n).flatMap(([n, unit]) => [(a / n).toFixed(1) + unit, (a / n).toFixed(0) + unit]);
  return [...WAYS.map(way => way.format(a)), ...short, String(a)].filter(text => text.replace(/\D/g, '').replace(/^0+/, '').length > 2);
};
const SECRETS = new Set([
  ...[...Object.values(EXPECTED.contexts), EXPECTED.any].flatMap(keyed => Object.entries(keyed).filter(([id]) => OWNERS.has(id) && id !== 'F249').flatMap(([, values]) => Object.entries(values).filter(([key]) => !key.includes('part=pct')).map(([, v]) => v))),
  ...(({ total_value, cash, positions }) => [total_value, ...Object.values(cash), ...positions.map((p: { quantity: string }) => Number(p.quantity))])(JSON.parse(file('webull.json'))) as number[],
  ...Object.values(TYPED).map(v => typeof v === 'number' ? v : v.monthly),
].filter(v => typeof v === 'number').flatMap(written));

// ----- what can be read -----
type Said = { where: string; text: string; fig?: string; kind?: string; row?: string; raw: boolean; market: boolean };
/** Everything the page says: its text, its labels and tooltips, its fields and the tab's title, each with the figure it belongs to.
 *  One letter by itself is left out: it stands for a logo, and a logo may come or fail at any moment. */
const said = (page: Page): Promise<Said[]> => page.evaluate(() => {
  const all: Said[] = [{ where: 'the title of the tab', text: document.title, raw: false, market: false }];
  for (const el of document.body.querySelectorAll<HTMLElement>('*:not(script, style)')) {
    const mark = el.closest<HTMLElement>('[data-raw]') ?? el.closest<HTMLElement>('[data-fig]'), { fig, kind, row } = mark?.dataset ?? {}, raw = mark?.dataset.raw !== undefined;
    const add = (where: string, text: string | null) => { if (text?.trim() && !/^[A-Z]$/.test(text.trim())) all.push({ where, text, fig, kind, row, raw, market: !!el.closest('section')?.querySelector('canvas[data-fig="F201"]') }); };
    add('text', [...el.childNodes].map(n => n.nodeType === Node.TEXT_NODE ? n.textContent : '\n').join(''));
    for (const name of el.getAttributeNames()) if (/^(title|alt|placeholder|aria-(label|description|valuetext|roledescription))$/.test(name)) add(name, el.getAttribute(name));
    if (el instanceof HTMLInputElement && !/checkbox|color/.test(el.type)) add('field', el.value);
  }
  return all;
});

const isOwn = (e: Said) => OWNERS.has(e.fig ?? '') && (e.kind === 'money' || e.kind === 'shares' || e.where === 'field');
const COUNTED = /\d[\d,.]*(e[+-]?\d+)?\s*(units|shares|held|unlabelled)\b|\b(bought|sold|buy|sell) [฿$]?\d/i, MONEY = /[฿$]\s?\d/, DATE = /\d{4}-\d\d(-\d\d)?|((?<![\d.,฿$])\d{1,2} )?(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|Q[1-4]) 20\d\d(?!\d|[.,]\d)|S&P 500|Nasdaq 100/g;
/** What the chart of a ratio says of itself: its numbers are no amounts, though one may be the same as an amount. */
const RATIO = /^(Sharpe|Sortino) ratio over 30 days, from /;
/** How far the price moved, over the candles and in the sentence about them: that of AAPL is 1.49 USD, as is one of the fees. */
const MOVE = /^[+−][\d.,]+ \([+−][\d.]+%\)$|: (daily|weekly|monthly) bars from /;
/** Why this gives an amount away, if it does. */
function leak(e: Said): string | undefined {
  const text = e.text.replace(DATE, '');
  if (isOwn(e)) {      // the name of the holding stands in the same words, and may have digits
    const names = (e.row ?? '').split('|').flatMap(n => [n, n.replace(/\.BK(FUND)?$/, '')]).filter(Boolean);
    return /\d/.test(names.reduce((text, n) => text.replaceAll(n, ''), text)) ? 'an amount of the owner' : undefined;
  }
  if (e.raw) return;      // a percentage, a price or a ratio
  if (COUNTED.test(text)) return 'a number of shares';
  if (MONEY.test(text) && !e.market) return 'an amount of money';
  if (RATIO.test(e.text) || MOVE.test(e.text.trim())) return;
  const number = text.match(/(?<![\d.,])\d[\d,]*(?:\.\d+)?[KMB]?(?![\d%]|[.,]\d| pp)/g)?.find(n => SECRETS.has(n));
  return number && `${number} is among the owner's amounts`;
}
type Leak = { fig?: string; what: string };
const leaks = (all: Said[]): Leak[] => all.flatMap(e => { const why = leak(e); return why ? [{ fig: e.fig, what: `${e.fig ?? 'no figure'}, ${e.where}: "${e.text.trim()}" (${why})` }] : []; });

// ----- what is drawn on a canvas, and what is there for a moment only -----
type Drawn = [fig: string | undefined, text: string][];
type Kept = { drawn: Drawn; glimpsed: string[] };
/** Keeps every text drawn on a canvas, and every amount of money, number of shares held and number in the tab's title that comes while the
 *  amounts are hidden, however shortly: in the text, the tooltips or the labels. */
test.beforeEach(({ page }) => page.context().addInitScript(() => {
  const drawn: Drawn = [], glimpsed: string[] = [];
  for (const name of ['fillText', 'strokeText'] as const) {
    const real = CanvasRenderingContext2D.prototype[name];
    CanvasRenderingContext2D.prototype[name] = function (...args) { drawn.push([this.canvas.dataset.fig, args[0]]); return real.apply(this, args); };
  }
  new MutationObserver(changes => {
    if (localStorage.getItem('vc.hideAmounts') !== 'true') return;
    if (/\d/.test(document.title)) glimpsed.push(document.title);
    for (const { target, addedNodes, attributeName } of changes) {
      const come = attributeName ? [(target as Element).getAttribute(attributeName)] : [target.nodeType === Node.TEXT_NODE ? target.textContent : '', ...[...addedNodes].map(n => n instanceof Element ? n.outerHTML : n.textContent)];
      for (const text of come) glimpsed.push(...text?.replace(/S&(amp;)?P 500/g, '').match(/[฿$]\s?\d[\d,.]*|\d[\d,.]* held|(Bought|Sold) \d[\d,.]*/g) ?? []);
    }
  }).observe(document, { subtree: true, childList: true, characterData: true, attributeFilter: ['title', 'aria-label'] });
  Object.assign(window, { drawn, glimpsed });
}));
const kept = (page: Page) => page.evaluate(() => { const { drawn, glimpsed } = window as unknown as Kept; return { drawn, glimpsed }; });
const forget = (page: Page) => page.evaluate(() => { const { drawn, glimpsed } = window as unknown as Kept; drawn.length = glimpsed.length = 0; });
/** Press the eye and give the page two frames: what has not changed by then is there to be read. Gives back what was drawn meanwhile. */
const turn = (page: Page): Promise<Drawn> => page.evaluate(async () => {
  const { drawn } = window as unknown as Kept;
  drawn.length = 0;
  document.querySelector<HTMLElement>('button[aria-label="Hide amounts"]')!.click();
  for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
  return [...drawn];
});
const DATES = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|\d{4})$/;
/** The lines of one chart: put the pointer on it, so that its tooltip is there as well. */
async function point(page: Page) {
  const canvas = page.locator('main canvas[data-fig]').first();
  if (!await canvas.count() || await page.locator('dialog[open], :popover-open').count()) return;      // details that are open close when one goes elsewhere
  await canvas.hover();
  await expect(canvas.locator('xpath=following-sibling::div'), 'the tooltip of the chart').toBeVisible();
}

// ----- every page, every place of the registry -----
const what = (all: Leak[]) => all.map(l => l.what);
const FEE = 'F239';      // a trade's fee, which has a test of its own below
const stays = (all: Said[]) => all.filter(e => e.raw && !isOwn(e) && e.fig !== FEE).map(e => `${e.fig} ${e.where}: ${e.text}`);
/** Every page, that of a holding that is held and of one that was sold (their title is its ticker), and the slides of the Year in review. */
const LOOKED = [...PAGES.map(p => ({ path: p.path, title: p.title, chart: p.id === 'chart', markets: sectionOf(p).name === 'Markets' })), ...['AAPL', 'MSFT'].map(title => ({ path: `/h/${title}`, title, chart: false, markets: false })), ...Array.from({ length: 8 }, (_, i) => ({ path: `/year/2026?slide=${i + 1}`, title: 'Year in review 2026', chart: false, markets: false }))];
const visits = new Map(LOOKED.map(p => [p.path, new Map<string, { place: Place; own: string[] }>([['[]', { place: { page: p.path }, own: [] }]])]));
for (const [id, f] of Object.entries(figures)) for (const place of f.places) {
  const steps = (place.steps ?? []).filter(s => s[0] !== 'set'), at = visits.get(place.page), key = JSON.stringify(steps);      // the settings are in place from the start
  if (!at && OWNERS.has(id) && !place.page.startsWith('/markets/chart/')) throw new Error(`${id} is an amount of the owner on ${place.page}, which is not looked at here`);      // the chart has its own test below
  if (at) at.set(key, { place: { page: place.page, steps }, own: [...at.get(key)?.own ?? [], ...OWNERS.has(id) && place.part !== 'pct' ? [id] : []] });
}

for (const base of ['THB', 'USD'] as const) for (const page of LOOKED) if (!page.chart && (base === 'THB' || !page.markets))
  test(`${page.path} in ${base}: the eye hides every amount at once and nothing else, and brings the same ones back`, async ({ page: tab }) => {
    await setStored(tab, { currency: base, costBasis: base === 'USD' ? 'fifo' : 'average', ...TYPED });
    await open(tab, page.path);
    const usual = tab.url().slice(MAIN.length);      // it names every choice, so opening it again undoes them
    let made: Step[] = [];
    for (const { place: { steps = [] }, own } of visits.get(page.path)!.values()) {
      if (!made.every(([does, control]) => does === 'choose' && steps.some(s => s[1] === control))) await open(tab, usual);      // the place before made a choice that this one does not
      made = steps;
      for (const step of steps) await take(tab, step);
      for (const id of own) await expect(tab.locator(`[data-fig~="${id}"]`).first()).toBeAttached();      // an answer that a button asks for takes a moment
      await shown(tab);
      await point(tab);
      if (await tab.locator('canvas[aria-label^="Candle chart of"]').count()) await expect(tab.locator('[data-fig~="F365"]')).toContainText('bars from');      // it comes once the candles are drawn
      const at = steps.map(s => s.slice(1).filter(Boolean).join(' ')).join(' › ') || 'as it opens', before = await said(tab);
      const drawnHidden = await turn(tab), hidden = await said(tab), drawnShown = await turn(tab), after = await said(tab);
      // With the amounts shown, each figure of the owner's is found, so none is missed when they are hidden.
      const seen = new Set([...leaks(before).flatMap(l => l.fig?.split(' ') ?? []), ...drawnShown.filter(([, text]) => MONEY.test(text)).map(([fig]) => fig)]);
      expect.soft(own.filter(id => !seen.has(id)), `${at}: figures with no amount to hide`).toEqual([]);
      expect.soft(what(leaks(hidden)), `${at}: what can still be read`).toEqual([]);
      const amounts = (all: Said[]) => all.filter(e => isOwn(e) && !/^[฿$]$/.test(e.text.trim()));      // the sign of a large figure is an element of its own, which is gone with the number
      expect.soft(amounts(hidden).filter((e, i) => /\d/.test(e.text) !== /\d/.test(amounts(before)[i].text) && !e.text.includes(DOTS)), `${at}: amounts with no dots in their place`).toEqual([]);
      expect.soft(stays(hidden), `${at}: percentages, prices and average costs`).toEqual(stays(before));
      expect.soft(after, `${at}: what is shown again`).toEqual(before);
      for (const canvas of await tab.locator('main canvas').evaluateAll(all => all.map(el => el.dataset.fig!))) {
        const [now, then] = [drawnHidden, drawnShown].map(all => all.filter(([fig]) => fig === canvas).map(([, text]) => text));
        expect.soft(now.length, `${at}: ${canvas} is drawn again`).toBeGreaterThan(0);
        if (OWNERS.has(canvas)) expect.soft(now.filter(text => text !== DOTS && !DATES.test(text)), `${at}: drawn on ${canvas}`).toEqual([]);
        else expect.soft(now, `${at}: drawn on ${canvas}`).toEqual(then.map(text => text.replace(/[\d.,]+ held/, `${DOTS} held`)));
      }
      for (const all of [before, hidden]) expect.soft(all[0].text, `${at}: the title of the tab`).toBe(`${page.title} · Vaultchart`);
    }
  });

// ----- one at a time -----
const eye = (page: Page) => page.getByRole('button', { name: 'Hide amounts', exact: true }), hide = (page: Page) => setStored(page, { hideAmounts: true });
const goTo = (page: Page, section: string) => page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: section, exact: true }).click();
const fresh = (page: Page) => page.getByTitle('Where the figures come from', { exact: true }), layer = (page: Page) => page.locator('[data-layer]');

// A fee is money the owner paid, though the app writes it as it writes a price: with its currency behind it.
test('the fee of a trade is hidden, and the price beside it stays', async ({ page }) => {
  await hide(page);
  for (const path of ['/ledger', '/h/KO', '/h/MSFT']) {
    await open(page, path);
    await shown(page);
    const column = (id: string) => page.locator(`[data-fig="${id}"]`).evaluateAll(all => all.filter(el => Number((el as HTMLElement).dataset.raw)).map(el => (el as HTMLElement).innerText));
    const fees = await column(FEE), prices = await column('F238');
    expect(fees.length, `${path}: trades with a fee`).toBeGreaterThan(0);
    expect.soft(fees.filter(text => /\d/.test(text)), `${path}: fees that can be read`).toEqual([]);
    expect.soft(prices.filter(text => !/\d/.test(text)), `${path}: prices that cannot`).toEqual([]);
  }
});

const AAPL = '/markets/chart/AAPL?i=1M';      // the latest bar is the month of the last purchase, and the legend is about the latest bar
const trade = (page: Page) => page.getByText(/^(Bought|Sold) .* at /), counts = (drawn: Drawn) => [...new Set(drawn.map(([, text]) => text).filter(text => /held/.test(text)))];
test('the candle chart names no number of shares, in its line, its legend, its panel or its title, and keeps every price', async ({ page }) => {
  await hide(page);
  await open(page, AAPL);
  const legend = trade(page), held = page.locator('[data-fig="F315"]'), of = (ticker: string) => page.locator(`[data-fig="F315"][data-row="${ticker}"]`);
  await expect(legend).toHaveText(`Bought ${DOTS} at 283.51 USD`);
  await expect.poll(async () => counts((await kept(page)).drawn), 'the line at the average cost, since the page opened').toEqual([`Avg cost · ${DOTS} held · +18.8%`]);
  await expect(page).toHaveTitle('AAPL · Vaultchart');
  await expect(held).toHaveCount(9);
  for (const tip of await held.evaluateAll(all => all.map(el => (el as HTMLElement).title))) expect.soft(tip).toMatch(new RegExp(`^\\S+\\n${DOTS} held at an average cost of [\\d,.]+ (USD|THB)\\n`));
  expect.soft(what(leaks(await said(page))), 'what can still be read').toEqual([]);

  const drawnShown = await turn(page);
  await expect(legend).toHaveText('Bought 1.3 at 283.51 USD');
  await expect(page).toHaveTitle('AAPL 285.00 · Vaultchart');
  await expect(of('AAPL')).toHaveAttribute('title', /^AAPL\n14\.2 held at an average cost of 239\.87 USD\n/);
  expect(counts(drawnShown)).toEqual(['Avg cost · 14.2 held · +18.8%']);
  const drawnHidden = await turn(page), texts = (drawn: Drawn) => [...new Set(drawn.map(([, text]) => text.replace(/\S+ held/, 'held')))];
  expect.soft(counts(drawnHidden), 'the line again').toEqual([`Avg cost · ${DOTS} held · +18.8%`]);
  expect.soft(texts(drawnHidden), 'everything else that is drawn').toEqual(texts(drawnShown));

  await of('TSLA').click();
  await expect(legend).toHaveText(`Sold ${DOTS} at 367.56 USD`);
  await expect(page).toHaveTitle('TSLA · Vaultchart');
  expect.soft((await kept(page)).glimpsed, 'what could be read for a moment').toEqual([]);
});

test('a chart that was open with its share counts comes back without them, once they are hidden on another page', async ({ page }) => {
  await open(page, AAPL);
  await expect(trade(page)).toHaveText('Bought 1.3 at 283.51 USD');
  await expect.poll(async () => counts((await kept(page)).drawn)).toEqual(['Avg cost · 14.2 held · +18.8%']);
  await goTo(page, 'Home');
  await expect(page.locator('[data-fig="F005"]')).toBeVisible();
  await eye(page).click();
  await forget(page);
  await page.goBack();
  await expect(trade(page)).toHaveText(`Bought ${DOTS} at 283.51 USD`);
  await expect.poll(async () => counts((await kept(page)).drawn), 'the line at the average cost').toEqual([`Avg cost · ${DOTS} held · +18.8%`]);
  await expect(page).toHaveTitle('AAPL · Vaultchart');
  expect.soft((await kept(page)).glimpsed, 'what could be read for a moment').toEqual([]);
});

// A chart keeps the numbers of the one before until its own are here, and must not keep the way they were written.
test('amounts hidden while a chart is on its way are hidden in the one that still stands there', async ({ page }) => {
  let answered = () => {};
  const held = new Promise<void>(done => { answered = done; });
  await page.route(url => url.pathname === '/api/series' && url.searchParams.get('kind') === 'cash', async route => { await held; await route.continue(); });
  await page.goto(MAIN + '/performance?view=gain');      // not open(), which waits until nothing is asked for: this chart is also fetched ahead
  await expect(page.locator('canvas[data-fig="F014"]')).toBeVisible();
  await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
  await take(page, ['choose', 'Chart', 'Cash']);
  await expect(page.locator('[aria-busy="true"] canvas[data-fig="F014"]')).toBeVisible();
  await point(page);
  const drawn = (await turn(page)).filter(([fig]) => fig === 'F014').map(([, text]) => text);
  expect.soft(what(leaks(await said(page))), 'its legend and its tooltip').toEqual([]);
  expect.soft(drawn, 'it is drawn again').toContain(DOTS);
  expect.soft(drawn.filter(text => text !== DOTS && !DATES.test(text)), 'its axis').toEqual([]);
  answered();
  await expect(page.locator('canvas[data-fig="F015"]'), 'the chart that was chosen').toBeVisible();
  expect.soft(what(leaks(await said(page))), 'the chart that was chosen').toEqual([]);
});

// ----- what the server says in words -----
const GE = `GE: ${DOTS} units were sold with no matching purchase.`;
/** Change what the server answers at one address. */
const answer = <T>(page: Page, path: string, change: (said: T) => T) => page.route(url => url.pathname === path, async route => { const real = await route.fetch(); await route.fulfill({ response: real, json: change(await real.json()) }); });

/** What the date of the trades tells beside the chart. */
const sheet = async (page: Page) => { await page.locator('[data-fig="F311"]').click(); await expect(page.getByRole('group', { name: 'Where the holdings come from' })).toBeVisible(); };
test('what the date of the trades tells beside the chart names no number of units', async ({ page }) => {
  await hide(page);
  await open(page, '/markets/chart/AAPL');
  await sheet(page);
  await expect(page.getByRole('group', { name: 'Where the holdings come from' })).toContainText(/trades up to 2026-05-18[^]*GE: .* units were sold/);
  await expect(page.getByRole('group', { name: 'Where the holdings come from' })).toContainText(GE);
});

test('Data health names no number of units, however large or small', async ({ page }) => {
  let units = '';
  await answer<object>(page, '/api/health', said => JSON.parse(JSON.stringify(said).replace('GE: 1.25 units', `GE: ${units} units`)));
  for (units of ['1.25', '5e-05', '1.25e+06']) {      // as the server writes one share and a quarter, a little bitcoin, and a fund's units
    await open(page, '/ledger/health');
    const main = page.getByRole('main');
    await expect(main).toContainText(`GE: ${units} units were sold`);
    await turn(page);
    expect.soft(await main.innerText(), units).toContain(GE);
    await turn(page);
  }
});

test('an amount that the server quotes from a cell it could not read is hidden wherever the sentence stands', async ({ page }) => {
  const error = "could not convert string to float: '81250.75 baht'", line = `${error}. The figures use the copy read before, with trades up to 2026-05-18.`;
  await answer<{ sheet: object }>(page, '/api/portfolio', said => ({ ...said, sheet: { ...said.sheet, ok: false, error } }));
  await answer<{ warnings: string[] }>(page, '/api/holdings', said => ({ ...said, warnings: [line, ...said.warnings] }));
  await answer<{ items: object[]; sources: { id: string }[] }>(page, '/api/health', said => ({ ...said, items: [{ id: 'sheet', level: 'problem', title: 'The Google Sheet could not be read', lines: [line] }, ...said.items],
    sources: said.sources.map(s => s.id === 'sheet' ? { ...s, ok: false, detail: error } : s) }));
  const quotes = async () => (await said(page)).filter(e => e.text.includes('81250')).map(e => `${e.where}: ${e.text}`);
  for (const [path, places] of [['/ledger/health', 4], ['/markets/chart/AAPL', 3]] as const) {      // on each page the popover says it twice; Data health says it among what is wrong and beside its source
    await open(page, path);
    if (path.includes('chart')) await sheet(page);
    await fresh(page).dispatchEvent('click');      // the pointer or the focus would close the one before
    await expect(layer(page).getByRole('list')).toBeVisible();
    await expect.poll(async () => (await quotes()).length, `${path}: where it is said`).toBe(places);
    await turn(page);
    expect.soft(await quotes(), `${path}: where the amount can still be read`).toEqual([]);
    await turn(page);
  }
});

test('an amount that stands where the ticker or the action should be is hidden, and an action in words is not', async ({ page }) => {
  const line = (action: string) => `Sheet row 2026-05-13 BUY was left out: the action "${action}" is not one the tracker knows.`, lines = [line('12.75'), line('Transfer'), 'Sheet row BUY 12.75 was left out: the action "310.5" is not one the tracker knows.', 'Sheet row 0700.HK BUY was left out: the action "Split" is not one the tracker knows.'];
  await answer<{ warnings: string[] }>(page, '/api/holdings', said => ({ ...said, warnings: [...lines, ...said.warnings] }));
  await answer<{ items: object[] }>(page, '/api/health', said => ({ ...said, items: [{ id: 'left', level: 'check', title: 'Rows that were left out', lines }, ...said.items] }));
  for (const path of ['/ledger/health', '/markets/chart/AAPL']) {
    await open(page, path);
    const texts = async () => (await said(page)).map(e => e.text).join('\n');
    if (path.includes('chart')) await sheet(page);
    const there = (line: string) => path === '/ledger/health' ? line.replace('2026-05-13', '13 May 2026') : line;      // Data health writes its dates in words
    await expect.poll(texts, path).toContain(there(lines[0]));
    await turn(page);
    for (const typed of ['12.75', '310.5']) expect.soft(await texts(), path).not.toContain(typed);
    for (const line of [lines[1], lines[3]]) expect.soft(await texts(), path).toContain(there(line));
    await turn(page);
  }
});

// ----- around the pages -----
test('dots have no colour of a gain or a loss, as they have no sign, and the percentage beside them keeps both', async ({ page }) => {
  await hide(page);
  for (const path of ['/', '/holdings', '/h/AAPL', '/h/TSLA', '/reviews', '/performance']) {
    await open(page, path);
    await shown(page);
    const toned = await page.locator('[data-fig].up, [data-fig].down').allInnerTexts();
    if (path !== '/reviews') expect.soft(toned.length, `${path} has percentages in colour`).toBeGreaterThan(0);
    expect.soft(toned.filter(text => text.includes('•')), path).toEqual([]);
  }
});
test('search and the popover of the dot say no amount', async ({ page }) => {
  await hide(page);
  await open(page, '/');
  await fresh(page).click();
  await expect(layer(page).getByRole('list')).toBeVisible();
  expect.soft(what(leaks(await said(page))), 'the popover').toEqual([]);
  await expect.soft(layer(page)).toContainText(/1 USD = \d+\.\d\d THB/);      // a market's rate, not the owner's
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+KeyK');
  const box = page.getByRole('dialog', { name: 'Search' });
  await expect(box.getByRole('option', { name: 'Show amounts' })).toBeVisible();
  for (const text of ['', 'aapl', 'btc', 'demoeq', 'portfolio']) {
    await Promise.all([text && page.waitForResponse(answer => new URL(answer.url()).pathname === '/api/search'), box.getByRole('combobox').fill(text)]);
    await shown(page);
    await expect(box.getByRole('option').first()).toBeVisible();
    expect.soft(what(leaks(await said(page))), `search for "${text}"`).toEqual([]);
  }
});

test('hidden amounts stay hidden after a reload, on another page, for another portfolio and currency and in another window, and no address says so', async ({ page, context }) => {
  await open(page, '/');
  const address = page.url();
  await eye(page).click();
  const still = async (where: string, at = page) => {
    await shown(at);
    await expect.soft(eye(at), where).toHaveAttribute('aria-pressed', 'true');
    const all = await said(at);
    expect.soft(all.filter(e => isOwn(e) && e.text.includes(DOTS)).length, `${where}: amounts that are hidden`).toBeGreaterThan(5);
    expect.soft(what(leaks(all)), `${where}: what can be read`).toEqual([]);
    expect.soft((await kept(at)).glimpsed, `${where}: what could be read for a moment`).toEqual([]);
    expect.soft([at.url(), ...await at.locator('a').evaluateAll(all => all.map(a => (a as HTMLAnchorElement).href))].filter(url => /hid|amount/i.test(url)), `${where}: addresses`).toEqual([]);
  };
  await still('at once');
  expect(page.url()).toBe(address);
  await page.reload();
  await still('after a reload');
  await goTo(page, 'Holdings');
  await expect(page.locator('[data-fig="F028"]').first()).toBeVisible();
  await still('on another page');
  const picker = page.getByTitle('Portfolio and currency', { exact: true });
  await picker.click();
  await layer(page).getByRole('button', { name: /^Quality/ }).click();
  await expect(picker).toContainText('Quality');
  await still('for another portfolio');
  await picker.click();
  await take(page, ['choose', 'Currency', 'USD']);
  await still('in another currency');
  const other = await context.newPage();
  await open(other, '/performance');
  await still('in another window', other);
  await other.close();
  await page.keyboard.press('Escape');
  await eye(page).click();
  await expect(page.locator('[data-fig="F028"]').last(), 'and shown again when asked').toHaveText(/^\$\d/);
});

// The setting is one for the whole browser: an eye that lags behind would bring the amounts back when it is pressed to hide them.
test('with the app open in two windows, the eye of either hides and shows the amounts in both', async ({ page, context }) => {
  const other = await context.newPage(), both = [['this window', page], ['the other window', other]] as const;
  for (const [, at] of both) await open(at, '/');
  for (const [pressed, by] of [[true, page], [false, other], [true, other]] as const) {
    await eye(by).click();
    for (const [where, at] of both) {
      await expect(eye(at), where).toHaveAttribute('aria-pressed', String(pressed), { timeout: 3000 });
      await expect(at.locator('[data-fig="F005"]'), where).toHaveText(pressed ? DOTS : /^฿\d/, { timeout: 3000 });
    }
  }
  for (const [where, at] of both) expect.soft(what(leaks(await said(at))), `${where}: what can be read`).toEqual([]);
  await other.close();
});

const amountOf = (v: number | { monthly: number }) => typeof v === 'number' ? v : v.monthly;
for (const [path, label, key, other] of [
  ['/plan/goal', 'Deposit each month', 'goal.THB', (page: Page) => page.getByLabel('Expected return').fill('9')],      // kept together with the deposit
  ['/plan', 'New money to add (THB)', 'newMoney.THB', (page: Page) => page.getByLabel('Only buy, never sell').check()],
] as const)
  test(`${path}: "${label}" shows dots, cannot be changed while hidden, and keeps its value`, async ({ page }) => {
    await setStored(page, TYPED);
    await open(page, path);
    const field = page.getByLabel(label), was = amountOf(TYPED[key]), stored = async () => amountOf(await page.evaluate(key => JSON.parse(localStorage.getItem('vc.' + key)!), key));
    await expect(field).toHaveValue(String(was));
    await eye(page).click();
    await expect(field).toHaveValue(DOTS);
    await expect(field).not.toBeEditable();
    await field.focus();
    for (const press of ['End', '9', 'ArrowUp', 'Backspace', 'Delete', 'ControlOrMeta+KeyX']) await page.keyboard.press(press);
    await expect(field).toHaveValue(DOTS);
    await other(page);
    await page.reload();
    await shown(page);
    await expect(field).toHaveValue(DOTS);
    expect(await stored()).toBe(was);
    await eye(page).click();
    await expect(field).toHaveValue(String(was));
    await field.fill('5250');
    await expect.poll(stored).toBe(5250);
  });

// Decided: a file is saved because its numbers are wanted.
test('Export CSV saves the same numbers whether amounts are hidden or not', async ({ page }) => {
  for (const path of ['/holdings', '/holdings/closed', '/ledger']) {
    await open(page, path);
    const file = async () => { const [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]); return readFileSync(await saved.path(), 'utf8'); };
    const before = await file();
    expect(before.match(/,-?\d+\.\d+/g)?.length, `${path}: numbers in the file`).toBeGreaterThan(5);
    await turn(page);
    expect.soft(await file(), path).toBe(before);
    await turn(page);
  }
});

test('the candles of a holding name no number of shares either', async ({ page }) => {
  await hide(page);
  await setStored(page, { 'holding.price': '1M' });
  await open(page, '/h/AAPL');
  await expect(trade(page)).toHaveText(`Bought ${DOTS} at 283.51 USD`);
  await expect.poll(async () => counts((await kept(page)).drawn)).toEqual([`Avg cost · ${DOTS} held · +18.8%`]);
  await turn(page);
  await expect(trade(page)).toHaveText('Bought 1.3 at 283.51 USD');
  await turn(page);
  await expect(trade(page)).toHaveText(`Bought ${DOTS} at 283.51 USD`);
  expect((await kept(page)).glimpsed, 'what could be read for a moment').toEqual([]);
});
