// The pieces of the Company block: its labelled figures, the line of the last sessions, its multiples and its headlines. Nothing here is a gain or a loss of
// the owner, so nothing is green or red (docs/vaultchart/spec.md, 7.2).
import type { ReactNode } from 'react';
import { moment } from '../../app/Controls';
import { Skeleton } from '../../ds/Skeleton';
import { Fig, mark } from '../../figures/Fig';
import { dated } from '../../figures/format';
import { Btn } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { useFull } from './Block';
import { ago, big, digits, num, signed, trend, within, type About, type Asked, type Headline, type Multiple, type Quote } from './CompanyData';

/** Beside a list there is little room, whatever the window: what stands in a group `known` that is `data-narrow` is set as on a phone. */
const GRID = 'grid grid-cols-3 gap-x-5 gap-y-5 min-[1200px]:gap-x-8 max-md:grid-cols-2 group-data-[narrow]/known:grid-cols-2';
/** Its label, its value and in small words what it covers. One that is not known is left out. */
type Fact = false | [label: string, value: ReactNode, covers?: ReactNode];
const Facts = ({ of }: { of: Fact[] }) => <dl className={cx('m-0', GRID, of.filter(Boolean).length % 2 === 1 && 'group-data-[narrow]/known:[&>:first-child]:col-span-2')}>{of.map(fact => fact && <div key={fact[0]} className="min-w-0">
  <dt className="text-label text-dim uppercase max-md:tracking-normal max-md:normal-case">{fact[0]}</dt><dd className="m-0 mt-1 text-body text-ink">{fact[1]}{fact[2] && <span className="block text-note text-dim">{fact[2]}</span>}</dd></div>)}</dl>;
const Sub = ({ children }: { children: ReactNode }) => { const H = useFull() ? 'h3' : 'h4'; return <H className="m-0 text-label text-dim uppercase">{children}</H>; };
const Unit = ({ children }: { children: ReactNode }) => <span className="ml-1 text-[12px] leading-none text-dim">{children}</span>;

/** What the company is worth and earns. */
export function Figures({ i, row }: { i: About; row: string }) {
  const ratio = (id: string, v: number) => <Fig id={id} v={{ value: v }} as="ratio1" row={row} />;
  return <Facts of={[
    i.market_cap != null && ['Market cap', <><span {...mark('F285', 'money', i.market_cap, { row })}>{big(i.market_cap)}</span>{i.currency && <Unit>{i.currency}</Unit>}</>],
    i.pe != null && ['P/E', ratio('F287', i.pe), 'on the past 12 months'],
    i.forward_pe != null && ['Forward P/E', ratio('F334', i.forward_pe), 'on expected earnings'],
    i.ev_ebitda != null && ['EV/EBITDA', ratio('F289', i.ev_ebitda)],
    i.growth != null && ['Revenue growth', <Fig id="F290" v={{ value: i.growth }} as="pct1" toned={false} row={row} />, 'on a year before'],
    !!i.consensus && ['Analysts', <span data-fig="F288" data-row={row}>{i.consensus[0].toUpperCase() + i.consensus.slice(1)}</span>],
  ]} />;
}
export const hasFigures = (i: About) => [i.market_cap, i.pe, i.forward_pe, i.ev_ebitda, i.growth].some(v => v != null) || !!i.consensus;
/** As high as the figures of a company, of which there are six. */
export const FiguresWaiting = ({ count = 6 }: { count?: number }) => <div className={GRID}>{Array.from({ length: count }, (_, n) => <div key={n} className="h-16"><Skeleton className="h-3 w-20" /><Skeleton className="mt-3 h-4 w-16" /></div>)}</div>;

/** The height of a price with its line. On Wall Street there may be a price before or after hours as well, which takes one more line. */
const room = (row: string) => /\.BK(FUND)?$|-(USD|THB|EUR)$/.test(row) ? 'min-h-43 max-md:min-h-64 group-data-[narrow]/known:min-h-64' : 'min-h-48 max-md:min-h-69 group-data-[narrow]/known:min-h-69';
/** The high and the low count every price of a day; those of the Fair value block only the last one, so they are a little nearer. A fund has one price a day.
 *  `of`: the receipt it is the price of, where the other figures are those of the company behind it. */
