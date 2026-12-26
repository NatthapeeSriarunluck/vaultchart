// The chart of the first four slides (docs/vaultchart/spec.md, 8.6): the line of the year is drawn once, the index joins it, its end comes apart into the parts
// of the year, and then the chart goes near to the deepest fall. It stays the same drawing, so it is seen where each picture comes from. No figure passes through
// another value on the way: the amounts fade in as they are.
import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useHidden } from '../../app/settings';
import { Sample, TradeName, Triangle } from '../../charts/Crosshair';
import { ROOM, dayOf, finer, tradeMarks } from '../../charts/scale';
import { useSize } from '../../charts/size';
import { strokes } from '../../charts/theme';
import type { YearAnswer } from '../../data/api';
import { useScope } from '../../data/scope';
import { DRAW, still } from '../../ds/Motion';
import { cx } from '../../ds/cx';
import { Fig, mark } from '../../figures/Fig';
import { dated, formats, pct, write } from '../../figures/format';
import { between, eased, fallen, path, scene, unborn, x, y, type Shot, type Staged } from './scenes';

const [MINE, INDEX] = strokes([{ role: 'me' }, { role: 'index' }]);

/** The state on screen, on its way to the one of the slide. The next slide starts from wherever this one has come to. What is new in the same slide, such as another size
 *  (a longer sentence takes room from the chart), is there at once, and while the chart is still on its way it only changes where it goes. */
