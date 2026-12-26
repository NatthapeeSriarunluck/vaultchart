// What months, quarters and years are called, and which of them fit and are named under the bars.
import { expect, test } from 'vitest';
import { axisNames, fitting, monthsOf, periodName, yearsOf } from '../../src/pages/performance/returns/calendar';
import { methodName, whose } from '../../src/pages/performance/returns/words';

const months = (n: number, year = 2024) => Array.from({ length: n }, (_, i) => `${year + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`), texts = (ids: string[], slot: number) => axisNames(ids, slot).map(n => n.text);

test('a period is called as it is read', () => expect(['2026-05', '2025-12', '2026-Q2', '2026'].map(periodName)).toEqual(['May 2026', 'Dec 2025', 'Q2 2026', '2026']));
test('the years run from the latest back to the first, and each has twelve months', () => {
  expect(yearsOf('2024-11-30', '2026-01-02')).toEqual(['2026', '2025', '2024']);
  expect(yearsOf('2026-03-11', '2026-05-20')).toEqual(['2026']);
  expect(monthsOf('2026')).toHaveLength(12);
  expect([monthsOf('2026')[0], monthsOf('2026')[11]]).toEqual(['2026-01', '2026-12']);
});
test('the Total is the owner, and a portfolio has its name', () => expect(['Total', 'Quality'].map(portfolio => whose({ portfolio }))).toEqual(['You', 'Quality']));
test('a method is named as a return', () => expect((['simple', 'money', 'time'] as const).map(methodName)).toEqual(['Simple return', 'Money-weighted return', 'Time-weighted return']));

test('all periods are drawn while they fit, then the latest that do, and never none', () => {
  expect(fitting(17, 1050)).toBe(17);
  expect(fitting(120, 280)).toBe(20);
  expect(fitting(5, 3)).toBe(1);
});
test('a year stands at its first month, and months are thinned to those that divide the year', () => {
  expect(texts(months(14), 60)).toEqual(['2024', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', '2025', 'Feb']);
  expect(texts(months(14), 15)).toEqual(['2024', 'Apr', 'Jul', 'Oct', '2025']);
  expect(texts(months(36), 3)).toEqual(['2024', '2025', '2026']);
  expect(axisNames(months(14), 60).filter(n => n.strong).map(n => n.i)).toEqual([0, 12]);
});
test('quarters are named the same way, and years are counted back from the latest', () => {
  const quarters = ['2025-Q3', '2025-Q4', '2026-Q1', '2026-Q2'];
  expect(texts(quarters, 60)).toEqual(['Q3', 'Q4', '2026', 'Q2']);
  expect(texts(quarters, 30)).toEqual(['Q3', '2026']);
  expect(texts(['2022', '2023', '2024', '2025', '2026'], 100)).toEqual(['2022', '2023', '2024', '2025', '2026']);
  expect(texts(['2022', '2023', '2024', '2025', '2026'], 25)).toEqual(['2022', '2024', '2026']);
  expect(texts([], 25)).toEqual([]);
});
