// What the page of the allocation shows for a measure and a grouping: the groups, the holdings, or what is in the group that is open. Each has its colour, and the marks of its two figures.
// Plain functions. The figures are the server's; only the colours are given here.
import type { Allocation, Figure, Grouping, Metric, Slice } from '../../data/api';
import type { At } from '../../figures/Fig';
import { shortName } from '../../data/names';
import { CASH } from './columns';

export type By = Grouping | 'holding';
export const MEASURES = [['value', 'Value'], ['cost', 'Cost'], ['gain', 'Unrealized gain'], ['loss', 'Unrealized loss']] as const satisfies readonly (readonly [Metric, string])[];
export const GROUPINGS = [['sector', 'Sector', 'sectors'], ['holding', 'Holding', 'holdings'], ['industry', 'Industry', 'industries'], ['country', 'Country', 'countries'], ['kind', 'Type', 'types'], ['currency', 'Currency', 'currencies'], ['broker', 'Broker', 'brokers']] as const satisfies readonly (readonly [By, string, string])[];

const COLOURS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'];
export const NEUTRAL = 'dim';
/** A group or a holding. `figs`: the ids of its amount and its share. `colour`: a token, and none for the cash, which is hatched. `ticker`: the holding it is. `inside`: what is in a group, by name. */
export type Share = { id: string; name: string; amount: Figure; share: Figure; figs: readonly [amount: string, share: string]; at: At; colour?: string; cash: boolean; ticker?: string; inside?: string[] };

const isCash = (s: Slice) => (s.parts ?? [s]).every(p => p.id === CASH);
/** The colour of each group. It goes by the name among the eight largest, so it is the same for every measure and does not change hands when two of them change places. A ninth and later one is neutral. */
export function colours(per: Record<Metric, Slice[]>): Map<string, string> {
  const groups = [...new Set(MEASURES.flatMap(([m]) => per[m].filter(s => !isCash(s)).map(s => s.id)))], own = groups.slice(0, COLOURS.length).sort();
  return new Map(groups.map(id => [id, COLOURS[own.indexOf(id)] ?? NEUTRAL]));
}

/** `shown`: what the map and the list have: the groups, or what is in the one that `path` names. A `path` that names none of them shows them all. */
export function shares(A: Allocation, view: Metric, by: By, path: string): { groups: Share[]; open?: Share; shown: Share[] } {
  const per = by === 'holding' ? A.holdings : A.groups[by], colour = colours(per);
  const holding = (id: string) => ({ id, name: shortName(id), cash: id === CASH, ticker: id === CASH ? undefined : id });
  if (by === 'holding') {
    const all = per[view].map(({ id, amount, share }): Share => ({ ...holding(id), amount, share, figs: ['F335', 'F118'], at: { row: id, part: view }, colour: colour.get(id) }));
    return { groups: all, shown: all };
  }
  const groups = per[view].map((s): Share => { const cash = isCash(s); return { id: s.id, name: cash && s.id !== CASH ? `${CASH} (${s.id})` : s.id, amount: s.amount, share: s.share, figs: ['F121', 'F122'], at: { row: s.id, view: by, part: view },
    colour: colour.get(s.id), cash, inside: cash ? undefined : s.parts?.map(p => shortName(p.id)) }; });
  const open = groups.find(g => g.id === path), parts = open && per[view].find(s => s.id === path)?.parts;
  return { groups, open, shown: parts?.map(({ id, amount, share }): Share => ({ ...holding(id), amount, share, figs: ['F336', 'F337'], at: { row: `${path}|${id}`, view: by, part: view }, colour: open?.colour })) ?? groups };
}
