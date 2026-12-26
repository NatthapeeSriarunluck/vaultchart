// Reads every figure on the page and says what is wrong with it (docs/vaultchart/spec.md, 11.3): its value against the values worked
// out apart from the app (tests/charts/fixtures/main/expected.json), its text against its value, and its period and method in words beside it.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { dated } from '../../src/figures/format';
import { figures } from '../../src/figures/registry';

type Value = number | string | null;
type Keyed = Record<string, Record<string, Value>>;
type File = { contexts: Record<string, Keyed>; any: Keyed };
const read = (name: string): File => JSON.parse(readFileSync(new URL(`../../../../../tests/charts/fixtures/main/${name}.json`, import.meta.url), 'utf8'));
export const EXPECTED = read('expected');
const PARITY = read('parity');

/** What the page is set to show. */
export type Scope = { base: 'THB' | 'USD'; basis: 'average' | 'fifo'; p: string };
export const USUAL: Scope = { base: 'THB', basis: 'average', p: 'Total' };
const SLOTS = ['row', 'view', 'period', 'method', 'bench', 'part'] as const;
type At = Partial<Record<typeof SLOTS[number], string>>;
export type Seen = At & { id: string; kind: string; raw: string; text: string; card: string; heads: string | null; name: string; colours: string[] };

/** Every figure in sight that carries a value, with the words of its card and, in a table, of its row and column. */
export const seen = (page: Page): Promise<Seen[]> => page.locator('[data-raw]').evaluateAll(all => {
  const words = new Map<Element, string>();
  const text = (box: Element) => {
    if (!words.has(box)) {      // a button that is not pressed names a choice that was not made
      const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), parts: string[] = [];
      for (let n = walk.nextNode(); n; n = walk.nextNode()) if (!n.parentElement!.closest('[aria-pressed="false"], option:not(:checked), title')) parts.push(n.textContent!);
      words.set(box, parts.join(' '));
    }
    return words.get(box)!;
  };
  const after = (label: string) => label.slice(label.lastIndexOf(': ') + 1);
  /** Every green or red given to a figure: of its text, of its bar and of its cell. */
  const bars = new Map<Element, string[]>(), kinds = ['up', 'down'] as const;
  for (const bar of document.querySelectorAll<HTMLElement>('[data-tint]')) {      // a tile is its figure; a bar stands in the row of its figures, which all go the same way
    const own = bar.closest('[data-raw]'), of = own ? [own] : [...bar.closest('tr')?.querySelectorAll('[data-raw]') ?? []];
    for (const el of of) bars.set(el, [...bars.get(el) ?? [], bar.dataset.tint!]);
  }
  for (const bar of document.querySelectorAll('.bg-up:not([data-tint]), .bg-down:not([data-tint])')) {
    let of = bar.closest('[data-raw]');
    for (let box = bar.parentElement; !of && box && !box.matches('section, main'); box = box.parentElement) {
      const near = box.querySelectorAll('[data-raw]');
      if (near.length) { of = near.length === 1 ? near[0] : null; break; }
    }
    if (of) bars.set(of, [...bars.get(of) ?? [], bar.classList.contains('bg-up') ? 'up' : 'down']);
  }
  const coloured = (el: Element) => {
    const words = el.closest('.up, .down'), cell = el.closest('td');
    return [...bars.get(el) ?? [], ...kinds.filter(k => words?.classList.contains(k)), ...kinds.filter(k => cell?.className.includes(`bg-${k}/`))];
  };
  /** The name beside a figure: its column's in a table, otherwise the words just before it. */
  const named = (el: Element, top?: HTMLElement | null) => {
    if (top) return top.innerText;
    let box: Element | null = el;
    while (box && !box.previousElementSibling && !box.matches('section, dialog, aside')) box = box.parentElement;
    return (box?.previousElementSibling as HTMLElement | null)?.innerText ?? '';
  };
  return all.filter(el => el.getClientRects().length).map(el => {
    const d = (el as HTMLElement).dataset, cell = el.closest('td'), line = cell?.parentElement as HTMLTableRowElement | undefined;
    const top = cell && el.closest('table')!.tHead?.rows[0].cells[cell.cellIndex];
    return { id: d.fig!, kind: d.kind ?? '', raw: d.raw!, row: d.row, view: d.view, period: d.period, method: d.method, bench: d.bench, part: d.part,
      text: el instanceof SVGElement ? after(el.querySelector('title')?.textContent ?? '') : el instanceof HTMLInputElement ? el.value : el.ariaLabel ? after(el.ariaLabel) : (el as HTMLElement).innerText,
      card: text(el.closest('section, dialog, aside') ?? document.body), heads: line ? `${top?.innerText ?? ''} | ${line.cells[0].innerText}` : null,
      name: named(el, top), colours: coloured(el) };
  });
});
/** Green and red bars that belong to no figure, so that nothing can say whether their colour is right. */
const loose = (page: Page) => page.locator('.bg-up, .bg-down, [data-tint]').evaluateAll(all => all.filter(bar => {
  if (!bar.getClientRects().length || bar.closest('[data-raw]') || bar.matches('[data-tint]') && bar.closest('tr')?.querySelector('[data-raw]')) return false;
  for (let box = bar.parentElement; box && !box.matches('section, main'); box = box.parentElement) { const near = box.querySelectorAll('[data-raw]').length; if (near) return near > 1; }
  return true;
}).length);

