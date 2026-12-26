// Reviews: everything that needs something done, what is new since the last review, and what holds all the time (docs/vaultchart/spec.md, 8.5).
import { useEffect } from 'react';
import { prepare, useSavedAnswer } from '../../data/client';
import { useScope } from '../../data/scope';
import { Skeleton } from '../../ds/Skeleton';
import { cx } from '../../ds/cx';
import type { PageProps } from '../parts';
import { Attention } from '../home/Attention';
import { PAGE, Reviewed, SPACED } from './parts';
import { Since } from './Since';
import { Standing } from './Standing';

/** How long the list of what needs attention is, nobody knows before it is here, and the one that was kept may be shorter. So what stands under it waits for it. */
export function Queue({ D }: PageProps) {
  const { data, saved, error } = useSavedAnswer('/api/attention', {}), { base, basis } = useScope();
  useEffect(() => { prepare('/api/reviews', { base, basis }); }, [base, basis]);
  return <div className={cx(PAGE, SPACED)}>
    <Attention all />
    {(data && !saved || error) && <Reviewed waiting={<><Skeleton className="h-64 max-md:h-80" /><Skeleton className="h-96" /></>}>{R => <><Since R={R} D={D} /><Standing R={R} /></>}</Reviewed>}
  </div>;
}
