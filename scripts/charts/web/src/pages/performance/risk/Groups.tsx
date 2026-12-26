// The three groups of measures for the chosen period, each with the S&P 500's own under it, and the best and the worst day.
import type { ReactNode } from 'react';
import type { Figure as Figures, Period, Risk } from '../../../data/api';
import { PERIOD_NAME } from '../../../data/periods';
import { Figure } from '../../../ds/Figure';
import { Section } from '../../../ds/Section';
import { Fig } from '../../../figures/Fig';
import { dated, type Style } from '../../../figures/format';
import type { PageProps } from '../../parts';
import { LARGE, figureOf, indexOf } from './measures';
import { reason, shared } from './reasons';

const GRID = 'grid grid-cols-4 gap-x-8 max-lg:grid-cols-2 max-lg:gap-y-0 max-lg:[&>:nth-child(n+3)]:mt-7 max-md:gap-x-5';
/** The first or the last day of a fall. */
const Day = ({ on, part, period }: { on: string; part: 'from' | 'to'; period?: Period }) => <span data-fig="F193" data-raw={on} data-part={part} data-period={period} className="whitespace-nowrap">{dated(on)}</span>;
const Spy = ({ children }: { children: ReactNode }) => <span className="block">S&P 500 <span className="ml-0.5 text-text">{children}</span></span>;
const left = (risk: Risk) => shared(LARGE.flatMap(g => g.measures).map(m => [m.name, figureOf(m, risk)]));

/** A large figure has one decimal. The table over every period has both. */
const large = (as: Style): Style => as === 'pct' ? 'pct1' : as === 'share' ? 'share1' : as;

/** Beside the choice of the period: why several measures have no figure in it, said once. */
export const Left = ({ risk }: { risk: Risk }) => <>{left(risk).map(s => <p key={s.reason} role="status" className="m-0 max-w-[84ch] text-note text-text"><span aria-hidden="true" className="mr-2 text-dim">—</span>{s.names.join(', ')}: {s.reason}</p>)}</>;

export function Groups({ D, period, risk }: PageProps & { period: Period; risk: Risk }) {
  const said = left(risk), index = risk.index, quiet = (v: Figures) => said.some(s => s.reason === reason(v)) ? { value: null, period: v.period } : v;      // its reason stands beside the choice of the period
  return <>
    {LARGE.map(g => <Section key={g.title} title={g.title} scope={`${g.scope} · ${PERIOD_NAME[period].toLowerCase()}`}>
      <div className={GRID}>{g.measures.map(m => {
        const v = figureOf(m, risk), of = indexOf(m, risk), fell = m.of === 'fall' && risk.fall_day !== '';
        return <Figure key={m.id} id={m.id} label={m.name} v={quiet(v)} as={large(m.as)} toned={false} size="l" scope={<>
          {of?.value != null && <Spy><Fig id={m.id} v={of} as={large(m.as)} toned={false} bench="SPY" />{m.of === 'fall' && index.fall_day !== '' && <> in <Fig id="F049" v={index.fall_days} as="days" bench="SPY" /></>}</Spy>}
          {fell ? <><Fig id="F049" v={risk.fall_days} as="days" />, from <Day on={risk.fall_from} part="from" period={period} /> to <Day on={risk.fall_day} part="to" period={period} /></> : m.says}</>} />; })}</div>
      {g.title === 'Pain' && <Whole D={D} period={period} />}
      {g.title === 'Exposure' && <Days days={risk.days} index={index.days} />}
    </Section>)}
  </>;
}

/** What does not follow the chosen period: the deepest fall since the first trade, and the highest value there has been. */
export function Whole({ D, period }: PageProps & { period: Period }) {
  const { falls: f, summary: s } = D;
  return <div className="mt-7 grid gap-1 border-t border-line pt-4 text-note text-dim">
    {period !== 'ALL' && f.investments.value !== null && <p className="m-0">Since the first trade: deepest fall <Fig id="F050" v={f.investments} as="pct" toned={false} className="text-ink" />
      {f.investments_from && <>, <Fig id="F049" v={f.investments_days} as="days" className="text-ink" /> from <Day on={f.investments_from} part="from" /> to <Day on={f.investments_to} part="to" /></>}. Now <Fig id="F047" v={f.investments_now} as="pct" toned={false} className="text-ink" /> from the high.</p>}
    <p className="m-0">Highest value of the portfolio: <Fig id="F045" v={s.highest} as="money" className="text-ink" /> since the first trade, <Fig id="F046" v={s.highest_1y} as="money" className="text-ink" /> in the last year.</p>
  </div>;
}

function Days({ days: { best, worst, up }, index }: { days: Risk['days']; index: Risk['days'] }) {
  if (best.pct.value === null) return null;      // its period is withheld, which is said already
  const day = (id: string, name: string, d: typeof best, of: typeof best) => <Figure id={id} label={name} v={d.pct} as="pct" toned={false} scope={<>{of.pct.value !== null && <Spy><Fig id={id} v={of.pct} as="pct" toned={false} bench="SPY" /></Spy>}{d.day && dated(d.day)}</>} />;
  return <div className="mt-7 grid grid-cols-4 gap-x-8 gap-y-4 border-t border-line pt-5 max-lg:grid-cols-1">
    <div><h3 className="m-0 text-body font-medium text-ink">Daily moves</h3><p className="m-0 text-note text-dim">One day at a time</p></div>
    <div className="col-span-3 grid grid-cols-3 gap-x-8 max-lg:col-span-1 max-md:grid-cols-2 max-md:gap-x-5 max-md:[&>:nth-child(3)]:mt-7">{day('F196', 'Best day', best, index.best)}{day('F197', 'Worst day', worst, index.worst)}
    <Figure id="F199" label="Days that ended up" v={up} as="share0" scope={<>{index.up.value !== null && <Spy><Fig id="F199" v={index.up} as="share0" bench="SPY" /></Spy>}Of the days on which it moved</>} /></div>
  </div>;
}
