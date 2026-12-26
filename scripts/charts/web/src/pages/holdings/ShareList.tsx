// The groups, the holdings or what is in a group as a list, the largest first, each with its amount and its share: the map and the ring as a table.
import type { ReactNode } from 'react';
import { Link, drill } from '../../app/place';
import { holdingPath } from '../../app/routes';
import { Fig } from '../../figures/Fig';
import { cx } from '../../ds/cx';
import { Swatch } from './Look';
import type { Share } from './shares';

const NUM = 'whitespace-nowrap py-1.5 pl-4 text-right align-top', HEAD = 'whitespace-nowrap py-1.5 text-[12px] font-medium text-dim';
const NAME = 'font-semibold text-ink', PRESS = cx(NAME, 'inline-flex min-h-6 items-center text-left hover:text-acc max-md:-my-2.5 max-md:min-h-11 max-md:min-w-11');

/** `head`: what its rows are. `amount`: what their amounts are. `about`: what stands under the name of a holding. `open`: the group that they are in, with its own amount and share under them. */
export function ShareList({ name, head, amount, rows, open, about }: { name: string; head: string; amount: string; rows: Share[]; open?: Share; about: (r: Share) => string | undefined }) {
  return <div data-main><table aria-label={name} className="w-full border-collapse text-table">
    <thead><tr className="border-b border-line"><th scope="col" className={cx(HEAD, 'text-left')}>{head}</th><th scope="col" className={cx(HEAD, 'pl-4 text-right')}>{amount}</th><th scope="col" className={cx(HEAD, 'pl-4 text-right')}>Share</th></tr></thead>
    <tbody>{rows.map(r => { const opens = !r.ticker && !r.cash, { row, view, part } = r.at, at = { 'data-row': row, 'data-view': view, 'data-part': part }; return (
      <tr key={r.id} data-key={r.id} className={cx('border-b border-line hover:bg-raised data-near:bg-raised', (opens || r.ticker) && 'cursor-pointer')} {...(opens && { onClick: () => drill(r.id), onKeyDown: e => { if (e.key !== 'Enter' || e.target !== e.currentTarget) return; e.preventDefault(); drill(r.id); } })}>
        <th scope="row" className="w-full py-1.5 text-left font-normal"><span className="flex gap-3"><span className="flex h-6 items-center"><Swatch colour={r.colour} /></span><span className="min-w-0 flex-1">
          {r.ticker ? <Link to={holdingPath(r.ticker)} data-holding={r.ticker} className={cx(NAME, 'inline-flex min-h-6 items-center no-underline hover:text-acc')}>{r.name}</Link>
            : <span {...(r.figs[0] === 'F121' && { 'data-fig': 'F119', ...at })}>{opens ? <button type="button" className={PRESS}>{r.name}</button> : <b className={cx(NAME, 'inline-flex min-h-6 items-center')}>{r.name}</b>}</span>}
          <small className="block text-[12px]/4 text-dim">{r.inside ? <span data-fig="F120" {...at}>{r.inside.length} {r.inside.length === 1 ? 'holding' : 'holdings'}: {r.inside.join(', ')}</span> : about(r)}</small></span></span></th>
        <Amounts r={r} /></tr>); })}</tbody>
    {open && <tfoot><tr className="font-medium"><th scope="row" className="py-1.5 text-left font-medium text-ink"><span className="flex min-h-6 items-center">{open.name}</span></th><Amounts r={open} /></tr></tfoot>}
  </table></div>;
}
const Amounts = ({ r: { figs: [amount, share], ...r } }: { r: Share }): ReactNode => <><td className={NUM}><span className="flex h-6 items-center justify-end text-ink"><Fig id={amount} v={r.amount} as="money" {...r.at} /></span></td>
  <td className={NUM}><span className="flex h-6 items-center justify-end text-ink"><Fig id={share} v={r.share} as="share1" {...r.at} /></span></td></>;
