// The bars of a waterfall: each begins where the one before ended, and the last goes from nothing to the whole.
type Bar = { left: number; width: number; end: number };
/** In hundredths of the width there is. `zero` is where nothing stands. `end`: the side of a bar that the next one goes on from. */
export function steps(parts: number[], whole: number): { zero: number; bars: Bar[]; all: Bar } {
  const ends = parts.reduce((so, v) => [...so, so.at(-1)! + v], [0]), lo = Math.min(whole, ...ends), span = Math.max(whole, ...ends) - lo || 1, x = (v: number) => (v - lo) / span * 100;
  const bar = (from: number, to: number): Bar => ({ left: Math.min(x(from), x(to)), width: Math.abs(x(to) - x(from)), end: x(to) });
  return { zero: x(0), bars: parts.map((_, i) => bar(ends[i], ends[i + 1])), all: bar(0, whole) };
}
