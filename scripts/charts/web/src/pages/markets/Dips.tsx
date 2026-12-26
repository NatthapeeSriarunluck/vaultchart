// The dip finder: how far the price of each symbol of a list has moved over a period, the best first, as bars from the line of nought or as a table.
// The words over the bars are about the chosen company, or the bar that the pointer or the arrow keys have reached. None of it is a gain or a loss of the owner, so nothing is green or red.
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useChoice } from '../../app/place';
import { arrange } from '../../arrange';
import { ROOM, reached, view, yOf } from '../../charts/scale';
import { useSize } from '../../charts/size';
import { downloadCsv } from '../../data/csv';
import { shortName } from '../../data/names';
import { ICON } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { Section } from '../../ds/Section';
import { Skeleton } from '../../ds/Skeleton';
import { Strip } from '../../ds/Strip';
import { Table, type Col } from '../../ds/Table';
import { Fig, marks } from '../../figures/Fig';
import { pct } from '../../figures/format';
import type { Row } from './quotes';

const PERIODS = [['1D', '1 day'], ['1W', '1 week'], ['1M', '1 month'], ['3M', '3 months'], ['6M', '6 months'], ['1Y', '1 year']] as const;
type Period = typeof PERIODS[number][0];
type Bar = { symbol: string; v: number };
/** Picks the company that stands beside the list. `near`: the mouse or the arrow keys are at one, or at none any more. */
type Choosing = { chosen: string; onChoose: (symbol: string) => void; near: (symbol?: string) => void };
const BOX = 'h-72 max-md:h-60', FOOT = 40, SLOT = 46, PAGE = 12;      // px for the names under the bars, and the least width that a bar and its name take: room for five letters

/** `waiting`: the first quotes of the list are on their way. */
export function Dips({ rows, waiting, ...choosing }: { rows: Row[]; waiting: boolean } & Choosing) {
  const [period, setPeriod] = useChoice<Period>('r'), [table, setTable] = useState(false), [pointed, setPointed] = useState<string>(), point = (symbol?: string) => { setPointed(symbol); choosing.near(symbol); }, name = PERIODS.find(([id]) => id === period)![1];
  const bars = arrange(rows.flatMap(({ symbol, q }): Bar[] => { const v = q?.changes[period]; return v == null ? [] : [{ symbol, v }]; }), b => b.v, -1), young = rows.filter(r => r.q && r.q.changes[period] == null);
  const on = bars.find(b => b.symbol === pointed) ?? bars.find(b => b.symbol === choosing.chosen);
  const moved = ({ symbol, q }: Row) => ({ value: q?.changes[period] ?? null, missing: q ? `There is no price of ${shortName(symbol)} from ${name} ago.` : 'No price was found.' });
  const cols: Col<Row>[] = [{ top: { k: 'symbol', label: 'Symbol', by: r => r.symbol }, text: true, draw: r => <span className="font-semibold text-ink">{shortName(r.symbol)}</span> }, { top: { k: 'change', label: `Price change, ${name}`, id: 'F262', v: moved, as: 'pct', toned: false, at: { period } } }];
  return <Section title="Dip finder" scope={`Price change over ${name}`} control={<span className="flex items-center gap-1">
    <select aria-label="Period" value={period} onChange={e => setPeriod(e.target.value as Period)} className="h-8 rounded-control border border-line bg-bg px-2 text-[13px] text-ink max-md:h-11 max-md:text-[16px]">{PERIODS.map(([id, words]) => <option key={id} value={id}>{words}</option>)}</select>
    <button type="button" data-export="Export the price changes" aria-label="Download as CSV" title="Download as CSV" className={ICON} onClick={() => downloadCsv(`watchlist-${period}.csv`, [['Symbol', 'Change %'], ...bars.map(b => [b.symbol, (b.v * 100).toFixed(2)])])}>
      <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4 fill-none stroke-current" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10 3v9m-3.5-3.5L10 12l3.5-3.5M4 16h12" /></svg></button></span>}>
    <div className="relative flex flex-col">
      <p className="m-0 mb-2 min-h-5 text-[12px] leading-5 md:pr-28">{!table && on && <>{shortName(on.symbol)}<b className="ml-1.5 font-semibold text-ink"><Fig id="F262" v={{ value: on.v }} as="pct" toned={false} row={on.symbol} period={period} /></b></>}{!table && young.length > 0 && <span className="ml-3 text-dim">{young.length} without a price from {name} ago</span>}</p>
      <button type="button" onClick={() => setTable(!table)} className="order-last mt-1 self-end rounded-control px-2 text-[12px] font-medium leading-6 text-acc hover:bg-raised max-md:min-h-11 max-md:px-3 md:absolute md:right-0 md:top-0 md:mt-0 md:-translate-y-0.5">{table ? 'Show as chart' : 'Show as table'}</button>
      {table ? <Table name={`Price change over ${name}`} cols={cols} rows={rows} rowKey={r => r.symbol} usual="-change" page={PAGE} />
        : waiting ? <Skeleton className={BOX} /> : !bars.length ? <p className={cx('m-0 grid place-items-center text-body text-dim', BOX)}>No price history yet.</p>
        : <Bars bars={bars} period={period} name={name} on={on?.symbol} point={point} {...choosing} />}
    </div>
  </Section>;
}

