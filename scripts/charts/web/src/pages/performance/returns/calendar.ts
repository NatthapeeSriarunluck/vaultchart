// Months, quarters and years: what they are called, how many of them a drawing has room for, and which of them its axis names.
import { MONTHS } from '../../../figures/format';

/** A period of the grid as it is read: "May 2026", "Q2 2026", "2026". */
export const periodName = (id: string) => { const [year, part] = id.split('-'); return !part ? year : `${part.startsWith('Q') ? part : MONTHS[+part - 1]} ${year}`; };
/** The years from one day to another, the latest first. */
export const yearsOf = (first: string, last: string) => Array.from({ length: +last.slice(0, 4) - +first.slice(0, 4) + 1 }, (_, i) => String(+last.slice(0, 4) - i));
/** The months of a year, as the grid names them. */
export const monthsOf = (year: string) => MONTHS.map((_, m) => `${year}-${String(m + 1).padStart(2, '0')}`);

const LEAST = 14;      // px that a period needs for its bars
/** How many of the latest periods fit in `width`. */
export const fitting = (count: number, width: number) => Math.max(1, Math.min(count, Math.floor(width / LEAST)));

const NAME = 44;       // px that the name of a period needs under its bars
export type Name = { i: number; text: string; strong?: boolean };
/** What the axis says under periods of `slot` px each. A year stands at its first month or quarter, and the others are thinned to those that divide the year evenly; years are counted back from the latest. */
export function axisNames(ids: string[], slot: number): Name[] {
  const part = (id: string) => id.includes('-Q') ? +id.slice(6) - 1 : id.length > 4 ? +id.slice(5) - 1 : undefined;
  const steps = !ids.length || part(ids[0]) === undefined ? [1, 2, 5, 10] : ids[0].includes('Q') ? [1, 2, 4] : [1, 2, 3, 6, 12], every = steps.find(n => n * slot >= NAME) ?? steps.at(-1)!;
  return ids.flatMap((id, i): Name[] => {
    const n = part(id);
    if (n === undefined) return (ids.length - 1 - i) % every ? [] : [{ i, text: id }];
    return n % every ? [] : [n ? { i, text: periodName(id).slice(0, -5) } : { i, text: id.slice(0, 4), strong: true }];
  });
}
