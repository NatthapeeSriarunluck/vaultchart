// Every holding and what its memo says (docs/vaultchart/spec.md, 8.5): one row each, or the claims to read one after another.
import { Link, useChoice } from '../../app/place';
import { useAnswer } from '../../data/client';
import { EmptyState } from '../../ds/EmptyState';
import { Skeleton } from '../../ds/Skeleton';
import { dated } from '../../figures/format';
import { BTN, Seg } from '../../ds/Button';
import { cx } from '../../ds/cx';
import type { PageProps } from '../parts';
import { Claims } from './Claims';
import { grouped } from './lines';
import { Failed, Late, PAGE } from './parts';
import { Rows } from './Rows';

const VIEWS = [['rows', 'Rows'], ['claims', 'Claims']] as const;

export function Every(_: PageProps) {
  const { data: M, error, at } = useAnswer('/api/memos', {}), [view, setView] = useChoice<typeof VIEWS[number][0]>('view');
  if (!M) return <div className={PAGE}>{error ? <Failed error={error} /> : <div aria-busy="true" className="grid gap-3"><Skeleton className="mb-3 h-7.5 max-md:h-11" />{Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className="h-10 max-md:h-28" />)}</div>}</div>;
  const groups = grouped(M);
  return <div className={cx(PAGE, 'gap-4')}>
    {error && <Late error={error} at={at} />}
    {!M.available ? <EmptyState action={<Link to="/holdings" className={cx(BTN, 'max-md:min-h-11')}>Open Holdings</Link>}>The memos could not be read ({M.reason}), so it is not known which holdings need attention.</EmptyState>
      : !groups.length ? <EmptyState action={<Link to="/ledger" className={cx(BTN, 'max-md:min-h-11')}>Open the transactions</Link>}>Nothing is held now.</EmptyState> : <>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <p className="m-0 text-note text-dim">{M.as_of && <>Memo file of {dated(M.as_of)}{M.old && <span className="text-text">, too old for an all-clear</span>}. </>}Weights are shares of the Total.</p>
          <Seg label="View" items={VIEWS} value={view} onChange={setView} /></div>
        {view === 'claims' ? <Claims groups={groups} /> : <Rows groups={groups} today={M.today} />}</>}
  </div>;
}
