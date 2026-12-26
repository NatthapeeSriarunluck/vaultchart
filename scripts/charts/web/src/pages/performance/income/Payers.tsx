// Who pays: the holdings in the order of their share, of the income that is projected or of the value that brings it.
import { useState } from 'react';
import { Link } from '../../../app/place';
import { holdingPath } from '../../../app/routes';
import { arrange } from '../../../arrange';
import type { PayerRow } from '../../../data/api';
import { Section } from '../../../ds/Section';
import { Fig } from '../../../figures/Fig';
import { shortName } from '../../../data/names';
import { Seg } from '../../../ds/Button';
import { PROJECTED, RECEIVED } from './look';

const OF = [['income', 'Income'], ['value', 'Value']] as const;

export function Payers({ rows }: { rows: PayerRow[] }) {
  const [of, setOf] = useState<'income' | 'value'>('income'), income = of === 'income', share = (r: PayerRow) => income ? r.share : r.value_share, sorted = arrange(rows, r => share(r).value, -1), most = share(sorted[0]).value || 1;
  return <Section title="Who pays" scope={income ? 'share of the income projected for a year, an estimate' : 'share of what the holdings that pay are worth'} control={<Seg label="Share of" items={OF} value={of} onChange={setOf} />}>
    <table aria-label="Who pays" className="w-full table-fixed border-collapse text-table">
      <thead className="sr-only"><tr><th scope="col">Holding</th><th scope="col">Bar</th><th scope="col">{income ? 'Share of the income' : 'Share of the value'}</th></tr></thead>
      <colgroup><col className="w-36 max-md:w-20" /><col /><col className="w-20" /></colgroup>
      <tbody>{sorted.map(r => <tr key={r.ticker} data-key={r.ticker} tabIndex={-1} className="cursor-pointer border-b border-line hover:bg-raised">
        <th scope="row" className="h-10 truncate py-1.5 text-left font-normal max-md:h-11"><Link to={holdingPath(r.ticker)} data-holding={r.ticker} className="font-semibold text-ink no-underline hover:text-acc">{shortName(r.ticker)}</Link></th>
        <td aria-hidden="true" className="relative p-0"><i data-share className="absolute top-3 h-4 min-w-0.5 rounded-r-[3px]" style={{ ...(income ? PROJECTED : RECEIVED), width: `${(share(r).value ?? 0) / most * 100}%` }} /></td>
        <td className="py-1.5 text-right text-ink"><Fig id="F137" v={share(r)} as="share1" row={r.ticker} part={income ? undefined : 'value'} /></td></tr>)}</tbody>
    </table>
  </Section>;
}
