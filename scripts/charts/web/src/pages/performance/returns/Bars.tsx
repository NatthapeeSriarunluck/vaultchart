// The return of each month, quarter or year as bars from the line of nought, beside the first benchmark, and the same as a table.
// The words over the bars are about the latest period, or the one that the pointer or the arrow keys have reached.
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useChoice } from '../../../app/place';
import { BOX } from '../../../charts/SeriesChart';
import { ROOM, reached, view, yOf } from '../../../charts/scale';
import { useSize } from '../../../charts/size';
import type { Figure, GridAnswer, GridRow, Index, Method } from '../../../data/api';
import { useScope } from '../../../data/scope';
import { Table, type Col } from '../../../ds/Table';
import { Fig, marks, say } from '../../../figures/Fig';
import { pct } from '../../../figures/format';
import { Seg } from '../../../ds/Button';
import { cx } from '../../../ds/cx';
import { axisNames, fitting, periodName } from './calendar';
import { methodName } from './words';

type Size = 'months' | 'quarters' | 'years';
const SIZES = [['months', 'Months'], ['quarters', 'Quarters'], ['years', 'Years']] as const, WIDEST = 26, PAGE = 12;
/** The figures of a row: the owner's, the benchmark's, and the difference. */
type Beside = { id: string; name: string; v: (r: GridRow) => Figure | undefined; as: 'pct' | 'points'; bench?: string; ink: string; toned: boolean };

export function Bars({ grid, method, me, index }: { grid?: GridAnswer; method: Method; me: string; index?: Index }) {
  const [size, setSize] = useChoice<Size>('by'), [table, setTable] = useState(false), bench = index && index.id !== 'SPY' ? index.id : undefined;
  const own: Beside = { id: 'F158', name: me, v: r => r.returns[method], as: 'pct', ink: 'ink', toned: false }, all: Beside[] = index ? [own, { id: 'F159', name: index.name, v: r => r.index[index.id]?.[method], as: 'pct', bench, ink: 'dim', toned: false },
    { id: 'F160', name: 'Difference', v: r => r.gap[index.id]?.[method], as: 'points', bench, ink: '', toned: true }] : [own];
  const at = (b: Beside, row: string) => ({ row, method, bench: b.bench });
  const cols: Col<GridRow>[] = [{ top: { k: 'period', label: 'Period', id: 'F157', by: r => r.id, first: -1 }, text: true, marked: true, draw: r => periodName(r.id) }, ...all.map((b): Col<GridRow> => ({ top: { k: b.id, label: b.name, id: b.id, v: b.v, as: b.as, toned: b.toned, at: r => at(b, r.id) } }))];
  return <div className="relative">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2"><Seg label="Period length" items={SIZES} value={size} onChange={setSize} />
      <button type="button" onClick={() => setTable(!table)} className="rounded-control px-2 text-[12px] font-medium leading-6 text-acc hover:bg-raised max-md:min-h-11 max-md:px-3">{table ? 'Show as chart' : 'Show as table'}</button></div>
    {table && grid ? <Table key={size} name={`${methodName(method)} by period`} cols={cols} rows={grid[size]} rowKey={r => r.id} usual="-period" page={PAGE} />
      : <Drawing key={size} rows={grid?.[size]} size={size} name={methodName(method)} all={all} at={at} />}
  </div>;
}

