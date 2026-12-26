// The copies of the last good answers (docs/vaultchart/spec.md, 7.6): what is given back, what is not, and that they never cost the owner anything else that is kept.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { saveCopy } from '../../src/data/keep';
import { dropCopies, dropCopy, dropOldCopies, knownOf, readCopy } from '../../src/data/saved';

let kept: Map<string, string>, limit: number;
const size = () => [...kept].reduce((sum, [k, v]) => sum + k.length + v.length, 0);
/** A browser's storage: it holds `limit` characters, and refuses a value that does not fit. */
const storage = {
  getItem: (k: string) => kept.get(k) ?? null, removeItem: (k: string) => { kept.delete(k); }, key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; },
  setItem(k: string, v: string) { if (size() - (kept.has(k) ? k.length + kept.get(k)!.length : 0) + k.length + v.length > limit) throw new DOMException('full', 'QuotaExceededError'); kept.set(k, v); },
};
const build = (hash: string) => vi.stubGlobal('document', { querySelector: () => ({ src: `http://localhost/assets/index-${hash}.js` }) });
beforeEach(() => { kept = new Map(); limit = 5_000_000; vi.stubGlobal('localStorage', storage); build('A1b2_C-d'); });

const url = (p = 'Total', base = 'THB', basis = 'average', more = '') => `/api/portfolio?${new URLSearchParams({ base, basis, p })}${more}`;
/** What the server says for a portfolio, `length` characters long or more. */
const said = (p = 'Total', base = 'THB', basis = 'average', length = 0) => JSON.stringify({ base, basis, portfolio: p, filler: 'x'.repeat(length) });
const names = () => [...kept.keys()].filter(k => k.startsWith('vc.cache.'));
const DRAWINGS = JSON.stringify({ AAPL: [{ type: 'hline', p: 12.5 }] });

test('an answer comes back as it was said, with the time it came, from a key that names what it is for', () => {
  saveCopy(url('ETFs & funds', 'USD', 'fifo'), said('ETFs & funds', 'USD', 'fifo'), 1234);
  expect(names()).toEqual(['vc.cache.A1b2_C-d.ETFs & funds.USD.fifo.usual']);
  expect(readCopy(url('ETFs & funds', 'USD', 'fifo'))).toEqual({ text: said('ETFs & funds', 'USD', 'fifo'), data: JSON.parse(said('ETFs & funds', 'USD', 'fifo')), at: 1234 });
  expect(JSON.parse(kept.get(names()[0])!), 'like everything the app keeps it is JSON').toMatchObject({ at: 1234, said: { portfolio: 'ETFs & funds' } });
  saveCopy(url('Total', 'THB', 'average', '&bm=SPY'), said(), 1);
  saveCopy('/api/attention?', '{"rows":[]}', 5);
  expect(names().slice(1)).toEqual(['vc.cache.A1b2_C-d.Total.THB.average.SPY', 'vc.cache.A1b2_C-d.attention']);
  expect(readCopy('/api/attention?')).toMatchObject({ data: { rows: [] }, at: 5 });
});

test('there is one for each portfolio, currency, cost basis and choice of indexes: a newer one takes the place of the older', () => {
  for (const at of [1, 2]) saveCopy(url(), said(), at);
  expect([names().length, readCopy(url())?.at]).toEqual([1, 2]);
  for (const other of [url('Quality'), url('Total', 'USD'), url('Total', 'THB', 'fifo'), url('Total', 'THB', 'average', '&bm=QQQ'), '/api/attention?']) expect(readCopy(other), other).toBeUndefined();
});

test('other answers are not kept', () => {
  for (const other of ['/api/plan/rebalance?base=THB&basis=average&p=Total', '/api/plan/goal?base=THB&basis=average&p=Total&monthly=5&rate=1&years=2', '/api/reviews?base=THB&basis=average', '/api/memos?', '/api/journal?', '/api/health?', '/api/portfolio?', '/api/portfolio?p=Total']) saveCopy(other, said(), 1);
  expect(kept.size).toBe(0);
});

