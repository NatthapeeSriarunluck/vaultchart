// The holdings as Reviews lists them: a line for each memo, and one for each holding that needs none, in groups. Plain functions.
import type { Figure, Memo, MemosAnswer, Verdict } from '../../data/api';
import { behind, shortName } from '../../data/names';

export type Holding = { id: string; tickers: string[]; name: string; weight: Figure; memo?: Memo };
/** As the list of what needs attention ranks them. A memo that is only due comes last. */
const RANK: Record<Verdict, number> = { sell: 1, exit: 2, review: 3, buy: 4, hold: 5 };
export const rank = ({ memo }: Holding) => memo ? memo.verdict ? RANK[memo.verdict] : RANK.hold : null;

const GROUPS: [name: string, has: (h: Holding) => boolean][] = [
  ['No memo needed', h => !h.memo],
  ['No longer held', h => !h.tickers.length],
  ['Needs attention', h => h.memo!.attention],
  ['Could not be checked', h => !h.memo!.verdict],
  ['Hold', () => true],
];
const ORDER = ['Needs attention', 'Could not be checked', 'Hold', 'No memo needed', 'No longer held'];
const groupOf = (h: Holding) => GROUPS.find(([, has]) => has(h))![0];

/** The groups that have anything in them, what asks for something first. Inside a group they keep the server's order, the largest first. */
export function grouped(M: MemosAnswer): [name: string, of: Holding[]][] {
  const all: Holding[] = [...M.memos.map(m => ({ id: m.id, tickers: m.tickers, name: m.name, weight: m.weight, memo: m })), ...M.unneeded.map(u => ({ id: u.ticker, tickers: [u.ticker], name: u.name, weight: u.weight }))];
  return ORDER.map((name): [string, Holding[]] => [name, all.filter(h => groupOf(h) === name)]).filter(([, of]) => of.length > 0);
}
/** Its tickers as they are said. A share and the receipt on it stand under one memo. */
export const called = (h: Pick<Holding, 'id' | 'tickers'>) => (h.tickers.length ? h.tickers : [h.id]).map(shortName).join(' and ');
/** The name of the company, when it says more than the ticker does. */
export const company = (h: Pick<Holding, 'id' | 'name'>) => h.name && h.name !== behind(h.id) ? h.name : '';
