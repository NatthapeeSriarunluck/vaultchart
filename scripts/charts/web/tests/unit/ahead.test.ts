// What is known of the company that is likely to be chosen next is read ahead (src/pages/holding/CompanyData.ts). That a click then finds it is in the browser tests of the watchlist.
import { beforeEach, expect, test, vi } from 'vitest';

vi.mock('../../src/data/client', () => ({ SOON: [] }));      // it needs a window, and nothing of it matters here
let expectAbout: (symbol: string) => void, asked: string[], answers: Map<string, (body: object) => void>, page: { hidden: boolean }, touch: boolean, line: object | undefined;
const come = async (symbol: string, body: object = { symbol, valuation: [], news: [] }) => { answers.get(symbol)!(body); await vi.advanceTimersByTimeAsync(0); };
beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  asked = []; answers = new Map(); page = { hidden: false }; touch = false; line = undefined;
  vi.stubGlobal('document', page);
  vi.stubGlobal('matchMedia', () => ({ matches: touch }));
  vi.stubGlobal('navigator', { get connection() { return line; } });
  vi.stubGlobal('fetch', (url: string) => { const symbol = url.split('=')[1]; asked.push(symbol); return new Promise(done => answers.set(symbol, body => done({ json: async () => body }))); });
  ({ expectAbout } = await import('../../src/pages/holding/CompanyData'));
  return () => { vi.useRealTimers(); vi.unstubAllGlobals(); };
});

test('one company at a time, and of those named meanwhile only the last', async () => {
  for (const symbol of ['A', 'A', 'B', 'C']) expectAbout(symbol);
  expect(asked).toEqual(['A']);
  await come('A');
  expect(asked).toEqual(['A', 'C']);
  await come('C');
  expectAbout('A');
  expect(asked, 'what is here already is not asked for again').toEqual(['A', 'C']);
});
test('after one that failed or was not whole the next is read, and it may be asked for again', async () => {
  expectAbout('A');
  await come('A', { error: 'No answer' });
  expectAbout('A');
  await come('A', { symbol: 'A', partial: true, valuation: [], news: [] });
  expectAbout('A');
  expect(asked).toEqual(['A', 'A', 'A']);
});
test('one that is never answered does not stand in the way for long', async () => {
  expectAbout('A');
  await vi.advanceTimersByTimeAsync(9000);
  expectAbout('B');
  expect(asked).toEqual(['A']);
  await vi.advanceTimersByTimeAsync(1000);
  expectAbout('B');
  expect(asked).toEqual(['A', 'B']);
});
test('no more than six a minute that nobody chose', async () => {
  for (const symbol of 'ABCDEFGH') { expectAbout(symbol); if (asked.includes(symbol)) await come(symbol); }
  expect(asked.join('')).toBe('ABCDEF');
  await vi.advanceTimersByTimeAsync(60_000);
  expectAbout('G');
  expect(asked.join('')).toBe('ABCDEFG');
});
test('nothing in a hidden tab, where a finger chooses, or on a line that has to be spared', () => {
  page.hidden = true; expectAbout('A'); page.hidden = false;
  touch = true; expectAbout('A'); touch = false;
  for (line of [{ saveData: true, effectiveType: '4g', downlink: 10 }, { effectiveType: '2g', downlink: 10 }, { effectiveType: '4g', downlink: 0.5 }]) expectAbout('A');
  expect(asked).toEqual([]);
  line = { effectiveType: '4g', downlink: 10 };
  expectAbout('A');
  expect(asked).toEqual(['A']);
});
