// Which purchases the filters over their table let through.
import type { LotRow } from '../../data/api';
import { shortName } from '../../data/names';

export const STATUS = [['all', 'All'], ['open', 'Open'], ['closed', 'Closed']] as const;
export const RESULT = [['all', 'All'], ['win', 'Winners'], ['loss', 'Losers']] as const;
export type Filter = { status: typeof STATUS[number][0]; result: typeof RESULT[number][0]; find: string };
export const EVERY: Filter = { status: 'all', result: 'all', find: '' };

/** A purchase is open while shares of it are left. One that has neither won nor lost is in neither of the two results. */
export function fits(lot: Pick<LotRow, 'ticker' | 'name' | 'closed' | 'total'>, { status, result, find }: Filter): boolean {
  const gain = lot.total.amount.value ?? 0, asked = find.trim().toLowerCase();
  return (status === 'all' || (status === 'closed') === !!lot.closed) && (result === 'all' || (result === 'win' ? gain > 0 : gain < 0))
    && [shortName(lot.ticker), lot.name].some(name => name.toLowerCase().includes(asked));
}
