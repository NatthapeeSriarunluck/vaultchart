// The pages of the app: their addresses, their place in the navbar, and the choices each address carries (docs/vaultchart/spec.md, 5.4 and 6.2).
// Plain functions; place.tsx connects them to the browser.
import { PERIODS } from '../data/periods';

/** r: period, m: return method, bm: indexes shown, by: grouping, or the length of a bar on Returns, view: chart, list, or what is measured, cols: column set, or what the month grid shows, sort: "-value" is value, largest first, path: the group that is open, of: the holding a chart is about, list: watchlist, i: chart interval, slide: the page of the Year in review. */
export type Param = 'r' | 'm' | 'bm' | 'by' | 'view' | 'cols' | 'sort' | 'path' | 'of' | 'list' | 'i' | 'slide';
/** `key`: where this browser keeps the last one used; without one it is not kept. `usual`: what it is before that. An empty one is left out of the address. `fits`: what it may be, when that is not a list.
 *  `idle`: the views of the page that have no use for it. */
export type Choice = { key?: string; usual: string; offered?: readonly string[]; fits?: RegExp; idle?: readonly string[] };
export type Page = {
  id: string; path: string; tab: string; title: string; choices: Partial<Record<Param, Choice>>;
  /** It covers every portfolio, whichever one is chosen. */
  every?: boolean;
};
/** `key`: the letter that opens it after G, by its place on the keyboard. */
export type Section = { name: string; key: string; pages: Page[] };

export const TOTAL = 'Total';
export const INTERVALS = [['1m', '1m'], ['5m', '5m'], ['15m', '15m'], ['30m', '30m'], ['1h', '1h'], ['4h', '4h'], ['1d', 'D'], ['1w', 'W'], ['1M', 'M']] as const;
const one = (key: string, usual: string, ...others: string[]): Choice => ({ key, usual, offered: [usual, ...others] });
const PERIOD: Choice = { key: 'last.period', usual: 'ALL', offered: PERIODS };
const sort = (page: string): Choice => ({ key: `last.${page}.sort`, usual: '' });
const PASSING: Choice = { usual: '' };
/** "none", or the symbols of up to four indexes. */
const INDEXES: Choice = { key: 'last.benchmarks', usual: 'SPY,QQQ', fits: /^(none|[A-Z0-9.\-=^]{1,24}(,[A-Z0-9.\-=^]{1,24}){0,3})$/ };

const page = (id: string, path: string, tab: string, choices: Page['choices'] = {}, more: Partial<Page> = {}): Page => ({ id, path, tab, title: tab, choices, ...more });
const EVERY = { every: true };

export const SECTIONS: Section[] = [
  { name: 'Home', key: 'KeyH', pages: [
    page('home', '/', 'Home', { r: PERIOD, view: one('last.home.view', 'value', 'return') })] },
  { name: 'Reviews', key: 'KeyR', pages: [
    page('queue', '/reviews', 'Queue', {}, { ...EVERY, title: 'Reviews' }),
    page('every', '/reviews/all', 'Every holding', { view: one('last.reviews.view', 'rows', 'claims'), sort: sort('reviews') }, EVERY),
    page('calendar', '/reviews/calendar', 'Calendar', {}, EVERY)] },
  { name: 'Holdings', key: 'KeyO', pages: [
    page('holdings', '/holdings', 'Table', { view: one('last.holdings.view', 'table', 'bars', 'map', 'pie'), r: { key: 'last.home.bars', usual: '1D', offered: ['1D', ...PERIODS], idle: ['table', 'pie'] },
      cols: one('last.holdings.cols', 'overview', 'cost', 'gain', 'price', 'detail', 'valuation'), sort: sort('holdings') }, { title: 'Holdings' }),
    page('allocation', '/holdings/allocation', 'Allocation', { view: one('last.allocation.view', 'value', 'cost', 'gain', 'loss'), by: one('last.allocation.by', 'sector', 'holding', 'industry', 'country', 'kind', 'currency', 'broker'), path: PASSING }),
    page('closed', '/holdings/closed', 'Closed', { sort: sort('closed') }, { title: 'Closed holdings' })] },
  { name: 'Performance', key: 'KeyP', pages: [
    page('returns', '/performance', 'Returns', { r: PERIOD, m: one('last.method', 'simple', 'money', 'time'), bm: INDEXES, view: one('last.returns.chart', 'return', 'gain', 'cash', 'investments_fall'),
      cols: one('last.returns.grid', 'returns', 'gap', 'realized', 'bars'), by: one('last.returns.view', 'months', 'quarters', 'years') }, { title: 'Performance' }),
    page('risk', '/performance/risk', 'Risk', { r: PERIOD, view: one('last.risk.view', 'investments_fall', 'volatility', 'sharpe', 'sortino', 'beta', 'alpha') }),
    page('income', '/performance/income', 'Income', { view: one('last.income.view', 'M', 'Q', 'Y') }),
    page('purchases', '/performance/purchases', 'Purchases', { r: PERIOD, view: one('last.purchases.view', 'price', 'off'), of: PASSING, sort: sort('purchases') }),
    page('decisions', '/performance/decisions', 'Decisions', { r: PERIOD }, EVERY)] },
  { name: 'Plan', key: 'KeyL', pages: [
    page('rebalance', '/plan', 'Rebalance'),
    page('goal', '/plan/goal', 'Goal', { view: one('last.goal.view', 'value', 'paid', 'growth') }, EVERY)] },
  { name: 'Markets', key: 'KeyM', pages: [
    page('watchlist', '/markets', 'Watchlist', { list: { key: 'watchTab', usual: 'Holdings' }, r: { key: 'watchPeriod', usual: '1M', offered: ['1D', '1W', '1M', '3M', '6M', '1Y'] },
      view: one('watchView', 'simple', 'full'), sort: sort('watchlist') }, EVERY),
    page('chart', '/markets/chart', 'Chart', { i: { key: 'interval', usual: '1d', offered: INTERVALS.map(i => i[0]) } }, EVERY)] },
  { name: 'Ledger', key: 'KeyT', pages: [
    page('transactions', '/ledger', 'Transactions', { view: one('last.transactions.view', 'app', 'sheet'), sort: sort('transactions') }),
    page('health', '/ledger/health', 'Data health', {}, EVERY),
    page('method', '/ledger/method', 'Method', {}, EVERY)] },
];
export const PAGES = SECTIONS.flatMap(s => s.pages);
const CHART = PAGES.find(p => p.id === 'chart')!;
/** One holding, held now or before. It stands under Holdings and has no tab: from inside the app it opens as a panel over the page it is opened from. */
export const HOLDING = page('holding', '/h', 'Holding', {}, EVERY);
/** One calendar year to look back on. It fills the window, has no tab, and belongs to Performance. */
export const YEAR = page('year', '/year', 'Year in review', { slide: { usual: '1', offered: ['1', '2', '3', '4', '5', '6', '7', '8'] } }, EVERY);
export const yearPath = (year: string) => `${YEAR.path}/${year}`;

