// A row for each of a handful of things, with a bar from the line of nought: to the right for what it brought, to the left for what it cost.
import type { Figure } from '../../../data/api';
import { Fig, type At } from '../../../figures/Fig';
import type { Style } from '../../../figures/format';
import { cx } from '../../../ds/cx';

export type Swing = { id: string; name: string; v: Figure };
/** `heads`: the names of the first and of the last column. `fig`: the id of the figures, whose row is that of the swing. */
export function Swings({ name, heads, rows, fig, as, at }: { name: string; heads: [string, string]; rows: Swing[]; fig: string; as: Style; at?: At }) {
  const sizes = rows.map(r => r.v.value ?? 0), hi = Math.max(0, ...sizes), lo = Math.min(0, ...sizes), span = hi - lo || 1, zero = -lo / span * 100;
  return <table aria-label={name} className="w-full table-fixed border-collapse text-table">
    <thead><tr className="border-b border-line text-[12px] text-dim"><th scope="col" className="w-44 py-1.5 text-left font-medium max-md:w-28">{heads[0]}</th><th scope="col"><span className="sr-only">Bar</span></th><th scope="col" className="w-36 py-1.5 text-right font-medium max-md:w-28">{heads[1]}</th></tr></thead>
    <tbody>{rows.map(({ id, name, v }) => { const size = v.value ?? 0; return <tr key={id} className="border-b border-line">
      <th scope="row" className="h-10 truncate py-1.5 text-left font-medium text-ink">{name}</th>
      <td aria-hidden="true" className="relative h-10 p-0"><i className="absolute inset-y-0 w-px bg-line" style={{ left: `${zero}%` }} />
        {size !== 0 && <i data-tint={size > 0 ? 'up' : 'down'} className={cx('absolute top-3 h-4 min-w-0.5', size > 0 ? 'rounded-r-[3px] bg-up' : 'rounded-l-[3px] bg-down')} style={{ left: `${size > 0 ? zero : zero + size / span * 100}%`, width: `${Math.abs(size) / span * 100}%` }} />}</td>
      <td className="whitespace-nowrap py-1.5 pl-4 text-right"><Fig id={fig} v={v} as={as} row={id} {...at} /></td></tr>; })}</tbody>
  </table>;
}
