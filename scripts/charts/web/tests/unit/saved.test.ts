// The copies of the last good answers (docs/vaultchart/spec.md, 7.6): what is given back, what is not, and that they never cost the owner anything else that is kept.
import { beforeEach, expect, test, vi } from 'vitest';
import { dropCopies, dropCopy, dropOldCopies, readCopy, saveCopy } from '../../src/data/saved';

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
  for (const other of ['/api/lots?base=THB&basis=average&p=Total', '/api/health?', '/api/portfolio?', '/api/portfolio?p=Total']) saveCopy(other, said(), 1);
  expect(kept.size).toBe(0);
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
