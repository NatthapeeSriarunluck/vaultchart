// The small plot of a breaker (docs/vaultchart/spec.md, 8.3): where its dots, its limit and its failing side stand, and which of the periods are written.
// And the words beside it, and beside the verdict.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { Reading } from '../../src/data/api';
import { GAP, HEIGHT, broken, plot, widthOf } from '../../src/pages/holding/BreakerGeometry';
import { REVIEW_AFTER, finding, isWeb, sentence } from '../../src/pages/holding/MemoWords';

const quarters = (n: number) => Array.from({ length: n }, (_, i) => `${2020 + Math.floor(i / 4)} Q${i % 4 + 1}`);
const read = (values: number[], periods = quarters(values.length)): Reading[] => values.map((value, i) => ({ value, period: periods[i], text: `${value}%`, source: '' }));
const at = (values: number[], over: Partial<Parameters<typeof plot>[0]> = {}, width = 400, periods?: string[]) => plot({ op: '<', value: 1, limit: '1%', readings: read(values, periods), ...over }, width)!;
const within = (y: number) => y >= 0 && y <= HEIGHT;

test('readings go from left to right in the order they were recorded, at equal steps, and the higher ones stand higher', () => {
  const { dots } = at([5, 4.4, 9, 2]);
  const steps = dots.slice(1).map((d, i) => d.x - dots[i].x);
  expect(steps.every(s => Math.abs(s - steps[0]) < 1e-6 && s > 0)).toBe(true);
  expect(dots[2].y).toBeLessThan(dots[0].y);
  expect(dots[0].y).toBeLessThan(dots[1].y);
  expect(dots[1].y).toBeLessThan(dots[3].y);
});

test('the failing side is hatched from the limit to the edge: under it for "below", over it for "above"', () => {
  const below = at([5, 4]), above = at([5, 4], { op: '>', value: 8, limit: '8%' });
  expect(below.fails).toEqual({ y: below.limit, height: HEIGHT - below.limit });
  expect(above.fails).toEqual({ y: 0, height: above.limit });
  for (const g of [below, above]) { expect(g.fails.height).toBeGreaterThanOrEqual(20); expect(g.fails.height).toBeLessThan(HEIGHT); }
});

test.each([
  ['one reading', [5], 1], ['equal readings', [5, 5, 5], 1], ['readings equal to the limit', [1, 1], 1], ['a limit far below', [66, 58], 0], ['a limit far above', [0.1, 0.2], 900],
  ['negative values', [-1.4, -3.1], -2], ['across zero', [-4, 6], 0], ['very large ones', [2.1e9, 1.9e9], -2e9], ['all on the failing side', [-5, -6], 1],
])('%s: every dot and the limit are inside, and each dot is on its own side', (_, values, value) => {
  for (const op of ['<', '>'] as const) {
    const { dots, limit } = at(values as number[], { op, value: value as number });
    expect(dots).toHaveLength((values as number[]).length);
    expect(within(limit) && dots.every(d => Number.isFinite(d.x) && within(d.y))).toBe(true);
    dots.forEach((d, i) => {
      const v = (values as number[])[i];
      expect(d.fails).toBe(op === '<' ? v < (value as number) : v > (value as number));
      if (v === value) expect(d.y).toBe(limit); else expect(Math.sign(limit - d.y)).toBe(Math.sign(v - (value as number)));
    });
  }
});

test('a reading close to the limit does not lie on it', () => {
  const { dots, limit } = at([66, 1.01, 0.99]);
  expect(dots[1].y).toBeLessThanOrEqual(limit - 6);
  expect(dots[2].y).toBeGreaterThanOrEqual(limit + 6);
});

test('one reading stands in the middle, and with none there is no plot', () => {
  const g = at([5]);
  expect(g.dots[0].x).toBeCloseTo(g.right / 2);
  expect(plot({ op: '<', value: 1, limit: '1%', readings: [] }, 400)).toBeUndefined();
});

const LONG = ['Six months to September 2025', 'Year to March 2026', 'Trading update of 4 May 2026', 'Six months to September 2026 (interim report)'];
test.each([
  ['two quarters', quarters(2), 400], ['eight quarters', quarters(8), 400], ['twenty quarters', quarters(20), 400], ['twenty quarters, narrow', quarters(20), 220], ['sixty quarters', quarters(60), 300],
  ['long ones', LONG, 400], ['long ones, narrow', LONG, 220], ['two long ones, narrow', LONG.slice(2), 200], ['one long word', ['A'.repeat(90), 'B'.repeat(90)], 260], ['no words at all', ['', '', ''], 400],
])('the periods never touch each other or the edge, and the first and the last are always written: %s', (_, periods, width) => {
  const { dots, labels, right } = at(periods.map((_, i) => 5 + i % 3), {}, width, periods);
  expect(labels[0].i).toBe(0);
  expect(labels.at(-1)!.i).toBe(dots.length - 1);
  for (const [k, label] of labels.entries()) {
    expect(label.lines.join('').replaceAll(' ', '')).toBe(periods[label.i].replaceAll(' ', ''));       // whole, whatever its length
    const half = Math.max(0, ...label.lines.map(widthOf)) / 2, before = labels[k - 1];
    expect(label.x - half).toBeGreaterThanOrEqual(-0.01);
    expect(label.x + half).toBeLessThanOrEqual(width + 0.01);
    expect(label.at + widthOf(label.value) / 2).toBeLessThanOrEqual(right + 0.01);
    if (!before) continue;
    expect(label.x - half - before.x - Math.max(0, ...before.lines.map(widthOf)) / 2).toBeGreaterThanOrEqual(GAP - 0.01);
    expect(label.at - widthOf(label.value) / 2 - before.at - widthOf(before.value) / 2).toBeGreaterThanOrEqual(GAP - 0.01);
  }
});

