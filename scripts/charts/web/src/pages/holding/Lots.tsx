// The purchases of a holding that still have shares left, oldest first, each with its own price and its own result.
import type { HoldingLot } from '../../data/api';
import { Table, type Col } from '../../ds/Table';
import { Fig } from '../../figures/Fig';
import { dated } from '../../figures/format';
import { Block } from './Block';
import type { PartProps } from './Holding';
import { Shares } from './Lines';

const COLS: Col<HoldingLot>[] = [
  { top: { k: 'open', label: 'Bought', by: r => r.open }, under: { k: 'held', label: 'Held', by: r => r.held.value }, text: true,
    draw: r => <><span data-fig="F257" data-row={r.id} className="whitespace-nowrap text-ink">{dated(r.open)}</span><span className="block text-[12px]/4 text-dim"><Fig id="F261" v={r.held} as="days" row={r.id} /></span></> },
  { top: { k: 'shares', label: 'Shares left', by: r => r.shares.value }, draw: r => <span className="text-ink"><Shares id="F258" v={r.shares} row={r.id} /></span> },
  { top: { k: 'price', label: 'Price', id: 'F208', v: r => r.price, as: 'price' }, under: { k: 'cost', label: 'Cost a share', id: 'F259', v: r => r.cost, as: 'price' } },
  { top: { k: 'gain', label: 'Gain a share', id: 'F260', v: r => r.gain, as: 'pct1', at: { method: 'simple' } } },
  { top: { k: 'index', label: 'Against the S&P 500', id: 'F213', v: r => r.index.amount, as: 'gain', at: { part: 'amount' } }, under: { k: 'index%', label: '%', id: 'F213', v: r => r.index.pct, as: 'pct1', at: { part: 'pct' } } },
];

export function Lots({ a }: PartProps) {
  if (!a.lots.length) return null;
  return <Block title="Lots still held" scope={`Prices in ${a.currency}`} fold>
    <Table name="Lots still held" cols={COLS} rows={a.lots} rowKey={r => r.id} usual="open" />
    <p className="m-0 mt-3 max-w-[70ch] text-note text-dim">Each purchase at its own price; its cost is that of a share with the fee. The gain a share is its simple return since that day, in {a.currency}.
      {a.basis === 'average' && ' Gains elsewhere on this page use average cost.'}</p>
  </Block>;
}