// ----- the expected value -----
/** The marks each figure is told apart by. The others on an element only say more about it. */
const slots = new Map<string, Set<string>>();
for (const file of [EXPECTED, PARITY]) for (const keyed of [...Object.values(file.contexts), file.any]) for (const [id, values] of Object.entries(keyed)) {
  const used = slots.get(id) ?? new Set();
  for (const key of Object.keys(values)) for (const s of SLOTS) if (key.startsWith(s + '=') || key.includes(` ${s}=`)) used.add(s);
  slots.set(id, used);
}
for (const id of ['F159', 'F160']) slots.get(id)!.add('bench');      // the expected values are those of the S&P 500 fund, which has no mark
slots.get('F137')!.add('part');      // the other choice of Who pays, a share of the value, is not among the expected values
const marks = (at: At, used?: Set<string>) => SLOTS.filter(s => at[s] !== undefined && (!used || used.has(s))).map(s => `${s}=${at[s]}`).join(' ');

/** Figures whose expected value stands under another id. */
const SAME: Record<string, (f: Seen) => { id: string; at?: At; p?: string } | undefined> = {
  F001: f => ({ id: 'F005', at: {}, p: f.row }), F002: f => ({ id: 'F002', at: {}, p: f.row }), F003: f => ({ id: 'F003', at: { part: f.part }, p: f.row }), F004: f => ({ id: 'F004', at: { part: f.part }, p: f.row }),
  F317: f => ({ id: 'F317', at: {}, p: f.row }), F318: f => ({ id: 'F318', at: {}, p: f.row }), F320: f => ({ id: 'F330', at: { row: company(f.row!.split(' ')[0]) }, p: 'Total' }),      // what needs attention covers every holding; a company may be held under two tickers
  F021: f => f.row === 'Cash' ? { id: 'F021', at: { row: 'Cash' }, p: 'Total' } : undefined, F028: f => f.row === 'Cash' ? { id: 'F028', at: { row: 'Cash' }, p: 'Total' } : undefined,
  F094: f => f.row === 'Cash' ? { id: 'F028', at: { row: 'Cash' }, p: 'Total' } : undefined,
  F016: f => f.period === 'ALL' ? undefined : { id: 'F175', at: { period: f.period } },      // on the last day of a shorter period
  F183: f => f.part ? undefined : f.row === '2026-05-20' ? { id: 'F175', at: { period: f.period } } : f.period === 'ALL' ? { id: 'F016', at: { row: f.row } } : undefined,      // the fall from the high: on the fixture's today it is how far below the high it is now
  F269: () => ({ id: 'F264' }), F282: () => ({ id: 'F264' }), F312: () => ({ id: 'F264' }),
  F249: f => f.part === 'shares' ? { id: 'F029' } : undefined,
  F283: f => ({ id: f.part === 'pct' ? 'F271' : 'F270' }), F316: f => ({ id: f.part === 'pct' ? 'F313' : 'F264' }),
};
/** What is typed for the balance beside the new money. Nothing is typed when a page opens for the first time. */
export type Typed = { targets?: Record<string, number>; buyOnly?: boolean };
/** The two calculators, worked out again here from the expected values: the goal with the inputs it starts with, the balance (`balanced`) with any. test_plan.py has them worked by hand. */
const GOAL = { monthly: { THB: 50000, USD: 1500 }, rate: 0.08, months: 120 };
const company = (ticker: string) => ticker.replace(/(80)?\.BK(FUND)?$/, '');        // a Thai receipt or fund counts with what is behind it
function planned(f: Seen, here: Keyed, newMoney: number, base: Scope['base'], typed: Typed, past?: Record<string, Value>): number | null | undefined {
  const monthly = GOAL.monthly[base];
  const value = here.F005[''] as number, paid = here.F058[''] as number, pick = (v: number, p: number) => f.part === 'growth' ? v - p : f.part === 'paid' ? p : v;
  const after = (months: number) => { let v = value; for (let i = 0; i < months; i++) v = v * (1 + GOAL.rate) ** (1 / 12) + monthly; return v; };
  if (f.id === 'F040' && f.part === 'yesterday_pct') { const of = (id: string, at = '') => here[id][`bench=${f.bench}${at}`] as number, gain = of('F040', ' part=yesterday'); return gain / (of('F162') - of('F040', ' part=today') - gain); }      // the same money in a benchmark: over what it was worth before that session
  if (f.id === 'F219') return after(GOAL.months);
  if (f.id === 'F220') return value / after(GOAL.months);
  if (f.id === 'F222') { const [y, m] = f.row!.split('-').map(Number), n = (y - 2026) * 12 + m - 5; return pick(after(n), paid + n * monthly); }      // the fixture's today is in May 2026
  if (f.id === 'F223') return f.row === '2026-05' ? pick(value, paid) : undefined;      // the months before are in parity.json
  if (f.id === 'F221' && past) {      // the chart as a table, a row for the end of each month: the value until now, the plan from now on, and the money put in all along
    const [y, m] = f.row!.split('-').map(Number), n = (y - 2026) * 12 + m - 5, was = (part: string) => past[`row=${f.row!.slice(0, 7)} part=${part}`] as number;
    return f.part === 'invested' ? n < 0 ? was('paid') : paid + n * monthly : f.part === 'index' ? n < 0 ? null : after(n) : n > 0 ? null : n ? was('value') : value;
  }
  if (f.id === 'F345' && past) {      // a month's growth on what there was at the end of the month before, and the deposit
    const [y, m] = f.row!.split('-').map(Number), before = m > 1 ? `${y}-${String(m - 1).padStart(2, '0')}` : `${y - 1}-12`, was = (part: string) => (past[`row=${before} part=${part}`] ?? 0) as number;
    return pick(was('value') * (1 + GOAL.rate) ** (1 / 12) + monthly, was('paid') + monthly);
  }
  return balanced(f, here, newMoney, typed);
}
/** What to buy and sell so that every company has its target share of all there is: the holdings, the cash and the new money. Trades towards targets that do not add up are withheld. */
function balanced(f: Seen, here: Keyed, newMoney: number, { targets = {}, buyOnly }: Typed): number | null | undefined {
  const held = Object.entries(here.F028).filter(([key]) => key).map(([key, v]) => ({ ticker: key.slice(4), name: company(key.slice(4)), value: v as number })), names = [...new Set(held.map(h => h.name))];
  const sum = (all: number[]) => all.reduce((a, b) => a + b, 0), own = (name: string) => sum(held.filter(h => h.name === name).map(h => h.value)), whole = sum(held.map(h => h.value)) + newMoney;
  const free = names.filter(n => !(n in targets)), left = Math.max(0, 100 - sum(names.filter(n => n in targets).map(n => targets[n]))) / 100, wanted = (name: string) => whole * (name in targets ? targets[name] / 100 : left * own(name) / sum(free.map(own)));
  const added = sum(names.map(wanted)) / whole, stocks = names.filter(n => n !== 'Cash'), short = (name: string) => wanted(name) - own(name), missing = sum(stocks.map(n => Math.max(0, short(n))));
  const spend = newMoney + (names.includes('Cash') ? own('Cash') - wanted('Cash') : 0), trade = (name: string) => !buyOnly ? short(name) : missing ? Math.max(0, short(name)) * Math.min(1, Math.max(0, spend) / missing) : 0;
  const h = held.find(x => x.ticker === f.row), ofIt = h ? trade(h.name) / own(h.name) : NaN, trades = stocks.map(trade), done = (v: number) => Math.abs(added - 1) > 0.0005 ? null : v, name = f.row ?? '';
  const all: Record<string, () => number | null> = {
    F224: () => added, F346: () => whole, F228: () => own(name), F229: () => own(name) / whole, F230: () => wanted(name) / whole, F231: () => short(name) / whole,
    F225: () => done(sum(trades.filter(t => t > 0))), F226: () => done(sum(trades.filter(t => t < 0))), F233: () => done(sum(trades)), F232: () => done(trade(name)), F347: () => done(ofIt * h!.value), F339: () => done(ofIt * (here.F029[`row=${name}`] as number)),
    F342: () => own('Cash') / (f.part === 'pct' ? whole : 1), F343: () => wanted('Cash') / whole, F344: () => done(own('Cash') + newMoney - sum(trades)),
  };
  return all[f.id]?.();
}

