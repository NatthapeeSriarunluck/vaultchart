// Which rows of a very long table stand on the page.
import { expect, test } from 'vitest';
import { runs } from '../../src/ds/inView';

const rows = (n: number, height = 40) => Array<number>(n).fill(height), high = (heights: number[], all: ReturnType<typeof runs>) => all.reduce((sum, r) => sum + (r.gap ?? heights.slice(r.from, r.to).reduce((a, b) => a + b, 0)), 0);

test('the rows in view stand there, with a gap before and after as high as the others', () => {
  expect(runs(rows(1000), 4000, 4800)).toEqual([{ from: 0, to: 100, gap: 4000 }, { from: 100, to: 120 }, { from: 120, to: 1000, gap: 35200 }]);
});

test('a row of which only a part is in view is one of them, and one that only touches the edge is not', () => {
  expect(runs(rows(10), 39, 81)[0]).toEqual({ from: 0, to: 3 });
  expect(runs(rows(10), 40, 80)[1]).toEqual({ from: 1, to: 2 });
});

test('rows of other heights each count with their own', () => {
  expect(runs([100, 20, 20, 300, 20], 125, 160)).toEqual([{ from: 0, to: 2, gap: 120 }, { from: 2, to: 4 }, { from: 4, to: 5, gap: 20 }]);
});

test('a row that is kept stands there with its neighbours, wherever the page is, and joins what is in view', () => {
  expect(runs(rows(100), 2000, 2080, [0, 80])).toEqual([{ from: 0, to: 2 }, { from: 2, to: 50, gap: 1920 }, { from: 50, to: 52 }, { from: 52, to: 79, gap: 1080 }, { from: 79, to: 82 }, { from: 82, to: 100, gap: 720 }]);
  expect(runs(rows(100), 0, 80, [2])[0]).toEqual({ from: 0, to: 4 });
  expect(runs(rows(100), 0, 80, [99]).at(-1)).toEqual({ from: 98, to: 100 });
});

test('every row is in one of the runs, and together they are as high as all rows, wherever one looks', () => {
  const heights = Array.from({ length: 300 }, (_, i) => 30 + i % 7 * 9), whole = heights.reduce((a, b) => a + b, 0);
  for (let top = -2000; top < whole + 2000; top += 777) {
    const all = runs(heights, top, top + 900, [0, 150]);
    expect(all[0].from).toBe(0);
    expect(all.at(-1)!.to).toBe(300);
    all.slice(1).forEach((r, i) => { expect(r.from).toBe(all[i].to); expect(r.gap === undefined).not.toBe(all[i].gap === undefined); });
    expect(high(heights, all)).toBe(whole);
  }
});

test('without rows there is nothing', () => expect(runs([], 0, 900, [0])).toEqual([]));
