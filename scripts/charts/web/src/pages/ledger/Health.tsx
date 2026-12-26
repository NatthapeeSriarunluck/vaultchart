// Data health: what is wrong with the data and what to do about it, when each source was last read, and the check of the Sheet against Webull (docs/vaultchart/spec.md, 8.5).
import type { ReactNode } from 'react';
import { Sign, moment } from '../../app/Controls';
import { Link } from '../../app/place';
import { TOTAL } from '../../app/routes';
import type { HealthItem, HealthSource } from '../../data/api';
import { useAnswer } from '../../data/client';
import { Popover } from '../../ds/Popover';
import { PAGE, SPACED, Section } from '../../ds/Section';
import { Skeleton } from '../../ds/Skeleton';
import { Table, type Col } from '../../ds/Table';
import { cx } from '../../ds/cx';
import { inWords } from '../../figures/format';
import { Failed, Late } from '../late';
import { WebullCheck } from './WebullCheck';

export function Health() {
  const { data, error, at } = useAnswer('/api/health', {}), items = data?.items ?? [], wrong = items.filter(i => i.level === 'problem'), notes = items.filter(i => i.level !== 'problem');
  return <div className={cx(PAGE, SPACED)}>
    {error && (data ? <Late error={error} at={at} /> : <Failed error={error} />)}
    {data ? <>
      <Section title="About your data" scope={[wrong.length > 0 && `${wrong.length} to put right`, notes.length > 0 && `${notes.length} to know`].filter(Boolean).join(', ')}>
        {items.length ? <ul className="m-0 list-none border-t border-line p-0">{[...wrong, ...notes].map(item => <Item key={item.id} item={item} />)}</ul> : <p className="m-0 text-body text-text">{data.sources.some(failed) ? 'Nothing is wrong with the rows and prices. A source below could not be read.' : 'Nothing is missing, old or left out.'}</p>}
      </Section>
      <Section title="Where the figures come from"><Table name="Where the figures come from" cols={SOURCES} rows={[...data.sources.filter(failed), ...data.sources.filter(s => !failed(s))]} rowKey={s => s.id} usual="" /></Section>
    </> : !error && <div aria-busy="true" className="grid gap-3"><Skeleton className="mb-3 h-7 w-48" />{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-16" />)}</div>}
    {(data || error) && <WebullCheck />}{/* not before: what comes in above would push it down */}
  </div>;
}

const rows = <Link to={`/ledger?p=${TOTAL}&view=sheet`} className="flex w-fit items-center text-acc no-underline hover:underline max-md:min-h-11">Open the rows of the Sheet</Link>;
/** What to do about each thing that scripts/charts/health.py can say. */
const TO_DO: Record<string, ReactNode> = {
  stale: 'It is tried again every five minutes.',
  sheet: 'Check that the Sheet is still shared with anyone who has its link, then press Read the Sheet again, beside the dot at the top.',
  no_price: 'Check how the ticker is spelled in the Sheet. If it is right, its price source has no price for it.',
  late: 'Nothing to do. It is read again by itself, at most a minute later.',
  old_price: 'Nothing to do if its market was closed. If it stays, check the ticker in the Sheet.',
  unmatched: <>Add the missing purchase to the Sheet, or correct the sale. {rows}</>,
  skipped: <>Correct the row in the Sheet. {rows}</>,
  currencies: 'If that is a typing mistake, correct the currency of its rows in the Sheet.',
  portfolios: 'The tab needs the headings Ticker and Portfolio, and its link has to be set up for the app.',
  portfolio_rows: 'Correct these rows in the portfolios tab of the Sheet.',
  not_assigned: 'To put it in another portfolio, add its ticker to the portfolios tab of the Sheet.',
  webull: 'It is tried again every five minutes. If this stays, the app has no access to Webull.',
};
function Item({ item }: { item: HealthItem }) {
  const bad = item.level === 'problem';
  return <li className="grid grid-cols-[10px_minmax(0,1fr)] gap-x-3 gap-y-1 border-b border-line py-4 md:grid-cols-[10px_minmax(0,1fr)_minmax(0,24rem)]">
    <span className="flex h-6 items-center"><Sign bad={bad} /><span className="sr-only">{bad ? 'To put right:' : 'To know:'}</span></span>
    <div data-fig="F353" data-row={item.id}><h3 className="m-0 text-body font-medium text-ink">{item.title}</h3>{item.lines.map(line => <p key={line} className="m-0 text-note text-text">{inWords(line)}</p>)}</div>
    {TO_DO[item.id] && <p className="m-0 text-note text-dim max-md:col-start-2 md:pt-0.5 md:pl-8">{TO_DO[item.id]}</p>}
  </li>;
}

const failed = (s: HealthSource) => s.ok === false;
/** Nothing is known of a source that is not set up, and then it says why. One that had nothing to be read for says nothing. */
const state = (s: HealthSource) => s.ok ? 'Read' : failed(s) ? 'Failed' : s.detail ? 'Not set up' : 'Not read';
const SOURCES: Col<HealthSource>[] = [
  { top: { k: 'name', label: 'Source' }, text: true, draw: s => <span className="text-ink">{s.name}</span> },
  { top: { k: 'state', label: 'State' }, text: true, draw: s => <><span data-fig="F355" data-row={s.id} className="inline-flex items-center gap-2 text-ink">{failed(s) && <Sign bad />}{state(s)}</span>{s.detail && <span className="block text-[12px]/4 text-dim">{inWords(s.detail)}</span>}</> },
  { top: { k: 'at', label: 'Last read' }, draw: s => s.at ? <span data-fig="F354" data-row={s.id} className="text-ink">{moment(s.at * 1000)}</span> : <Popover label="Why there is no time" className="max-md:-my-3" content="No time is on record for it."><span className="text-dim">—</span></Popover> },
];
