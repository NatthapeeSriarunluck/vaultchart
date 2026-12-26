// Where the labels around a ring stand: beside their slice, in its order, none on another and all of them in the box.
import { describe, expect, test } from 'vitest';
import { callouts, highest } from '../../src/charts/callouts';

const BOX = { width: 900, height: 480, ring: 260, label: 180, step: 40 };
const MANY = [0.3, 0.2, 0.15, 0.1, 0.08, 0.05, 0.04, 0.03, 0.02, 0.01, 0.01, 0.01];

describe('the labels around a ring', () => {
  test('each stands on the side of its slice', () => {
    expect(callouts([0.4, 0.35, 0.25], BOX).map(c => c.side)).toEqual(['right', 'left', 'left']);
  });
  test('with room enough each is level with its slice', () => {
    const [right, left] = callouts([0.5, 0.5], BOX);
    expect(right.y).toBeCloseTo(240, 5);
    expect(left.y).toBeCloseTo(240, 5);
  });
  test('none lies on another, none leaves the box, and they keep the order of the slices', () => {
    const all = callouts(MANY, BOX);
    for (const side of ['left', 'right'] as const) {
      const ys = all.filter(c => c.side === side).map(c => c.y), down = side === 'right' ? ys : ys.toReversed();
      down.slice(1).forEach((y, i) => expect(y - down[i]).toBeGreaterThanOrEqual(BOX.step - 1e-6));
      expect(down[0]).toBeGreaterThanOrEqual(BOX.step / 2);
      expect(down.at(-1)!).toBeLessThanOrEqual(BOX.height - BOX.step / 2);
    }
  });
  test('a line starts on the ring and ends at the label', () => {
    for (const { line: [from, , to], side, y } of callouts(MANY, BOX)) {
      expect(Math.hypot(from.x - 450, from.y - 240)).toBeCloseTo(130, 5);
      expect(to).toEqual({ x: side === 'left' ? 180 : 720, y });
    }
  });
  test('the box is as high as its fuller side needs, and never lower than asked', () => {
    expect(highest([0.5, 0.5], 40, 480)).toBe(480);
    expect(highest([0.5, ...Array.from({ length: 20 }, () => 0.025)], 40, 480)).toBe(800);
  });
  test('one holding, or none, is no fault', () => {
    expect(callouts([1], BOX)).toHaveLength(1);
    expect(callouts([], BOX)).toEqual([]);
  });
});
