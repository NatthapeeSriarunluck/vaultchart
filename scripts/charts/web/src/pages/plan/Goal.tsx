// Goal: where the Total gets to if a set amount goes in each month and it grows at a set rate, how far along it is, and how each month compares with that
// (docs/vaultchart/spec.md, 8.5). The server does the sums.
import type { CSSProperties } from 'react';
import type { Currency } from '../../data/api';
import { useScope, useScoped } from '../../data/scope';
import { useSaved } from '../../data/store';
import { cx } from '../../ds/cx';
import { Figure } from '../../ds/Figure';
import { PAGE, SPACED, Section } from '../../ds/Section';
import { Failed, Late } from '../late';
import type { PageProps } from '../parts';
import { nameOf } from '../performance/income/months';
import { AmountField } from './AmountField';
import { Months } from './Months';
import { FIELD, NumberField } from './NumberField';
import { Road } from './Road';
import { useSettled } from './settled';

type Plan = { monthly: number; rate: number; years: number };
/** What the plan starts from, before one is typed in. Each currency keeps its own, as 50,000 baht a month is not 50,000 dollars. */
const START: Record<Currency, Plan> = { THB: { monthly: 50000, rate: 8, years: 10 }, USD: { monthly: 1500, rate: 8, years: 10 } };

/** Each currency has a plan of its own, so a change of currency starts afresh: the other's deposit is never asked about in this one. */
export const Goal = ({ D }: PageProps) => { const { base } = useScope(); return <Planner key={base} D={D} />; };

function Planner({ D }: PageProps) {
  const { base } = useScope(), [plan, setPlan] = useSaved<Plan>('goal.' + base, START[base]), [asked, typing] = useSettled(plan), { data: g, error, at, waiting } = useScoped('/api/plan/goal', asked);
  const until = g && nameOf(g.future[g.future.length - 1].month);
  return <div className={cx(PAGE, SPACED)}>
    <div className="@container"><div className="grid grid-cols-[minmax(0,1fr)] gap-x-16 gap-y-10 @min-[860px]:grid-cols-[minmax(0,1fr)_320px]">
      <section aria-label="Your goal" aria-busy={(typing || waiting) && !error}>
        {error && (g ? <div className="mb-4"><Late error={error} at={at} /></div> : <Failed error={error} />)}
        {(g || !error) && <><Figure id="F219" label={until ? `My goal, in ${until}` : 'My goal'} v={g?.goal} as="money" size="display" scope="if the deposit goes in at the end of each month and everything grows by the return you expect" />
          <div aria-hidden="true" className="mt-8 h-2 overflow-hidden rounded-full bg-raised"><i className="block h-full rounded-full bg-ink" style={along(g?.progress.value)} /></div>
          <div className="mt-5 grid grid-cols-2 gap-x-8 max-md:gap-x-5">
            <Figure id="F218" label="Value now" v={D.summary.value} as="money" size="l" scope={D.cash ? 'every holding, and the cash' : 'every holding'} />
            <Figure id="F220" label="Progress" v={g?.progress} as="share1" size="l" scope="of the goal" />
          </div></>}
      </section>
      <Section title="Your plan" note="Kept in this browser. Each currency has a plan of its own.">
        <div className="border-b border-line">
          <label className={LINE}>Deposit each month<span className={UNIT}><AmountField data-fig="F215" step={base === 'THB' ? 1000 : 100} value={plan.monthly} onChange={monthly => setPlan({ ...plan, monthly })} className={AMOUNT} />{base}</span></label>
          <label className={LINE}>Expected return<span className={UNIT}><NumberField data-fig="F216" step={0.5} most={1000} value={plan.rate} onChange={(rate = 0) => setPlan({ ...plan, rate })} className={AMOUNT} />% a year</span></label>
          <label className={LINE}>For<span className={UNIT}><NumberField data-fig="F217" step={1} most={50} value={plan.years} onChange={(years = 0) => setPlan({ ...plan, years })} className={AMOUNT} />years</span></label>
        </div>
      </Section>
    </div></div>
    {(g || !error) && <><Road g={g} /><Months g={g} /></>}
  </div>;
}
const LINE = 'flex min-h-12 items-center justify-between gap-4 border-t border-line py-1.5 text-body text-text', UNIT = 'grid grid-cols-[auto_52px] items-center gap-2.5 text-note text-dim', AMOUNT = cx(FIELD, 'w-26');
/** The bar is as long as the progress, with something to see from the first baht on. */
const along = (v?: number | null): CSSProperties => ({ width: v ? `max(4px, ${Math.min(100, v * 100)}%)` : 0 });