/** Figures with no value worked out apart from the app, and what checks them instead. */
const ELSEWHERE: [figure: RegExp, checked: string][] = [
  [/^F(09[7-9]|10[0-4]) /, 'Webull\'s own answer, shown as it comes'],
  [/^F137 .*part=value/, 'test_answers.py'],
  [/^F23[789] row=2026-04-08\|GE\|/, 'a sale of something never bought counts for nothing: the ledger\'s own row, as typed'],
  [/^F(245|246) /, 'test_reviews.py'], [/^F(247|248) /, 'test_insights.py'],
  [/^F(01[2-6]|161) row=/, 'every day of the chart: test_answers.py and check_ledger'], [/^F1(59|60) .* bench=/, 'another index than the S&P 500: returns-chart.spec.ts, against /api/grid'], [/^F32[45] row=[^|]+\|/, 'every day of the chart: test_answers.py'],
  [/^F351 row=/, 'the price of a trade as it was typed, held against what the app read; every cell in ledger.spec.ts'],
  [/^F201 row=/, 'days and scopes that the expected values leave out: purchases.spec.ts'],
  [/^F36[67] /, 'the bars as the server gave them: chart.spec.ts, against /api/chart'],
  [/^F390 row=/, 'the chart has its values at the end of each month among the expected ones; the rule of the falls is in test_year.py'],
  [/^F(319|321|329) /, 'test_memos.py'], [/^F331 /, 'test_reviews.py'], [/^F322 /, 'test_finding.py'],
];
/** Worked out apart from the app for the Total alone. */
const TOTAL_ONLY = /^F(138|202|203|204|221|223|345) /;
/** The measures over time are worked out apart for the Total in THB alone. In another currency, cost basis or portfolio only the last fall is compared (F175): parity.json has the falls of before there was one kind of fall. */
const unchecked = (f: Seen, scope: Scope) => f.id === 'F183' && !(scope.p === 'Total' && scope.base === 'THB' && scope.basis === 'average');
/** The browser divided the spread of thirty days by n, and the server divides it by n - 1. */
const BY_N: Record<string, number> = { volatility: Math.sqrt(30 / 29), sharpe: Math.sqrt(29 / 30) }, corrected = (f: Seen, was: Value) => f.id === 'F183' && typeof was === 'number' ? was * (BY_N[f.part ?? ''] ?? 1) : was;

