// Where everything in the small plot of a breaker stands (docs/vaultchart/spec.md, 8.3). Plain functions; BreakerPlot.tsx draws what they give.
// The readings stand at equal steps in the order they were recorded: a period is whatever words the owner wrote, so it says nothing about time.
import type { Breaker } from '../../data/api';

/** The plot itself, without the periods under it, in px. */
export const HEIGHT = 100;
export const LINE = 16;                        // one line of a period
/** Px that at least stay between two texts. */
export const GAP = 10;
const EDGE = 26, BARE = 10;                    // from the highest and from the lowest to the edge: room for a value, and enough of the failing side to be seen. BARE: where there is neither
const CLEAR = 7;                               // how far from the limit a reading stands that is not equal to it, so that its side can be seen
const OVER = 10, UNDER = 19, AXIS = 18;        // from a dot to the baseline of its value, and from the plot to that of the first period
const MOST_LINES = 2;                          // before some of the periods are left out

/** How wide a text is at 12 px in Geist, or a little less than this: the width of the widest letter of each group. */
export const widthOf = (text: string) => [...text].reduce((sum, c) => sum + (c > '⺀' || /[WMm@—]/.test(c) ? 12 : /[%wOCGHNQ฿]/.test(c) ? 10 : /[A-Z\d$&]/.test(c) ? 8.5 : /[ .,;:'’|!ijl()[\]]/.test(c) ? 4 : 7.5), 0);
const widest = (lines: string[]) => Math.max(0, ...lines.map(widthOf));

/** A text in lines of at most `most` px. Only a word that is wider than that is cut. */
export function wrap(text: string, most: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const longer = line ? `${line} ${word}` : word;
    if (widthOf(longer) <= most) { line = longer; continue; }
    if (line) lines.push(line);
    line = '';
    for (const c of word) { if (line && widthOf(line + c) > most) { lines.push(line); line = ''; } line += c; }
  }
  return line ? [...lines, line] : lines;
}
const cut = (text: string, most: number) => text.split(/\s+/).some(word => widthOf(word) > most);

type Drawn = Pick<Breaker, 'op' | 'value' | 'limit' | 'readings'>;
/** `at` and `y`: the middle and the baseline of the value; `x`: the middle of the period, which stands under the plot. */
export type Label = { i: number; value: string; at: number; y: number; x: number; lines: string[] };
const middle = (x: number, width: number, room: number) => Math.min(Math.max(x, width / 2), room - width / 2);

/** Nothing when there is no reading. `right`: where the plot ends and the words of its limit begin. */
export function plot({ op, value, limit: words, readings }: Drawn, width: number) {
  const values = readings.map(r => Number(r.value)), n = values.length, level = Number(value);
  if (!n) return;
  const low = Math.min(level, ...values), high = Math.max(level, ...values), right = width - widthOf(words) - 8, step = right / n;
  const top = op === '<' && values.every(v => v < level) ? BARE : EDGE, foot = op !== '<' && values.every(v => v > level) ? BARE : EDGE;
  const down = (v: number) => high === low ? HEIGHT / 2 : top + (high - v) / (high - low) * (HEIGHT - top - foot), limit = down(level);
  const dots = values.map((v, i) => ({ x: step * (i + .5), y: v === level ? limit : v > level ? Math.min(down(v), limit - CLEAR) : Math.max(down(v), limit + CLEAR), fails: op === '<' ? v < level : v > level }));

  // When some periods are left out, a value in between could be taken for that of the dot beside it, so only the first and the last keep theirs.
  const labels = (shown: number[], most: number): Label[] => shown.map(i => {
    const { text, period } = readings[i], { x, y } = dots[i], lines = wrap(period, most), over = y < limit || (y === limit && op === '<'), value = shown.length === n || i === 0 || i === n - 1 ? text : '';
    return { i, value, at: middle(x, widthOf(value), right), y: over ? y - OVER : y + UNDER, x: middle(x, widest(lines), width), lines };
  });
  const gap = (a: number, wa: number, b: number, wb: number) => b - wb / 2 - a - wa / 2;
  const apart = (all: Label[]) => all.every((l, k) => !k || gap(all[k - 1].x, widest(all[k - 1].lines), l.x, widest(l.lines)) >= GAP && gap(all[k - 1].at, widthOf(all[k - 1].value), l.at, widthOf(l.value)) >= GAP);
  /** Every reading, or every second one, and so on, always with the last and the first; and those two alone when no more fit. */
  const fitting = () => {
    for (let every = 1; every < n - 1; every++) {
      const shown = readings.map((_, i) => i).filter(i => i === 0 || i >= every && (n - 1 - i) % every === 0), most = every * step - GAP, some = labels(shown, most);
      if (some.every(l => l.lines.length <= MOST_LINES) && !shown.some(i => cut(readings[i].period, most)) && apart(some)) return some;
    }
    if (n === 1) return labels([0], width);
    const [first, last] = labels([0, n - 1], (width - GAP) / 2), beside = (a: number, wa: number, b: number, wb: number) => Math.max(b, a + wa / 2 + GAP + wb / 2);      // the last gives way to the first
    return [first, { ...last, at: beside(first.at, widthOf(first.value), last.at, widthOf(last.value)), x: beside(first.x, widest(first.lines), last.x, widest(last.lines)) }];
  };
  const written = fitting();
  return { right, limit, fails: op === '<' ? { y: limit, height: HEIGHT - limit } : { y: 0, height: limit }, dots, labels: written, axis: HEIGHT + AXIS, height: HEIGHT + AXIS - 10 + LINE * Math.max(1, ...written.map(l => l.lines.length)) };
}

/** Whether a reading is one of those that made the breaker fire, or that put it on watch. */
export function broken({ op, value, periods, readings, state }: Pick<Breaker, 'op' | 'value' | 'periods' | 'readings' | 'state'>) {
  const last = state === 'fired' ? periods : state === 'watch' ? 1 : 0;
  return (i: number) => i >= readings.length - last && (op === '<' ? readings[i].value < value : readings[i].value > value);
}