test('periods that fit are all written, and those that do not are thinned out evenly from the last', () => {
  expect(at(Array(4).fill(5)).labels.map(l => l.i)).toEqual([0, 1, 2, 3]);
  const some = at(Array(24).fill(5)).labels.map(l => l.i), steps = some.slice(2).map((i, k) => i - some[k + 1]);
  expect(some.length).toBeGreaterThan(3);
  expect(some.length).toBeLessThan(24);
  expect(new Set(steps).size).toBe(1);
  expect(some[1] - some[0]).toBeGreaterThanOrEqual(steps[0]);
  expect(at(Array(4).fill(5)).labels.map(l => l.value)).toEqual(['5%', '5%', '5%', '5%']);
  expect(at(Array(24).fill(5)).labels.map(l => l.value).filter(Boolean)).toHaveLength(2);      // those of the first and the last
});

test('the axis grows with the lines of its periods', () => {
  expect(at([5, 4], {}, 400, LONG.slice(2)).height).toBeGreaterThan(at([5, 4]).height);
});

test('the value of a reading is written away from the limit, over the dot or under it', () => {
  const { labels, limit } = at([5, 0.2]);
  expect(labels[0].y).toBeLessThan(limit);
  expect(labels[1].y).toBeGreaterThan(limit);
  expect(labels.map(l => l.value)).toEqual(['5%', '0.2%']);
});

test.each([[1, 1], [1, 0.2], [0.4, 0.2], [5, 1], [5, 5]])('no value is cut off by the edge of the plot: %d, then %d', (...values) => {
  for (const op of ['<', '>'] as const) for (const { y } of at(values, { op }).labels) { expect(y).toBeGreaterThanOrEqual(10); expect(y).toBeLessThanOrEqual(HEIGHT - 2); }
});

test('a breaker that fired marks the readings that made it fire, one on watch its last one, and no other marks any', () => {
  const readings = read([0.5, 5, 0.4, 0.3]), of = (state: 'fired' | 'watch' | 'ok' | 'draft', periods = 2) => broken({ op: '<', value: 1, periods, readings, state });
  expect([0, 1, 2, 3].filter(of('fired'))).toEqual([2, 3]);
  expect([0, 1, 2, 3].filter(of('watch', 3))).toEqual([3]);
  expect([0, 1, 2, 3].filter(of('ok'))).toEqual([]);
  expect([0, 1, 2, 3].filter(of('draft'))).toEqual([]);
});

// ----- words -----
test('what the verdict says is not said again by its reason', () => {
  const say = (verdict: Parameters<typeof finding>[0]['verdict'], reason: string) => { const { word, rest } = finding({ verdict, reason }); return [word, rest].filter(Boolean).join(' '); };
  expect(say('sell', 'Automotive gross margin below 15% for two quarters. Your rule says sell.')).toBe('Sell. Automotive gross margin below 15% for two quarters.');
  expect(say('sell', 'No memo, and the deadline of 30 Jan 2027 has passed. Your rule says sell.')).toBe('Sell. No memo, and the deadline of 30 Jan 2027 has passed.');
  expect(say('exit', 'No memo. Write one or exit by 30 Jan 2027.')).toBe('No memo. Write one or exit by 30 Jan 2027.');
  expect(say('exit', 'Outside your circle. Exit by 30 Jan 2027.')).toBe('Outside your circle. Exit by 30 Jan 2027.');
  expect(say('review', 'A soft breaker fired. Re-read the memo.')).toBe('Review. A soft breaker fired. Re-read the memo.');
  expect(say('buy', 'All five questions answered and the price is at or below your buy price.')).toBe('Buy. All five questions answered and the price is at or below your buy price.');
  expect(say('hold', 'No add: proof, price, “wrong if” not yet answered.')).toBe('Hold. No add: proof, price, “wrong if” not yet answered.');
  expect(say(null, 'The last close of KO could not be read.')).toBe('No verdict. The last close of KO could not be read.');
});

test('a reason the server gives without a capital or a full stop becomes a sentence', () => {
  expect(sentence('the memo file was not read')).toBe('The memo file was not read.');
  expect(sentence('The server could not be reached.')).toBe('The server could not be reached.');
});

test('only an address of the web is a link', () => {
  expect(['https://www.example.com/a?b=c', 'http://example.com'].every(isWeb)).toBe(true);
  expect(['javascript:alert(1)', 'data:text/html,x', 'ftp://example.com', 'Invented filing', '10-Q, https://example.com', 'https://', '//example.com', 'www.example.com', ' '].some(isWeb)).toBe(false);
});

test('a memo is old after as many days as the rule of scripts/thesis says', () => {
  const rule = readFileSync(new URL('../../../../thesis/__init__.py', import.meta.url), 'utf8').match(/^MEMO_DAYS = (\d+)$/m);
  expect(REVIEW_AFTER).toBe(Number(rule?.[1]));
});
