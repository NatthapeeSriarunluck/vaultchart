// What the page of the decisions works out for itself: which days it is about, what lies on one another in the timeline, and the order of the list. Dates and places only, no money.
import type { Decision, DecisionsAnswer } from '../../data/api';
import { dayOf } from '../../charts/scale';

export type Lane = Decision['lane'];
export type Span = { from: string; to: string; items: Decision[] };
/** The entries after `start`, the close from which a period counts. Without one it is everything, from the first trade or entry on. */
export function spanOf({ items, first_trade, as_of }: Pick<DecisionsAnswer, 'items' | 'first_trade' | 'as_of'>, start?: string): Span {
  const dates = [first_trade, as_of, ...items.map(d => d.date)].filter(Boolean).sort();
  return { from: start ?? dates[0], to: dates.at(-1)!, items: start ? items.filter(d => d.date > start) : items };
}
/** Every day from one to another. */
export const daysOf = ({ from, to }: Pick<Span, 'from' | 'to'>) => Array.from({ length: dayOf(to) - dayOf(from) + 1 }, (_, i) => new Date((dayOf(from) + i) * 864e5).toISOString().slice(0, 10));

/** How much room a mark takes in its lane, in px: a mark by itself, and one with a number beside it. */
export const roomOf = (n: number) => n === 1 ? 13 : 17 + 7 * String(n).length;
export type Pile<T> = { x: number; items: T[] };
/** Marks that would lie on one another are one mark, where the first of them is. `all` goes from left to right. No two of what comes out touch. */
export function piled<T>(all: { x: number; item: T }[]): Pile<T>[] {
  const piles: Pile<T>[] = [];
  for (const { x, item } of all) {
    const last = piles.at(-1);
    if (last && x < last.x + roomOf(last.items.length)) piles[piles.length - 1] = { x: last.x, items: [...last.items, item] };
    else piles.push({ x, items: [item] });
  }
  return piles;
}

/** A line of the list: the name of a month, an entry, or the place where the journal begins. */
export type Row = { month: string } | { begins: string } | { d: Decision };
/** `begins`, when that line belongs on this page of the list: the page holds something recorded, and what comes after that is older, or is nothing. `next`: the first entry of the page after it. */
export const borderOn = (page: Decision[], next: Decision | undefined, begins?: string) => begins && page[0]?.date >= begins && (!next || next.date < begins) ? begins : undefined;
/** The entries under their months, the newest first. `begins`: the day of the journal's first entry, when the list goes further back than that. */
export function rowsOf(items: Decision[], begins?: string): Row[] {
  const border = begins ? items.findIndex(d => d.date < begins) : -1, line: Row[] = begins ? [{ begins }] : [];
  return [...items.flatMap((d, i): Row[] => [...(i === border ? line : []), ...(i && items[i - 1].date.slice(0, 7) === d.date.slice(0, 7) && i !== border ? [] : [{ month: d.date.slice(0, 7) }]), { d }]), ...(border < 0 ? line : [])];
}