const answers = new Map<string, any>();
/** A value the server passes on as it got it: `watch.open` is the field `open` of /api/watch for the symbol in `row`. */
async function handedOn(page: Page, from: string, f: Seen): Promise<Value> {
  const [, route, list] = from.match(/^(\w+)\.(.*)$/)!, fields = list.split(', '), field = fields.find(x => f.part && x.endsWith(f.part)) ?? fields[0];
  const many = route !== 'details', url = `/api/${route}?symbol${many ? 's' : ''}=${encodeURIComponent(f.row!)}`;
  if (!answers.has(url)) answers.set(url, await (await page.request.get(url)).json());
  const answer = many ? answers.get(url)[f.row!] : answers.get(url);
  return field.split('.').reduce((v, k) => k === 'changes[]' ? v?.changes?.[f.period!] : k.endsWith('[]') ? v?.[k.slice(0, -2)].find((x: any) => x.name === f.view) : v?.[k], answer) ?? null;
}

/** `value` when there is one to compare with, `why` when something else checks the figure, nothing when nobody does. */
async function expected(page: Page, f: Seen, scope: Scope, newMoney: number, typed: Typed): Promise<{ value: Value } | { why: string } | undefined> {
  const from = figures[f.id]?.from ?? '', same = SAME[f.id]?.(f), id = same?.id ?? f.id, at: At = same?.at ?? f, used = slots.get(id) ?? new Set();
  const context = `${scope.base}|${scope.basis}|`, plan = planned(f, EXPECTED.contexts[context + scope.p], newMoney, scope.base, typed, scope.p === 'Total' ? PARITY.contexts[context + 'all'].F223 : undefined), here = EXPECTED.contexts[context + (same?.p ?? scope.p)]?.[id], everywhere = EXPECTED.any[id], key = marks(at, used);
  if (plan !== undefined) return { value: plan };
  if (here && key in here) return { value: here[key] };
  if (everywhere && key in everywhere) return { value: everywhere[key] };
  const name = `${f.id} ${marks(f)}`, why = ELSEWHERE.find(([figure]) => figure.test(name))?.[1] ?? (scope.p !== 'Total' && TOTAL_ONLY.test(name) || unchecked(f, scope) ? 'the Total\'s are checked' : undefined);
  if (why) return { why };
  for (const values of [PARITY.any[id], scope.p === 'Total' ? PARITY.contexts[context + 'all']?.[id] : undefined]) if (values && key in values) return { value: corrected(f, values[key]) };
  if (/^(watch|details|quotes)\./.test(from)) return { value: await handedOn(page, from, f) };
  return f.raw === '' && slots.has(id) ? { value: null } : undefined;                              // withheld here, and absent there
}
const equal = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-7, 1e-10 * Math.abs(b));

