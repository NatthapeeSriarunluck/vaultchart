// Calendar: what falls in the next 90 days, week by week (docs/vaultchart/spec.md, 8.5): earnings, dividends, readings and memos that fall due, and deadlines.
import type { ReactNode } from 'react';
import { Link } from '../../app/place';
import { holdingPath } from '../../app/routes';
import type { Dated, ReviewsAnswer } from '../../data/api';
import { useAttention } from '../../data/attention';
import { useScope } from '../../data/scope';
import { Skeleton } from '../../ds/Skeleton';
import { Fig, mark } from '../../figures/Fig';
import { dated, day, priced, told, write } from '../../figures/format';
import { shortName } from '../../data/names';
import { cx } from '../../ds/cx';
import type { PageProps } from '../parts';
import { Heading, OrWhy, PAGE, Reviewed, together } from './parts';

const KINDS: Record<Dated['kind'], [name: string, shape: ReactNode]> = {
  earnings: ['Earnings', <path d="M2.5 11V7M6 11V1M9.5 11V4.5" />],
  dividend: ['Dividend', <><circle cx="6" cy="6" r="4.75" /><path d="M6 4v4" /></>],
  memo: ['Memo', <path d="M2.5 1h7v10h-7zM4.75 4h2.5M4.75 6.5h2.5" />],
  breaker: ['Breaker', <path d="M.75 6h3l3.5-4M8.25 6h3" />],
  deadline: ['Deadline', <path d="M2.5 11.25V1h7L7.25 4l2.25 3h-7" />],
};
// Narrow beside an open panel, and in shares of the table where there is room.
const COLS = [['Day', 'w-29 @min-[960px]:w-[12%]'], ['What', 'w-25 @min-[960px]:w-[12%]'], ['Company', 'w-21 @min-[960px]:w-[11%]'], ['', ''], ['Estimate', 'w-34 @min-[960px]:w-[19%] text-right'], ['In', 'w-19 @min-[960px]:w-[9%] text-right']];
const USD = priced('USD');
const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }), weekday = (iso: string) => WEEKDAY.format(new Date(iso + 'T00:00:00Z'));

export const Calendar = ({ D }: PageProps) => <div className={cx(PAGE, 'gap-4')}>
  <Reviewed waiting={<div className="grid gap-3"><Skeleton className="h-5 w-72" />{Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="h-10 max-md:h-20" />)}</div>}>{R => <Dates R={R} earnings={D.earnings.length > 0} />}</Reviewed>
</div>;

function Dates({ R, earnings }: { R: ReviewsAnswer; earnings: boolean }) {
  const weeks = [...new Set(R.calendar.map(r => r.week))], { data: A } = useAttention();
  return <>
    <div className="grid gap-1.5 text-note text-dim">
      {R.calendar.length > 0 && <p className="m-0">The next 90 days, to {dated(R.until)}. What is due already is marked in <Link to="/reviews/all" className="text-acc underline underline-offset-2">Every holding</Link>.</p>}
      {!R.available && <p className="m-0 text-text">{A?.state === 'unknown' ? told(A.text) : 'The memos could not be read.'} Their dates are missing here.</p>}
      {R.unread.length > 0 && <p className="m-0 text-text">Not all that the memo file says about {together(R.unread.map(shortName), 'and')} could be used, so dates of theirs may be missing here.</p>}
      {!earnings && <p className="m-0">No earnings dates. They come from Finnhub and need FINNHUB_API_KEY in .env.local.</p>}
    </div>
    {!weeks.length ? <p className="m-0 py-6 text-body text-text">Nothing dated in the next 90 days.<span className="text-dim"> They end on {dated(R.until)}.</span></p>
      : <div data-main className="@container"><table className="-mx-3 w-[calc(100%+24px)] table-fixed border-collapse text-table max-md:mx-0 max-md:block max-md:w-full">
        <thead className="max-md:hidden"><tr className="border-b border-line text-[12px] text-dim">{COLS.map(([name, wide]) => <th key={name} scope="col" className={cx(wide, 'px-2 pb-2 text-left font-medium first:pl-3 last:pr-3')}>{name || <span className="sr-only">Details</span>}</th>)}</tr></thead>
        <tbody className="max-md:block">{weeks.map(week => [<Heading key={week} across={COLS.length}>Week of {day(week)}</Heading>, ...R.calendar.filter(r => r.week === week).map(r => <Row key={r.id} r={r} />)])}</tbody></table></div>}
  </>;
}

