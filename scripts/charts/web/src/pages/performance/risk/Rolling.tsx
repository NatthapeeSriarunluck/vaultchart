// One measure over time, chosen over the chart: the fall from the high day by day, or a measure of the thirty days before each day.
import { useChoice } from '../../../app/place';
import type { Period, SeriesAnswer, SeriesKind } from '../../../data/api';
import { SeriesPlot } from '../../../charts/SeriesPlot';
import type { Shown } from '../../../charts/SeriesChart';
import { PERIOD_NAME } from '../../../data/periods';
import { Section } from '../../../ds/Section';
import { dated, pct, write, type Style } from '../../../figures/format';
import { Seg } from '../../../ds/Button';

const KINDS = [['investments_fall', 'Below the high'], ['volatility', 'Volatility'], ['sharpe', 'Sharpe'], ['sortino', 'Sortino'], ['beta', 'Beta'], ['alpha', 'Alpha']] as const satisfies readonly (readonly [SeriesKind, string])[];
type Kind = typeof KINDS[number][0];
const share = (v: number, step: number) => pct(v, step < 0.00095 ? 2 : step < 0.0095 ? 1 : 0).replace('+', ''), change = (v: number, step: number) => pct(v, step < 0.00095 ? 2 : step < 0.0095 ? 1 : 0), ratio = (v: number, step: number) => (v || 0).toFixed(step < 0.095 ? 2 : 1).replace('-', '−');
/** From one day to another: where the line begins, its lowest and highest, and where it ends. */
const told = (name: string, as: Style) => (a: SeriesAnswer) => {
  const line = a.lines.find(l => l.id === 'me')?.values ?? [], seen = line.filter(v => v != null), say = (v: number) => write(v, as, a.base);
  return seen.length ? `${name}, from ${dated(a.dates[0])} to ${dated(a.dates[a.dates.length - 1])}: between ${say(Math.min(...seen))} and ${say(Math.max(...seen))}, now ${say(seen[seen.length - 1])}.` : `${name}: nothing to show.`;
};
const chart = (name: string, as: Style, axis: Shown['axis'], zero?: boolean): Omit<Shown, 'fig'> => ({ name, show: { me: { role: 'me', name } }, as, axis, zero, summary: told(name, as) });
const LOOKS: Record<Kind, Omit<Shown, 'fig'>> = {
  investments_fall: chart('Below the high', 'pct', change, true),
  volatility: chart('Volatility over 30 days', 'share', share, true), sharpe: chart('Sharpe ratio over 30 days', 'ratio', ratio, true), sortino: chart('Sortino ratio over 30 days', 'ratio', ratio, true),
  beta: chart('Beta over 30 days', 'ratio', ratio, true), alpha: chart('Alpha over 30 days', 'pct', change, true),
};

/** `bare`: the history is too short for a measure of thirty days, so there is only the reason. */
export function Rolling({ period, bare }: { period: Period; bare: boolean }) {
  const [kind, setKind] = useChoice<Kind>('view'), fall = kind === 'investments_fall';
  return <Section title="Over time" control={<Seg label="Chart" items={KINDS} value={kind} onChange={setKind} />} note={fall ? `How far the investments stood below their highest point since the start of the period, day by day: ${PERIOD_NAME[period].toLowerCase()}. Money put in or taken out is no part of it.`
    : `Each day stands for the thirty days before it, so the line swings far more than the figure of a whole period does.${kind === 'beta' ? '' : ' It is written as for a year.'}`}>
    <SeriesPlot kind={kind} period={period} others={bare ? [] : KINDS.map(([kind]) => ({ kind }))} fig="F183" {...LOOKS[kind]} className={bare && !fall ? 'h-28' : undefined} />
  </Section>;
}
