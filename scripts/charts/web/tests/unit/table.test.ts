import { expect, test } from 'vitest';
import { arrange } from '../../src/arrange';

const rows = Array.from({ length: 250 }, (_, i) => ({ id: i, gain: i === 7 ? null : i }));

test('the best row is on top even when it was far below the cut', () => {
  const top = arrange(rows, r => r.gain, -1, 200);
  expect(top.length).toBe(200);
  expect(top[0].id).toBe(249);
});

test('a row without a value goes last both ways, and no order given keeps the rows as they came', () => {
  expect(arrange(rows, r => r.gain, 1).at(-1)!.id).toBe(7);
  expect(arrange(rows, r => r.gain, -1).at(-1)!.id).toBe(7);
  expect(arrange(rows, undefined, -1, 3).map(r => r.id)).toEqual([0, 1, 2]);
});