const CELL = 'px-2 py-2.5 align-baseline md:first:pl-3 md:last:pr-3 max-md:p-0';
function Row({ r }: { r: Dated }) {
  const { base } = useScope(), [kind, shape] = KINDS[r.kind], [first] = r.tickers, one = r.name !== '' && !!first, report = r.kind === 'earnings', fig = (id: string) => report ? { 'data-fig': id, 'data-row': r.id } : {};
  // What the word before it says already is not said twice.
  const more = report ? r.text.replace(/^Earnings(, )?/, '') || 'time not announced' : r.kind === 'dividend' ? 'expected' : told(r.text);
  return <tr className={cx('border-b border-line max-md:grid max-md:grid-cols-[84px_minmax(0,1fr)_auto] max-md:items-center max-md:gap-x-3 max-md:py-2', one && 'cursor-pointer hover:bg-raised')}>
    <td {...fig('F244')} className={cx(CELL, 'whitespace-nowrap max-md:row-start-2 max-md:self-start max-md:text-note')}><span className="text-dim">{weekday(r.date)}</span> <span className="text-ink">{day(r.date)}</span></td>
    <td className={cx(CELL, 'max-md:col-start-2 max-md:row-start-1')}>
      <span className="inline-flex items-baseline gap-2 whitespace-nowrap"><svg viewBox="0 0 12 12" aria-hidden="true" className="h-3 w-3 flex-none translate-y-px fill-none stroke-dim" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{shape}</svg>{kind}</span></td>
    <td {...fig('F243')} className={cx(CELL, 'wrap-anywhere max-md:col-start-1 max-md:row-start-1')}>
      {one ? <Link to={holdingPath(first)} data-holding={first} className="inline-flex items-center font-semibold text-ink no-underline max-md:min-h-11 max-md:min-w-11">{shortName(r.name)}</Link> : <span className="text-dim">several</span>}</td>
    <td className={cx(CELL, 'text-pretty wrap-anywhere max-md:col-span-2 max-md:col-start-2 max-md:row-start-2 max-md:text-note', r.kind === 'dividend' && 'max-md:hidden')}>{more}</td>
    <td className={cx(CELL, 'text-right max-md:col-span-2 max-md:col-start-2 max-md:text-left max-md:text-note max-md:empty:hidden', r.kind === 'dividend' ? 'max-md:row-start-2' : 'max-md:row-start-3')}>
      {r.eps && <>EPS <OrWhy v={r.eps}><Dollars id="F246" v={r.eps.value} row={r.name} text={USD.money} /></OrWhy></>}{r.eps && r.revenue && ' · '}
      {r.revenue && <span className="whitespace-nowrap">revenue <OrWhy v={r.revenue}><Dollars id="F331" v={r.revenue.value} row={r.name} text={USD.compact} /></OrWhy></span>}
      {r.amount && first && <><span className="md:hidden">expected </span><OrWhy v={r.amount}><Fig id="F138" v={r.amount} as="money" row={`${first}|${r.date}`} worded /></OrWhy></>}</td>
    <td className={cx(CELL, 'text-right whitespace-nowrap max-md:col-start-3 max-md:row-start-1')}><span {...mark('F245', 'ratio', r.days, { row: r.id })}>{r.days === 0 ? 'today' : write(r.days, 'days', base)}</span></td>
  </tr>;
}
/** What a company is expected to report, in dollars whatever the page is in. It is nobody's secret, so it stays when amounts are hidden. */
const Dollars = ({ id, v, row, text }: { id: string; v: number | null; row: string; text: (v: number) => string }) => <span {...mark(id, 'price', v, { row })} className={v == null ? 'text-dim' : 'vc-est'}>{v == null ? '—' : text(v)}</span>;
