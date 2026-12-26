// The companies behind the holdings, each fund replaced by what it holds (docs/vaultchart/spec.md, 8.5). It is asked for by itself, as the lists of the fund companies may take a while.
import type { LookFund, LookLine, LookRow } from '../../data/api';
import { shortName } from '../../data/names';
import { useScoped } from '../../data/scope';
import { Link } from '../../app/place';
import { holdingPath } from '../../app/routes';
import { Section } from '../../ds/Section';
import { Skeleton } from '../../ds/Skeleton';
import { Table, type Col } from '../../ds/Table';
import { Fig } from '../../figures/Fig';
import { dated } from '../../figures/format';
import { Failed, Late } from '../late';

const TITLE = 'What you own through your funds', NAME = 'inline-flex min-h-6 items-center font-semibold text-ink';
/** A part that there is none of stays empty: a column of zeros would hide the few that count. */
const some = (part: 'direct' | 'inside') => (r: LookRow) => r[part].value ? r[part] : undefined;
const COLS: Col<LookRow>[] = [
  { top: { k: 'company', label: 'Company', by: r => shortName(r.ticker ? r.id : r.name || r.id) }, text: true, draw: r => <span className="block min-w-36">{r.ticker ? <Link to={holdingPath(r.ticker)} data-holding={r.ticker} className={`${NAME} no-underline hover:text-acc`}>{r.id}</Link> : <b className={NAME}>{r.id}</b>}
    {r.name && r.name !== r.id && <small className="block w-0 min-w-full truncate text-[12px]/4 text-dim">{r.name}</small>}</span> },
  { top: { k: 'direct', label: 'Directly', id: 'F393', v: some('direct'), as: 'money' } },
  { top: { k: 'inside', label: 'Through funds', id: 'F394', v: some('inside'), as: 'money' } },
  { top: { k: 'amount', label: 'Together', id: 'F395', v: r => r.amount, as: 'money' } },
  { top: { k: 'share', label: 'Share', id: 'F396', v: r => r.share, as: 'share1' } },
];

const Source = ({ f }: { f: LookFund }) => f.why ? <>{f.why} It counts as one holding here.</> : <>
  <Fig id="F392" v={f.named} as="share1" row={f.ticker} /> of it is named, in {f.count} companies. {f.instead && <>Its own list is not read; this is the list of {f.instead}. </>}
  {f.sources.map((s, i) => <span key={s.url}>{i > 0 && ', and '}<a href={s.url} target="_blank" rel="noreferrer" className="text-acc underline underline-offset-2 max-md:-my-3 max-md:inline-block max-md:py-3">{s.name}</a>{s.day && `, ${s.published ? 'published' : 'of'} ${dated(s.day)}`}</span>)}.</>;
const Rest = ({ row, says, x }: { row: string; says: string; x: LookLine | null }) => x && <li className="flex items-baseline justify-between gap-4 border-b border-line py-2"><span>{says}</span>
  <span className="whitespace-nowrap text-right"><Fig id="F395" v={x.amount} as="money" row={row} /> <span className="ml-3 inline-block min-w-12"><Fig id="F396" v={x.share} as="share1" row={row} /></span></span></li>;

export function LookThrough() {
  const { data: A, error, at } = useScoped('/api/look');
  if (!A) return <Section title={TITLE}>{error ? <Failed error={error} /> : <div aria-busy="true"><Skeleton className="h-[960px]" /></div>}</Section>;
  return <Section title={TITLE} scope="shares of the holdings without the cash" note="What comes through a fund is an estimate: the fund's value now, divided as its latest list says. A Thai DR counts as the company behind it.">
    {error && <div className="mb-4"><Late error={error} at={at} /></div>}
    <ul aria-label="The funds and their lists" className="m-0 mb-5 grid max-w-[84ch] list-none gap-3 p-0 text-note text-dim">{A.funds.map(f => <li key={f.ticker}>
      <b className="font-semibold text-ink">{shortName(f.ticker)}</b> <Fig id="F391" v={f.value} as="money" row={f.ticker} className="text-ink" /><br /><Source f={f} /></li>)}</ul>
    <Table name={TITLE} cols={COLS} rows={A.rows} rowKey={r => r.id} usual="-amount" opens={r => r.ticker ?? false} />
    <ul className="m-0 list-none p-0 text-table text-text">
      <Rest row="Others" says={`${A.others?.count} more ${A.others?.count === 1 ? 'company' : 'companies'}`} x={A.others} />
      <Rest row="Not named" says="Not named by the lists, cash of the funds with it" x={A.unnamed} /></ul>
  </Section>;
}
