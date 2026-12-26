// Every row of the ledger about a holding: its purchases and sales, and the dividends that were recorded. The newest stand first.
import type { TradeRow } from '../../data/api';
import { FigureCell } from '../../ds/Figure';
import { Table, type Col } from '../../ds/Table';
import { Price } from '../../figures/Fig';
import { dated } from '../../figures/format';
import { SIDES } from '../ledger/typed';
import { Block } from './Block';
import type { PartProps } from './Holding';
import { Shares } from './Lines';

const MOST = 10;      // rows at once
const count = (n: number, one: string, many: string) => `${n || 'no'} ${n === 1 ? one : many}`;
const some = (v: TradeRow['price']) => v?.value ? v : undefined;      // a dividend has no price, and what was taken from it is a tax
const COLS: Col<TradeRow>[] = [
  { top: { k: 'date', label: 'Date', id: 'F234', by: r => r.date, first: -1 }, text: true, marked: true, draw: r => <span className="whitespace-nowrap text-ink">{dated(r.date)}</span> },
  { top: { k: 'side', label: 'Side', by: r => SIDES[r.action] }, under: { k: 'broker', label: 'Broker', by: r => r.broker }, text: true,
    draw: r => <><span data-fig="F236" data-row={r.id} className="text-ink">{SIDES[r.action]}</span><span data-fig="F242" data-row={r.id} className="block text-[12px]/4 text-dim">{r.broker}</span></> },
  { top: { k: 'shares', label: 'Quantity', by: r => r.shares?.value }, draw: r => r.shares?.value ? <span className="text-ink"><Shares id="F237" v={r.shares} row={r.id} /></span> : null },
  { top: { k: 'price', label: 'Price', by: r => r.price?.value }, under: { k: 'fee', label: 'Fee', by: r => r.fee?.value },
    draw: r => !some(r.price) ? some(r.fee) && <span className="text-[12px]/4 text-dim">tax <Price id="F239" v={r.fee} as="charge" ccy={r.currency} row={r.id} /></span> : <FigureCell top={{ id: 'F238', v: r.price!, as: 'price', unit: r.currency, row: r.id }} under={some(r.fee) && { id: 'F239', v: r.fee!, as: 'charge', unit: r.currency, row: r.id }} /> },
  { top: { k: 'amount', label: 'Amount', by: r => r.amount.value }, under: { k: 'realized', label: 'Realized gain', by: r => r.realized?.value },
    draw: r => <FigureCell top={{ id: 'F240', v: r.amount, as: 'money', row: r.id }} under={r.realized ? { id: 'F241', v: r.realized, as: 'gain', toned: true, row: r.id } : undefined} /> },
];

export function Trades({ a }: PartProps) {
  const rows = a.trades, paid = rows.filter(r => r.action === 'DIVIDEND').length;
  if (!rows.length) return <Block title="Trades and dividends" fold><p className="m-0 text-body text-dim">None are recorded.</p></Block>;
  return <Block title="Trades and dividends" scope={`${count(rows.length - paid, 'trade', 'trades')}, ${count(paid, 'dividend', 'dividends')} recorded`} fold>
    <Table name="Trades and dividends" cols={COLS} rows={rows} rowKey={r => r.id} usual="-date" page={MOST} />
    {a.split && <p className="m-0 mt-3 max-w-[70ch] text-note text-dim">Shares and prices are those of the day of each trade. The shares were split since the first one, and everything else on this page counts them as they are now.</p>}
  </Block>;
}