function Drawing({ rows = [], size, name, all, at }: { rows?: GridRow[]; size: Size; name: string; all: Beside[]; at: (b: Beside, row: string) => { row: string; method: Method; bench?: string } }) {
  const { base } = useScope(), box = useRef<HTMLDivElement>(null), room = useSize(box), about = useId(), [picked, pick] = useState<string>();
  const wide = Math.max(1, (room?.width ?? 0) - ROOM.left - ROOM.right), shown = room ? rows.slice(-fitting(rows.length, wide)) : [], end = shown.length - 1, found = shown.findIndex(r => r.id === picked), i = found < 0 ? end : found, on = shown[i];
  const drawn = all.filter(b => b.ink), v = room && view([], [[0], ...drawn.map(b => shown.map(r => b.v(r)?.value ?? null))], (v, step) => pct(v, step < 0.0095 ? 1 : 0), room), slot = wide / Math.max(1, shown.length), bar = Math.min(WIDEST, slot * 0.72 / drawn.length);
  const under = (e: PointerEvent) => pick(shown[Math.max(0, Math.min(end, Math.floor((e.clientX - box.current!.getBoundingClientRect().left - ROOM.left) / slot)))]?.id);
  const keys = (e: KeyboardEvent) => {
    const to = e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || end < 0 ? undefined : reached(e.key, i, end);
    if (to === undefined) return;
    e.preventDefault();
    pick(shown[to].id);
  };
  return <>
    <ul className="m-0 mb-2 flex min-h-5 list-none flex-wrap gap-x-5 gap-y-1 p-0 text-[12px] leading-5 max-md:grid max-md:grid-cols-2">
      {on && <li className="w-20 font-medium text-ink">{periodName(on.id)}</li>}
      {all.map(b => <li key={b.id}>{b.ink && <i aria-hidden="true" className={cx('mr-1.5 inline-block h-2.5 w-2.5 rounded-[2px] align-[-1px]', b.ink === 'ink' ? 'bg-ink' : 'bg-dim')} />}{b.name}{on && <b className="ml-1.5 font-semibold text-ink"><Fig id={b.id} v={b.v(on)} as={b.as} toned={b.toned} {...at(b, on.id)} /></b>}</li>)}
    </ul>
    <div ref={box} data-fig="F156" tabIndex={0} role="slider" aria-roledescription="chart" aria-label={`${name}, ${size}`} aria-describedby={about} aria-valuemin={0} aria-valuemax={Math.max(0, end)} aria-valuenow={Math.max(0, i)}
      aria-valuetext={on && `${periodName(on.id)}: ${all.map(b => `${b.name} ${say(b.v(on), b.as, base)}`).join(', ')}`} className={cx('relative touch-pan-y select-none rounded-control', BOX)}
      onPointerMove={under} onPointerDown={under} onPointerLeave={e => { if (e.pointerType !== 'touch') pick(undefined); }} onKeyDown={keys} onBlur={() => pick(undefined)}>
      {v && room && <svg width={room.width} height={room.height} className="absolute inset-0">
        {found >= 0 && <rect x={ROOM.left + slot * i} width={slot} y={ROOM.top} height={room.height - ROOM.top - ROOM.bottom} className="fill-raised" />}
        {v.values.map(t => <g key={t.at}><line x1={ROOM.left} x2={room.width - ROOM.right} y1={yOf(v, t.at)} y2={yOf(v, t.at)} className={t.strong ? 'stroke-dim' : 'stroke-line'} /><text x={room.width - ROOM.right + 8} y={yOf(v, t.at) + 4} className="fill-dim text-[12px]">{t.text}</text></g>)}
        {shown.map((r, n) => <g key={r.id}>{drawn.map((b, k) => { const f = b.v(r); if (f?.value == null) return null; const y = yOf(v, f.value), zero = yOf(v, 0);
          return <rect key={b.id} {...marks(b.id, f, b.as, at(b, r.id))} x={ROOM.left + slot * (n + .5) + bar * (k - drawn.length / 2) + .5} width={Math.max(2, bar - 1)} y={Math.min(y, zero)} height={Math.max(1, Math.abs(y - zero))} rx={Math.min(2, bar / 4)} className={cx('pointer-events-none', b.ink === 'ink' ? 'fill-ink' : 'fill-dim')}><title>{`${periodName(r.id)}, ${b.name}: ${say(f, b.as, base)}`}</title></rect>; })}</g>)}
        {axisNames(shown.map(r => r.id), slot).map(({ i, text, strong }) => <text key={i} x={ROOM.left + slot * (i + .5)} y={room.height - 6} textAnchor="middle" className={cx('text-[12px]', strong ? 'fill-text' : 'fill-dim')}>{text}</text>)}
      </svg>}
    </div>
    <p id={about} className="sr-only">{on && `From ${periodName(shown[0].id)} to ${periodName(shown[end].id)}.`} The arrow keys move from one to the next.</p>
    {shown.length > 0 && shown.length < rows.length && <p className="m-0 mt-2 text-[12px] text-dim">The latest {shown.length} of {rows.length} {size}. The table has all of them.</p>}
  </>;
}
