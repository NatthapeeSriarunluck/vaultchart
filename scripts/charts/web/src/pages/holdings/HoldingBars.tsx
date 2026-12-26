// What each holding brought over a period, the best first: a bar from the middle line, with its gain and its simple return beside it.
import { useState } from 'react';
import { Link } from '../../app/place';
import { holdingPath } from '../../app/routes';
import type { HoldingPeriod } from '../../data/api';
import { PERIOD_NAME } from '../../data/periods';
import { arrange } from '../../arrange';
import { Fig } from '../../figures/Fig';
import { shortName } from '../../data/names';
import { cx } from '../../ds/cx';
import type { PageProps } from '../parts';
import { OldPrices } from './Who';

/** The two columns of figures. The bars show the one whose name was pressed, which also gives the order. */
const MEASURES = [['amount', 'Gain', 'w-32 max-md:w-28'], ['pct', 'Simple return', 'w-32 max-md:w-24']] as const;
const NUM = 'whitespace-nowrap py-1.5 pl-4 text-right';

export function HoldingBars({ D, period }: PageProps & { period: HoldingPeriod }) {
  const [by, setBy] = useState<'amount' | 'pct'>('amount');
  const rows = arrange(D.holdings, r => r.periods[period][by].value, -1), sizes = rows.map(r => r.periods[period][by].value ?? 0);
  const hi = Math.max(0, ...sizes), lo = Math.min(0, ...sizes), span = hi - lo || 1, zero = -lo / span * 100;
  return <div>
    <p className="m-0 mb-3 text-body text-text"><Fig id="F019" v={D.totals.periods[period]} as="gain" className="font-medium" /> on what is held now, {PERIOD_NAME[period].toLowerCase()}</p>
    <OldPrices rows={D.holdings} />
    <table aria-label={`Gain of each holding, ${PERIOD_NAME[period].toLowerCase()}`} data-main className="w-full table-fixed border-collapse text-table">
      <thead><tr className="border-b border-line text-[12px] text-dim"><th scope="col" className="w-36 py-1.5 text-left font-medium max-md:w-20">Holding</th><th scope="col"><span className="sr-only">Bar</span></th>
        {MEASURES.map(([id, name, wide]) => <th key={id} scope="col" aria-sort={id === by ? 'descending' : 'none'} className={cx('py-1.5 text-right font-medium', wide)}><button type="button" onClick={() => setBy(id)} title="Show this in the bars" className={cx('min-h-6 rounded-control font-medium hover:text-ink max-md:min-h-11 max-md:min-w-11', id === by && 'text-ink')}>{name}{id === by && <span aria-hidden="true"> ▼</span>}</button></th>)}</tr></thead>
      <tbody>{rows.map(r => { const v = r.periods[period], size = v[by].value ?? 0; return <tr key={r.ticker} className="cursor-pointer border-b border-line hover:bg-raised">
        <th scope="row" className="h-10 truncate py-1.5 text-left font-normal max-md:h-11"><Link to={holdingPath(r.ticker)} data-holding={r.ticker} className="font-semibold text-ink no-underline hover:text-acc">{shortName(r.ticker)}</Link></th>
        <td aria-hidden="true" className="relative h-10 p-0"><i className="absolute inset-y-0 w-px bg-line" style={{ left: `${zero}%` }} />
          {size !== 0 && <i data-tint={size > 0 ? 'up' : 'down'} className={cx('absolute top-3 h-4 min-w-0.5', size > 0 ? 'rounded-r-[3px] bg-up' : 'rounded-l-[3px] bg-down')} style={{ left: `${size > 0 ? zero : zero + size / span * 100}%`, width: `${Math.abs(size) / span * 100}%` }} />}</td>
        <td className={NUM}><Fig id="F017" v={v.amount} as="gain" row={r.ticker} /></td><td className={NUM}><Fig id="F018" v={v.pct} as="pct" row={r.ticker} /></td></tr>; })}</tbody>
    </table>
    <p className="m-0 mt-4 max-w-[84ch] text-note text-dim">The gain counts the purchases, sales and recorded dividends of the period. The simple return is that gain over what the holding was worth at the start plus what was bought since. One day is each holding's own last session.</p>
  </div>;
}
