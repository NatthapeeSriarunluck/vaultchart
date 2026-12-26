// The Year in review: which year there is to look back on, the states its chart goes through, and the words of the picture to keep.
import { expect, test, vi } from 'vitest';
import type { Figure, YearAnswer } from '../../src/data/api';
import { lookBack } from '../../src/data/periods';
import { ROOM } from '../../src/charts/scale';
import { around, between, eased, path, scene, unborn, x, y } from '../../src/pages/year/scenes';
import { wrapped } from '../../src/pages/year/picture';

test.each([
  ['2026-05-20', '2025-01-15', '2026', false], ['2026-12-14', '2025-01-15', '2026', false], ['2026-12-15', '2025-01-15', '2026', true], ['2026-12-31', '2025-01-15', '2026', true],
  ['2027-01-01', '2025-01-15', '2026', true], ['2027-01-31', '2025-01-15', '2026', true], ['2027-02-01', '2025-01-15', '2027', false],
])('on %s the year to look back on, after a first trade on %s, is %s', (as_of, first_trade, year, due) => expect(lookBack({ as_of, first_trade })).toEqual({ year, due }));
test('in January of the first year there is no year before it', () => expect(lookBack({ as_of: '2026-01-20', first_trade: '2026-01-05' })).toEqual({ year: '2026', due: false }));

const DAYS = Array.from({ length: 100 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)), size = { width: 1000, height: 400 }, fig = (value: number): Figure => ({ value });
const parts: YearAnswer['parts'] = [['start', 100, 100], ['added', 50, 150], ['prices', -30, 120], ['end', 120, 120]].map(([id, amount, level]) => ({ id: id as 'start', amount: fig(amount as number), level: level as number }));
const A = { line: { dates: DAYS, value: DAYS.map((_, i) => 100 + i / 5), index: DAYS.map((_, i) => 100 + i / 4), investments: DAYS.map((_, i) => -i / 1000) }, parts, fall: { start: DAYS[40], end: DAYS[60], trades: [] } } as unknown as YearAnswer;
const of = (id: 'ended' | 'index' | 'sources' | 'fall', room = size) => scene(id, A, room, String, String);

test('the first two slides have the same scale, so that nothing moves when the index joins', () => {
  const [one, two] = [of('ended'), of('index')];
  expect({ ...two.shot, index: 0 }).toEqual(one.shot);
  expect(two.axis).toEqual(one.axis);
});
test('the parts have room beside the line, and every level is on the scale', () => {
  const { shot, edge } = of('sources');
  expect(shot.right).toBeLessThan(edge / 2);
  for (const { level } of parts) { expect(y(shot, size, level)).toBeGreaterThan(ROOM.top); expect(y(shot, size, level)).toBeLessThan(size.height - ROOM.bottom); }
  expect(of('sources', { width: 360, height: 300 }).shot.right).toBeLessThan(360 / 4);
});
test('the chart goes near to the fall, with some days on each side of it', () => {
  expect(around(DAYS, { start: DAYS[40], end: DAYS[60] })).toEqual([36, 64]);
  expect(around(DAYS, { start: DAYS[0], end: DAYS[99] })).toEqual([0, 99]);
  const { shot } = of('fall'), day = (i: number) => x(shot, Date.parse(DAYS[i]) / 864e5);
  expect(day(36)).toBeCloseTo(ROOM.left);
  expect(day(64)).toBeCloseTo(size.width - ROOM.right);
});
test('one state becomes another without a jump, and ends on it', () => {
  const a = of('index').shot, b = of('sources').shot;
  expect(between(a, b, 0)).toEqual(a);
  expect(between(a, b, eased(1))).toEqual(b);
  expect(eased(0)).toBe(0);
  expect(eased(0.5)).toBeGreaterThan(0.9);
  expect(unborn(b)).toMatchObject({ drawn: 0, split: 0, hi: b.hi });
});
test('a line stops where there is no value and goes on after it', () => expect(path([1, 2, null, 4], i => i, v => v)).toBe('M0.0 1.0L1.0 2.0M3.0 4.0'));

test('the text of the picture breaks between words', () => {
  const width = (text: string) => text.length;
  expect(wrapped('one two three', 7, width)).toEqual(['one two', 'three']);
  expect(wrapped('incomprehensible word', 5, width)).toEqual(['incomprehensible', 'word']);
  expect(wrapped('', 5, width)).toEqual([]);
});
test('a finding as plain text has its values written as on the page', async () => {
  for (const name of ['window', 'document']) vi.stubGlobal(name, { addEventListener: () => {} });      // which the figures need when they are loaded
  const { plain } = await import('../../src/pages/year/words');
  expect(plain([{ text: 'You are behind by ' }, { id: 'ahead', figure: fig(-1234.5) }, { text: '.' }], '2026', 'THB')).toBe('You are behind by ฿1,235.');
  vi.unstubAllGlobals();
});
