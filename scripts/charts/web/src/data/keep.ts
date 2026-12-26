// Writes the copies that saved.ts reads. It is fetched when there is something to keep, which is after the first figures are on screen.
// Of the answer of a single page only that is kept which does not move with prices: what was bought, sold and written down, and days, months and years that are over.
// Everything else goes before it is written, so an old value of today cannot be shown, whatever a page does with a copy.
// The same storage has the only copy of the owner's drawings, so the copies give way: they stay under MOST and always leave ROOM free.
import type { DecisionsAnswer, Figure, GridAnswer, HoldingAnswer, LotsAnswer, SeriesAnswer, TradesAnswer, YearAnswer } from './api';
import { PREFIX, SAID, SOON, copies, keepsCopy, keyOf, ofPage } from './saved';

const MOST = 2_000_000, ROOM = 250_000;      // characters. Browsers allow about 5 million for a site, Safari half of that

// ----- what moves -----
const SETTLES = 5;      // days until a close is the last word: a session that is still on, a weekend, a Thai fund that says its price days later
/** The last day whose prices are the last word, for an answer of that day. */
const settledOn = (asOf: string) => new Date(Date.parse(asOf) - SETTLES * 86_400_000).toISOString().slice(0, 10);
const soon: Figure = { value: null, missing: SOON };
const isFigure = (x: object) => 'value' in x && (x.value === null || typeof x.value === 'number');
/** The same with the place of every figure and no value in it. */
const held = <T>(x: T): T => !x || typeof x !== 'object' ? x : Array.isArray(x) ? x.map(held) as T : isFigure(x) ? soon as T : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, held(v)])) as T;

/** A chart up to the last settled day; the days after it stay on its axis. None when little of it would be left. */
function chart(a: SeriesAnswer): SeriesAnswer | undefined {
  const until = settledOn(a.as_of), n = a.dates.filter(day => day <= until).length;
  if (a.withheld) return a;
  if (n * 2 < a.dates.length) return;
  return { ...a, lines: a.lines.map(l => ({ ...l, values: l.values.map((v, i) => i < n ? v : null) })), marks: a.marks.filter(m => m.date <= until) };
}
/** Of a trade: whether its amount was worked out with the exchange rate of a day that is not settled yet. */
const converted = (a: { as_of: string; base?: string }) => { const until = settledOn(a.as_of); return (t: { date: string; currency?: string }) => t.date > until && (!a.base || t.currency !== a.base); };
/** Each names what stays; what it does not name is held back. */
const SETTLED: Record<string, (a: never) => object | undefined> = {
  series: chart,
  trades: (a: TradesAnswer) => { const recent = converted(a); return a.rows.some(recent) ? { ...a, rows: a.rows.map(r => recent(r) ? { ...r, amount: soon, realized: held(r.realized) } : r) } : a; },
  decisions: (a: DecisionsAnswer) => { const recent = converted({ ...a, base: undefined }); return a.items.some(recent) ? { ...a, items: a.items.map(d => recent(d) ? { ...d, amount: held(d.amount) } : d) } : a; },
  year: (a: YearAnswer) => a.over && a.end <= settledOn(a.as_of) ? a : undefined,
  grid: (a: GridAnswer) => { const rows = (all: GridAnswer['months']) => all.map(r => r.end <= settledOn(a.as_of) ? r : { ...held(r), realized: r.realized }); return { ...a, months: rows(a.months), quarters: rows(a.quarters), years: rows(a.years) }; },
  // The index goes on after a sale, so what a purchase did against it moves also when it is closed.
  lots: ({ stats: _, ...a }: LotsAnswer) => ({ ...a, held: [], lots: a.lots.map(l => ({ ...held(l), price: l.price, bought: l.bought, left: l.left, ...l.open <= settledOn(a.as_of) && { cost: l.cost }, ...l.closed && l.closed <= settledOn(a.as_of) && { held: l.held, total: l.total } })) }),
  /** Of one that was traded in the last days none: what it cost is not settled either. */
  holding: (a: HoldingAnswer) => {
    if (a.trades.some(converted({ ...a, base: undefined }))) return;
    const against = chart(a.against), price = chart(a.price), h = a.now;
    return against && price && { ...a, against, price, sold: a.sold && { ...a.sold, index: held(a.sold.index) }, lots: a.lots.map(l => ({ ...held(l), shares: l.shares, price: l.price, cost: l.cost })),
      now: h && { ...held(h), price_date: null, session: null, price_old: false, shares: h.shares, avg_cost: h.avg_cost, cost: h.cost, realized: h.realized, income: h.income, dividends: h.dividends, fair_price: h.fair_price } };
  },
};
/** What of an answer may be kept, as text; undefined for nothing. */
function settled(url: string, text: string) {
  if (!keepsCopy(url)) return text;
  const a = JSON.parse(text), some = SETTLED[/^.api.(\w+)/.exec(url)![1]](a as never);
  return some === a ? text : some && JSON.stringify(some);
}

// ----- how it is kept -----
/** Puts it there, if that still leaves room for a new drawing. */
function put(name: string, value: string) {
  const room = PREFIX + 'room';
  try { localStorage.setItem(name, value); localStorage.setItem(room, ' '.repeat(ROOM)); return true; } catch { return false; } finally { localStorage.removeItem(room); }
}
/** Keeps an answer in place of the one before it. The oldest copies of others go when there is no room, those of single pages first; when there is none without them either,
 *  this one is not kept. The answer of a single page never takes the place of a main one, which nearly every page needs. */
export function saveCopy(url: string, said: string, at: number) {
  const name = keyOf(url);
  if (!name) return;
  try {
    const text = settled(url, said), value = `{"at":${at}${SAID}${text}}`;      // JSON like everything the app keeps, without writing the answer out anew
    if (!text || value.length > MOST) return localStorage.removeItem(name);
    const others = copies().filter(other => other !== name).map(name => { const value = localStorage.getItem(name)!; return { name, at: Number(/^{"at":(\d+),/.exec(value)?.[1] ?? 0), size: value.length }; }).sort((a, b) => +ofPage(a.name) - +ofPage(b.name) || b.at - a.at);
    const drop = () => { const last = others.at(-1)?.name; if (!last || ofPage(name) && !ofPage(last)) return; localStorage.removeItem(last); return others.pop(); };
    while (value.length + others.reduce((sum, o) => sum + o.size, 0) > MOST || !put(name, value)) if (!drop()) return localStorage.removeItem(name);
  } catch { /* this browser keeps nothing */ }
}