/** A Thai receipt that is too long for its place goes on with its digits on a second line. */
const parted = (name: string) => { const at = name.search(/(?<=[A-Z])\d/); return at < 0 ? name : <>{name.slice(0, at)}<wbr />{name.slice(at)}</>; };

function Bars({ bars, period, name, on, point, chosen, onChoose }: { bars: Bar[]; period: Period; name: string; on?: string; point: (symbol?: string) => void } & Choosing) {
  const box = useRef<HTMLDivElement>(null), room = useSize(box), about = useId(), end = bars.length - 1, i = Math.max(0, bars.findIndex(b => b.symbol === on)), slot = 100 / bars.length;
  const v = room && view([], [[0, ...bars.map(b => b.v)]], (x, step) => pct(x, step < 0.0095 ? 1 : 0), { width: room.width, height: room.height - FOOT + ROOM.bottom });
  const say = (b: Bar) => `${shortName(b.symbol)}: ${pct(b.v)}`, under = (e: { clientX: number }) => { const { left, width } = box.current!.getBoundingClientRect(); return bars[Math.max(0, Math.min(end, Math.floor((e.clientX - left) / width * bars.length)))].symbol; };
  const move = (e: PointerEvent) => point(under(e));
  const keys = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (e.key === 'Enter') { e.preventDefault(); return onChoose(bars[i].symbol); }
    const to = reached(e.key, i, end);
    if (to === undefined) return;
    e.preventDefault();
    point(bars[to].symbol);
    box.current!.querySelector(`[data-slot="${to}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  return <div className={cx('relative', BOX)}>
    {v && <div aria-hidden="true">{v.values.map(t => <span key={t.at} className={cx('absolute left-0 right-11 border-t', t.strong ? 'border-dim' : 'border-line')} style={{ top: yOf(v, t.at) }}><span className="absolute left-full ml-2 -translate-y-1/2 text-[12px] text-dim">{t.text}</span></span>)}</div>}
    <div className="absolute inset-y-0 left-0 right-11"><Strip name={`Price change over ${name}, all bars`} className="h-full">
      <div ref={box} tabIndex={0} role="slider" aria-roledescription="chart" aria-label={`Price change over ${name}`} aria-describedby={about} aria-valuemin={0} aria-valuemax={end} aria-valuenow={i} aria-valuetext={say(bars[i])}
        className="relative h-full cursor-pointer touch-pan-x touch-pan-y select-none rounded-control -outline-offset-2!" style={{ minWidth: bars.length * SLOT }} onPointerMove={move} onPointerDown={move} onPointerLeave={() => point(undefined)} onClick={e => onChoose(under(e))} onKeyDown={keys} onBlur={() => point(undefined)}>
        {v && room && <div aria-hidden="true">{bars.map((b, n) => { const y = yOf(v, b.v), zero = yOf(v, 0), is = b.symbol === chosen; return <div key={b.symbol} data-slot={n} className="absolute inset-y-0" style={{ left: `${n * slot}%`, width: `${slot}%` }}>
          {b.symbol === on && <i className="absolute inset-x-0 top-0 rounded-[3px] bg-raised" style={{ bottom: FOOT }} />}
          <i role="img" {...marks('F262', { value: b.v }, 'pct', { row: b.symbol, period })} aria-label={say(b)} title={say(b)} className={cx('absolute inset-x-[18%] mx-auto max-w-11', b.v < 0 ? 'rounded-b-[2px]' : 'rounded-t-[2px]', is ? 'bg-ink' : 'bg-dim')} style={{ top: Math.min(y, zero), height: Math.max(1, Math.abs(y - zero)) }} />
          <span className={cx('absolute inset-x-px line-clamp-2 text-center text-[12px]/4 wrap-anywhere', is ? 'font-medium text-ink' : 'text-dim')} style={{ top: room.height - FOOT + 6 }}>{parted(shortName(b.symbol))}</span></div>; })}</div>}
      </div></Strip></div>
    <p id={about} className="sr-only">{end ? `${say(bars[0])} is the best over ${name}, and ${say(bars[end])} the worst.` : `${say(bars[0])} over ${name}.`} The arrow keys move from one to the next, and Enter shows what is known of it beside the list.</p>
  </div>;
}
