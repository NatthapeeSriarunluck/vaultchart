// Purchases: every one judged on its own (docs/vaultchart/spec.md, 8.5): how they did together, when they were made, and each of them in a table.
import { startTransition, useMemo, useState, type ReactNode } from 'react';
import { Link, useChoice } from '../../app/place';
import { useHidden } from '../../app/settings';
import type { LotRow, LotStats } from '../../data/api';
import { useScoped } from '../../data/scope';
import { EmptyState } from '../../ds/EmptyState';
import { Figure } from '../../ds/Figure';
import { Old } from '../../ds/Old';
import { PAGE, SPACED, Section } from '../../ds/Section';
import { Skeleton } from '../../ds/Skeleton';
import { Table } from '../../ds/Table';
import { mark } from '../../figures/Fig';
import { BTN, Btn, Seg } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { Failed, Late } from '../late';
import type { PageProps } from '../parts';
import { OldPrices } from '../holdings/Who';
import { PriceChart } from './PriceChart';
import { COLUMNS } from './lots';
import { EVERY, RESULT, STATUS, fits, type Filter } from './lots.logic';

const AT_ONCE = 100;

export function Purchases({ D }: PageProps) {
  const { data: L, error, at, saved } = useScoped('/api/lots'), filtered = useState(EVERY);      // kept here: the table goes while another currency is on its way
  if (L && !L.lots.length) return <div className={PAGE}><EmptyState action={<Link to="/ledger" className={cx(BTN, 'max-md:min-h-11')}>Open the transactions</Link>}>Nothing has been bought yet.</EmptyState></div>;
  return <div className={cx(PAGE, SPACED)}>
    {error && (L ? <Late error={error} at={at} /> : <Failed error={error} />)}
    {(L || !error) && <Together s={L?.stats} />}
    <PriceChart D={D} />
    {L ? <Old at={saved ? at : 0} late={!!error}><Every lots={L.lots} filtered={filtered} old={<OldPrices rows={D.holdings} />} /></Old> : !error && <div aria-busy="true" className="grid gap-3"><Skeleton className="mb-3 h-7 w-48" />{Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className="h-12 max-md:h-52" />)}</div>}
  </div>;
}

const SPACE = '\u00a0';      // keeps the line of the words until they are here
function Together({ s }: { s?: LotStats }) {
  const count = (id: string, part: string, n: number) => <span {...mark(id, 'ratio', n, { part })}>{n}</span>, words = (say: (s: LotStats) => ReactNode) => s ? say(s) : SPACE;
  return <section aria-label="All purchases together" aria-busy={!s} className="grid grid-cols-4 gap-x-8 border-y border-line py-7 max-md:grid-cols-2 max-md:gap-x-5 max-md:[&>:nth-child(n+3)]:mt-7">
    <Figure id="F202" label="Purchases" v={s && { value: s.count }} as="count" size="l" scope={words(s => <>{count('F202', 'closed', s.closed)} sold completely</>)} />
    <Figure id="F203" label="Win rate" v={s?.win_rate} as="share1" size="l" scope={words(s => <>{count('F203', 'won', s.winners)} won, {s.losers} lost</>)} />
    <Figure id="F204" label="Win rate against the S&P 500" v={s?.beat_rate} as="share1" size="l" scope={words(s => <>{count('F204', 'beat', s.beat)} of {count('F204', 'judged', s.judged)} did better</>)} />
    <Figure id="F205" label="Gain on all of them" v={s?.total} as="gain" size="l" scope="all time, without dividends" />
  </section>;
}

const FIELD = 'h-8 w-44 rounded-control border border-line bg-bg px-2.5 text-[13px] text-ink placeholder:text-dim md:ml-auto max-md:h-11 max-md:w-full max-md:text-[16px]';
function Every({ lots, filtered: [filter, setFilter], old }: { lots: LotRow[]; filtered: [Filter, (filter: Filter) => void]; old: ReactNode }) {
  const order = useChoice('sort'), set = (part: Partial<Filter>) => setFilter({ ...filter, ...part }), { status, result } = filter;
  // A letter is in the field at once. The table follows when there is time for it, and stays the same until then. Not useDeferredValue, which would wait for the rows of a long table that are still being added.
  const [hidden] = useHidden(), [find, setFind] = useState(filter.find), type = (text: string) => { set({ find: text }); startTransition(() => setFind(text)); }, rows = useMemo(() => lots.filter(lot => fits(lot, { status, result, find })), [lots, status, result, find]);
  const table = useMemo(() => <Table main name="Every purchase" cols={COLUMNS} rows={rows} rowKey={r => r.id} order={order} usual="-open" page={AT_ONCE} opens={() => true} />, [rows, order[0], hidden]);      // eslint-disable-line react-hooks/exhaustive-deps
  return <Section title="Every purchase" scope={rows.length < lots.length && <span role="status">{rows.length} of {lots.length}</span>}
    note="Each purchase is judged on its own, and a sale uses up the oldest shares first. Gain is what the sales of its shares brought in and what is left is worth, less its cost, fees and currency moves counted and dividends not. Its percentage is the simple return on that cost since the day of the purchase. Against the S&P 500 is that gain less what the same money in the S&P 500 fund gained, and that gap over the cost.">
    <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2">
      <Seg label="Status" items={STATUS} value={filter.status} onChange={status => set({ status })} />
      <Seg label="Result" items={RESULT} value={filter.result} onChange={result => set({ result })} />
      <input data-filter type="text" value={filter.find} onChange={e => type(e.target.value)} placeholder="Ticker or name" aria-label="Search purchases" className={FIELD} />
    </div>
    {old}
    {rows.length ? table
      : <EmptyState action={<Btn onClick={() => { setFilter(EVERY); startTransition(() => setFind(EVERY.find)); }}>Show every purchase</Btn>}>No purchase is like that.</EmptyState>}
  </Section>;
}
