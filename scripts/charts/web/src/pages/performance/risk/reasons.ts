// Why a measure has no figure, said once for all that share the reason and not in every place that has a dash (docs/vaultchart/spec.md, 8.5). Pure functions.
import type { Figure } from '../../../data/api';

export const reason = (v: Figure) => v.value === null ? v.withheld ?? v.missing : undefined;
const grouped = <T>(all: T[], key: (x: T) => string | undefined) => {
  const groups = new Map<string, T[]>();
  for (const x of all) { const k = key(x); if (k) groups.set(k, [...groups.get(k) ?? [], x]); }
  return [...groups];
};

/** The reasons that more than one of these figures has, with their names. */
export const shared = (all: (readonly [name: string, v: Figure])[]) => grouped(all, ([, v]) => reason(v)).filter(([, of]) => of.length > 1).map(([why, of]) => ({ reason: why, names: of.map(([name]) => name) }));

export type Cell = { measure: string; period: string; v: Figure };
export type Dashes = { reason: string; measures: string[]; periods: string[] };
/** What the dashes of a table stand for: a line for each reason, and for each set of periods in which some measures have it. */
export function dashes(cells: Cell[]): Dashes[] {
  const each = grouped(cells, c => { const why = reason(c.v); return why && `${c.measure}\n${why}`; }).map(([, of]) => ({ reason: reason(of[0].v)!, measure: of[0].measure, periods: of.map(c => c.period) }));
  return grouped(each, x => `${x.reason}\n${x.periods.join()}`).map(([, of]) => ({ reason: of[0].reason, measures: of.map(x => x.measure), periods: of[0].periods }));
}