test('the answer of a page comes back only for what it was asked for, by its own words', () => {
  const at = '/api/series?base=THB&basis=average&p=Total&kind=value&r=1Y&m=simple&bm=SPY', value = { base: 'THB', basis: 'average', portfolio: 'Total', kind: 'value', period: '1Y', method: null, as_of: '2026-05-20', dates: ['2025-05-20', '2025-11-20'], lines: [], marks: [] }, now = Date.now();
  saveCopy(at, JSON.stringify(value), now);
  expect(readCopy(at)).toMatchObject({ data: value, at: now });
  for (const [from, to] of [['Total', 'Quality'], ['THB', 'USD'], ['average', 'fifo'], ['1Y', 'ALL'], ['=value', '=return'], ['bm=SPY', 'bm=QQQ'], ['simple', 'time']]) expect(readCopy(at.replace(from, to)), to).toBeUndefined();
  for (const wrong of [{ base: 'USD' }, { basis: 'fifo' }, { portfolio: 'Quality' }, { period: 'ALL' }, { kind: 'return' }, { method: 'money' }]) {
    saveCopy(at, JSON.stringify({ ...value, ...wrong }), now);
    expect(readCopy(at), JSON.stringify(wrong)).toBeUndefined();
    expect(names()).toEqual([]);
  }
  const held = '/api/holding?base=THB&basis=average&ticker=KO';
  saveCopy(held, JSON.stringify({ base: 'THB', basis: 'average', portfolio: 'Total', ticker: 'AAPL' }), now);
  expect(readCopy(held), 'another holding').toBeUndefined();
});

test('the answer of a page is not shown when it is older than a week, or from a time that is still to come', () => {
  const at = '/api/trades?base=THB&basis=average&p=Total', now = Date.now(), DAY = 86_400_000;
  for (const [when, there] of [[now - 6 * DAY, true], [now - 8 * DAY, false], [now + DAY, false]] as const) {
    saveCopy(at, JSON.stringify({ ...JSON.parse(said()), as_of: '2026-05-20', rows: [] }), when);
    expect([!!readCopy(at), names().length], String(when - now)).toEqual([there, +there]);
  }
});

test.each([
  ['another portfolio', said('Growth')], ['another currency', said('Total', 'USD')], ['another cost basis', said('Total', 'THB', 'fifo')],
  ['nothing that can be read', '{broken'], ['no answer at all', 'null'], ['nothing', ''],
])('a copy with %s in it is not shown, and goes', (_, text) => {
  saveCopy(url(), text, 7);
  kept.set('vc.drawings', DRAWINGS);
  expect(readCopy(url())).toBeUndefined();
  expect([...kept.keys()]).toEqual(['vc.drawings']);
});

test.each(['', 'null', said(), `{"said":${said()}}`, `{"at":"soon","said":${said()}}`, `{"at":-5,"said":${said()}}`])('a copy that does not say when it came is not shown, and goes (%#)', value => {
  saveCopy(url(), said(), 7);
  kept.set(names()[0], value);
  expect(readCopy(url())).toBeUndefined();
  expect(kept.size).toBe(0);
});

test('the copies of another build go when the app starts, and nothing else of what is kept', () => {
  const mine = { 'vc.drawings': DRAWINGS, 'vc.watch': '["SPY"]', 'vc.last.portfolio': '"Quality"', 'vc.cached': '1', 'vc.cache': '2', 'other.vc.cache.x': '3' };
  for (const [k, v] of Object.entries(mine)) kept.set(k, v);
  saveCopy(url(), said(), 1);
  build('Z9');
  saveCopy(url('Quality'), said('Quality'), 2);
  expect(readCopy(url()), 'the older build wrote it').toBeUndefined();
  dropOldCopies();
  expect(Object.fromEntries(kept)).toEqual({ ...mine, 'vc.cache.Z9.Quality.THB.average.usual': `{"at":2,"said":${said('Quality')}}` });
  dropCopies();
  expect(Object.fromEntries(kept)).toEqual(mine);
});

test('one copy can be taken away', () => {
  for (const p of ['Total', 'Quality']) saveCopy(url(p), said(p), 1);
  dropCopy(url('Quality'));
  dropCopy('/api/lots?p=Total');
  expect(names()).toEqual(['vc.cache.A1b2_C-d.Total.THB.average.usual']);
});

test('when there is no room for one more the oldest goes first, and what else is kept can still grow', () => {
  limit = 2_600_000;                                             // as in Safari
  kept.set('vc.drawings', DRAWINGS);
  ['Total', 'Quality', 'Growth', 'Bitcoin'].forEach((p, i) => saveCopy(url(p), said(p, 'THB', 'average', 700_000), [30, 10, 40, 50][i]));      // Quality is the oldest, then Total
  expect(names().map(k => k.split('.')[3])).toEqual(['Growth', 'Bitcoin']);
  saveCopy('/api/attention?', '{"rows":[]}', 60);
  expect(names()).toHaveLength(3);
  localStorage.setItem('vc.drawings', 'x'.repeat(200_000));      // would throw
  expect(kept.get('vc.drawings')).toHaveLength(200_000);
});

