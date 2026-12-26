// What is written into the copies of single pages (src/data/keep.ts), shown on the server's own answers for the invented portfolio: the same whatever prices did in the last days.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { keepsCopy, readCopy, SOON } from '../../src/data/saved';
import { saveCopy } from '../../src/data/keep';

/** The answers when every price and exchange rate since 16 May is `by` times what it was. */
const PYTHON = `
import json, sys
from scripts.charts import outside, __main__ as app
by, urls, rows = float(sys.argv[1]), json.loads(sys.argv[2]), outside.fixture.rows
outside.fixture.rows = lambda symbol: [(d, *((v * by if d > "2026-05-15" else v) for v in prices), n) for d, *prices, n in rows(symbol)]
app.sync_sheet()
from urllib.parse import urlsplit, parse_qsl
print(json.dumps({u: app.portfolio_route(urlsplit(u).path, dict(parse_qsl(urlsplit(u).query))) for u in urls}))
`;
const root = fileURLToPath(new URL('../../../../../', import.meta.url)), at = 'base=THB&basis=average', all = at + '&p=Total';
const KINDS = ['value', 'gain', 'cash', 'investments_fall', 'volatility', 'sharpe', 'sortino', 'beta', 'alpha', 'index', 'index_fall'].map(kind => `/api/series?${all}&kind=${kind}&r=1Y`);
const HELD = ['KO', 'V', 'DEMOEQ.BKFUND', 'BTC-USD', 'DIS'].map(ticker => `/api/holding?${at}&ticker=${ticker}`);
const URLS = [`/api/lots?${all}`, `/api/trades?${all}`, `/api/grid?${all}`, ...KINDS, ...['simple', 'money', 'time'].map(m => `/api/series?${all}&kind=return&r=ALL&m=${m}`), ...HELD, `/api/decisions?${at}`, `/api/year?${at}&y=2025`];
const LIVE = [`/api/series?${all}&kind=value&r=1W`, `/api/year?${at}&y=2026`, `/api/holding?${at}&ticker=AAPL`];

type Answer = Record<string, unknown>;
const answers = (by: number): Record<string, Answer> => JSON.parse(execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', PYTHON, String(by), JSON.stringify([...URLS, ...LIVE])], { cwd: root, env: { ...process.env, PYTHONUTF8: '1', VAULTCHART_FIXTURE: root + 'tests/charts/fixtures/main' }, maxBuffer: 1e8 }).toString());
let was: Record<string, Answer>, now: Record<string, Answer>, kept: Map<string, string>;
beforeAll(() => { was = answers(1); now = answers(1.4); }, 60_000);
beforeEach(() => {
  kept = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); }, key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; } });
  vi.stubGlobal('document', { querySelector: () => null });
});
/** What the next visit is given of an answer. */
function copy(url: string, answer: Answer) { saveCopy(url, JSON.stringify(answer), Date.now()); return readCopy(url)?.data as Answer | undefined; }

test.each(URLS)('the copy of %s has nothing in it that moves with prices', url => {
  expect(keepsCopy(url)).toBe(true);
  expect(copy(url, was[url]), 'there is one').toBeDefined();
  expect(copy(url, now[url])).toEqual(copy(url, was[url]));
});

test('those answers do move, so the test above would see it', () => {
  for (const url of URLS.filter(u => !/trades|decisions|year|cash/.test(u))) expect(now[url], url).not.toEqual(was[url]);
});

test('a year that is still going on and a chart of a week have no copy, nor has a holding that was traded in the last days', () => {
  for (const url of LIVE) expect(copy(url, was[url]), url).toBeUndefined();
  expect(kept.size).toBe(0);
});

test('of a holding what was bought and what it cost is there, and the place of what it is worth', () => {
  const { now: h, lots } = copy(HELD[0], was[HELD[0]]) as { now: Record<string, unknown>; lots: Record<string, unknown>[] }, real = was[HELD[0]].now as typeof h, soon = { value: null, missing: SOON };
  for (const name of ['shares', 'avg_cost', 'cost', 'realized', 'income']) expect(h[name], name).toEqual(real[name]);
  for (const name of ['value', 'weight', 'price', 'from_high', 'fair_gap', 'share_price']) expect(h[name], name).toEqual(soon);
  expect([h.unrealized, h.today, h.total]).toEqual(Array(3).fill({ amount: soon, pct: soon }));
  expect(lots[0]).toMatchObject({ gain: soon, held: soon, index: { amount: soon, pct: soon } });
});
