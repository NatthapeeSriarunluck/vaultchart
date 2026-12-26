// What the page of the allocation shows for a measure, a grouping and an open group, and which colour each group has.
import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import type { Allocation, Figure, Grouping, Metric, Slice } from '../../src/data/api';
import { GROUPINGS, MEASURES, NEUTRAL, colours, shares } from '../../src/pages/holdings/shares';

vi.mock('../../src/data/scope', () => ({ useScope: () => ({ base: 'THB', basis: 'average', p: 'Total' }) }));      // without the client, which needs a browser

const v = (value: number): Figure => ({ value });
const slice = (id: string, share: number, ...parts: string[]): Slice => ({ id, amount: v(share * 1000), share: v(share), parts: (parts.length ? parts : [id + '1']).map(id => ({ id, amount: v(1), share: v(share / Math.max(1, parts.length)) })) });
const per = (value: Slice[], cost = value, gain: Slice[] = [], loss: Slice[] = []): Record<Metric, Slice[]> => ({ value, cost, gain, loss });
const many = (n: number) => Array.from({ length: n }, (_, i) => slice('G' + String.fromCharCode(65 + i), (n - i) / 100));
const SECTOR = per([slice('Technology', 0.5, 'AAPL', 'AAPL80.BK'), slice('Cash', 0.3, 'Cash'), slice('Energy', 0.2, 'XOM')], undefined, [slice('Energy', 1, 'XOM')], [slice('Technology', 1, 'AAPL80.BK')]);
const A = { holdings: per([slice('AAPL', 0.6), slice('Cash', 0.4)].map(({ parts: _, ...s }) => s)), groups: { sector: SECTOR, currency: per([slice('USD', 0.7, 'AAPL'), slice('THB + USD', 0.3, 'Cash')]) } as Record<Grouping, Record<Metric, Slice[]>> } satisfies Allocation;

describe('the colour of a group', () => {
  test('is its own: it stays with another measure, and when two of them change places', () => {
    const before = colours(per([slice('B', 0.6), slice('A', 0.4)])), after = colours(per([slice('A', 0.6), slice('B', 0.4)]));
    expect([before.get('A'), before.get('B')]).toEqual([after.get('A'), after.get('B')]);
    for (const view of ['gain', 'loss'] as const) for (const g of shares(A, view, 'sector', '').shown) expect(g.colour).toBe(shares(A, 'value', 'sector', '').shown.find(x => x.id === g.id)!.colour);
  });
  test('no two of the eight largest share one, and the ninth and later ones are neutral', () => {
    const all = colours(per(many(11))), of = [...all.values()];
    expect(new Set(of.slice(0, 8)).size).toBe(8);
    expect(of.slice(0, 8)).not.toContain(NEUTRAL);
    expect(of.slice(8)).toEqual([NEUTRAL, NEUTRAL, NEUTRAL]);
  });
  test('a group that has only a cost or a loss has one as well', () => expect(colours(per([slice('A', 1)], [slice('Old', 1)], [], [slice('Gone', 1)])).size).toBe(3));
  test('the cash takes none, under whatever name it stands', () => {
    expect(colours(SECTOR).has('Cash')).toBe(false);
    const cash = shares(A, 'value', 'currency', '').shown[1];
    expect(cash).toMatchObject({ id: 'THB + USD', name: 'Cash (THB + USD)', cash: true, colour: undefined });
    expect(shares(A, 'value', 'sector', '').shown[1]).toMatchObject({ name: 'Cash', cash: true });
  });
});

describe('what is shown', () => {
  test('the groups, each with what is in it, in the order of the server', () => {
    const { groups, open, shown } = shares(A, 'value', 'sector', '');
    expect(open).toBeUndefined();
    expect(shown).toBe(groups);
    expect(shown.map(g => [g.id, g.inside])).toEqual([['Technology', ['AAPL', 'AAPL80']], ['Cash', undefined], ['Energy', ['XOM']]]);
    expect(shown[0]).toMatchObject({ figs: ['F121', 'F122'], at: { row: 'Technology', view: 'sector', part: 'value' } });
    expect(shown[0].ticker).toBeUndefined();
  });
  test('what is in the group that is open, in its colour, with the marks of a part', () => {
    const { groups, open, shown } = shares(A, 'value', 'sector', 'Technology');
    expect(open).toBe(groups[0]);
    expect(shown.map(p => [p.ticker, p.name, p.colour])).toEqual([['AAPL', 'AAPL', groups[0].colour], ['AAPL80.BK', 'AAPL80', groups[0].colour]]);
    expect(shown[1]).toMatchObject({ id: 'AAPL80.BK', figs: ['F336', 'F337'], at: { row: 'Technology|AAPL80.BK', view: 'sector', part: 'value' } });
  });
  test.each([['a group that is not there', 'sector', 'Nonsense'], ['one that this measure does not have', 'sector', 'Energy'], ['a holding, which has nothing in it', 'holding', 'AAPL']] as const)('the whole when the address names %s', (_, by, path) => {
    const { open, shown, groups } = shares(A, by === 'sector' && path === 'Energy' ? 'loss' : 'value', by, path);
    expect(open).toBeUndefined();
    expect(shown).toBe(groups);
  });
  test('the holdings by themselves, with the marks of a holding', () => {
    const { shown } = shares(A, 'value', 'holding', '');
    expect(shown.map(h => [h.ticker, h.cash, h.figs, h.at])).toEqual([['AAPL', false, ['F335', 'F118'], { row: 'AAPL', part: 'value' }], [undefined, true, ['F335', 'F118'], { row: 'Cash', part: 'value' }]]);
  });
});

test('the page offers what the addresses do', () => {
  const routes = readFileSync(new URL('../../src/app/routes.ts', import.meta.url), 'utf8'), offered = (key: string) => routes.match(new RegExp(`one\\('last.allocation.${key}', (.*?)\\)`))![1].replaceAll("'", '').split(', ');
  expect(MEASURES.map(m => m[0])).toEqual(offered('view'));
  expect(GROUPINGS.map(g => g[0])).toEqual(offered('by'));
});