// ----- symbols -----
export const SYMBOL = /^[A-Z0-9.\-=^]{1,24}$/;
/** The address of a symbol's chart. */
export const chartPath = (symbol: string) => `${CHART.path}/${encodeURIComponent(symbol).replaceAll('%3D', '=')}`;
function read(part: string, any = false) {
  try { const symbol = decodeURIComponent(part).toUpperCase(); return any || SYMBOL.test(symbol) ? symbol : undefined; } catch { return undefined; }
}
/** The address of a holding. */
export const holdingPath = (ticker: string) => `${HOLDING.path}/${encodeURIComponent(ticker).replaceAll('%3D', '=')}`;

// ----- what an address shows -----
/** The periods to choose from on a page, with the view its address says. */
export function periodsAt(page: Page | undefined, search: string): readonly string[] {
  const { offered = [], idle } = page?.choices.r ?? {};
  return idle?.includes(new URLSearchParams(search).get('view') ?? '') ? [] : offered;
}

const plain = (path: string) => path.replace(/\/+$/, '') || '/';
/** The page at an address, with its symbol on the chart page, its ticker on that of a holding, and the year of a Year in review. Nothing when there is no such page. Whether the ticker was ever held, or anything in that year, the server knows. */
export function find(path: string): { page: Page; symbol?: string } | undefined {
  const at = plain(path), [, under, part] = at.match(/^\/(markets\/chart|h)\/([^/]+)$/) ?? [];
  if (part) { const holding = under === 'h', symbol = read(part, holding); return symbol ? { page: holding ? HOLDING : CHART, symbol } : undefined; }
  const year = at.match(/^\/year\/(\d{4})$/)?.[1];
  if (year) return { page: YEAR, symbol: year };
  const found = PAGES.find(p => p.path === at);
  return found && { page: found };
}
export const sectionOf = (page: Page) => SECTIONS.find(s => s.pages.includes(page)) ?? SECTIONS.find(s => s.name === (page === YEAR ? 'Performance' : 'Holdings'))!;

const SECTION_OF_OLD: Record<string, string> = { positions: '/holdings', allocation: '/holdings/allocation', dividends: '/performance/income', performance: '/performance', risk: '/performance/risk',
  trades: '/performance/purchases', goal: '/plan/goal', rebalance: '/plan', transactions: '/ledger', insights: '/reviews/calendar', method: '/ledger/method' };
/** Where an address of the app before it was one app leads now. */
export function moved(path: string, search: string, hash: string): string | undefined {
  const at = plain(path), symbol = at === '/' && new URLSearchParams(search).get('symbol');
  if (symbol) return chartPath(symbol);
  if (at === '/watchlist') return '/markets';
  if (at === '/portfolio' || at === '/stats') return SECTION_OF_OLD[hash.slice(1)] ?? '/';
}

/** The value of a choice: what the address says, else the last one used, else the usual one. One that is not offered does not count. */
export function chosen({ key, usual, offered, fits }: Choice, asked: string | null, kept: (key: string) => string | undefined): string {
  return [asked, key && kept(key)].find(v => v != null && (!offered || offered.includes(v)) && (!fits || fits.test(v))) ?? usual;
}
/** The address in full: with the portfolio, and with every choice of its page. Nothing when there is no such page. */
export function settled(path: string, search: string, kept: (key: string) => string | undefined): string | undefined {
  const here = find(path);
  if (!here) return;
  const q = new URLSearchParams(search), values: [string, string][] = [['p', q.get('p') || kept('last.portfolio') || TOTAL]];
  for (const [name, choice] of Object.entries(here.page.choices)) values.push([name, chosen(choice, q.get(name), kept)]);
  const at = here.page === HOLDING ? holdingPath(here.symbol!) : here.page === YEAR ? yearPath(here.symbol!) : here.page === CHART ? chartPath(here.symbol ?? read(kept('symbol') ?? '') ?? 'AAPL') : here.page.path;
  return at + '?' + values.filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v).replaceAll('%2C', ',')}`).join('&');
}
