// Decisions: purchases and sales beside what the journal records (docs/vaultchart/spec.md, 8.5). Only what was written down: nothing is made up for the time before.
import { useMemo, useState } from 'react';
import { Link, useChoice } from '../../app/place';
import { TOTAL } from '../../app/routes';
import type { Decision, DecisionsAnswer, Period } from '../../data/api';
import { useAnswer } from '../../data/client';
import { PERIOD_ITEMS, PERIOD_NAME } from '../../data/periods';
import { ScopeContext, useScope } from '../../data/scope';
import { EmptyState } from '../../ds/EmptyState';
import { Old } from '../../ds/Old';
import { PAGE } from '../../ds/Section';
import { Skeleton } from '../../ds/Skeleton';
import { told } from '../../figures/format';
import { BTN, Btn, Seg } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { Failed, Late } from '../late';
import type { PageProps } from '../parts';
import { DecisionList } from './DecisionList';
import { Timeline } from './Timeline';
import { spanOf } from './decisions.logic';

/** The answer is always about the Total, and its amounts keep the currency they came in until the next ones are here. */
export function Decisions({ D }: PageProps) {
  const { base, basis } = useScope(), { data: A, error, at, saved } = useAnswer('/api/decisions', { base, basis }), shown = A?.base ?? base, scope = useMemo(() => ({ base: shown, basis, p: TOTAL }), [shown, basis]);
  return <div className={cx(PAGE, 'gap-6')}><ScopeContext value={scope}>
    {error && (A ? <Late error={error} at={at} /> : <Failed error={error} />)}
    {A ? <Old at={saved ? at : 0} late={!!error} className="grid grid-cols-[minmax(0,1fr)] gap-6"><Decided A={A} D={D} /></Old> : !error && <div aria-busy="true" className="grid gap-6"><Skeleton className="h-7.5 max-md:h-24" /><Skeleton className="h-73 max-md:hidden" />{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10 max-md:h-16" />)}</div>}
  </ScopeContext></div>;
}

function Decided({ A, D }: { A: DecisionsAnswer; D: PageProps['D'] }) {
  const [period, setPeriod] = useChoice<Period>('r'), [chosen, choose] = useState<{ id: string }>(), start = period === 'ALL' ? undefined : D.periods.find(p => p.id === period)?.start;
  const span = useMemo(() => spanOf(A, start), [A, start]), begins = A.first && span.from < A.first ? A.first : undefined;
  if (!A.items.length) return <EmptyState action={<Link to="/ledger" className={cx(BTN, 'max-md:min-h-11')}>Open the transactions</Link>}>{A.available ? 'No decisions recorded yet.' : `Nothing has been bought or sold yet, and ${told(A.reason)}.`}</EmptyState>;
  return <>
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <p className="m-0 max-w-[70ch] text-note text-dim">{A.available ? 'What was bought and sold in every portfolio, beside what the journal says was thought about it.'
        : <span className="text-text">{told(A.reason[0].toUpperCase() + A.reason.slice(1))}, so only purchases and sales are here. What was thought about them is not known.</span>}</p>
      <Seg label="Period" items={PERIOD_ITEMS} value={period} onChange={p => { choose(undefined); setPeriod(p); }} /></div>
    {!span.items.length ? <EmptyState action={<Btn onClick={() => setPeriod('ALL')}>Show all time</Btn>}>Nothing was bought, sold or written down in this period: {PERIOD_NAME[period].toLowerCase()}.</EmptyState> : <>
      <Timeline A={A} span={span} show={(d: Decision) => choose({ id: d.id })} />
      <DecisionList items={span.items} begins={begins} shown={chosen} /></>}
  </>;
}