export function Price({ q, row, of }: { q: Quote; row: string; of?: string }) {
  const d = digits(q), { ext } = q, daily = !row.endsWith('.BKFUND'), change = (v: number) => /[1-9]/.test(num(v, d)) ? signed(v, d) : num(0, d);
  return <div className={room(row)}>
    {q.spark.length > 1 && <div className="mb-4">
      <div className="flex items-baseline justify-between gap-4"><Sub>Last {q.spark.length} sessions{of && ` of ${of}`}</Sub>
        {q.spark_change != null && <Fig id="F280" v={{ value: q.spark_change }} as="pct1" toned={false} row={row} className="text-note text-ink" />}</div>
      <svg data-fig="F281" data-row={row} viewBox="0 0 300 66" preserveAspectRatio="none" aria-hidden="true" className="mt-2 block h-16 w-full text-ink">
        <polyline points={trend(q.spark)} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></svg></div>}
    <Facts of={[
      q.last != null && ['Last price', <><span {...mark('F282', 'price', q.last, { row })}>{num(q.last, d)}</span><Unit>{q.currency}</Unit></>, <>
        {q.change != null && <><span {...mark('F283', 'price', q.change, { row, part: 'amount' })}>{change(q.change)}</span> (<Fig id="F283" v={{ value: q.pct }} as="pct1" toned={false} row={row} part="pct" />) that day</>}
        {ext && <span className="block"><span {...mark('F284', 'price', ext.price, { row, part: 'price' })}>{num(ext.price, d)}</span> (<Fig id="F284" v={{ value: ext.pct }} as="pct1" toned={false} row={row} part="pct" />)
          {ext.session === 'pre' ? ' pre-market' : ' after hours'}</span>}</>],
      q.from_high != null && ['From 52-week high', <Fig id="F286" v={{ value: q.from_high }} as="pct1" toned={false} row={row} />, daily && 'high within the day'],
      q.year_low != null && ['52-week range', <>
        <span {...mark('F291', 'price', q.year_low, { row, part: 'low' })}>{num(q.year_low, d)}</span> to <span {...mark('F291', 'price', q.year_high, { row, part: 'high' })}>{num(q.year_high, d)}</span></>, daily && 'prices within the day'],
    ]} /></div>;
}
export const PriceWaiting = ({ row }: { row: string }) => <div className={room(row)}><Skeleton className="h-5 w-32" /><Skeleton className="mt-2 mb-4 h-16" /><FiguresWaiting count={3} /></div>;

/** Where a multiple stands among those of its own past quarters. */
export const Multiples = ({ of, row }: { of: Multiple[]; row: string }) => <div><Sub>Against its own five years</Sub>
  <div className="mt-3 grid grid-cols-2 gap-x-10 gap-y-5 max-md:grid-cols-1 group-data-[narrow]/known:grid-cols-1">{of.map(m => <div key={m.name}>
  <div className="flex items-baseline gap-2 text-body"><span className="mr-auto text-text">{m.name}</span><Fig id="F292" v={{ value: m.now }} as="ratio1" row={row} view={m.name} className="text-ink" /><span className="text-note text-dim">{m.label}</span></div>
  <div aria-hidden="true" className="relative mx-1 my-3 h-px bg-dim"><i className="absolute -top-1 -ml-1 h-2 w-2 rounded-full bg-ink" style={{ left: within(m.now, m.low, m.high) * 100 + '%' }} /></div>
  <div className="flex justify-between text-note text-dim"><Fig id="F293" v={{ value: m.low }} as="ratio1" row={row} view={m.name} part="low" /><span>{m.quarters} quarter ends</span>
    <Fig id="F293" v={{ value: m.high }} as="ratio1" row={row} view={m.name} part="high" /></div></div>)}</div></div>;

/** The day in UTC is the day on Wall Street, before it opens and after it closes. In Bangkok it may be the next one. */
export const Earnings = ({ of, ccy, row }: { of: NonNullable<About['earnings']>; ccy?: string; row: string }) => <Facts of={[
  ['Next earnings', <span data-fig="F294" data-row={row}>{dated(new Date(of.t * 1000).toISOString())}</span>],
  of.eps != null && ['EPS estimate', <><Fig id="F295" v={{ value: of.eps, estimate: true }} as="price" row={row} />{ccy && <Unit>{ccy}</Unit>}</>],
  of.revenue != null && ['Revenue estimate', <><span {...mark('F296', 'money', of.revenue, { row })} className="vc-est">{big(of.revenue)}</span>{ccy && <Unit>{ccy}</Unit>}</>],
]} />;

const onWeb = (link: string) => { try { return /^https?:$/.test(new URL(link).protocol); } catch { return false; } };
/** They come from outside: a title is plain text, and only an address on the web becomes a link. */
function told({ title, publisher, link, t }: Headline) {
  const about = <span className="block text-note text-dim">{[publisher, t && ago(t)].filter(Boolean).join(' · ')}</span>;
  return onWeb(link) ? <a href={link} target="_blank" rel="noreferrer" className="group block py-2.5 text-acc no-underline"><span className="group-hover:underline">{title}</span>{about}</a> : <div className="py-2.5 text-text">{title}{about}</div>;
}
export const Headlines = ({ of, row }: { of: Headline[]; row: string }) => <div><Sub>Recent headlines</Sub>
  <ul className="m-0 mt-1 list-none p-0">{of.map(n => <li key={n.link + n.title} data-fig="F297" data-row={row} className="border-b border-line text-body wrap-anywhere last:border-0">{told(n)}</li>)}</ul></div>;

/** That something could not be read, with a way to ask again. It stays until there is an answer, so that the button keeps the focus. */
export function Failed({ of, children }: { of: Pick<Asked<unknown>, 'failed' | 'old' | 'at' | 'asking' | 'again'>[]; children: ReactNode }) {
  const asking = of.some(a => a.asking), old = of.find(a => a.old);
  return <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-note text-text">
    <span>{old && <i aria-hidden="true" className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-due align-[.12em]" />}{children}{old && ` This is from ${moment(old.at)}.`}</span>
    <Btn aria-disabled={asking} onClick={() => { if (!asking) for (const a of of) if (a.failed) a.again(); }}>{asking ? 'Trying…' : 'Try again'}</Btn></div>;
}
