import { expect, test } from 'vitest';
import type { Figure, IncomeBar } from '../../src/data/api';
import { buckets, coming, nameOf } from '../../src/pages/performance/income/months';
import { dashes, shared } from '../../src/pages/performance/risk/reasons';

const SHORT = 'Needs a period of at least 181 days.', OPEN = 'Not yet back at the high it fell from.', EARLY = 'The first entry was on 2026-03-11, after this period starts.';
const has = (value: number): Figure => ({ value }), none = (withheld: string): Figure => ({ value: null, withheld });
const bar = (id: string, received: number | null, projected: number | null): IncomeBar => ({ id, received: received === null ? null : has(received), projected: projected === null ? null : { value: projected, estimate: true } });

test('a reason that several figures share is said once, with their names, and one that stands alone stays with its figure', () => {
  const said = shared([['Sharpe', none(SHORT)], ['Beta', has(1)], ['Alpha', none(SHORT)], ['Days to recover', none(OPEN)]]);
  expect(said).toEqual([{ reason: SHORT, names: ['Sharpe', 'Alpha'] }]);
  expect(shared([['Sharpe', has(1)], ['Beta', has(1)]])).toEqual([]);
});

test('every dash of a table is explained once: the measures that share a reason in the same periods stand together', () => {
  const cells = [
    { measure: 'Sharpe', period: '1W', v: none(SHORT) }, { measure: 'Sharpe', period: '1M', v: none(SHORT) }, { measure: 'Sharpe', period: '1Y', v: has(2) },
    { measure: 'Alpha', period: '1W', v: none(SHORT) }, { measure: 'Alpha', period: '1M', v: none(SHORT) }, { measure: 'Alpha', period: '1Y', v: none(EARLY) },
    { measure: 'Days to recover', period: '1W', v: none(OPEN) }, { measure: 'Beta', period: '1W', v: has(1) }];
  expect(dashes(cells)).toEqual([
    { reason: SHORT, measures: ['Sharpe', 'Alpha'], periods: ['1W', '1M'] },
    { reason: EARLY, measures: ['Alpha'], periods: ['1Y'] },
    { reason: OPEN, measures: ['Days to recover'], periods: ['1W'] }]);
  expect(dashes([{ measure: 'Beta', period: '1W', v: has(0) }]), 'nought is a value').toEqual([]);
});

test('months, quarters and years without a payment have their place among the others, so time runs evenly', () => {
  expect(buckets([bar('2025-11', 5, null), bar('2026-02', null, 7)], 'M').map(b => b.id)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  expect(buckets([bar('2025-Q4', 5, null), bar('2026-Q2', null, 7)], 'Q').map(b => b.id)).toEqual(['2025-Q4', '2026-Q1', '2026-Q2']);
  expect(buckets([bar('2024', 5, null), bar('2026', 3, 7)], 'Y').map(b => b.id)).toEqual(['2024', '2025', '2026']);
  expect(buckets([bar('2025-11', 5, null), bar('2026-02', null, 7)], 'M')[1]).toEqual({ id: '2025-12', received: null, projected: null });
  expect(buckets([bar('2026-06', null, 7)], 'M')).toHaveLength(1);
  expect(buckets([], 'M')).toEqual([]);
});

test('a month, a quarter and a year are named as one would say them', () => {
  expect(['2026-05', '2026-Q2', '2026'].map(nameOf)).toEqual(['May 2026', 'Q2 2026', '2026']);
});

test('the coming months run from this one to that of the last payment, each with its own payments in order', () => {
  const pay = (date: string, ticker: string) => ({ date, ticker, amount: { value: 1, estimate: true as const } });
  const months = coming([pay('2026-06-13', 'KO'), pay('2026-06-20', 'VT'), pay('2026-08-11', 'AAPL')], '2026-05-20');
  expect(months.map(m => [m.id, m.payments.map(p => p.ticker)])).toEqual([['2026-05', []], ['2026-06', ['KO', 'VT']], ['2026-07', []], ['2026-08', ['AAPL']]]);
  expect(coming([], '2026-12-31').map(m => m.id), 'with nothing to come, only this month').toEqual(['2026-12']);
});
