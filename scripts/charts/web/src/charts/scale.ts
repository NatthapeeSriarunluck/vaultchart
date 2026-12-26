// Where a chart over time puts its points: the range of its values, its grid lines, its dates, and the day a pointer or a key has reached.
// Pure functions: nothing here knows the page or the library that draws.
import type { Mark } from '../data/api';
import { DOTS, MONTHS } from '../figures/format';

/** `me`: the owner's line; `index`: what it is compared with; `invested`: the money put in. */
export type Role = 'me' | 'index' | 'invested';
export type Line = { id: string; role: Role; name: string; values: (number | null)[] };
export type Size = { width: number; height: number };
export type Tick = { at: number; text: string; strong?: boolean };
/** A plot in days since 1970 and in the unit of its values, with what its two axes say. */
export type View = { size: Size; from: number; to: number; lo: number; hi: number; values: Tick[]; dates: Tick[] };
/** One chart. `scope`: whose money it is, and in which currency; `about`: which kind, period and method. */
export type Plot = { scope: string; about: string; dates: string[]; lines: Line[]; view: View };

/** The room around the plot: amounts stand to its right, dates under it. */
export const ROOM = { left: 8, right: 62, top: 10, bottom: 24 };
export const dayOf = (iso: string) => Date.parse(iso) / 864e5;
const wide = (size: Size) => Math.max(1, size.width - ROOM.left - ROOM.right), high = (size: Size) => Math.max(1, size.height - ROOM.top - ROOM.bottom);
export const xOf = (v: View, day: number) => ROOM.left + (day - v.from) / (v.to - v.from) * wide(v.size);
export const yOf = (v: View, value: number) => ROOM.top + (v.hi - value) / (v.hi - v.lo) * high(v.size);

/** `step` as 1, 2 or 5 with noughts. */
function round(step: number) {
  const size = 10 ** Math.floor(Math.log10(step)), lead = step / size;
  return (lead < 1.5 ? 1 : lead < 3 ? 2 : lead < 7 ? 5 : 10) * size;
}
function range(lines: (number | null)[][]) {
  let lo = Infinity, hi = -Infinity;
  for (const values of lines) for (const v of values) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (lo > hi) return { lo: 0, hi: 1 };
  const pad = hi > lo ? (hi - lo) * 0.08 : Math.abs(lo) * 0.05 || 0.01;
  return { lo: lo - pad, hi: hi + pad };
}

const NAME = 56;      // px that the name of a day or a month needs, with some air
/** Days while the chart is short, counted back from the last one. Otherwise months at their first day, every one, or every second, third, sixth…
 *  counted from January, which is named by its year; at the left edge the name moves in, so that all of it is there. */
function dateTicks(dates: string[], x: (day: number) => number, plot: number): Tick[] {
  if (!dates.length) return [];
  const first = dayOf(dates[0]), last = dayOf(dates[dates.length - 1]), days = last - first + 1, perDay = plot / Math.max(1, days - 1);      // the days that it spans: it may have a point for each month only
  if (days <= 62) {
    const step = Math.max(1, Math.ceil(NAME / perDay));
    return dates.flatMap(d => (last - dayOf(d)) % step || x(dayOf(d)) < ROOM.left + 16 && days > 1 ? [] : [{ at: dayOf(d), text: `${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1]}` }]);
  }
  const every = [1, 2, 3, 6, 12, 24, 60].find(n => n * 28 * perDay >= NAME * 0.75) ?? 120, from = monthOf(dates[0]) + 1;
  return Array.from({ length: monthOf(dates[dates.length - 1]) - from + 1 }, (_, i) => from + i).filter(month => month % every === 0)
    .map(month => ({ at: Math.max(Date.UTC(Math.floor(month / 12), month % 12) / 864e5, first + 8 / perDay), text: month % 12 ? MONTHS[month % 12] : String(month / 12), ...(month % 12 ? {} : { strong: true }) }));
}
const monthOf = (iso: string) => +iso.slice(0, 4) * 12 + +iso.slice(5, 7) - 1;

