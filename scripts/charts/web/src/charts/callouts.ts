// Where the labels around a ring stand, and the lines that lead to them. Plain functions.
export type Side = 'left' | 'right';
type Point = { x: number; y: number };
/** `y`: the middle of the label. `line`: from the edge of the ring, over a bend, to the label. */
export type Callout = { side: Side; y: number; line: readonly [Point, Point, Point] };
/** `ring`: how wide the ring is, in the middle of the box. `label`: how wide the labels on each side are. `step`: how high one is. All in px. */
export type Box = { width: number; height: number; ring: number; label: number; step: number };

const BEND = 12;      // px from the ring to the bend of a line

/** The middle of each slice, as a part of the turn. */
const middles = (shares: number[]) => shares.map((s, i) => shares.slice(0, i).reduce((a, b) => a + b, 0) + s / 2);
const sideOf = (middle: number): Side => middle < 0.5 ? 'right' : 'left';

/** How high the box has to be for every label, and at least `least`. */
export function highest(shares: number[], step: number, least: number) {
  const right = middles(shares).filter(m => sideOf(m) === 'right').length;
  return Math.max(least, step * Math.max(right, shares.length - right));
}

/** The places nearest to the wanted ones, which come from top to bottom, with `step` between them and all within the height. Labels that would overlap share the shift. */
function spread(wanted: number[], step: number, height: number): number[] {
  const groups = wanted.map((y, i) => y - i * step).reduce<{ sum: number; n: number }[]>((all, y) => {
    let last = { sum: y, n: 1 }, before = all;
    while (before.length && before.at(-1)!.sum / before.at(-1)!.n > last.sum / last.n) { const { sum, n } = before.at(-1)!; last = { sum: last.sum + sum, n: last.n + n }; before = before.slice(0, -1); }
    return [...before, last];
  }, []);
  const low = step / 2, high = height - step / 2 - (wanted.length - 1) * step;
  return groups.flatMap(({ sum, n }) => Array.from({ length: n }, () => Math.max(low, Math.min(high, sum / n)))).map((y, i) => y + i * step);
}

/** One for each share, in their order; the shares add up to one and go clockwise from the top, as in Donut. */
export function callouts(shares: number[], { width, height, ring, label, step }: Box): Callout[] {
  const all = middles(shares).map((middle, i) => {
    const angle = middle * 2 * Math.PI, at = (r: number): Point => ({ x: width / 2 + r * Math.sin(angle), y: height / 2 - r * Math.cos(angle) });
    return { i, side: sideOf(middle), edge: at(ring / 2), bend: at(ring / 2 + BEND) };
  });
  const placed = (['right', 'left'] as const).flatMap(side => {
    const own = all.filter(c => c.side === side), down = side === 'right' ? own : own.toReversed();
    const ys = spread(down.map(c => c.bend.y), step, height), x = side === 'left' ? label : width - label;
    return down.map(({ i, edge, bend }, n) => ({ i, side, y: ys[n], line: [edge, bend, { x, y: ys[n] }] as const }));
  });
  return placed.toSorted((a, b) => a.i - b.i).map(({ side, y, line }) => ({ side, y, line }));
}