// ----- the text -----
const NUMBER = /([+−-]?)([฿$]?)(\d[\d,]*(?:\.\d+)?)(T|B|M|K|x|%| pp)?(?![\d\p{L}])/gu, UNIT: Record<string, number> = { T: 1e12, B: 1e9, M: 1e6, K: 1e3, x: 1, '%': 0.01, ' pp': 0.01 };
/** Figures whose sign is a word of the sentence they stand in: "฿1,200 behind". */
const IN_WORDS = new Set(['F010']);
/** Those of the Year in review, with the words before them when they are below nought and otherwise. In a chart they have their sign. */
const BEFORE: Record<string, [below: string, above: string]> = { F371: ['down', 'up'], F373: ['behind by', 'ahead by'], F374: ['took out', 'put in'], F375: ['Prices took away', 'Prices added'], F376: ['currency took away', 'currency added'],
  F377: ['income took away', 'income added'], F378: ['account fees took', 'no such words'], F379: ['fell', 'no such words'], F382: ['cost', 'no such words'] };
const worded = (f: Pick<Seen, 'id' | 'text'>) => f.id in BEFORE && !/[+−-]/.test(f.text);
/** What is wrong with the way a value is written, if anything. */
export function misread(text: string, f: Pick<Seen, 'id' | 'kind' | 'raw'>, base: Scope['base']): string | undefined {
  const raw = Number(f.raw), found = [...text.matchAll(NUMBER)].at(-1), format = figures[f.id]?.format ?? '';
  if (!found) {
    const nothing = f.raw === '' || Math.abs(raw) < (f.kind === 'money' ? 1 : 0.005);
    return nothing && /[–—]|^today$|^Matches$|^no model$|^not counted$|^at their high$/.test(text.trim()) ? undefined : 'has no number in it';
  }
  if (f.raw === '') return 'shows a number, but the server gave none';
  const [, sign, symbol, digits, unit] = found, places = digits.split('.')[1]?.length ?? 0, size = unit ? UNIT[unit] : /^F(230|343)$/.test(f.id) ? 0.01 : 1;      // a box, with its % beside it
  const shown = Number(digits.replaceAll(',', '')) * size;
  if (Math.abs(shown - Math.abs(raw)) > 0.5 * 10 ** -places * size * (1 + 1e-6) + 1e-12) return `is not ${raw} rounded`;
  if (/^F(232|347)$/.test(f.id)) { if (shown && !text.startsWith(raw > 0 ? 'Buy ' : 'Sell ')) return `says ${text.split(' ')[0]} for ${raw}`; }
  else if (shown && (raw < 0) !== /[−-]/.test(sign) && !(IN_WORDS.has(f.id) || worded({ id: f.id, text }) || /^F(011|226|339)$/.test(f.id) || /^(Sell|Matches) /.test(text))) return 'has the wrong sign';
  if (shown && raw > 0 && !sign && (format === 'gain' || format === 'points')) return 'needs a plus sign';
  if (symbol && f.kind === 'money' && symbol !== (base === 'THB' ? '฿' : '$')) return 'is in the wrong currency';
}
const PERIOD: Record<string, RegExp> = { '1D': /\b1D\b|today|\bday\b|daily/i, '1W': /\b1W\b|1 week/i, '1M': /\b1M\b|1 month/i, '3M': /\b3M\b|3 months/i, '6M': /\b6M\b|6 months/i, YTD: /\bYTD\b|year to date/i, '1Y': /\b1Y\b|1 year/i,
  ALL: /\bAll\b|all time|since you started|since your first trade|in all|held throughout|since \d{1,2} \w{3} \d{4}/i };
