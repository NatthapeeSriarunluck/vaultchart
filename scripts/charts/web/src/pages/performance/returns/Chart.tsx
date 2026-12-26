// The chart of the page: the return beside the benchmarks, the gain, the cash, or how far the investments stand below their high.
import { useMemo } from 'react';
import { useChoice } from '../../../app/place';
import { TOTAL } from '../../../app/routes';
import { BOX } from '../../../charts/SeriesChart';
import { SeriesPlot, type SeriesPlotProps } from '../../../charts/SeriesPlot';
import { finer, type Role } from '../../../charts/scale';
import type { Currency, Method, SeriesAnswer } from '../../../data/api';
import { METHOD_ITEMS, PERIOD_NAME } from '../../../data/periods';
import { useScope, useScoped } from '../../../data/scope';
import { Section } from '../../../ds/Section';
import { dated, formats, pct, write, type Style } from '../../../figures/format';
import { Seg } from '../../../ds/Button';
import type { Indexes } from '../Benchmarks';
import { methodName, whose } from './words';
import type { ReturnsPart } from './part';

type Mode = 'return' | 'gain' | 'cash' | 'investments_fall';
const MODES = [['return', 'Return'], ['gain', 'Gain'], ['cash', 'Cash'], ['investments_fall', 'Below the high']] as const satisfies readonly (readonly [Mode, string])[];
const NAMES: Record<Exclude<Mode, 'return'>, string> = { gain: 'Total gain', cash: 'Cash', investments_fall: 'Below the high' };
/** `indexes`: whether any stands in the chart. `total`: whether it is of the Total, which has the cash as well. */
const NOTES: Partial<Record<Mode, (method: Method, indexes: boolean, total: boolean) => string>> = {
  return: (method, indexes) => [indexes && (method === 'time' ? 'What each index did by itself. Money moving in or out counts for neither.' : 'Each index is given the same money, in and out on the same days.'),
    method === 'money' && 'The chart has the return over the whole stretch, and the table over it a rate a year from one year on.'].filter(Boolean).join(' '),
  gain: (_, __, total) => total ? 'The value less the money put in, since the start of the period: gains that are realized, gains that are not, dividends and interest, and what exchange rates did to the cash, less the fees of the account.'
    : 'What the investments brought since the start of the period, after fees: gains that are realized, gains that are not, and recorded dividends.',
  investments_fall: () => 'How far the investments stand below their highest point since the start of the period, whatever money moved in or out.',
};

const last = (a: SeriesAnswer, id: string, as: Style) => { const v = a.lines.find(l => l.id === id)?.values.at(-1); return v == null ? 'not known' : write(v, as, a.base); };
const span = (a: SeriesAnswer) => `From ${dated(a.dates[0] ?? a.as_of)} to ${dated(a.dates.at(-1) ?? a.as_of)}`;
const share = (v: number, step: number) => pct(v, step < 0.00095 ? 2 : step < 0.0095 ? 1 : 0);

type Kind = Pick<SeriesPlotProps, 'fig' | 'name' | 'show' | 'as' | 'axis' | 'summary' | 'zero'>;
const charts = (who: string, base: Currency, method: Method, named: Indexes['named']): Record<Mode, Kind> => {
  const one = (id: string, mode: keyof typeof NAMES) => ({ name: NAMES[mode], show: { [id]: { role: 'me' as Role, name: NAMES[mode] } } }), money = (v: number, step: number) => finer(formats(base).compact(v), v, step), way = methodName(method);
  return {
    return: { fig: 'F161', name: way, as: 'pct', axis: share, zero: true, show: { me: { role: 'me', name: who }, ...Object.fromEntries(named.map(i => [i.id, { role: 'index' as Role, name: i.name }])) },
      summary: a => `${span(a)}, ${way.toLowerCase()}: ${[`${who} ${last(a, 'me', 'pct')}`, ...named.map(i => `${i.name} ${last(a, i.id, 'pct')}`)].join(', ')}.` },
    gain: { ...one('me', 'gain'), fig: 'F014', as: 'gain', axis: money, zero: true, summary: a => `${span(a)} the total gain is ${last(a, 'me', 'gain')}.` },
    cash: { ...one('cash', 'cash'), fig: 'F015', as: 'money', axis: money, summary: a => `${span(a)}. The cash is ${last(a, 'cash', 'money')} at the end.` },
    investments_fall: { ...one('me', 'investments_fall'), fig: 'F016', as: 'pct', axis: share, zero: true, summary: a => `${span(a)}. At the end the investments are ${last(a, 'me', 'pct')} from their highest point.` },
  };
};

/** `shade`: the first day of the period that is pointed at in the table over it. */
export function Chart({ main, I: { named, bm }, period, method, shade }: ReturnsPart & { shade?: string }) {
  const { base } = useScope(), [asked, setMode] = useChoice<Mode>('view'), modes = MODES.filter(([id]) => id !== 'cash' || main.cash), mode = modes.some(([id]) => id === asked) ? asked : 'return', who = whose(main);
  const kind = useMemo(() => charts(who, base, method, named), [who, base, method, named])[mode], q = { kind: mode, r: period, m: mode === 'return' ? method : undefined, bm: mode === 'return' ? bm : undefined };
  const others = [...METHOD_ITEMS.map(([m]) => ({ kind: 'return' as const, method: m, bm })), ...modes.filter(([id]) => id !== 'return').map(([id]) => ({ kind: id }))];
  // The heading names the chart that is drawn, which is the one before while this one is on its way.
  const { data: a } = useScoped('/api/series', q), on = { mode: a ? MODES.find(([id]) => id === a.kind)![0] : mode, period: a?.period ?? period, method: a?.method ?? method };
  return <Section title="Day by day" scope={`${on.mode === 'return' ? methodName(on.method) : NAMES[on.mode]}, ${PERIOD_NAME[on.period].toLowerCase()}`} control={<Seg label="Chart" items={modes} value={mode} onChange={setMode} />} note={NOTES[on.mode]?.(on.method, named.length > 0, main.portfolio === TOTAL) || undefined}>
    <SeriesPlot {...kind} kind={mode} period={period} method={q.m} bm={q.bm} others={others} shade={shade} className={BOX} /></Section>;
}
