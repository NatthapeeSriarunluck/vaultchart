// What the owner sets: the new money, whether anything may be sold, and the target of each company and of the cash. What has no target of its own shares the rest.
import { memo, useCallback, useId, type ReactNode } from 'react';
import { Link } from '../../app/place';
import { holdingPath } from '../../app/routes';
import { useHidden } from '../../app/settings';
import type { Figure, PlanCash, PlanRow, RebalanceAnswer } from '../../data/api';
import { useScope } from '../../data/scope';
import { store } from '../../data/store';
import { Btn } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { Section } from '../../ds/Section';
import { Skeleton } from '../../ds/Skeleton';
import { Fig, marks } from '../../figures/Fig';
import { write } from '../../figures/format';
import { AmountField } from './AmountField';
import { FIELD, NumberField } from './NumberField';
import { CASH, equalled, listingOf, takenOf, type Targets } from './rebalance.logic';

/** `d` is the last answer there is. `stale`: it is not for what is typed now, so nothing is worked out from it. `failed`: and there will be none, unless one asks again. */
type Props = { d?: RebalanceAnswer; stale: boolean; failed: boolean; rows: number; targets: Targets; setTargets: (t: Targets) => void; fresh: number; setFresh: (v: number) => void; buyOnly: boolean; setBuyOnly: (on: boolean) => void };
export function Inputs({ d, stale, failed, rows, targets, setTargets, fresh, setFresh, buyOnly, setBuyOnly }: Props) {
  const { base, p } = useScope(), none = !Object.keys(targets).length;
  // It reads what is set now, so that it can stay the same for the rows that are not drawn again.
  const set = useCallback((id: string, v?: number) => { const now = store.get<Targets>('targets.' + p, {}), { [id]: _, ...others } = now; store.set('targets.' + p, v === undefined ? others : { ...now, [id]: v }); }, [p]);
  return <Section title="Your targets" note="Your targets are kept in this browser, for each portfolio apart. A Thai DR counts as the company behind it, so you can trade either."
    control={<div className="flex flex-wrap gap-2"><Btn aria-disabled={stale} className={PRESS} onClick={() => { if (!stale) setTargets(equalled(d!.equal, targets)); }}>Equal weights</Btn><Btn disabled={none} className={PRESS} onClick={() => setTargets({})}>Back to today's weights</Btn></div>}>
    <p className="m-0 max-w-[70ch] text-body text-text">Set a target for the holdings you care about. The others share what is left, in proportion to what they are worth now.</p>
    <div className="mt-5 flex flex-wrap items-start gap-x-8 gap-y-3 text-note text-text">
      <label className="grid grid-cols-[auto_auto] items-center gap-x-3 gap-y-1 max-md:w-full max-md:justify-between">New money to add ({base})<AmountField step={base === 'THB' ? 1000 : 100} value={fresh || ''} placeholder="0" onChange={setFresh} className={cx(FIELD, 'w-32')} /></label>
      <label className="flex min-h-8 items-center gap-2 max-md:min-h-11"><input type="checkbox" checked={buyOnly} onChange={e => setBuyOnly(e.target.checked)} className="m-0 h-4 w-4 accent-acc" />Only buy, never sell</label>
    </div>
    {/* Under the bar and not at the foot, where a phone's keyboard would lie over it. What has the focus in the list keeps clear of it. */}
    <div className="sticky top-(--bar,64px) z-2 mt-3 flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-bg py-1.5 text-body text-text max-md:top-13">
      <span>Targets add up to {d ? <Fig id="F224" v={d.targets} as="share1" className={cx('font-semibold', stale ? OLD : 'text-ink')} /> : '…'}{failed ? ' before your last change' : d && <> of <Fig id="F346" v={d.whole} as="money" className={stale ? OLD : 'text-ink'} /> <span className={cx('text-note text-dim', !d.complete && 'max-md:hidden')}>({takenOf(d)})</span></>}</span>
      {d && !d.complete && Object.keys(d.scaled).length > 0 && <Btn aria-disabled={stale} className={PRESS} onClick={() => { if (!stale) setTargets(d.scaled); }}>Bring them to 100%</Btn>}
    </div>
    <div data-main className="[&_:is(tr,a,input,button)]:scroll-mt-14 max-md:[&_:is(tr,a,input,button)]:scroll-mt-28">{d ? <List d={d} targets={targets} set={set} /> : <div aria-busy="true" className="grid gap-px pt-8">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-11 max-md:h-20" />)}</div>}</div>
  </Section>;
}
const PRESS = 'disabled:opacity-40 aria-disabled:opacity-40 max-md:min-h-11';
/** The colour of a sum that is not that of what is typed. An answer that is here soon changes nothing before it. */
const OLD = 'text-dim transition-colors delay-300';

const HEAD = 'py-1.5 pl-4 text-right font-medium', CELL = 'h-11 whitespace-nowrap pl-4 text-right max-md:h-auto max-md:pl-0';
/** On a phone each one is a card of two lines: the name and its target, and under them what it is now. */
const ROW = 'border-b border-line max-md:grid max-md:grid-cols-[auto_auto_minmax(0,1fr)] max-md:items-center max-md:gap-x-3 max-md:gap-y-1 max-md:py-3';
const NAMED = 'text-left font-normal max-md:col-span-2', SMALL = 'text-[12px] text-dim md:hidden';

type SetTarget = (id: string, v?: number) => void;
function List({ d, targets, set }: { d: RebalanceAnswer; targets: Targets; set: SetTarget }) {
  const cash = useId(), [hidden] = useHidden();
  return <table aria-label="Your targets" className="w-full border-collapse text-table max-md:block">
    <thead className="max-md:hidden"><tr className="border-b border-line text-[12px] text-dim"><th scope="col" className="py-1.5 text-left font-medium">Holding</th><th scope="col" className={HEAD}>Value</th><th scope="col" className={HEAD}>Now</th><th scope="col" className={cx(HEAD, 'pr-28')}>Target</th><th scope="col" className={HEAD}>Gap</th></tr></thead>
    <tbody className="max-md:block">{d.rows.map(r => <Row key={r.id} r={r} typed={targets[r.id]} set={set} hidden={hidden} />)}</tbody>
    {d.cash && <tfoot className="max-md:block"><tr className={ROW}>
      <th scope="row" className={NAMED}><label htmlFor={cash} className="font-semibold text-ink">Cash to keep</label></th>
      <Now {...cashNow(d.cash)} />
      <td className={TARGET}><Target id={cash} v={d.cash.target} fig="F343" name="Cash to keep (%)" typed={targets[CASH]} set={v => set(CASH, v)} /></td><td /></tr></tfoot>}
  </table>;
}
/** One holding. A key in the field of another one does not draw it again; hiding the amounts does (`hidden`). */
const Row = memo(function Row({ r, typed, set }: { r: PlanRow; typed?: number; set: SetTarget; hidden: boolean }) {
  return <tr className={cx(ROW, 'cursor-pointer hover:bg-raised')}>
    <th scope="row" className={NAMED}><Link to={holdingPath(listingOf(r))} data-holding={listingOf(r)} data-fig="F227" data-row={r.id} className="font-semibold text-ink no-underline hover:text-acc">{r.id}</Link></th>
    <Now value={<Fig id="F228" v={r.value} as="money" row={r.id} />} share={<Fig id="F229" v={r.now} as="share1" row={r.id} />} />
    <td className={TARGET}><Target v={r.target} fig="F230" row={r.id} name={`Target for ${r.id}`} typed={typed} set={v => set(r.id, v)} /></td>
    <Gap r={r} /></tr>;
});
const cashNow = ({ value, now }: PlanCash) => ({ value: <Fig id="F342" v={value} as="money" part="amount" />, share: <Fig id="F342" v={now} as="share1" part="pct" /> });
const Now = ({ value, share }: { value: ReactNode; share: ReactNode }) => <><td className={CELL}><span className="text-ink">{value}</span></td><td className={CELL}>{share}<span className={SMALL}> now</span></td></>;
const Gap = ({ r }: { r: PlanRow }) => <td className={CELL}><span className={SMALL}>gap </span><Fig id="F231" v={r.gap} as="points1" toned={false} row={r.id} /></td>;

const TARGET = cx(CELL, 'max-md:col-start-3 max-md:row-start-1');
function Target({ id, fig, v, row, name, typed, set }: { id?: string; fig: string; v: Figure; row?: string; name: string; typed?: number; set: (v?: number) => void }) {
  const { base } = useScope();
  return <span className="inline-flex items-center gap-2">
    <NumberField id={id} {...marks(fig, v, 'share1', { row })} aria-label={name} most={100} step={0.5} value={typed === undefined ? write(v.value ?? 0, 'share1', base).slice(0, -1) : +typed.toFixed(2)} onChange={set} className={cx(FIELD, 'w-18', typed === undefined ? 'text-dim!' : 'font-semibold')} /><span className="text-dim">%</span>
    <span className="w-24 text-left text-[12px] text-dim">{typed === undefined ? 'shares the rest' : <button type="button" onClick={() => set()} aria-label={`Clear: ${name}`} title="Let it share the rest again" className="-ml-1.5 min-h-6 rounded-control px-1.5 text-acc hover:bg-raised max-md:min-h-11 max-md:min-w-11">Clear</button>}</span></span>;
}
