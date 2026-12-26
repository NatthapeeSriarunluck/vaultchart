// The measures of risk, in their three groups: what each is called, and what it says in plain words. The server works all of them out (measures.py).
import type { Figure, IndexRisk, Risk } from '../../../data/api';
import type { Style } from '../../../figures/format';

/** `of`: its field in the answer. `alone`: it is itself about the S&P 500, which so has none of its own. `with`: beside the group it stands in the words of this measure, and only in the table on a line of its own. */
export type Measure = { id: string; name: string; as: Style; says: string; with?: string } & ({ of: keyof Omit<IndexRisk, 'days' | 'fall_from' | 'fall_day'>; alone?: false } | { of: 'beta' | 'alpha' | 'correlation'; alone: true });
export type Group = { title: string; scope: string; measures: Measure[] };

export const GROUPS: Group[] = [
  { title: 'Pain', scope: 'how far it fell from a high, and for how long', measures: [
    { id: 'F174', name: 'Deepest fall', of: 'fall', as: 'pct', says: '' },
    { id: 'F049', name: 'From high to low', of: 'fall_days', as: 'days', says: '', with: 'fall' },
    { id: 'F338', name: 'Time to recover', of: 'recovery', as: 'days', says: 'From that low until it was back at the high' },
    { id: 'F175', name: 'Below the high now', of: 'fall_now', as: 'pct', says: 'From the highest point of the period' },
    { id: 'F176', name: 'Longest stretch below a high', of: 'longest_fall', as: 'days', says: 'Days in a row' }] },
  { title: 'Efficiency', scope: 'what the ups and downs paid for', measures: [
    { id: 'F177', name: 'Sharpe ratio', of: 'sharpe', as: 'ratio', says: 'Yearly return for each unit of volatility' },
    { id: 'F178', name: 'Sortino ratio', of: 'sortino', as: 'ratio', says: 'The same, with only the losing days as risk' },
    { id: 'F179', name: 'Calmar ratio', of: 'calmar', as: 'ratio', says: 'Yearly return over the deepest fall' }] },
  { title: 'Exposure', scope: 'how much it moves, and how much of that is the market', measures: [
    { id: 'F180', name: 'Volatility', of: 'volatility', as: 'share', says: 'Spread of its daily moves, for a year' },
    { id: 'F181', name: 'Beta', of: 'beta', as: 'ratio', alone: true, says: 'Its move for each 1% the S&P 500 moves' },
    { id: 'F182', name: 'Alpha', of: 'alpha', as: 'pct', alone: true, says: 'Yearly return that its beta does not explain' },
    { id: 'F340', name: 'Correlation', of: 'correlation', as: 'ratio', alone: true, says: '1 is in step with the S&P 500, 0 is not' }] },
];
/** Those with a place of their own among the figures of their group. */
export const LARGE = GROUPS.map(g => ({ ...g, measures: g.measures.filter(m => !m.with) }));
export const figureOf = (m: Measure, risk: Risk): Figure => risk[m.of];
export const indexOf = (m: Measure, risk: Risk): Figure | undefined => m.alone ? undefined : risk.index[m.of];
