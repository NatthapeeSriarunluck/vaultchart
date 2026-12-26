// The months, quarters and years in which dividends were or will be paid. Those with none have their place as well, so that time runs evenly. Pure functions.
import type { IncomeBar, Payment } from '../../../data/api';
import { MONTHS } from '../../../figures/format';

export type Size = 'M' | 'Q' | 'Y';
const PER_YEAR: Record<Size, number> = { M: 12, Q: 4, Y: 1 };
/** "2026-05", "2026-Q2" and "2026" as a count of months, quarters or years, and back. */
const count = (id: string, size: Size) => +id.slice(0, 4) * PER_YEAR[size] + (size === 'M' ? +id.slice(5) - 1 : size === 'Q' ? +id.slice(6) - 1 : 0);
const named = (n: number, size: Size) => { const per = PER_YEAR[size], year = Math.floor(n / per), nth = n % per + 1; return size === 'M' ? `${year}-${String(nth).padStart(2, '0')}` : size === 'Q' ? `${year}-Q${nth}` : String(year); };
const between = (first: string, last: string, size: Size) => { const from = count(first, size); return Array.from({ length: count(last, size) - from + 1 }, (_, i) => named(from + i, size)); };

export function buckets(bars: IncomeBar[], size: Size): IncomeBar[] {
  if (!bars.length) return [];
  const paid = new Map(bars.map(b => [b.id, b]));
  return between(bars[0].id, bars[bars.length - 1].id, size).map(id => paid.get(id) ?? { id, received: null, projected: null });
}

/** "May 2026", "Q2 2026", "2026". */
export const nameOf = (id: string) => id.length === 4 ? id : `${id[5] === 'Q' ? id.slice(5) : MONTHS[+id.slice(5) - 1]} ${id.slice(0, 4)}`;

export type Month = { id: string; payments: Payment[] };
/** This month and the ones after it, as far as the last payment that is projected. The payments come in the order of their days. */
export function coming(payments: Payment[], today: string): Month[] {
  const now = today.slice(0, 7), last = payments.at(-1)?.date.slice(0, 7) ?? now;
  return between(now, last < now ? now : last, 'M').map(id => ({ id, payments: payments.filter(p => p.date.slice(0, 7) === id) }));
}
