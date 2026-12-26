// The columns of the table of purchases (docs/vaultchart/spec.md, 8.5).
import type { LotRow } from '../../data/api';
import type { Col } from '../../ds/Table';
import { dated } from '../../figures/format';
import { Shares } from '../holding/Lines';
import { Who } from '../holdings/Who';

export const COLUMNS: Col<LotRow>[] = [
  { top: { k: 'ticker', label: 'Holding', id: 'F206', by: r => r.ticker }, text: true, marked: true, draw: r => <Who r={r} /> },
  { top: { k: 'open', label: 'Bought', id: 'F207', by: r => r.open }, marked: true, draw: r => dated(r.open) },
  { top: { k: 'price', label: 'Price', id: 'F208', v: r => r.price, as: 'price', unit: r => r.currency } },
  { top: { k: 'left', label: 'Shares left', by: r => r.left.value }, under: { k: 'qty', label: 'bought', by: r => r.bought.value }, draw: r => <span className="inline-block text-ink">
    <Shares id="F209" v={r.left} row={r.id} part="left" /> <span className="text-dim">of</span> <Shares id="F209" v={r.bought} row={r.id} part="bought" />
    {r.closed && <span className="block text-[12px]/4 text-dim">sold out {dated(r.closed)}</span>}</span> },
  { top: { k: 'cost', label: 'Cost', id: 'F210', v: r => r.cost, as: 'money' } },
  { top: { k: 'gain', label: 'Gain', id: 'F211', v: r => r.total.amount, as: 'gain' }, under: { k: 'pct', label: '%', id: 'F212', v: r => r.total.pct, as: 'pct', at: { method: 'simple' } } },
  { top: { k: 'index', label: 'Against the S&P 500', id: 'F213', v: r => r.index.amount, as: 'gain', at: { part: 'amount' } }, under: { k: 'indexpct', label: '%', id: 'F213', v: r => r.index.pct, as: 'pct', at: { part: 'pct' } } },
  { top: { k: 'days', label: 'Held', id: 'F214', v: r => r.held, as: 'days' } },
];
