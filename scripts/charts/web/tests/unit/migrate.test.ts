// What an owner of the old app had saved is still there in the new one (docs/vaultchart/spec.md, 5.4).
import { beforeEach, expect, test, vi } from 'vitest';
import { migrate } from '../../src/app/migrate';

let kept: Map<string, string>;
beforeEach(() => {
  kept = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, get length() { return kept.size; }, key: (i: number) => [...kept.keys()][i] ?? null });
});
const put = (values: Record<string, unknown>) => { for (const [k, v] of Object.entries(values)) kept.set('vc.' + k, JSON.stringify(v)); };
const got = (key: string) => { const v = kept.get('vc.' + key); return v === undefined ? undefined : JSON.parse(v); };

const DRAWINGS = { AAPL: [{ id: 'a1', type: 'trend', style: { color: '#e8a33d', width: 2 }, pts: [{ t: 1, p: 2 }, { t: 3, p: 4 }] }], 'META80.BK': [{ type: 'hline', p: 12.5 }, { type: 'trend', a: { t: 1, p: 2 }, b: { t: 3, p: 4 } }] };
const SAME = { drawings: DRAWINGS, watch: ['SPY', '^GSPC'], lists: { Mine: ['KO'] }, inds: [{ uid: 'u', id: 'sma', params: { n: 20 }, colors: ['#fff'] }], toolStyle: { trend: { width: 3 } }, showTrades: false, showLevels: false, showExt: false,
  symbol: 'META80.BK', interval: '1w', type: 'ha', log: true, barW: 11, magnet: true, watchTab: 'Mine', watchPeriod: '3M', watchView: 'full', look: 'light' };

test('every old value has its new place, and the old ones are still there', () => {
  const old = { ...SAME, pfBase: 'USD', pfBasis: 'fifo', pfGroup: 'etfs', pfRange: '1Y', pfBench: ['QQQ'], pfAllocGroup: 'country', pfPeriod: 'ytd', stSpan: 'week', pfBuyOnly: true, pfMethod: 'money',
    pfTargets: { AAPL: 40, KO: 10 }, pfGoal: { monthly: 700, rate: 6, years: 12 }, pfNewMoney: 2500 };
  put(old);
  migrate();
  for (const [key, value] of Object.entries(old)) expect(got(key), key).toEqual(value);
  expect(Object.fromEntries(['currency', 'costBasis', 'last.portfolio', 'last.period', 'last.benchmarks', 'last.allocation.by', 'last.home.bars', 'last.home.step', 'last.rebalance.buyOnly', 'targets.Total', 'goal.USD', 'newMoney.USD'].map(k => [k, got(k)]))).toEqual({
    currency: 'USD', costBasis: 'fifo', 'last.portfolio': 'ETFs & funds', 'last.period': '1Y', 'last.benchmarks': 'QQQ', 'last.allocation.by': 'country', 'last.home.bars': 'YTD', 'last.home.step': 'week', 'last.rebalance.buyOnly': true,
    'targets.Total': { AAPL: 40, KO: 10 }, 'goal.USD': { monthly: 700, rate: 6, years: 12 }, 'newMoney.USD': 2500 });
});

test('money-weighted, the old default, does not become the method', () => {
  put({ pfMethod: 'money' });
  migrate();
  expect(got('last.method')).toBeUndefined();
});

test('amounts belong to the currency they were typed in, and targets to the Total', () => {
  put({ pfNewMoney: 60000, pfGoal: { monthly: 50000, rate: 8, years: 10 }, pfTargets: { KO: 5 } });      // baht, when no currency was ever chosen
  migrate();
  expect([got('newMoney.THB'), got('newMoney.USD'), got('goal.THB')?.monthly, got('goal.USD')]).toEqual([60000, undefined, 50000, undefined]);
  expect([...kept.keys()].filter(k => k.startsWith('vc.targets.'))).toEqual(['vc.targets.Total']);
});

test.each([['all', 'Total'], ['stocks', 'Stocks'], ['etfs', 'ETFs & funds'], ['bitcoin', 'Bitcoin']])('the old group %s is the portfolio %s', (group, name) => {
  put({ pfGroup: group });
  migrate();
  expect(got('last.portfolio')).toBe(name);
});

test('it happens once, and never over a newer choice', () => {
  put({ pfBase: 'USD', pfGroup: 'stocks', 'last.portfolio': 'Quality', pfBench: [] });
  migrate();
  expect([got('currency'), got('last.portfolio'), got('last.benchmarks')]).toEqual(['USD', 'Quality', 'none']);
  put({ currency: 'THB' });
  kept.delete('vc.last.benchmarks');
  migrate();
  expect([got('currency'), got('last.benchmarks')]).toEqual(['THB', undefined]);
});

test('a new visitor gets nothing, so the theme is dark; someone who used the app and never chose a theme keeps the light one', () => {
  migrate();
  expect([...kept.keys()]).toEqual(['vc.moved']);
  kept.clear();
  put({ watch: ['SPY'] });
  migrate();
  expect(got('look')).toBe('light');
});

test('a value that cannot be read is left out, and the rest still moves', () => {
  kept.set('vc.pfTargets', '{broken'); put({ pfBase: 'USD', pfBench: 'SPY', pfRange: 7 });
  migrate();
  expect([got('currency'), kept.has('vc.targets.Total'), kept.has('vc.last.benchmarks'), kept.has('vc.last.period'), kept.get('vc.pfTargets')]).toEqual(['USD', false, false, false, '{broken']);
});
