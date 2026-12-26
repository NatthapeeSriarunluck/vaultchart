// Rebalance: a target share for each company on one side, and on the other what to buy and sell to get there (docs/vaultchart/spec.md, 8.5).
// The server does the sums on targets that the owner chooses; nothing here says what they should be.
import { useDeferredValue, useEffect, useRef } from 'react';
import { Link } from '../../app/place';
import { useScope, useScoped } from '../../data/scope';
import { useSaved } from '../../data/store';
import { BTN } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { EmptyState } from '../../ds/EmptyState';
import { PAGE } from '../../ds/Section';
import type { PageProps } from '../parts';
import { Inputs } from './Inputs';
import { Result } from './Result';
import type { Targets } from './rebalance.logic';
import { useSettled } from './settled';

/** Each portfolio has targets of its own, and each currency its own amount of new money. */
export function Rebalance({ D }: PageProps) {
  const { base, p } = useScope();
  return D.holdings.length ? <Calculator key={base + p} D={D} />
    : <div className={PAGE}><EmptyState action={<Link to="/holdings/closed" className={cx(BTN, 'max-md:min-h-11 max-md:content-center')}>Open what was sold</Link>}>Nothing is held now, so there is nothing to divide.</EmptyState></div>;
}

function Calculator({ D }: PageProps) {
  const { base, p } = useScope();
  const [targets, setTargets] = useSaved<Targets>('targets.' + p, {}), [fresh, setFresh] = useSaved<number>('newMoney.' + base, 0), [buyOnly, setBuyOnly] = useSaved<boolean>('last.rebalance.buyOnly', false);
  const [asked, typing] = useSettled({ targets: JSON.stringify(targets), new: fresh, buy: buyOnly ? 1 : undefined }), { data, error, at, waiting } = useScoped('/api/plan/rebalance', asked);
  // When an answer does not come the fields stay as they are, so that what is being typed is not lost.
  const last = useRef(data), drawn = useDeferredValue(data), shown = data && drawn, busy = typing || waiting || shown !== data;      // a new answer waits for the keys that are being pressed
  useEffect(() => { if (data) last.current = data; });
  return <div className={cx(PAGE, '@container')}>
    {/* Where there is room for one column the result comes under the fields: over them it would push away the one that is being typed in. */}
    <div className="grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-10 @min-[900px]:grid-cols-[minmax(0,1fr)_330px] @min-[1060px]:grid-cols-[minmax(0,1fr)_380px]">
      <Inputs d={shown ?? last.current} stale={busy || !data} failed={!!error && !data} rows={D.holdings.length} targets={targets} setTargets={setTargets} fresh={fresh} setFresh={setFresh} buyOnly={buyOnly} setBuyOnly={setBuyOnly} />
      <div className="min-w-0 @min-[900px]:sticky @min-[900px]:top-20 @min-[900px]:self-start"><Result d={shown} error={error} at={at} busy={busy} /></div>
    </div>
  </div>;
}