const METHOD: Record<string, RegExp> = { simple: /simple/i, money: /money-weighted/i, time: /time-weighted|held throughout/i };

/** The percentages that are no return over a period, so that no method belongs beside them. Any other must say its method. */
const NO_RETURN: [figures: string, why: string][] = [
  ['F002 F006 F007 F008 F024 F040 F043 F265 F271 F276 F283 F284 F313 F316', 'the move of one session'],
  ['F196 F197', 'the best and the worst day'],
  ['F262 F280', 'the change of a price'],
  ['F213 F332', 'a gap in money, over the cost'],
  ['F011 F016 F038 F047 F050 F174 F175 F286 F379', 'how far below a high'],
  ['F180 F182', 'risk, for a year'],
  ['F021 F030 F031 F079 F118 F122 F126 F128 F129 F130 F137 F220 F224 F229 F230 F231 F342 F343', 'a share of a whole'],
  ['F051 F134 F151 F152', 'a dividend yield'],
  ['F105 F199 F203 F204', 'how often'],
  ['F093 F290', 'about the company'], ['F381 F388 F392 F396', 'a share of a whole'], ['F317 F320 F327 F328 F330 F337 F341', 'a share of a whole'],
];
const EXCUSED = new Set(NO_RETURN.flatMap(([ids]) => ids.split(' ')));

