// What lies over a line chart, which is not drawn again for it: the crosshair with the words of a day, the owner's trades, and a level.
import { useLayoutEffect, useRef, useState } from 'react';
import type { Mark } from '../data/api';
import { dated } from '../figures/format';
import { cx } from '../ds/cx';
import { ROOM, dayOf, tradeMarks, xOf, yOf, type Plot, type View } from './scale';
import { strokes, type Stroke } from './theme';

/** A piece of the line as the chart draws it. */
export function Sample({ stroke: { ink, width, dash, round, fill } }: { stroke: Stroke }) {
  const long = (dash?.[0] ?? 0) > 6 ? 34 : 22;      // px; in fewer, long dashes look like a dash and a dot
  return <svg viewBox={`0 0 ${long} 10`} width={long} height="10" aria-hidden="true" className={cx('mr-1.5 inline-block align-middle', ink === 'ink' ? 'text-ink' : 'text-dim')}>
    {fill ? <rect width={long} height="10" fill="currentColor" opacity={fill * 2} /> : <line x1="1" x2={long - 1} y1="5" y2="5" stroke="currentColor" strokeWidth={width} strokeDasharray={dash?.join(' ')} strokeLinecap={round ? 'round' : undefined} />}</svg>;
}

/** A purchase points up and is filled, a sale points down and is hollow, so that they differ without a colour. */
const TRADES = { BUY: { name: 'Bought', path: 'M0 0l5 8.5h-10z' }, SELL: { name: 'Sold', path: 'M0 0l5-8.5h-10z' } } as const;
export const Triangle = ({ action }: Pick<Mark, 'action'>) => <path d={TRADES[action].path} strokeWidth="1.5" strokeLinejoin="round" className={action === 'BUY' ? 'fill-ink stroke-ink' : 'fill-bg stroke-ink'} />;
/** The same by itself, among words. */
export const TradeMark = ({ action, className }: Pick<Mark, 'action'> & { className?: string }) => <svg viewBox="-7 -10 14 20" width="14" height="14" aria-hidden="true" className={cx('inline-block align-middle', className)}><g transform={`translate(0 ${action === 'BUY' ? -4 : 4})`}><Triangle action={action} /></g></svg>;
/** And beside its name. */
export const TradeName = ({ action }: Pick<Mark, 'action'>) => <><TradeMark action={action} className="mr-1" />{TRADES[action].name}</>;
/** The days with trades, or their months when there are many (scale.ts), with how many: a purchase stands under the owner's line, a sale over it. */
export function Trades({ plot: { dates, lines, view: v }, marks }: { plot: Plot; marks: Mark[] }) {
  const line = lines.find(l => l.role === 'me'), { width, height } = v.size, { marks: shown, grouped } = tradeMarks(marks, dates);
  const all = shown.flatMap(m => { const value = line?.values[dates.indexOf(m.date)]; return value == null ? [] : [{ ...m, x: xOf(v, dayOf(m.date)), y: yOf(v, value) }]; });
  return <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden="true" className="pointer-events-none absolute inset-0">
    {all.map(m => <g key={m.date + m.action} data-trade={m.action} transform={`translate(${m.x} ${m.action === 'BUY' ? Math.min(m.y + 6, height - ROOM.bottom - 9) : Math.max(m.y - 6, 10)})`}><Triangle action={m.action} />{grouped && m.n > 1 && <text x="8" y={m.action === 'BUY' ? 9 : -1} className="fill-text text-[12px]">{m.n}</text>}</g>)}</svg>;
}
/** The days from `from` on, which something beside the chart is about. */
export const Shade = ({ view: v, from }: { view: View; from: string }) => <i data-shade className="pointer-events-none absolute bg-acc/10" style={{ left: xOf(v, Math.max(v.from, dayOf(from))), right: ROOM.right, top: ROOM.top, bottom: ROOM.bottom }} />;
/** One value across the whole chart. */
export const Level = ({ view: v, value }: { view: View; value: number }) => <i data-level className="pointer-events-none absolute border-t border-dashed border-dim" style={{ left: ROOM.left, right: ROOM.right, top: yOf(v, value) }} />;

const FLOOR = 640;      // px; in a narrower chart there is no room for the words beside the crosshair, so they slide along above the chart, over its legend
/** Without room for the words between the chart and the bar that stays at the top of the window: how far down in the chart they lie, clear of that bar. The panel with a holding has its own. */
function inside(words: HTMLElement) {
  const top = words.parentElement!.getBoundingClientRect().top, bar = (words.closest('[data-panel]')?.firstElementChild ?? document.querySelector('.vc-bar'))?.getBoundingClientRect().bottom ?? 0;
  return top - words.offsetHeight < bar ? Math.max(4, bar - top + 4) : undefined;
}
export const tradesOn = (marks: Mark[], date: string) => (['BUY', 'SELL'] as const).filter(action => marks.some(m => m.date === date && m.action === action));
export const tradeWord = (action: Mark['action']) => TRADES[action].name;
/** A line at a day with a dot on each line of the chart, and what they are worth there. They lie over the canvas, which is not drawn again for them. */
export function Crosshair({ plot: { dates, lines, view: v }, i, write, marks }: { plot: Plot; i: number; write: (v: number) => string; marks: Mark[] }) {
  const x = xOf(v, dayOf(dates[i])), { width } = v.size, all = strokes(lines), here = lines.flatMap((l, n) => l.values[i] == null ? [] : [{ ...l, value: l.values[i]!, stroke: all[n] }]);
  const place = width < FLOOR ? { left: x, transform: `translateX(-${x / width * 100}%)` } : x > width / 2 ? { right: width - x + 14 } : { left: x + 14 };
  const box = useRef<HTMLDivElement>(null), [top, setTop] = useState<number>();
  useLayoutEffect(() => { if (box.current && width < FLOOR) setTop(inside(box.current)); });
  return <>
    <i className="pointer-events-none absolute -ml-px w-px bg-dim/70" style={{ left: Math.round(x) + 1, top: ROOM.top, bottom: ROOM.bottom }} />
    {[...here].reverse().map(l => <i key={l.id} className={cx('pointer-events-none absolute -ml-1 -mt-1 h-2 w-2 rounded-full border-2 bg-bg', l.stroke.ink === 'ink' ? 'border-ink' : 'border-dim')} style={{ left: x, top: yOf(v, l.value) }} />)}
    <div ref={box} className={cx('pointer-events-none absolute z-10 w-max max-w-full rounded-card border border-line bg-raised px-3 py-2 text-[12px] leading-5 shadow-float', width >= FLOOR ? 'top-1 whitespace-nowrap' : top === undefined && 'bottom-full')} style={width < FLOOR ? { ...place, top } : place}>
      <span className="block text-dim">{dated(dates[i])}{tradesOn(marks, dates[i]).map(action => <span key={action} className="ml-3 text-text"><TradeName action={action} /></span>)}</span>
      {here.map(l => <span key={l.id} className="flex items-baseline justify-between gap-5"><span><Sample stroke={l.stroke} />{l.name}</span><b className="whitespace-nowrap font-semibold text-ink">{write(l.value)}</b></span>)}
    </div>
  </>;
}
