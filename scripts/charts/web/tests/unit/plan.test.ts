// What the two pages of Plan make of the server's answers, without a browser: the words, and the shape of the chart and the grid.
import { expect, test } from 'vitest';
import type { GoalAnswer, PlanRow, RebalanceAnswer } from '../../src/data/api';
import { equalled, heldAsNamed, idle, listingOf, takenOf, trades } from '../../src/pages/plan/rebalance.logic';
import { asSeries, lastDay, yearsOf } from '../../src/pages/plan/goal.logic';

const row = (id: string, trade: number | null, gap = 0, listings = [id]): PlanRow => ({ id, value: { value: 100 }, now: { value: 0.1 }, target: { value: 0.1 + gap }, typed: false, gap: { value: gap }, trade: { value: trade }, listings: listings.map(ticker => ({ ticker, trade: { value: trade }, shares: { value: 1 } })) });
const answer = (rows: PlanRow[], over: Partial<RebalanceAnswer> = {}) => ({ base: 'THB', rows, cash: null, new_money: { value: 0 }, complete: true, equal: {}, ...over }) as RebalanceAnswer;
const cash = { value: { value: 50 }, now: { value: 0.1 }, target: { value: 0.1 }, typed: false, after: { value: 50 } };

test('a trade that would be written as nought is none, in baht and in dollars', () => {
  const rows = [row('A', 0.4), row('B', -0.6), row('C', 1e-11), row('D', 12)];
  expect(trades(answer(rows)).map(r => r.id)).toEqual(['B', 'D']);
  expect(trades(answer(rows, { base: 'USD' })).map(r => r.id)).toEqual(['A', 'B', 'D']);
  expect(trades(answer([row('A', null)])), 'nor is one that is withheld').toEqual([]);
});
test('it says why there is nothing to do: all is as it should be, or there is nothing to buy it with', () => {
  expect(idle(answer([row('A', 0), row('B', 0)]))).toMatch(/^Nothing to do/);
  expect(idle(answer([row('A', 0, 0.2), row('B', 0, -0.2)]))).toMatch(/^Nothing to buy/);
  expect(idle(answer([row('A', 0, 0.2)]))).toContain('There is no new money');
  expect(idle(answer([row('A', 0, -0.2)], { cash }))).toContain('cash');
});
test('it names what the shares are taken of', () => {
  expect(takenOf(answer([]))).toBe('the holdings');
  expect(takenOf(answer([], { new_money: { value: 5 } }))).toBe('the holdings and the new money');
  expect(takenOf(answer([], { cash }))).toBe('the holdings and the cash');
  expect(takenOf(answer([], { cash, new_money: { value: 5 } }))).toBe('the holdings, the cash and the new money');
});
test('equal weights keep the share that was typed for the cash', () => {
  expect(equalled({ A: 45, B: 45 }, { A: 10, Cash: 10 })).toEqual({ A: 45, B: 45, Cash: 10 });
  expect(equalled({ A: 45, B: 45 }, { A: 10 })).toEqual({ A: 45, B: 45 });
});
test('a company opens the holding with its own name, and else the first one through which it is held', () => {
  expect(listingOf(row('AAPL', 1, 0, ['AAPL80.BK', 'AAPL']))).toBe('AAPL');
  expect(listingOf(row('DEMOEQ', 1, 0, ['DEMOEQ.BKFUND']))).toBe('DEMOEQ.BKFUND');
});
test('a row says how its company is held, unless that is what it is called', () => {
  const held = (id: string, ...listings: string[]) => heldAsNamed(row(id, 1, 0, listings));
  expect([held('AAPL', 'AAPL'), held('DEMOEQ', 'DEMOEQ.BKFUND'), held('PTT.BK', 'PTT.BK')]).toEqual([true, true, true]);
  expect([held('AAPL', 'AAPL80.BK'), held('AAPL', 'AAPL', 'AAPL80.BK')]).toEqual([false, false]);
});

const point = (month: string, value: number, paid: number) => ({ month, value: { value }, paid: { value: paid }, growth: { value: value - paid } }), planned = { value: { value: 1 }, paid: { value: 1 }, growth: { value: 0 } };
const goal = { base: 'THB', basis: 'average', portfolio: 'Total', as_of: '2026-05-20', first_trade: '2026-04-02', value: { value: 220 }, goal: { value: 420 },
  past: [{ ...point('2026-04', 100, 90), plan: planned, met: { value: true, paid: true, growth: true } }, { ...point('2026-05', 220, 190), plan: planned, met: null }], future: [point('2026-06', 320, 290), point('2026-07', 420, 390)] } as unknown as GoalAnswer;
test('a month ends on its last day', () => {
  expect(['2026-04', '2026-12', '2028-02', '2027-02'].map(lastDay)).toEqual(['2026-04-30', '2026-12-31', '2028-02-29', '2027-02-28']);
});
test('the road goes on from the value now: what was is one line, the plan another, and the money put in lies under both', () => {
  const { dates, lines } = asSeries(goal);
  expect(dates).toEqual(['2026-04-30', '2026-05-20', '2026-06-30', '2026-07-31']);
  expect(Object.fromEntries(lines.map(l => [l.id, l.values]))).toEqual({ me: [100, 220, null, null], plan: [null, 220, 320, 420], invested: [90, 190, 290, 390] });
});
test('the grid has every year from the first month to the last', () => {
  expect(yearsOf(goal)).toEqual(['2026']);
  expect(yearsOf({ ...goal, future: [point('2026-06', 1, 1), point('2029-01', 1, 1)] } as GoalAnswer)).toEqual(['2026', '2027', '2028', '2029']);
});