const plain = (name: string) => name.replace(/[▲▼]/g, '').trim().toLowerCase(), own = (id: string) => plain(figures[id]?.label.split(': ').at(-1) ?? '');
const NAMES = new Set(Object.keys(figures).map(own));
/** Figures with something else before them than their name: the index's return under the name of its value, the measure chosen above, one end of a scale, the lines of a chart, the cash under the columns
 *  of the holdings, the cells of the Sheet under what the app read in them, and the prices of a bar under open, high and low. */
const UNNAMED = /^F(012|013|041|121|183|221|292|335|336|342|351|366)$/;

/** Everything wrong with the figures on the page, how many had a value to compare with, and the figures themselves. */
export async function check(page: Page, scope = USUAL, newMoney = 0, typed: Typed = {}) {
  const wrong = new Set<string>(), all = await seen(page);
  let compared = 0;
  for (const f of all) {
    const say = (what: string) => wrong.add(`${f.id} ${figures[f.id]?.label ?? '(not registered)'} [${marks(f)}]: ${what}`), want = await expected(page, f, scope, newMoney, typed);
    if (!want) say(`nothing to compare ${f.raw || 'its dash'} with`);
    else if ('value' in want) {
      compared++;
      const { value } = want;
      if (!(value === null ? f.raw === '' : typeof value === 'number' ? f.raw !== '' && equal(Number(f.raw), value) : f.raw === value)) say(`the page has ${f.raw || 'no value'}, expected ${value}`);
    }
    const badly = /^\d{4}-\d\d-\d\d$/.test(f.raw) ? (f.text.includes(f.raw) || f.text.includes(dated(f.raw)) ? undefined : 'is another date') : misread(f.text, f, scope.base);
    if (badly) say(`"${f.text}" ${badly}`);
    if (Number(f.raw) && f.kind !== 'price' && f.colours.includes(Number(f.raw) > 0 ? 'down' : 'up')) say(`"${f.text}" has the colour of ${Number(f.raw) > 0 ? 'a loss' : 'a gain'}`);
    if (NAMES.has(plain(f.name)) && plain(f.name) !== own(f.id) && plain(f.name) !== f.row?.toLowerCase() && !UNNAMED.test(f.id)) say(`it stands under another figure's name, "${plain(f.name)}"`);
    if (f.kind === 'ratio' && /percent|points/.test(figures[f.id]?.format ?? '') && !EXCUSED.has(f.id)) say('a percentage without its method, and not among those that are no return');
    if (IN_WORDS.has(f.id) && !f.card.includes(Number(f.raw) < 0 ? 'behind the same money' : 'ahead of the same money')) say('the sentence says the other way');
    if (worded(f) && Number(f.raw) && !f.card.replace(/\s+/g, ' ').includes(`${BEFORE[f.id][Number(f.raw) < 0 ? 0 : 1]} ${f.text}`)) say('the sentence says the other way');
    if (f.kind !== 'return') continue;
    if (!f.method || !(f.period || f.row)) say('a return without its period or method');
    for (const [slot, names] of [['period', PERIOD], ['method', METHOD]] as const) {
      const word = f[slot] === undefined ? undefined : names[f[slot]];
      if (!word) continue;
      if (!word.test(f.card)) say(`its ${slot} is not in words beside it`);
      // In a table with a row or a column for each period, the figure's own must be the right one.
      else if (slot === 'period' && f.heads && Object.values(names).some(w => w.test(f.heads!)) && !word.test(f.heads)) say(`it stands under "${f.heads}"`);
    }
  }
  const strays = await loose(page);
  if (strays) wrong.add(`${strays} green or red bars belong to no figure`);
  return { wrong: [...wrong], compared, all };
}
/** One figure as text, to see whether a control changed it. */
export const told = (f: Seen) => `${f.id} ${marks({ ...f, period: undefined, method: undefined })} = ${f.raw}`;
