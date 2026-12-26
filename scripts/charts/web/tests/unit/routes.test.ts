// The addresses of the app: which page each one shows, where the old ones went, and what an address says when it is whole.
import { expect, test } from 'vitest';
import { HOLDING, PAGES, SECTIONS, YEAR, chartPath, find, holdingPath, moved, sectionOf, settled, yearPath } from '../../src/app/routes';

const nothing = () => undefined;
const kept = (values: Record<string, string>) => (key: string) => values[key];

test.each([
  ['/', 'home'], ['/reviews', 'queue'], ['/reviews/all', 'every'], ['/reviews/calendar', 'calendar'], ['/holdings', 'holdings'], ['/holdings/allocation', 'allocation'], ['/holdings/closed', 'closed'],
  ['/performance', 'returns'], ['/performance/risk', 'risk'], ['/performance/income', 'income'], ['/performance/purchases', 'purchases'], ['/performance/decisions', 'decisions'],
  ['/plan', 'rebalance'], ['/plan/goal', 'goal'], ['/markets', 'watchlist'], ['/markets/chart', 'chart'],
  ['/ledger', 'transactions'], ['/ledger/health', 'health'], ['/ledger/method', 'method'], ['/holdings/', 'holdings'],
])('%s is the page %s', (path, id) => expect(find(path)?.page.id).toBe(id));

test.each([['META80.BK', 'META80.BK'], ['EURUSD=X', 'EURUSD=X'], ['EURUSD%3DX', 'EURUSD=X'], ['%5EGSPC', '^GSPC'], ['^GSPC', '^GSPC'], ['BTC-USD', 'BTC-USD'], ['DEMOEQ.BKFUND', 'DEMOEQ.BKFUND'], ['aapl', 'AAPL']])(
  '/markets/chart/%s is the chart of %s', (part, symbol) => {
    expect(find('/markets/chart/' + part)).toMatchObject({ page: { id: 'chart' }, symbol });
    expect(find(chartPath(symbol))?.symbol).toBe(symbol);
  });

test.each(['/nowhere', '/holdings/more', '/h', '/h/', '/h/AAPL/more', '/h/%', '/year', '/year/26', '/year/20266', '/year/2026/1', '/reviews/more', '/performance/more', '/markets/chart/A%20B', '/markets/chart/%', '/markets/chart/AAPL/more', '/Holdings'])(
  '%s is no page', path => expect(find(path)).toBeUndefined());

test.each([['META80.BK', 'META80.BK'], ['meta80.bk', 'META80.BK'], ['DEMOEQ.BKFUND', 'DEMOEQ.BKFUND'], ['%5EGSPC', '^GSPC'], ['EURUSD=X', 'EURUSD=X'], ['A%20B', 'A B'], ['K-USA-A(A).BKFUND', 'K-USA-A(A).BKFUND']])(
  '/h/%s is the holding %s', (part, symbol) => {
    expect(find('/h/' + part)).toEqual({ page: HOLDING, symbol });
    expect(find(holdingPath(symbol))?.symbol).toBe(symbol);
  });
test('a year in review stands under Performance, has no tab, and says in its address which slide is open', () => {
  expect(find('/year/2026')).toEqual({ page: YEAR, symbol: '2026' });
  expect(find(yearPath('2025'))?.symbol).toBe('2025');
  expect(sectionOf(YEAR).name).toBe('Performance');
  expect(PAGES).not.toContain(YEAR);
  expect(settled('/year/2026', '', nothing)).toBe('/year/2026?p=Total&slide=1');
  expect(settled('/year/2026', '?slide=8&r=1Y', nothing)).toBe('/year/2026?p=Total&slide=8');
  expect(settled('/year/2026', '?slide=9', nothing)).toBe('/year/2026?p=Total&slide=1');
});
test('a holding stands under Holdings, and has no tab', () => { expect(sectionOf(HOLDING).name).toBe('Holdings'); expect(PAGES).not.toContain(HOLDING); });

test('every page is in the navbar once, and the first of a section is where its name leads', () => {
  expect(SECTIONS.map(s => s.name)).toEqual(['Home', 'Reviews', 'Holdings', 'Performance', 'Plan', 'Markets', 'Ledger']);
  expect(SECTIONS.map(s => s.key).join('')).toBe('KeyHKeyRKeyOKeyPKeyLKeyMKeyT');
  expect(new Set(PAGES.map(p => p.path)).size).toBe(PAGES.length);
  expect(new Set(PAGES.map(p => p.title)).size).toBe(PAGES.length);
});