export function view(dates: string[], lines: (number | null)[][], axis: (v: number, step: number) => string, size: Size): View {
  const { lo, hi } = range(lines), step = round((hi - lo) / 5), alone = dates.length === 1 ? 1 : 0;      // a single day stands in the middle
  const from = dates.length ? dayOf(dates[0]) - alone : 0, to = dates.length ? dayOf(dates[dates.length - 1]) + alone : 1;
  const first = Math.ceil(lo / step), values = Array.from({ length: Math.floor(hi / step) - first + 1 }, (_, i): Tick => {
    const at = (first + i) * step || 0;                       // `|| 0` for the zero that has a minus
    return { at, text: axis(at, step), ...(at ? {} : { strong: true }) };
  });
  const bare = { size, from, to, lo, hi, values, dates: [] };
  return { ...bare, dates: dateTicks(dates, day => xOf(bare, day), wide(size)) };
}

const UNITS: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9 };
/** A short amount (฿3.2M) with as many decimals as tell it from the grid line above it. Hidden amounts stay hidden. */
export function finer(text: string, v: number, step: number): string {
  const unit = UNITS[text.at(-1)!];
  if (!unit || text === DOTS) return text;
  return text.replace(/[\d.]+/, (Math.abs(v) / unit).toFixed(Math.max(0, Math.ceil(-Math.log10(step / unit) - 1e-9))));
}

/** The day that stands closest to `x` px from the left edge of the chart. */
export function nearest(v: View, dates: string[], x: number): number {
  const day = v.from + (x - ROOM.left) / wide(v.size) * (v.to - v.from);
  let i = Math.max(0, Math.min(dates.length - 1, Math.round(day - v.from)));
  while (i > 0 && dayOf(dates[i]) > day + 0.5) i--;            // when days are missing
  return i + 1 < dates.length && dayOf(dates[i + 1]) - day < day - dayOf(dates[i]) ? i + 1 : i;
}
/** Where a key takes the crosshair from day `i` of a chart that ends at day `end`; nothing for a key that is not for the chart. */
export function reached(key: string, i: number, end: number): number | undefined {
  const page = Math.max(1, Math.round(end / 10)), by: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -page, PageUp: page, Home: -end, End: end };
  return Object.hasOwn(by, key) ? Math.max(0, Math.min(end, i + by[key])) : undefined;
}

const CROWD = 30;
/** Where the trades stand on a chart of these days: one mark for each day and kind. When that is over 30, one for each month and kind, on the day in the middle of its trades. `n`: how many trades it is for. */
export function tradeMarks(marks: Mark[], dates: string[]): { marks: (Mark & { n: number })[]; grouped: boolean } {
  const here = new Set(dates), group = (length: number) => {
    const groups = new Map<string, Mark[]>();
    for (const m of marks) if (here.has(m.date)) { const key = m.date.slice(0, length) + m.action; groups.set(key, [...groups.get(key) ?? [], m]); }
    return [...groups.values()].map(all => ({ ...all[all.length >> 1], n: all.length }));
  };
  const days = group(10), grouped = days.length > CROWD;
  return { marks: grouped ? group(7) : days, grouped };
}

const MOST = 200;
/** The days that the table of a chart shows, newest first: every one, or when that is over 200 the last day of each month, the first day and the last, and those in `also`. */
export function tableRows(dates: string[], also: string[] = []): { rows: number[]; thinned: boolean } {
  const end = dates.length - 1, all = dates.map((_, i) => end - i), rows = dates.length > MOST ? all.filter(i => !i || i === end || dates[i].slice(0, 7) !== dates[i + 1].slice(0, 7) || also.includes(dates[i])) : all;
  return { rows, thinned: rows.length < all.length };
}

/** Whether one chart changes into the other before the reader's eyes: it is about the same money, and something else was chosen. New prices are drawn at once. */
export const becomes = (before: Plot, after: Plot) => before.scope === after.scope && before.about !== after.about;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** The points of line `i` as [name, day, value], and outside the plot those that the same line has in another chart. The library moves a
 *  point only when it is in both, and nothing at all when a line would go further than 3,000 px: so they wait at most one width and two heights away. */
export function outside({ dates, lines, view: v }: Plot, i: number, other?: Plot): [number, number, number][] {
  const own = dates.map((d, n): [number, number, number] => [dayOf(d), dayOf(d), lines[i].values[n] ?? NaN]), theirs = other?.lines.find(l => l.id === lines[i].id);
  if (!other || !theirs) return own;
  const w = v.to - v.from, h = v.hi - v.lo;
  const more = other.dates.map((d, n): [number, number, number] => [dayOf(d), clamp(dayOf(d), v.from - w, v.to + w), clamp(theirs.values[n] ?? NaN, v.lo - 2 * h, v.hi + 2 * h)]);
  return [...more.filter(([day]) => day < v.from), ...own, ...more.filter(([day]) => day > v.to)];
}
