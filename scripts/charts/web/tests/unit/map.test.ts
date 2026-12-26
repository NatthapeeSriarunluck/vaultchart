// Where the tiles of a map go, and how strong their colour is.
import { expect, test } from 'vitest';
import { squarify } from '../../src/charts/squarify';
import { STRENGTHS, reach, strength, tint } from '../../src/charts/tint';

const BOX = { x: 0, y: 0, w: 600, h: 400 };
test('the tiles of the published example are laid out as it says', () => {
  // Bruls, Huizing and van Wijk 2000, figure 5: 6 6 4 3 2 2 1 in a box of 6 by 4
  const tiles = squarify([6, 6, 4, 3, 2, 2, 1], { x: 0, y: 0, w: 6, h: 4 }), near = (a: number, b: number) => expect(a).toBeCloseTo(b, 9);
  near(tiles[0].w, 3); near(tiles[0].h, 2); near(tiles[1].y, 2); near(tiles[1].w, 3);      // the two largest over each other on the left
  near(tiles[2].x, 3); near(tiles[2].w, 12 / 7); near(tiles[2].h, 7 / 3); near(tiles[3].w, 9 / 7);      // then 4 and 3 beside each other at the top
  near(tiles[4].y, 7 / 3); near(tiles[4].h, 5 / 3); near(tiles[4].w, 6 / 5);
});
test.each([[[1]], [[5, 4, 3, 2, 1]], [[100, 1, 1, 1]], [[1, 1, 1, 1, 1, 1, 1]], [Array.from({ length: 60 }, (_, i) => 1 / (i + 1))]])('every tile of %j has its size, and they fill the box without lying over each other', sizes => {
  const tiles = squarify(sizes, BOX), all = sizes.reduce((a, b) => a + b, 0);
  tiles.forEach((t, i) => expect(t.w * t.h).toBeCloseTo(sizes[i] / all * 240_000, 4));
  for (const t of tiles) { expect(t.x).toBeGreaterThanOrEqual(-1e-6); expect(t.y).toBeGreaterThanOrEqual(-1e-6); expect(t.x + t.w).toBeLessThanOrEqual(600 + 1e-6); expect(t.y + t.h).toBeLessThanOrEqual(400 + 1e-6); }
  tiles.forEach((a, i) => tiles.slice(i + 1).forEach(b => expect(Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1e-6 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1e-6).toBe(false)));
});
test('nothing to show takes no room', () => {
  expect(squarify([], BOX)).toEqual([]);
  expect(squarify([0, 0], BOX).every(t => t.w === 0)).toBe(true);
  expect(squarify([1, 2], { ...BOX, w: 0 }).every(t => t.w === 0)).toBe(true);
});

test.each([[[0.013, -0.02], 0.02], [[0.021], 0.05], [[-0.4, null, 0.1], 0.5], [[1], 1], [[4.2], 5], [[0.0003], 0.01], [[], 0.01], [[0.05], 0.05]])('the scale of %j ends at %s', (values, top) => expect(reach(values)).toBeCloseTo(top, 12));
test('a colour is stronger for a larger value, and the largest is not capped', () => {
  expect([0.5, 0.3, 0.17, 0.05, 0.01].map(v => strength(v, 0.5))).toEqual([5, 4, 3, 2, 1]);
  expect([-0.5, -0.0005].map(v => strength(v, 0.5))).toEqual([-5, -1]);
  expect([0, null, undefined, 0.0004, -0.0004].map(v => strength(v, 0.5)), 'what is written as 0.0% has none').toEqual([0, 0, 0, 0, 0]);
});
test('what is up wears one colour and what is down the other', () => {
  expect(tint(5)['data-tint']).toBe('up'); expect(tint(-1)['data-tint']).toBe('down'); expect(tint(0)['data-tint']).toBeUndefined();
  expect(tint(-2).style.background).toContain(`--color-down) ${STRENGTHS[1]}%`);
});
