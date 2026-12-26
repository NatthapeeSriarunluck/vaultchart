// Every holding and what its memo says (docs/vaultchart/spec.md, 8.5): one row each, or the claims to read one after another.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useChoice } from '../../app/place';
import { useAnswer } from '../../data/client';
import { saveCopy } from '../../data/keep';
import { readCopy } from '../../data/saved';
import { EmptyState } from '../../ds/EmptyState';
import { Old } from '../../ds/Old';
import { Skeleton } from '../../ds/Skeleton';
import { arrange } from '../../arrange';
import { dated } from '../../figures/format';
import { BTN, Seg } from '../../ds/Button';
import { cx } from '../../ds/cx';
import type { PageProps } from '../parts';
import { Claims } from './Claims';
import { grouped, rank } from './lines';
import { Failed, Late, PAGE } from './parts';
import { Rows, Soon, USUAL, type Listed } from './Rows';

/** Which holdings stood here the last time, in the order they had, and how high each line was in a window of that width. Nothing of what their memos say is kept, nor what a group was called. */
type List = { wide: number; top: number; groups: Listed[][] };
const LIST = '/own/memos';
const VIEWS = [['rows', 'Rows'], ['claims', 'Claims']] as const;

export function Every(_: PageProps) {
  const { data: M, error, at } = useAnswer('/api/memos', {}), [view, setView] = useChoice<typeof VIEWS[number][0]>('view'), [sort] = useChoice('sort');
  const groups = useMemo(() => M?.available ? grouped(M) : [], [M]), last = useMemo(() => M ? undefined : readCopy(LIST), [M]), list = last?.data as List | undefined, box = useRef<HTMLDivElement>(null);
  const usual = view === 'rows' && (!sort || sort === USUAL), listed = !M && !error && usual && !!list, [fits, setFits] = useState(true);
  useLayoutEffect(() => { if (listed) setFits(list!.wide === box.current?.offsetWidth); }, [listed, list]);      // before it is painted
  useEffect(() => {
    const page = box.current, rows = page?.querySelectorAll<HTMLElement>('tr[data-line]');
    if (!groups.length || !usual || !rows?.length) return;
    let i = 0;
    const said: List = { wide: page!.offsetWidth, top: page!.querySelector<HTMLElement>('[data-top]')!.offsetHeight, groups: groups.map(([, of]) => arrange(of, rank).map(({ id, tickers, name, memo }) => ({ id, tickers, name, memo: !!memo, high: rows[i++].offsetHeight }))) };
    saveCopy(LIST, JSON.stringify(said), Date.now());
  }, [groups, usual]);
  const top = (file: ReactNode, height?: number) => <div data-top style={{ height }} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2"><p className="m-0 text-note text-dim">{file}Weights are shares of the Total.</p><Seg label="View" items={VIEWS} value={view} onChange={setView} /></div>;
  if (listed && fits) return <div ref={box} className={PAGE}><Old at={last!.at} className="grid grid-cols-[minmax(0,1fr)] gap-4">{top(<><span className="vc-soon w-[18ch]">—</span> </>, list!.top)}<Soon groups={list!.groups} /></Old></div>;
  if (!M) return <div className={PAGE}>{error ? <Failed error={error} /> : <div aria-busy="true" className="grid gap-3"><Skeleton className="mb-3 h-7.5 max-md:h-11" />{Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className="h-10 max-md:h-28" />)}</div>}</div>;
  return <div ref={box} className={cx(PAGE, 'gap-4')}>
    {error && <Late error={error} at={at} />}
    {!M.available ? <EmptyState action={<Link to="/holdings" className={cx(BTN, 'max-md:min-h-11')}>Open Holdings</Link>}>The memos could not be read ({M.reason}), so it is not known which holdings need attention.</EmptyState>
      : !groups.length ? <EmptyState action={<Link to="/ledger" className={cx(BTN, 'max-md:min-h-11')}>Open the transactions</Link>}>Nothing is held now.</EmptyState> : <>
        {top(M.as_of && <>Memo file of {dated(M.as_of)}{M.old && <span className="text-text">, too old for an all-clear</span>}. </>)}
        {view === 'claims' ? <Claims groups={groups} /> : <Rows groups={groups} today={M.today} />}</>}
  </div>;
}