test('the copies stay small also where there is plenty of room, and an answer that is too long is not kept', () => {
  limit = 1e9;
  for (let i = 0; i < 9; i++) saveCopy(url('P' + i), said('P' + i, 'THB', 'average', 600_000), i + 1);
  expect(names().map(k => k.split('.')[3])).toEqual(['P6', 'P7', 'P8']);
  saveCopy(url('P8'), said('P8', 'THB', 'average', 3_000_000), 20);
  expect(readCopy(url('P8')), 'the older one of the same portfolio is not left in its place').toBeUndefined();
  expect(readCopy(url('P7')), 'and costs no other one').toBeDefined();
});

test('a storage that is full of other things stays as it is: nothing is kept and nothing is lost', () => {
  kept.set('vc.drawings', 'd'.repeat(900_000)); kept.set('elsewhere', 'e'.repeat(80_000));
  limit = 1_000_000;                                             // a copy would fit, but the next drawing might not
  const before = new Map(kept);
  saveCopy(url(), said(), 1);
  expect(kept).toEqual(before);
  limit = size();                                                // not a single character more
  saveCopy(url(), said(), 2);
  expect(kept).toEqual(before);
  expect(readCopy(url())).toBeUndefined();
});

test.each([['is blocked', () => { throw new DOMException('Access is denied for this document.', 'SecurityError'); }], ['is not there', () => null]])('where storage %s nothing is kept and nothing breaks', (_, get) => {
  vi.unstubAllGlobals();
  build('A');
  Object.defineProperty(globalThis, 'localStorage', { get, configurable: true });
  expect(() => { saveCopy(url(), said(), 1); dropCopy(url()); dropOldCopies(); dropCopies(); }).not.toThrow();
  expect(readCopy(url())).toBeUndefined();
  Reflect.deleteProperty(globalThis, 'localStorage');
});

test('while the app is being worked on there is no build to name, and copies work as well', () => {
  vi.stubGlobal('document', { querySelector: () => ({ src: 'http://127.0.0.1:5173/src/main.tsx' }) });
  saveCopy(url(), said(), 1);
  expect(names()).toEqual(['vc.cache.dev.Total.THB.average.usual']);
});

test('the answers of single pages give way first, and never take the place of a main one', () => {
  const now = Date.now(), lots = (p: string) => `/api/trades?base=THB&basis=average&p=${p}`, page = JSON.stringify({ ...JSON.parse(said('Total', 'THB', 'average', 900_000)), as_of: '2026-05-20', rows: [] });
  saveCopy(url('Total'), said('Total', 'THB', 'average', 900_000), now - 4);
  saveCopy(lots('Total'), page, now - 3);
  expect(readCopy(lots('Total'))?.at).toBe(now - 3);
  saveCopy(url('Quality'), said('Quality', 'THB', 'average', 900_000), now - 2);
  expect([readCopy(url('Total'))?.at, readCopy(lots('Total')), readCopy(url('Quality'))?.at], 'the page went, though it was newer than the Total').toEqual([now - 4, undefined, now - 2]);
  saveCopy(lots('Total'), page, now - 1);
  expect([readCopy(url('Total'))?.at, readCopy(lots('Total')), readCopy(url('Quality'))?.at]).toEqual([now - 4, undefined, now - 2]);
});

describe('what a server that has just started is told', () => {
  const answer = (more: object = {}) => ({ portfolio: 'Total', first_trade: '2024-03-01', summary: { value: { value: 987654.32 } }, holdings: [{ ticker: 'AAPL', name: 'Apple', shares: { value: 12.5 }, value: { value: 4321 } }, { ticker: 'KT-X.BKFUND' }], closed: [{ ticker: 'BTC-USD', total: { value: 77 } }], ...more });
  test('the day of the first trade and the names of what is held and was sold, and no amount', () => expect(knownOf(answer())).toBe('2024-03-01;AAPL,KT-X.BKFUND;BTC-USD'));
  test('a name that no header can hold is left out, as it would keep the request from leaving', () => expect(knownOf(answer({ holdings: [{ ticker: 'AAPL' }, { ticker: '\u0e01\u0e02' }, { ticker: 'A\nB' }, { ticker: 'A,B' }, {}, null] }))).toBe('2024-03-01;AAPL;BTC-USD'));
  test.each<[string, unknown]>([
    ['no answer', undefined], ['nothing in it', {}], ['null', null], ['a text', 'x'], ['another portfolio', answer({ portfolio: 'Growth' })], ['no trades', answer({ holdings: [], closed: [] })], ['no first day', answer({ first_trade: undefined })],
    ['a day no header can hold', answer({ first_trade: '2024\n03-01' })], ['lists that are none', answer({ holdings: 5, closed: 'x' })], ['more than the server takes', answer({ holdings: Array.from({ length: 300 }, (_, i) => ({ ticker: `LONG${i}` })) })],
  ])('nothing for %s', (_, data) => expect(knownOf(data)).toBe(''));
});
