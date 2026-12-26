// The bars of the waterfall under "Where the total gain came from": where each stands.
import { expect, test } from 'vitest';
import { steps } from '../../src/pages/performance/returns/steps';

const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 9), right = (b: { left: number; width: number }) => b.left + b.width;

test('each bar begins where the one before ended, and the last goes from nothing to the whole', () => {
  const { zero, bars, all } = steps([20, 60, -30, 10], 60);                  // it reaches 80, which is the full width
  near(zero, 0);
  [[0, 25], [25, 75], [62.5, 37.5], [62.5, 12.5]].forEach(([left, width], i) => { near(bars[i].left, left); near(bars[i].width, width); });
  expect(bars.map(b => b.end)).toEqual([25, 100, 62.5, 75]);
  near(all.left, 0); near(all.width, 75); near(all.end, bars.at(-1)!.end);
});

test('losses go to the left of nothing, which then stands inside', () => {
  const { zero, bars, all } = steps([-30, 40, -50], -40);                    // from -40 to 10
  near(zero, 80);
  near(bars[0].left, 20); near(right(bars[0]), 80);
  near(bars[1].left, 20); near(right(bars[1]), 100);
  near(bars[2].left, 0); near(right(bars[2]), 100); near(bars[2].end, 0);
  near(all.left, 0); near(right(all), 80);
});

test('a whole that the parts do not reach still has its place', () => {
  const { bars, all } = steps([50], 100);
  near(right(bars[0]), 50); near(right(all), 100);
});

test('without any gain every bar has no width, and a place that is a number', () => {
  const { zero, bars, all } = steps([0, 0], 0);
  expect([zero, ...[...bars, all].flatMap(b => [b.left, b.width, b.end])]).toEqual(Array(10).fill(0));
  expect(steps([], 0).bars).toEqual([]);
});
