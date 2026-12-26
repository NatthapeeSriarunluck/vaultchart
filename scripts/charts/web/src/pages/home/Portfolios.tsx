// The portfolios, one row each, and the Total's cash under them. Choosing one changes the whole app to it.
import { pickPortfolio } from '../../app/place';
import { TOTAL } from '../../app/routes';
import { useAttention } from '../../data/attention';
import type { PortfolioLine } from '../../data/api';
import { Popover } from '../../ds/Popover';
import { Skeleton } from '../../ds/Skeleton';
import { Fig } from '../../figures/Fig';
import { cx } from '../../ds/cx';
import { Line, Why, type PageProps } from '../parts';

// The table is 12 px wider than the column on both sides, so that its text stands in line with the rest and a chosen row has room around it.
const FIRST = 'py-3 pl-3 text-left font-normal', NUM = 'py-3 pl-4 text-right tabular-nums last:pr-3 max-md:pl-2', WIDE = 'max-md:hidden', HEAD = 'pb-2 pl-4 text-right font-medium last:pr-3 max-md:pl-2';
const UNDER = 'block text-[12px] font-normal md:hidden';

export function Portfolios({ D }: Pick<PageProps, 'D'>) {
  const { data: A, error } = useAttention(), cash = D.cash_row;
  return <section aria-labelledby="portfolios">
    <h2 id="portfolios" className="m-0 mb-3 font-serif text-h2 text-ink">Portfolios</h2>
    <table className="-mx-3 w-[calc(100%+24px)] border-collapse text-table">
      <thead><tr className="border-b border-line text-[12px] text-dim">
        <th scope="col" className="pb-2 pl-3 text-left font-medium max-md:w-2/5">Portfolio</th><th scope="col" className={HEAD}>Value</th><th scope="col" className={cx(HEAD, WIDE)}>Weight</th>
        <th scope="col" className={HEAD}>Simple return, all time</th><th scope="col" className={cx(HEAD, WIDE)}>Holdings</th><th scope="col" className={HEAD}>Need attention</th></tr></thead>
      <tbody>
        {D.portfolios.map(line => <Row key={line.id} line={line} on={line.id === D.portfolio} flagged={A && !(error && !A.portfolios[line.id]) ? A.portfolios[line.id] : error ? null : undefined} />)}
        {cash && <tr className="border-b border-line"><th scope="row" className={cx(FIRST, 'text-dim')}>Cash<small className={UNDER}><Fig id="F021" v={cash.share} as="share1" row="Cash" /></small></th>
          <td className={cx(NUM, 'text-ink')}><Fig id="F028" v={cash.value} as="money" row="Cash" /></td><td className={cx(NUM, WIDE)}><Fig id="F021" v={cash.share} as="share1" row="Cash" /></td><td colSpan={3} className={NUM} /></tr>}
      </tbody>
    </table>
  </section>;
}

/** `flagged`: how many of its holdings need attention, null when that is not known, undefined until the answer is there. */
function Row({ line, on, flagged }: { line: PortfolioLine; on: boolean; flagged: number | null | undefined }) {
  const row = line.id, count = <Fig id="F318" v={{ value: line.holdings }} as="count" row={row} />, share = <Fig id="F317" v={line.share} as="share1" row={row} />;
  return <tr onClick={() => pickPortfolio(row)} className={cx('cursor-pointer border-b border-line', on ? 'bg-acc/10' : 'hover:bg-raised')}>
    <th scope="row" className={FIRST}>
      <button type="button" aria-pressed={on} className={cx('w-full text-left wrap-anywhere', on ? 'font-semibold text-ink' : 'text-text')}>{row}{on && <span className="sr-only"> (shown now)</span>}
        <small className={cx(UNDER, on ? 'text-text' : 'text-dim')}>{share} · {count} {line.holdings === 1 ? 'holding' : 'holdings'}</small></button></th>
    <td className={cx(NUM, 'text-ink')}><Fig id="F001" v={line.value} as="money" row={row} /></td>
    <td className={cx(NUM, WIDE)}>{share}</td>
    <td className={NUM} onClick={e => e.stopPropagation()}><Popover label={`${row}: its gains`} content={<Gains line={line} />}><Fig id="F004" v={line.total.pct} as="pct1" row={row} part="pct" /></Popover></td>
    <td className={cx(NUM, WIDE)}>{count}</td>
    <td className={NUM}>{flagged === undefined ? <Skeleton className="ml-auto h-3 w-3" /> : <Fig id="F319" v={flagged === null ? { value: null, withheld: 'Memos could not be checked.' } : { value: flagged }} as="count" row={row} />}</td>
  </tr>;
}

const Gains = ({ line }: { line: PortfolioLine }) => <>
  <Why of={[['Simple return', line.total.pct], ['Unrealized gain', line.unrealized.pct], ['Today', line.today.pct]]} />
  <Line name="Total gain"><Fig id="F004" v={line.total.amount} as="gain" row={line.id} part="amount" /></Line>
  <Line name="Unrealized gain"><Fig id="F003" v={line.unrealized.amount} as="gain" row={line.id} part="amount" /> (<Fig id="F003" v={line.unrealized.pct} as="pct" row={line.id} part="pct" />)</Line>
  <Line name="Today"><Fig id="F002" v={line.today.pct} as="pct" row={line.id} toned={false} /></Line>
  {line.id !== TOTAL && <p className="mb-0 mt-3">Unrealized gain is on what is held now. Total gain also has what was sold and paid out.</p>}
</>;
