// The list of figures is whole, and it agrees with the marks in the code.
import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { figures, retired } from '../../src/figures/registry';

const SRC = new URL('../../src/', import.meta.url);
const code = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx?$/.test(f) && !f.includes('registry')).map(f => readFileSync(new URL(f.replaceAll('\\', '/'), SRC), 'utf8')).join('\n');
/** F001 to F316 are those of the app before the redesign (docs/vaultchart/research). Later ones are new. */
const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => 'F' + String(from + i).padStart(3, '0'));
const ALL = [...ids(1, 347), ...ids(350, 355), ...ids(365, 367), ...ids(370, 396).filter(id => id !== 'F386')];      // the numbers between, and F386, were never given to a figure

test('every id is in the registry or retired, never both and never neither', () => {
  expect(ALL.filter(id => id in figures === id in retired)).toEqual([]);
  expect([...Object.keys(figures), ...Object.keys(retired)].filter(id => !ALL.includes(id))).toEqual([]);
  expect(Object.entries(retired).filter(([, why]) => !why.trim())).toEqual([]);
});

test('the ids marked in the code are the registered ones, except those on the candle chart', () => {
  const marked = [...new Set(code.match(/\bF\d{3}\b/g))].sort();
  expect(marked).toEqual(Object.keys(figures).filter(id => figures[id].kind !== 'canvas').sort());
});

test('every figure comes from a route of the server, and the browser works none out', () => {
  const ROUTES = ['year', 'portfolio', 'lots', 'trades', 'grid', 'series', 'goal', 'rebalance', 'watch', 'details', 'quotes', 'holdings', 'webull', 'chart', 'levels', 'ext', 'attention', 'holding', 'memos', 'reviews', 'decisions', 'health', 'look'];
  const named = Object.values(figures).map(f => f.from).filter(from => !from.startsWith('typed'));
  expect(named.filter(from => !ROUTES.includes(from.split('.')[0]))).toEqual([]);
});

test('the old calculations of the browser are gone, outside the candle chart', () => {
  expect(code.match(/\b(returnSeries|benchReturn|drawdowns|spanReturn|rangeStart|spanStart|measure|calc)\s*\(|from '[^']*\/calc'/g)?.filter(found => !/^(calc\(|measure\()$/.test(found)) ?? []).toEqual([]);
});
