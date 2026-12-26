// Month by month: what each month of the past came to, with what the plan had asked of it under it and a mark that says whether it met that; and what the plan has for each month to come.
// Meeting the plan is no gain and missing it is no loss, so neither wears their colours: a month that met it is filled, one that did not only has an edge.
import type { CSSProperties, ReactNode } from 'react';
import { useChoice } from '../../app/place';
import type { GoalAnswer, GoalPast, GoalPoint } from '../../data/api';
import { Seg } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { Section } from '../../ds/Section';
import { Skeleton } from '../../ds/Skeleton';
import { PINNED, Strip } from '../../ds/Strip';
import { Fig } from '../../figures/Fig';
import { MONTHS } from '../../figures/format';
import { nameOf } from '../performance/income/months';
import { yearsOf } from './goal.logic';

const VIEWS = [['value', 'Value'], ['paid', 'Net invested'], ['growth', 'Total gain']] as const;
type View = typeof VIEWS[number][0];

export function Months({ g }: { g?: GoalAnswer }) {
  const [view, setView] = useChoice<View>('view'), now = g?.past.at(-1)?.month;
  return <Section title="Month by month" control={<Seg label="Figure" items={VIEWS} value={view} onChange={setView} />}
    note="What the plan asks of a month starts from how the month before really ended: a month's growth on that, and the deposit. Total gain is value less net invested.">
    {!g ? <Skeleton className="h-140" /> : <>
      <Grid g={g} view={view} name={`${VIEWS.find(([id]) => id === view)![1]}, month by month`} />
      <ul className="m-0 mt-4 flex list-none flex-wrap gap-x-6 gap-y-2 p-0 text-note text-dim">
        <li className="flex items-center gap-2"><span className={cx(TILE, 'h-6 w-7')} style={FILLED}><Sign met /></span>met the plan</li><li className="flex items-center gap-2"><span className={cx(TILE, EDGE, 'h-6 w-7')}><Sign met={false} /></span>did not meet it</li>
        {now && <li className="self-center">{nameOf(now)} is not over yet</li>}<li className="self-center">Later months are planned, all of them estimates</li></ul></>}
  </Section>;
}

const HEAD = 'px-1 py-1.5 text-center text-[12px] font-medium text-dim', SIDE = cx('pr-2 text-left align-top font-medium', PINNED), LINE = 'flex h-9 items-center';
function Grid({ g, view, name }: { g: GoalAnswer; view: View; name: string }) {
  const past = new Map(g.past.map(p => [p.month, p])), future = new Map(g.future.map(p => [p.month, p])), as = view === 'growth' ? 'gains' : 'compact';
  const cell = (month: string): ReactNode => {
    const was = past.get(month), will = future.get(month);
    return <td key={month} className="px-0.5 pt-0.5 pb-1 text-center align-top">{was ? <Was p={was} view={view} as={as} /> : will && <span className={cx(LINE, 'justify-center text-text')}><Fig id="F222" v={will[view]} as={as} toned={false} row={month} part={view} /></span>}</td>;
  };
  return <Strip name={name}>
    <table aria-label={name} className="w-full min-w-230 table-fixed border-separate border-spacing-0 text-[12px] lg:text-note">
      <thead><tr><th scope="col" className={cx(HEAD, 'w-12 px-0', PINNED)}><span className="sr-only">Year</span></th>{MONTHS.map(m => <th key={m} scope="col" className={HEAD}>{m}</th>)}</tr></thead>
      <tbody>{yearsOf(g).map(y => <tr key={y}><th scope="row" className={SIDE}><span className={cx(LINE, 'text-note text-ink')}>{y}</span>{g.past.some(p => p.month.startsWith(y)) && <span aria-hidden="true" className="block text-[12px]/5 font-normal text-dim">Plan</span>}</th>
        {MONTHS.map((_, i) => cell(`${y}-${String(i + 1).padStart(2, '0')}`))}</tr>)}</tbody>
    </table>
  </Strip>;
}

const TILE = 'flex items-center justify-center gap-1.5 rounded-[4px] text-ink', EDGE = 'shadow-[inset_0_0_0_1px_var(--color-line)]', FILLED: CSSProperties = { background: 'color-mix(in srgb, var(--color-ink) 18%, var(--color-panel))' };
function Was({ p, view, as }: { p: GoalPast; view: View; as: 'gains' | 'compact' }) {
  const met = p.met?.[view], own = (id: string, of: Pick<GoalPoint, View>, plain?: boolean) => <Fig id={id} v={of[view]} as={as} toned={false} row={p.month} part={view} className={plain ? 'whitespace-nowrap' : undefined} />;
  return <><span data-met={met === undefined ? undefined : met ? 'yes' : 'no'} className={cx(TILE, 'h-9 whitespace-nowrap', met === false && EDGE)} style={met ? FILLED : undefined}>{met !== undefined && <Sign met={met} />}{own('F223', p)}{met !== undefined && <span className="sr-only">, {met ? 'met the plan' : 'did not meet the plan'}</span>}</span>
    <span className="block text-[12px]/5 text-dim"><span className="sr-only">Plan: </span>{own('F345', p.plan, true)}</span></>;
}
/** A tick, or a cross. */
const Sign = ({ met }: { met: boolean }) => <svg viewBox="0 0 10 10" aria-hidden="true" className={cx('h-2.5 w-2.5 flex-none fill-none', met ? 'stroke-ink' : 'stroke-dim')} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={met ? 'm1 5.5 2.7 2.7L9 2' : 'm2 2 6 6m0-6-6 6'} /></svg>;
