// The six sets of columns of the holdings table (docs/vaultchart/spec.md, 8.5). Today's move stands in one of them only.
import type { Col, Line } from '../../ds/Table';
import type { Portfolio } from '../../data/scope';
import { Fig } from '../../figures/Fig';
import { dated } from '../../figures/format';
import { withCash, type HeldRow as Row } from '../parts';
import { Money, Who } from './Who';

export const SETS = [['overview', 'Overview'], ['cost', 'Cost'], ['gain', 'Gain'], ['price', 'Price'], ['detail', 'Detail'], ['valuation', 'Valuation']] as const;
export type SetName = typeof SETS[number][0];
export const CASH = 'Cash';
export const holdingRows = (D: Portfolio): Row[] => withCash(D);

/** The columns with their totals. With the Total chosen the cash has a row, and the totals of value, weight and cost count it. */
export function columns(D: Portfolio): Record<SetName, Col<Row>[]> {
  const T = D.totals, W = T.with_cash, F = D.fair;
  const pct = (k: string, label: string, id: string, v: Line<Row>['v'], more: Partial<Line<Row>> = {}): Line<Row> => ({ k, label, id, v, as: 'pct', ...more });
  const who: Col<Row> = { top: { k: 'ticker', label: 'Holding', id: 'F020', by: r => r.ticker }, text: true, marked: true, draw: r => r.ticker === CASH ? <Money currencies={D.cash!.currencies} /> : <Who r={r} /> };
  const weight: Col<Row> = { top: { k: 'weight', label: 'Weight', id: 'F021', v: r => r.weight, as: 'share' }, foot: [W.weight] };
  const value: Col<Row> = { top: { k: 'value', label: 'Value', id: 'F028', v: r => r.value, as: 'money' }, foot: [W.value] };
  const unrealized: Col<Row> = { top: { k: 'unrealized', label: 'Unrealized gain', id: 'F027', v: r => r.unrealized?.amount, as: 'gain' }, under: pct('upct', '%', 'F025', r => r.unrealized?.pct), foot: [T.unrealized.amount, T.unrealized.pct] };
  const shares: Col<Row> = { top: { k: 'qty', label: 'Shares', id: 'F029', v: r => r.shares, as: 'shares' } };
  const price: Col<Row> = { top: { k: 'price', label: 'Price', id: 'F022', v: r => r.price, as: 'price', unit: r => r.currency } };
  const average: Col<Row> = { top: { k: 'avg', label: 'Average cost', id: 'F023', v: r => r.avg_cost, as: 'price', unit: r => r.currency } };
  const realized: Col<Row> = { top: { k: 'realized', label: 'Realized gain', id: 'F033', v: r => r.realized, as: 'gain' }, foot: [T.realized] };
  const total: Col<Row> = { top: { k: 'total', label: 'Total gain', id: 'F035', v: r => r.total?.amount, as: 'gain' }, under: pct('totalpct', '%', 'F036', r => r.total?.pct), foot: [T.total.amount, T.total.pct] };
  return {
    overview: [who, weight, value, unrealized,
      { top: { k: 'ahead', label: 'Against the index', id: 'F332', v: r => r.index?.ahead.amount, as: 'gain', at: { part: 'amount' } }, under: pct('aheadpct', '%', 'F332', r => r.index?.ahead.pct, { at: { part: 'pct' } }), foot: [T.ahead.amount, T.ahead.pct] },
      shares, average, price],
    cost: [who, weight,
      { top: { k: 'costshare', label: 'Cost weight', id: 'F030', v: r => r.cost_share, as: 'share' }, foot: [W.cost_share] },
      { top: { k: 'drift', label: 'Change in weight', id: 'F031', v: r => r.drift, as: 'points', toned: false }, foot: [W.drift] },
      { top: { k: 'cost', label: 'Cost', id: 'F032', v: r => r.cost, as: 'money' }, foot: [W.cost] }, value, { ...unrealized, under: undefined, foot: [T.unrealized.amount] }],
    gain: [who, weight, unrealized, realized,
      { top: { k: 'income', label: 'Income received', id: 'F034', v: r => r.income, as: 'money', at: { part: 'recorded' } }, foot: [T.income] },
      { top: { k: 'expected', label: 'Income expected', id: 'F034', v: r => r.dividends, as: 'money', at: { part: 'estimate' } }, foot: [T.dividends] }, total,
      { top: { k: 'first', label: 'First buy', id: 'F090', by: r => r.first, first: 1 }, marked: true, draw: r => r.first && dated(r.first) }],
    price: [who, weight, price,
      { top: { k: 'range', label: '52-week range' }, draw: r => r.low_52w && <span className="text-ink"><Fig id="F037" v={r.low_52w} as="price" row={r.ticker} part="low" /> to <Fig id="F037" v={r.high_52w} as="price" row={r.ticker} part="high" /></span> },
      { top: { k: 'offhigh', label: 'From the 52-week high', id: 'F038', v: r => r.from_high, as: 'pct1', toned: false } }],
    detail: [who, weight, shares, average, price, value,
      { top: { k: 'day', label: 'Today', id: 'F026', v: r => r.today?.amount, as: 'gain' }, under: pct('daypct', '%', 'F024', r => r.today?.pct), foot: [T.today.amount, T.today.pct] }, unrealized, realized, total],
    valuation: [who, { ...weight, foot: undefined },
      { top: { k: 'under', label: 'Share price', id: 'F091', v: r => r.share_price, as: 'price', unit: () => 'USD' } },
      { top: { k: 'fairp', label: 'Fair value a share', id: 'F092', v: r => r.fair_price, as: 'price', unit: () => 'USD' } },
      { top: { k: 'fair', label: 'To fair value', id: 'F093', v: r => r.fair_gap, as: 'pct1' }, foot: [F.gap] }, { ...value, top: { ...value.top, id: 'F094' }, foot: [F.covered] },
      { top: { k: 'fairv', label: 'Value at fair value', id: 'F095', v: r => r.fair_value, as: 'money' }, foot: [F.value] }],
  };
}
