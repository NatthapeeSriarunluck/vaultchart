// Dividends received beside those projected, by month, quarter or year, as bars. A pointer or the arrow keys read each one, and the same is there as a table.
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useChoice } from '../../../app/place';
import { useAway } from '../../../charts/away';
import { ROOM, finer, reached, view, yOf } from '../../../charts/scale';
import { useSize } from '../../../charts/size';
import type { Figure, IncomeBar } from '../../../data/api';
import { useScope } from '../../../data/scope';
import { Section } from '../../../ds/Section';
import { Fig, marks, say } from '../../../figures/Fig';
import { MONTHS, formats } from '../../../figures/format';
import { Seg } from '../../../ds/Button';
import { cx } from '../../../ds/cx';
import type { PageProps } from '../../parts';
import { Key, PROJECTED, RECEIVED } from './look';
import { buckets, nameOf, type Size } from './months';

const SIZES = [['M', 'Monthly'], ['Q', 'Quarterly'], ['Y', 'Yearly']] as const;
const KINDS = [['F139', 'received', 'Received', RECEIVED], ['F140', 'projected', 'Projected', PROJECTED]] as const;
const BOX = 'h-72 max-md:h-56', NAME = 40, WIDEST = 44;      // px that a name under the bars needs, and the most that a bar takes

export function PaidBars({ D }: PageProps) {
  const [size, setSize] = useChoice<Size>('view'), [table, setTable] = useState(false), bars = D.income.bars[size];
  return <Section title="Received and projected" control={<Seg label="Period length" items={SIZES} value={size} onChange={setSize} />} note="Received is what the Sheet records as paid. Projected is an estimate of what is still to come. They stand beside each other and are never added up.">
    <div className="relative flex flex-col">
      <ul className="m-0 mb-2 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-[12px] leading-5"><li><Key is="received" /></li><li><Key is="projected" /></li></ul>
      <button onClick={() => setTable(!table)} className="order-last mt-1 self-end rounded-control px-2 text-[12px] font-medium leading-6 text-acc hover:bg-raised max-md:min-h-11 max-md:px-3 md:absolute md:right-0 md:top-0 md:mt-0 md:-translate-y-0.5">{table ? 'Show as chart' : 'Show as table'}</button>
      {table ? <PaidTable bars={bars} /> : <Bars key={size} bars={buckets(bars, size)} size={size} />}
    </div>
  </Section>;
}

/** The name under a bar, and a second line with the year where it is another than that of the name `before`. */
const under = (id: string, size: Size, before?: string) => size === 'Y' ? [id] : [size === 'M' ? MONTHS[+id.slice(5) - 1] : id.slice(5), ...(before?.slice(0, 4) === id.slice(0, 4) ? [] : [id.slice(0, 4)])];

