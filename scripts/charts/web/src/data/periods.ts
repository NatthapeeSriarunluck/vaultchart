// The periods and the return methods a page can offer, and their names.
import type { HoldingPeriod, Method, Period } from './api';

export const PERIODS = ['1W', '1M', '3M', '6M', 'YTD', '1Y', 'ALL'] as const satisfies readonly Period[];
export const PERIOD_NAME: Record<HoldingPeriod, string> = { '1D': '1 day', '1W': '1 week', '1M': '1 month', '3M': '3 months', '6M': '6 months', YTD: 'Year to date', '1Y': '1 year', ALL: 'All time' };
export const PERIOD_ITEMS = PERIODS.map(p => [p, p === 'ALL' ? 'All' : p] as const);
export const METHOD_ITEMS = [['simple', 'Simple'], ['money', 'Money-weighted'], ['time', 'Time-weighted']] as const satisfies readonly (readonly [Method, string])[];

/** The year to look back on: this one, and in January the one before, when there is one. `due`: it is the time for it, from 15 December to 31 January. */
export function lookBack({ as_of, first_trade }: { as_of: string; first_trade: string }): { year: string; due: boolean } {
  const year = +as_of.slice(0, 4), day = as_of.slice(5), before = day <= '01-31' && +first_trade.slice(0, 4) < year;
  return { year: String(before ? year - 1 : year), due: before || day >= '12-15' };
}