function useShot(id: Staged, goal: Shot | undefined): Shot | undefined {
  const [shot, set] = useState<Shot>(), way = useRef<{ id: Staged; from: Shot; begun: number; now: Shot }>(undefined);
  useLayoutEffect(() => {
    if (!goal) return;
    const was = way.current, same = was?.id === id, from = same ? was.from : was?.now ?? unborn(goal), begun = same ? was.begun : performance.now();
    let frame = 0;
    const step = () => {
      const part = still() ? 1 : (performance.now() - begun) / DRAW.duration, now = part >= 1 ? goal : between(from, goal, eased(part));
      way.current = { id, from, begun, now };
      set(now);
      if (part < 1) frame = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(frame);
  }, [id, goal]);
  return shot;
}

const NAMES: Record<string, string> = { prices: 'Prices', currency: 'Currency', income: 'Income', fees: 'Fees' };
const GAP = 14, WIDEST = 64, LABEL = 20;      // px: before the first bar, the widest one, and the height of the amount over it

export function Stage({ id, A }: { id: Staged; A: YearAnswer }) {
  const { base } = useScope(), [hidden] = useHidden(), box = useRef<HTMLDivElement>(null), size = useSize(box), clip = useId(), { line, parts, fall, year } = A, end = line.dates.length - 1;
  // The axis writes dots while amounts are hidden. A new goal in the same slide is there at once, so it must stay the same object from one frame to the next.
  const goal = useMemo(() => {
    if (!size?.width || !size.height) return;
    const { compact } = formats(base);
    return scene(id, A, size, (v, step) => finer(compact(v), v, step), (v, step) => pct(v, step < 0.0095 ? 1 : 0));
  }, [id, A, size, base, hidden]);
  const shot = useShot(id, goal?.shot), days = useMemo(() => line.dates.map(dayOf), [line]), trades = useMemo(() => fall ? tradeMarks(fall.trades, line.dates) : { marks: [], grouped: false }, [fall, line]);
  /** A day of a line, as a dot that carries its value. */
  const dot = (part: 'value' | 'index' | 'investments', i: number, at: number) => {
    const v = line[part]?.[i], falls = part === 'investments';
    return v == null ? null : <circle {...mark('F390', falls ? 'return' : 'money', v, { row: `${year}|${line.dates[i]}`, part, method: falls ? 'time' : undefined })} cx={x(shot!, days[i])} cy={at} r="3.5" className={part === 'index' ? 'fill-dim' : 'fill-ink'}>
      <title>{`${dated(line.dates[i])}: ${write(v, falls ? 'pct' : 'money', base)}`}</title></circle>;
  };
  const drawing = () => {
    if (!shot || !goal || !size) return null;
    const high = (v: number) => y(shot, size, v), deep = (v: number) => fallen(shot, size, v), day = (i: number) => x(shot, days[i]), at = id === 'fall' ? deep : high, wide = shot.right - ROOM.left, foot = size.height - ROOM.bottom;
    const from = fall ? line.dates.indexOf(fall.start) : -1, to = fall ? line.dates.indexOf(fall.end) : -1;
    return <>
      <clipPath id={clip}><rect x={ROOM.left - 2} y="0" width={wide * shot.drawn + 4} height={size.height} /></clipPath>
      <clipPath id={clip + 'i'}><rect x={ROOM.left - 2} y="0" width={wide * shot.index + 4} height={size.height} /></clipPath>
      {goal.axis.map(t => <g key={t.at}><line x1={ROOM.left} x2={goal.edge} y1={at(t.at)} y2={at(t.at)} className={t.strong ? 'stroke-dim' : 'stroke-line'} /><text x={goal.edge + 8} y={at(t.at) + 4} className="fill-dim text-[12px]">{t.text}</text></g>)}
      {goal.dates.filter(t => x(shot, t.at) >= ROOM.left && x(shot, t.at) <= shot.right).map(t => <text key={t.at} x={x(shot, t.at)} y={size.height - 6} textAnchor="middle" className={cx('text-[12px]', t.strong ? 'fill-text' : 'fill-dim')}>{t.text}</text>)}
      <g clipPath={`url(#${CSS.escape(clip)})`} fill="none" strokeLinejoin="round">
        {shot.fell > 0 && fall && <rect x={day(from)} width={Math.max(1, day(to) - day(from))} y={ROOM.top} height={foot - ROOM.top} opacity={shot.fell} className="fill-down/10" />}
        {shot.index > 0 && line.index && <path clipPath={`url(#${CSS.escape(clip + 'i')})`} d={path(line.index, day, high)} opacity={shot.index} strokeWidth={INDEX.width} strokeDasharray={INDEX.dash?.join(' ')} className="stroke-dim" />}
        {shot.value > 0 && <path d={path(line.value, day, high)} opacity={shot.value} strokeWidth={MINE.width} className="stroke-ink" />}
        {shot.fell > 0 && <path d={path(line.investments, day, deep)} opacity={shot.fell} strokeWidth={MINE.width} className="stroke-ink" />}
      </g>
      {id !== 'fall' && dot('value', end, high(line.value[end]))}
      {id === 'index' && line.index?.[end] != null && dot('index', end, high(line.index[end]!))}
      {id === 'fall' && fall && [from, to].map(i => line.investments[i] != null && <g key={i} opacity={shot.fell}>{dot('investments', i, deep(line.investments[i]!))}</g>)}
      {id === 'fall' && <g opacity={shot.fell}>{trades.marks.map(m => { const i = line.dates.indexOf(m.date), v = line.investments[i]; return v != null && <g key={m.date + m.action} data-trade={m.action} transform={`translate(${day(i)} ${deep(v) + (m.action === 'BUY' ? 8 : -8)})`}><Triangle action={m.action} /></g>; })}</g>}
    </>;
  };
  /** What was put in and what the year did, one after another: from the level of the start each leads to the next, and the last to the end of the line. */
  const bars = () => {
    if (!shot || !goal || !size || id !== 'sources') return null;
    const shown = parts.map((p, i) => ({ ...p, from: i ? parts[i - 1].level : 0 })).filter(p => p.id !== 'start' && p.id !== 'end' && (p.amount.value || p.id !== 'fees'));
    const left = goal.shot.right + GAP, slot = (goal.edge - left) / shown.length, bar = Math.min(WIDEST, slot * 0.62), first = y(shot, size, parts[0].level), own = y(shot, size, parts[parts.length - 1].level);
    return <>
      <svg width={size.width} height={size.height} aria-hidden="true" className="absolute inset-0">
        <g opacity={shot.split} strokeDasharray="3 3" className="stroke-dim"><line x1={ROOM.left} x2={goal.edge} y1={first} y2={first} /><line x1={shot.right} x2={goal.edge} y1={own} y2={own} /></g>
        {shown.map((p, i) => { const a = y(shot, size, p.from), b = y(shot, size, p.level), top = own + (Math.min(a, b) - own) * shot.split, v = p.amount.value ?? 0;
          return <rect key={p.id} x={left + slot * i + (slot - bar) / 2} width={bar} y={top} height={Math.max(1.5, Math.abs(a - b) * shot.split)} rx="2" className={p.id === 'added' || !v ? 'fill-dim' : v < 0 ? 'fill-down' : 'fill-up'} />; })}
      </svg>
      <ul className="m-0 list-none p-0" style={{ opacity: shot.split }}>{shown.map((p, i) => { const over = Math.min(y(goal.shot, size, p.from), y(goal.shot, size, p.level)), place = { left: left + slot * i, width: slot };
        return <li key={p.id} className="text-center text-[12px] leading-4">
          <span className="absolute text-dim" style={{ ...place, top: size.height - ROOM.bottom + 6 }}>{p.id === 'added' ? (p.amount.value ?? 0) < 0 ? 'Taken out' : 'Put in' : NAMES[p.id]}</span>
          <span className="absolute font-medium text-ink" style={{ ...place, top: Math.max(0, over - LABEL) }}><span className="bg-bg px-0.5"><Fig id={FIGURE[p.id]} v={p.amount} as="gains" toned={p.id !== 'added'} row={year} /></span></span></li>; })}</ul>
    </>;
  };
  return <div className="flex min-h-0 flex-1 flex-col">
    <Legend>{LEGEND[id]({ A })}</Legend>
    <div ref={box} data-stage={id} className="relative min-h-[240px] flex-1">
      <svg role="img" aria-label={`Chart: ${ABOUT[id]} ${year}`} width={size?.width ?? 0} height={size?.height ?? 0} className="absolute inset-0">{drawing()}</svg>{bars()}</div>
  </div>;
}
const FIGURE: Record<string, string> = { added: 'F374', prices: 'F375', currency: 'F376', income: 'F377', fees: 'F378' };
const ABOUT: Record<Staged, string> = { ended: 'the value on each day of', index: 'the value on each day, beside the same money in the S&P 500, in', sources: 'what made the value of', fall: 'the deepest fall of the investments in' };

const Legend = ({ children }: { children: ReactNode }) => <ul className="m-0 mb-1 flex min-h-5 list-none flex-wrap gap-x-5 gap-y-1 p-0 text-[12px] leading-5">{children}</ul>;
const Named = ({ index, children }: { index?: boolean; children: ReactNode }) => <li><Sample stroke={index ? INDEX : MINE} />{children}</li>;
/** The return that the year had reached on a day of its line. */
const Reached = ({ A: { line, year }, on }: { A: YearAnswer; on: string }) => <span className="whitespace-nowrap"><Fig id="F390" v={{ value: line.investments[line.dates.indexOf(on)] }} as="pct" method="time" row={`${year}|${on}`} part="investments" className="font-medium" /> on {dated(on)}</span>;
const LEGEND: Record<Staged, (of: { A: YearAnswer }) => ReactNode> = {
  ended: () => <Named>Value of the holdings and the cash</Named>,
  index: ({ A }) => <><Named>You</Named>{A.line.index && <Named index>The same money in the S&P 500</Named>}</>,
  sources: ({ A: { parts, over, year } }) => <Named>Value: <Fig id="F389" v={parts[0].amount} as="money" row={year} className="font-medium text-ink" /> at the start, <Fig id="F370" v={parts[parts.length - 1].amount} as="money" row={year} className="font-medium text-ink" /> {over ? 'at the end' : 'now'}</Named>,
  fall: ({ A }) => <><Named>Time-weighted return since {dated(A.start)}{A.fall && <>: <Reached A={A} on={A.fall.start} />, <Reached A={A} on={A.fall.end} /></>}</Named>{(['BUY', 'SELL'] as const).filter(action => A.fall?.trades.some(t => t.action === action)).map(action => <li key={action}><TradeName action={action} /></li>)}</>,
};
