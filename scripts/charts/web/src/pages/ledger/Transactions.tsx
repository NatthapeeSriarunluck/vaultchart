// Transactions: every trade and movement of cash, newest first (docs/vaultchart/spec.md, 8.5). As the app worked them out, or beside the Sheet's own rows, so that a typing mistake can be seen.
import { startTransition, useMemo, useState } from 'react';
import { useChoice } from '../../app/place';
import { TOTAL } from '../../app/routes';
import { useHidden } from '../../app/settings';
import type { TradeRow, TradesAnswer } from '../../data/api';
import { useScoped } from '../../data/scope';
import { Btn, Seg } from '../../ds/Button';
import { EmptyState } from '../../ds/EmptyState';
import { Old } from '../../ds/Old';
import { PAGE, Section } from '../../ds/Section';
import { Skeleton } from '../../ds/Skeleton';
import { Table } from '../../ds/Table';
import { cx } from '../../ds/cx';
import { Failed, Late } from '../late';
import { Csv } from '../Csv';
import type { PageProps } from '../parts';
import { COLUMNS, beside, without } from './rows';
import { finds, typedWords, wordsOf } from './typed';

const VIEWS = [['app', 'Worked out'], ['sheet', 'As in the Sheet']] as const, AT_ONCE = 6;
const FIELD = 'h-8 w-44 rounded-control border border-line bg-bg px-2.5 text-[13px] text-ink placeholder:text-dim md:ml-auto max-md:h-11 max-md:w-full max-md:text-[16px]';

export function Transactions(_: PageProps) {
  const { data: T, error, at, saved } = useScoped('/api/trades');
  return <div className={PAGE}>
    {error && (T ? <div className="mb-6"><Late error={error} at={at} /></div> : <Failed error={error} />)}
    {T ? T.rows.length || T.others.length ? <Old at={saved ? at : 0} late={!!error}><Rows T={T} saved={saved} /></Old> : <EmptyState>Nothing is recorded yet. What you add to the Google Sheet shows here once it has been read.</EmptyState>
      : !error && <div aria-busy="true" className="grid gap-3"><Skeleton className="mb-3 h-7 w-48" />{Array.from({ length: 14 }, (_, i) => <Skeleton key={i} className="h-8 max-md:h-44" />)}</div>}
  </div>;
}

function Rows({ T, saved }: { T: TradesAnswer; saved: boolean }) {
  const order = useChoice('sort'), [view, setView] = useChoice<'app' | 'sheet'>('view'), [hidden] = useHidden(), [typing, setTyping] = useState(''), [find, setFind] = useState(''), sheet = view === 'sheet';
  // A letter is in the field at once. The tables follow when there is time for it, and stay the same until then. Not useDeferredValue, which would wait for the rows of a long table that are still being added.
  const type = (text: string) => { setTyping(text); startTransition(() => setFind(text)); }, rows = useMemo(() => T.rows.filter(r => finds(wordsOf(r, sheet, hidden), find)), [T, sheet, hidden, find]);
  const table = useMemo(() => <Table key={view} main name="Transactions" cols={sheet ? beside(hidden) : COLUMNS} rows={rows} rowKey={r => r.id} order={order} usual="-date" opens={(r: TradeRow) => r.ticker} />, [rows, view, order[0], hidden]);      // eslint-disable-line react-hooks/exhaustive-deps
  const others = sheet ? T.others.filter(r => finds(`${typedWords(r, hidden)} ${r.check ? 'balance check' : 'left out'}`, find)) : [];
  const unused = [...others.filter(r => !r.check), ...others.filter(r => r.check)];
  return <Section title="Transactions" scope={<span role="status">{rows.length < T.rows.length && `${rows.length} of `}{T.rows.length} {T.rows.length === 1 ? 'row' : 'rows'}</span>} control={<Csv name={`transactions-${T.as_of}.csv`} rows={() => file(T)} off={saved} />}
    note={`Quantity, price and fee are as typed in the Sheet, before any split. ${sheet ? 'Amount is' : 'Amount and realized gain are'} in ${T.base}.`}>
    <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2">
      <Seg label="Rows" items={VIEWS} value={view} onChange={setView} />
      <input data-filter type="text" value={typing} onChange={e => type(e.target.value)} placeholder="Ticker, side, broker or date" aria-label="Search transactions" className={cx(FIELD, 'md:w-56')} />
    </div>
    {!rows.length && !unused.length ? <EmptyState action={<Btn onClick={() => type('')}>Show every transaction</Btn>}>No transaction is like that.</EmptyState> : <>
      {sheet && <Unused T={T} rows={unused} hidden={hidden} searched={!!find} />}
      {rows.length > 0 && table}</>}
  </Section>;
}

const PART = 'm-0 pt-3 text-body font-medium text-ink';
/** The rows of the Sheet that gave no transaction, those left out first, and what the lines of the table under them are. */
function Unused({ T, rows, hidden, searched }: { T: TradesAnswer; rows: TradesAnswer['others']; hidden: boolean; searched: boolean }) {
  return <>
    {(rows.length > 0 || !searched) && <><h3 className={PART}>Rows that gave no transaction</h3>
      {rows.length ? <div className="mb-7 mt-1"><Table name="Rows that gave no transaction" cols={without(hidden)} rows={rows} rowKey={r => String(r.row)} usual="" page={AT_ONCE} /></div>
        : <p className="m-0 mb-7 mt-1 text-note text-dim">{T.portfolio === TOTAL ? 'None: every row of the Sheet gave one.' : `They belong to no portfolio, so they are listed with the ${TOTAL}.`}</p>}</>}
    <h3 className={PART}>Transactions and their rows</h3>
    <p className="m-0 mb-2 mt-1 text-note text-dim">On top is what the app read, and under it, <span className="font-mono text-[12px]">in this type</span>, what stands in the Sheet.</p>
  </>;
}

const file = ({ base, rows }: TradesAnswer) => [['Date', 'Ticker', 'Side', 'Quantity', 'Price', 'Fee', 'Currency', `Amount (${base})`, `Realized gain (${base})`, 'Broker'],
  ...rows.map(r => [r.date, r.ticker, r.action, r.shares?.value, r.price?.value, r.fee?.value, r.currency, r.amount.value, r.realized?.value, r.broker])];