function Bars({ bars, size }: { bars: IncomeBar[]; size: Size }) {
  const { base } = useScope(), box = useRef<HTMLDivElement>(null), room = useSize(box), about = useId(), [pointed, setOn] = useState<number | null>(null), [last, setRead] = useState(Infinity), f = formats(base);
  const values = bars.flatMap(b => [b.received?.value ?? 0, b.projected?.value ?? 0]), end = bars.length - 1, read = Math.min(last, end), on = pointed === null ? null : Math.min(pointed, end);      // another portfolio may have fewer bars
  const v = room?.width && { ...view([], [[0, ...values]], (x, step) => step < 1 ? f.money(x, 2) : finer(f.compact(x), x, step), room), lo: 0 }, band = room ? (room.width - ROOM.left - ROOM.right) / Math.max(1, bars.length) : 0;
  const every = [1, 2, 3, 4, 6, 12].find(n => n * band >= NAME) ?? 24, both = bars.some(b => b.received && b.projected), wide = Math.max(3, Math.min(WIDEST, band * (both ? 0.36 : 0.64)));
  const at = (e: PointerEvent) => setOn(Math.max(0, Math.min(end, Math.floor((e.clientX - box.current!.getBoundingClientRect().left - ROOM.left) / band))));
  useAway(box, on !== null, () => setOn(null));
  const keys = (e: KeyboardEvent) => {
    const to = e.ctrlKey || e.metaKey || e.altKey || e.shiftKey ? undefined : reached(e.key, on ?? read, end);
    if (to === undefined) return;
    e.preventDefault(); setOn(to); setRead(to);
  };
  const worth = (x: Figure | null, name: string) => x && `${name} ${say(x, 'money', base)}`, told = (b: IncomeBar) => `${nameOf(b.id)}: ${[worth(b.received, 'received'), worth(b.projected, 'projected, an estimate,')].filter(Boolean).join('; ') || 'nothing'}`;
  return <div>
    <div ref={box} tabIndex={0} role="slider" aria-roledescription="chart" aria-label="Dividends received and projected" aria-describedby={about} aria-valuemin={0} aria-valuemax={end} aria-valuenow={read} aria-valuetext={told(bars[read])}
      className={cx('relative mb-5 touch-pan-y select-none rounded-control', BOX)} onPointerMove={at} onPointerDown={at} onPointerLeave={e => { if (e.pointerType !== 'touch') setOn(null); }} onPointerCancel={() => setOn(null)} onKeyDown={keys} onFocus={e => { if (e.target.matches(':focus-visible')) setOn(read); }} onBlur={() => setOn(null)}>
      {v && <div aria-hidden="true">
        {v.values.filter(t => t.at >= 0).map(t => <span key={t.at} className={cx('absolute left-0 border-t', t.at ? 'border-line' : 'border-dim/60')} style={{ top: yOf(v, t.at), right: ROOM.right }}><span className="absolute left-full ml-2 -translate-y-1/2 text-[12px] text-dim">{t.text}</span></span>)}
        {on !== null && <i className="absolute top-0 rounded-[3px] bg-raised" style={{ left: ROOM.left + on * band, width: band, bottom: ROOM.bottom }} />}
        {bars.map((b, i) => { const middle = ROOM.left + (i + 0.5) * band, two = b.received && b.projected; return <div key={b.id}>
          {KINDS.map(([fig, kind, name, style]) => { const worthy = b[kind], high = worthy?.value ?? 0, left = middle - (two ? kind === 'received' ? wide + 1 : -1 : wide / 2); return high > 0 && worthy && <i key={kind} role="img" {...marks(fig, worthy, 'money', { row: b.id })} aria-label={`${name}, ${nameOf(b.id)}: ${say(worthy, 'money', base)}`}
            className="absolute min-h-0.5 rounded-t-[2px] border-b-0!" style={{ ...style, left, width: wide, top: yOf(v, high), bottom: ROOM.bottom }} />; })}
          {i % every === 0 && <span className="absolute -translate-x-1/2 text-center text-[12px] leading-4 whitespace-nowrap text-dim" style={{ left: middle, top: yOf(v, 0) + 6 }}>{under(b.id, size, bars[i - every]?.id).map((line, n) => <span key={n} className={cx('block', n > 0 && 'text-text')}>{line}</span>)}</span>}</div>; })}
        {on !== null && <Words b={bars[on]} share={(on + 0.5) / bars.length} />}
      </div>}
    </div>
    <p id={about} className="sr-only">{KINDS.map(([, kind, name]) => { const has = bars.filter(b => b[kind]?.value); return has.length > 0 && `${name} from ${nameOf(has[0].id)} to ${nameOf(has.at(-1)!.id)}. `; })}The arrow keys move from one to the next.</p>
  </div>;
}

/** What the bars under the pointer are worth, on the side of them that has more room. */
function Words({ b, share }: { b: IncomeBar; share: number }) {
  const { base } = useScope();
  return <div className="pointer-events-none absolute top-1 z-10 w-max rounded-card border border-line bg-raised px-3 py-2 text-[12px] leading-5 text-text shadow-float" style={share > 0.5 ? { right: `${(1 - share) * 100 + 6}%` } : { left: `${share * 100 + 4}%` }}>
    <span className="block text-dim">{nameOf(b.id)}</span>
    {!b.received && !b.projected && 'Nothing'}
    {(['received', 'projected'] as const).map(kind => b[kind] && <span key={kind} className="flex justify-between gap-5"><span><Key is={kind} /></span><b className="font-semibold text-ink">{say(b[kind], 'money', base)}</b></span>)}</div>;
}

function PaidTable({ bars }: { bars: IncomeBar[] }) {
  const head = 'sticky top-0 z-1 border-b border-line bg-bg py-2 text-[12px] font-medium text-dim', cell = 'py-1.5 pl-3 text-right';
  return <div role="region" aria-label="Dividends received and projected, as a table" tabIndex={0} className="mb-3 max-h-96 overflow-auto">
    <table className="w-full border-collapse text-note"><thead><tr><th scope="col" className={cx(head, 'pr-3 text-left')}>Period</th><th scope="col" className={cx(head, 'pl-3 text-right')}>Received</th><th scope="col" className={cx(head, 'pl-3 text-right')}>Projected, est.</th></tr></thead>
      <tbody>{bars.map(b => <tr key={b.id} className="border-b border-line/60 last:border-0"><th scope="row" className="whitespace-nowrap py-1.5 pr-3 text-left font-normal text-dim">{nameOf(b.id)}</th>
        <td className={cx(cell, 'text-ink')}><Fig id="F139" v={b.received} as="money" row={b.id} /></td><td className={cell}><Fig id="F140" v={b.projected} as="money" row={b.id} /></td></tr>)}</tbody></table></div>;
}
