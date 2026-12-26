// The chart of the first four slides. It is one drawing that goes from one state to the next, so these are its states: which days and values it spans,
// how much of each line is there, and how far the end of the line has come apart into the parts of the year.
import type { YearAnswer } from '../../data/api';
import { ROOM, view, type Size, type View } from '../../charts/scale';

/** `right`: where the plot of the lines ends, in px. The numbers after it go from 0 (not there) to 1: how far the lines are drawn from the left, the line of the value, that of the index,
 *  that of the investments, which has a scale of its own from `low` to `high`, and the parts. */
export type Shot = { from: number; to: number; lo: number; hi: number; low: number; high: number; right: number; drawn: number; value: number; index: number; fell: number; split: number };
/** `edge`: how far to the right the drawing goes. */
export type Scene = { shot: Shot; axis: View['values']; dates: View['dates']; edge: number };
export type Staged = 'ended' | 'index' | 'sources' | 'fall';

const AROUND = 0.2, LEAST = 4;      // days shown on each side of a fall: a part of its length, and never fewer
/** How much of the width the lines keep beside the parts. */
const KEPT = 0.34, KEPT_NARROW = 0.2, KEPT_LEAST = 0.12, NARROW = 560, LEAST_WIDE = 350;      // on the narrowest phones the names under the bars need the room

/** The days from which to which slide 4 looks, as places in the list of days. */
export function around(dates: string[], fall: { start: string; end: string }): [first: number, last: number] {
  const start = dates.indexOf(fall.start), end = dates.indexOf(fall.end), more = Math.max(LEAST, Math.round((end - start) * AROUND));
  return [Math.max(0, start - more), Math.min(dates.length - 1, end + more)];
}

type Axis = (v: number, step: number) => string;
export function scene(id: Staged, { line, parts, fall }: YearAnswer, size: Size, money: Axis, share: Axis): Scene {
  const both = view(line.dates, [line.value, line.index ?? []], money, size), edge = size.width - ROOM.right;
  const [first, last] = fall ? around(line.dates, fall) : [0, line.dates.length - 1];
  const near = view(line.dates.slice(first, last + 1), [line.investments.slice(first, last + 1)], share, size);
  const usual: Shot = { from: both.from, to: both.to, lo: both.lo, hi: both.hi, low: near.lo, high: near.hi, right: edge, drawn: 1, value: 1, index: 0, fell: 0, split: 0 };
  if (id === 'fall') return { shot: { ...usual, from: near.from, to: near.to, value: 0, fell: 1 }, axis: near.values, dates: near.dates, edge };
  if (id === 'sources') {
    // The bars lead from the level of the start to that of the end. Each has its amount beside it, so there is no axis, and they have its room as well.
    const all = view(line.dates, [line.value, parts.map(p => p.level)], money, size), edge = size.width - ROOM.left;
    return { shot: { ...usual, lo: all.lo, hi: all.hi, right: ROOM.left + (edge - ROOM.left) * (size.width < LEAST_WIDE ? KEPT_LEAST : size.width < NARROW ? KEPT_NARROW : KEPT), split: 1 }, axis: [], dates: [], edge };
  }
  return { shot: id === 'index' ? { ...usual, index: 1 } : usual, axis: both.values, dates: both.dates, edge };
}

/** Before the first one is there: nothing of the lines is drawn yet, and the end has not come apart. */
export const unborn = (shot: Shot): Shot => ({ ...shot, drawn: 0, index: 0, split: 0 });
/** The state between two others, `t` from 0 to 1. */
export const between = (a: Shot, b: Shot, t: number) => Object.fromEntries(Object.keys(a).map(k => { const key = k as keyof Shot; return [key, a[key] * (1 - t) + b[key] * t]; })) as Shot;
/** cubic-bezier(.16, 1, .3, 1) of the motion tokens, near enough. */
export const eased = (t: number) => t >= 1 ? 1 : 1 - 2 ** (-10 * t);

export const x = (s: Shot, day: number) => ROOM.left + (day - s.from) / (s.to - s.from) * (s.right - ROOM.left);
const down = (size: Size, part: number) => ROOM.top + part * Math.max(1, size.height - ROOM.top - ROOM.bottom);
export const y = (s: Shot, size: Size, value: number) => down(size, (s.hi - value) / (s.hi - s.lo));
/** The same on the scale of the investments. */
export const fallen = (s: Shot, size: Size, value: number) => down(size, (s.high - value) / (s.high - s.low));

/** A line through the days that have a value. */
export function path(values: (number | null)[], at: (i: number) => number, height: (v: number) => number): string {
  let out = '', on = false;
  values.forEach((v, i) => {
    if (v != null) out += `${on ? 'L' : 'M'}${at(i).toFixed(1)} ${height(v).toFixed(1)}`;
    on = v != null;
  });
  return out;
}