test.each([
  ['/', '?symbol=META80.BK', '', '/markets/chart/META80.BK'], ['/', '?symbol=EURUSD%3DX', '', '/markets/chart/EURUSD=X'], ['/', '?symbol=^GSPC', '', '/markets/chart/%5EGSPC'],
  ['/watchlist', '', '', '/markets'], ['/stats', '', '', '/'], ['/portfolio', '', '', '/'], ['/portfolio/', '', '#risk', '/performance/risk'], ['/portfolio', '', '#nonsense', '/'],
  ...Object.entries({ overview: '/', positions: '/holdings', allocation: '/holdings/allocation', dividends: '/performance/income', performance: '/performance', risk: '/performance/risk', trades: '/performance/purchases',
    goal: '/plan/goal', rebalance: '/plan', transactions: '/ledger', insights: '/reviews/calendar', method: '/ledger/method' }).map(([hash, to]) => ['/portfolio', '', '#' + hash, to]),
])('the old address %s%s%s goes to %s', (path, search, hash, to) => {
  expect(moved(path, search, hash)).toBe(to);
  expect(find(to.split('?')[0])).toBeDefined();
});
test('an address of today is left where it is', () => expect(PAGES.map(p => moved(p.path, '?p=Total', '')).filter(Boolean)).toEqual([]));

test('an address without its choices gets the last ones used, or else the usual ones', () => {
  expect(settled('/performance', '', nothing)).toBe('/performance?p=Total&r=ALL&m=simple&bm=SPY,QQQ&view=return&cols=returns&by=months');
  expect(settled('/performance', '?m=time', kept({ 'last.portfolio': 'ETFs & funds', 'last.method': 'money', 'last.period': '1Y' }))).toBe('/performance?p=ETFs%20%26%20funds&r=1Y&m=time&bm=SPY,QQQ&view=return&cols=returns&by=months');
});
test('a choice the page does not offer, and a parameter it does not have, do not stay', () => {
  expect(settled('/performance/risk', '?p=Quality&r=9Y&view=nonsense&m=time&x=1', kept({ 'last.period': 'nonsense' }))).toBe('/performance/risk?p=Quality&r=ALL&view=investments_fall');
});
test('each page remembers its own view, columns and sort', () => {
  const last = kept({ 'last.holdings.cols': 'valuation', 'last.holdings.sort': '-weight' });
  expect(settled('/holdings', '', last)).toContain('cols=valuation');
  expect(settled('/holdings/closed', '', last)).not.toContain('cols');
  expect(settled('/holdings', '', last)).toContain('sort=-weight');
  expect(settled('/holdings/closed', '', last)).not.toContain('sort');
});
test.each([['SPY', true], ['none', true], ['SPY,QQQ,NVDA,^GSPC', true], ['META80.BK', true], ['', false], ['SPY,', false], ['spy', false], ['SPY,QQQ,A,B,C', false], ['<b>', false], ['A'.repeat(25), false]])(
  'the indexes %j can be asked for: %s', (asked, can) => expect(settled('/performance', `?bm=${encodeURIComponent(asked)}`, nothing)).toContain(can ? `bm=${asked.replace('^', '%5E')}&` : 'bm=SPY,QQQ&'));
test('the group that is open and the holding of a chart stay in the address, and are not remembered', () => {
  const last = kept({ '': 'Technology', path: 'Technology', of: 'KO' });
  expect(settled('/holdings/allocation', '?path=Technology&by=sector', last)).toBe('/holdings/allocation?p=Total&view=value&by=sector&path=Technology');
  expect(settled('/holdings/allocation', '', last)).toBe('/holdings/allocation?p=Total&view=value&by=sector');
  expect(settled('/performance/purchases', '?of=KO', last)).toBe('/performance/purchases?p=Total&r=ALL&view=price&of=KO');
});
test('the address of a holding has the portfolio and nothing else', () => {
  expect(settled('/h/meta80.bk', '?r=1Y', kept({ 'last.portfolio': 'Quality' }))).toBe('/h/META80.BK?p=Quality');
});
test('the chart opens on the symbol last looked at', () => {
  expect(settled('/markets/chart', '', nothing)).toBe('/markets/chart/AAPL?p=Total&i=1d');
  expect(settled('/markets/chart', '?p=Growth', kept({ symbol: '^GSPC', interval: '1w' }))).toBe('/markets/chart/%5EGSPC?p=Growth&i=1w');
  expect(settled('/markets/chart/msft', '', nothing)).toBe('/markets/chart/MSFT?p=Total&i=1d');
});
test('an address that is whole stays as it is', () => {
  for (const { path } of PAGES) { const whole = settled(path, '', nothing)!, [at, search] = whole.split('?'); expect(settled(at, '?' + search, nothing)).toBe(whole); }
  expect(settled('/nowhere', '?a=1', nothing)).toBeUndefined();
});
