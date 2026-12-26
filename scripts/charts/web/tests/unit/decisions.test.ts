// What the pages Purchases and Decisions work out for themselves: which rows a filter lets through, the days of a period, what lies on one another in the timeline, and the order of the list.
import { expect, test } from 'vitest';
import type { Decision, LotRow } from '../../src/data/api';
import { borderOn, daysOf, piled, roomOf, rowsOf, spanOf } from '../../src/pages/performance/decisions.logic';
import { EVERY, fits } from '../../src/pages/performance/lots.logic';

const entry = (date: string, lane: Decision['lane'] = 'buy'): Decision => ({ id: `${date}|${lane}`, date, lane, ticker: 'KO', opens: 'KO', amount: null, breaker: '', note: '', no_memo: false });
const all = ['2026-05-18', '2026-05-04', '2026-02-10', '2025-10-28', '2025-08-20', '2025-08-11'].map(date => entry(date));
const answer = { items: all, first_trade: '2025-08-11', as_of: '2026-05-20' };

test('a period has what comes after the close it counts from, and everything has all', () => {
  expect(spanOf(answer, '2026-02-10')).toEqual({ from: '2026-02-10', to: '2026-05-20', items: all.slice(0, 2) });
  expect(spanOf(answer)).toEqual({ from: '2025-08-11', to: '2026-05-20', items: all });
});

test('everything begins with what is older, the first trade or the first entry of the journal', () => {
  const memo = entry('2025-03-01', 'memo_written');
  expect(spanOf({ ...answer, items: [...all, memo] }).from).toBe('2025-03-01');
  expect(spanOf({ items: [memo], first_trade: '', as_of: '2026-05-20' }).from).toBe('2025-03-01');
});

test('the days of a span are all of them, over the end of a month and of a February', () => {
  expect(daysOf({ from: '2026-02-27', to: '2026-03-02' })).toEqual(['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02']);
  expect(daysOf({ from: '2026-03-02', to: '2026-03-02' })).toEqual(['2026-03-02']);
});

test('marks that would touch are one, none is lost, and what comes out does not touch', () => {
  const xs = [0, 5, 12, 14, 40, 52, 53, 90, 103], piles = piled(xs.map(x => ({ x, item: x })));
  expect(piles.flatMap(p => p.items)).toEqual(xs);
  expect(piles).toEqual([{ x: 0, items: [0, 5, 12, 14] }, { x: 40, items: [40, 52, 53] }, { x: 90, items: [90] }, { x: 103, items: [103] }]);
  for (const [i, p] of piles.slice(1).entries()) expect(p.x).toBeGreaterThanOrEqual(piles[i].x + roomOf(piles[i].items.length));
  expect(piled([])).toEqual([]);
});

test('the list has its months, and the line where the journal begins between what is recorded and what is older', () => {
  const said = (rows: ReturnType<typeof rowsOf>) => rows.map(row => 'd' in row ? row.d.date : 'month' in row ? row.month : `begins ${row.begins}`);
  expect(said(rowsOf(all))).toEqual(['2026-05', '2026-05-18', '2026-05-04', '2026-02', '2026-02-10', '2025-10', '2025-10-28', '2025-08', '2025-08-20', '2025-08-11']);
  expect(said(rowsOf(all, '2025-10-28'))).toEqual(['2026-05', '2026-05-18', '2026-05-04', '2026-02', '2026-02-10', '2025-10', '2025-10-28', 'begins 2025-10-28', '2025-08', '2025-08-20', '2025-08-11']);
  expect(said(rowsOf(all, '2025-08-15')), 'in the middle of a month its name is said again').toEqual(['2026-05', '2026-05-18', '2026-05-04', '2026-02', '2026-02-10', '2025-10', '2025-10-28', '2025-08', '2025-08-20', 'begins 2025-08-15', '2025-08', '2025-08-11']);
  expect(said(rowsOf(all.slice(0, 1), '2026-05-01')), 'with nothing older it stands last').toEqual(['2026-05', '2026-05-18', 'begins 2026-05-01']);
});

test('the line where the journal begins stands on one page of the list, also when a page ends there', () => {
  const on = (begins: string, at: number) => [0, at].map(from => borderOn(all.slice(from, from ? undefined : at), from ? undefined : all[at], begins));
  expect(on('2025-10-28', 4), 'the first page ends with the first entry of the journal').toEqual(['2025-10-28', undefined]);
  expect(on('2025-10-28', 3)).toEqual([undefined, '2025-10-28']);
  expect(on('2025-10-28', 5)).toEqual(['2025-10-28', undefined]);
});

test('a purchase is let through by its state, its result, and its ticker or name', () => {
  const lot = (gain: number | null, closed: string | null = null) => ({ ticker: 'AAPL80.BK', name: 'Apple', closed, total: { amount: { value: gain }, pct: { value: gain } } }) as unknown as LotRow;
  const passes = (one: LotRow, filter: Partial<typeof EVERY>) => fits(one, { ...EVERY, ...filter });
  expect([passes(lot(5), {}), passes(lot(5), { status: 'open' }), passes(lot(5), { status: 'closed' })]).toEqual([true, true, false]);
  expect([passes(lot(5, '2026-01-02'), { status: 'open' }), passes(lot(5, '2026-01-02'), { status: 'closed' })]).toEqual([false, true]);
  expect([passes(lot(5), { result: 'win' }), passes(lot(-5), { result: 'win' }), passes(lot(-5), { result: 'loss' })]).toEqual([true, false, true]);
  for (const none of [0, null]) expect([passes(lot(none), { result: 'win' }), passes(lot(none), { result: 'loss' }), passes(lot(none), {})]).toEqual([false, false, true]);
  expect(['aapl80', ' APPLE ', 'ko'].map(find => passes(lot(5), { find }))).toEqual([true, true, false]);
});
