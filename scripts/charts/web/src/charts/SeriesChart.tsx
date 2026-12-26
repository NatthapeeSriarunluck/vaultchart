// One line chart of an answer that is here or on its way: its legend, the chart with a crosshair that a pointer and the arrow keys move, and the same
// figures as a table (docs/vaultchart/spec.md, 7.2, 7.7 and 7.8). SeriesPlot asks for the answer; a holding brings its own.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { moment } from '../app/Controls';
import { useHidden } from '../app/settings';
import type { Mark, Figure, Method, Period, SeriesAnswer } from '../data/api';
import { SLOW, retry } from '../data/client';
import { moves } from '../ds/Motion';
import { Fig } from '../figures/Fig';
import { dated, write, type Style } from '../figures/format';
import { Btn } from '../ds/Button';
import { cx } from '../ds/cx';
import { useTheme } from '../ds/theme';
import { useAway } from './away';
import { Crosshair, Level, Sample, Shade, TradeName, Trades, tradeWord, tradesOn } from './Crosshair';
import { useLibrary } from './library';
import { painter, type Painter } from './painter';
import { dayOf, nearest, reached, tradeMarks, view, xOf, yOf, type Line, type Plot, type Role } from './scale';
import { Point, SeriesTable, cut } from './SeriesTable';
import { useSize } from './size';
import { look, strokes } from './theme';

/** What a chart is and how it is written. It is drawn again when one of these is another object, so keep them outside the component or in a memo. */
export type Shown = {
  /** The figure's id, and the name of the chart. */
  fig: string; name: string;
  /** The lines to show, by their id in the answer, in the order of the legend. */
  show: Record<string, { role: Role; name: string }>;
  as: Style;
  /** What the axis says at a value; `step` is the distance between two grid lines. */
  axis: (v: number, step: number) => string;
  /** One sentence that says what the chart shows. */
  summary: (a: SeriesAnswer) => string;
  /** The holding that the chart is about, when it is about one. */
  of?: string;
  /** A value that lies across the whole chart, with its name and its own figure. */
  level?: { fig: string; name: string; v: Figure };
  /** Nought is on the axis, also when no value is near it: for a gain or a fall. */
  zero?: boolean;
  /** The owner's trades that came with the answer are drawn. On the chart of a holding (`of`) they always are. */
  trades?: boolean;
  /** The legend only names the lines, as their last values stand over the chart already. */
  bare?: boolean;
  /** What lies between two points, when it is not a day. */
  every?: string;
};
export type Picking = {
  /** A day was clicked, or Enter was pressed on it. `x` and `y` are in the window, as those of a pointer, on the first line that has a value there. */
  onPick?: (date: string, x: number, y: number) => void;
  /** What Enter does, for who cannot see it. */
  hint?: string;
  /** The day that was picked: it keeps its crosshair and its words. */
  picked?: string;
  /** The days from this one on are shaded: something beside the chart is about them. */
  shade?: string;
};
/** A chart with its answer. Nothing here says that the answer is the one asked for: the figures keep the names they came with. */
export type Drawn = Shown & { a: SeriesAnswer };
/** What was asked for, until there is something to draw. */
export type Asked = Pick<Shown, 'fig' | 'show'> & { period?: Period; method?: Method };
export const BOX = 'h-80 max-md:h-[220px]';
const NOTHING: Asked = { fig: '', show: {} };

type Lined = Drawn & { lines: Line[] };
const NONE: Mark[] = [];
const tradesOf = (drawn?: Drawn) => drawn?.of || drawn?.trades ? drawn.a.marks : NONE;
export function SeriesChart({ drawn: given, asked = NOTHING, at = 0, error = '', waiting = false, className = BOX, onPick, hint, picked, shade }: Picking & { drawn?: Drawn; asked?: Asked; at?: number; error?: string; waiting?: boolean; className?: string }) {
  const [table, setTable] = useState(false), drawn = useMemo((): Lined | undefined => given && { ...given, lines: Object.entries(given.show).flatMap(([id, how]) => { const line = given.a.lines.find(l => l.id === id); return line ? [{ id, ...how, values: line.values }] : []; }) }, [given]);
  const grouped = useMemo(() => !!drawn && tradeMarks(tradesOf(drawn), drawn.a.dates).grouped, [drawn]);
  const failed = !drawn && !!error, why = failed ? error : drawn?.a.withheld;
  const box = cx('relative min-w-0', className), legend = drawn?.lines.length ? drawn.lines : Object.entries(asked.show).map(([id, how]) => ({ id, ...how }));
  return <div className="relative flex flex-col">
    <ul className={cx('m-0 mb-2 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-[12px] leading-5 md:pr-28', !drawn?.bare && 'max-md:grid')}>
      {strokes(legend).map((stroke, i) => <li key={legend[i].id} className="md:whitespace-nowrap"><Sample stroke={stroke} />{legend[i].name}
        {drawn && !drawn.bare && 'values' in legend[i] && <b className="ml-1.5 font-semibold text-ink"><Point {...drawn} line={legend[i] as Line} i={drawn.a.dates.length - 1} /></b>}</li>)}
      {drawn?.level && !why && <li className="md:whitespace-nowrap"><i aria-hidden="true" className="mr-1.5 inline-block w-[22px] border-t border-dashed border-dim align-middle" />{drawn.level.name}<b className="ml-1.5 font-semibold text-ink"><Fig id={drawn.level.fig} v={drawn.level.v} as={drawn.as} toned={false} row={drawn.of} /></b></li>}
      {!why && (['BUY', 'SELL'] as const).filter(action => tradesOf(drawn).some(m => m.action === action)).map(action => <li key={action}><TradeName action={action} />{grouped && ', by month'}</li>)}
    </ul>
    {!why && <button onClick={() => setTable(!table)} className="order-last mt-1 self-end rounded-control px-2 text-[12px] font-medium leading-6 text-acc hover:bg-raised max-md:min-h-11 max-md:px-3 md:absolute md:right-0 md:top-0 md:mt-0 md:-translate-y-0.5">{table ? 'Show as chart' : 'Show as table'}</button>}
    {why ? <div data-fig={drawn?.fig ?? asked.fig} data-period={drawn?.a.period ?? asked.period} data-method={drawn?.a.method ?? asked.method} aria-busy={waiting} className={cx('grid place-content-center justify-items-center gap-1 text-center text-dim', box)}><span aria-hidden="true">—</span>{why}{failed && <Btn onClick={retry} className="mt-2 max-md:min-h-11">Try again</Btn>}</div>
      : table && drawn ? <div aria-busy={waiting}><SeriesTable {...drawn} trades={tradesOf(drawn)} className={box} /></div>
      : <Drawing drawn={drawn} waiting={waiting} className={box} onPick={onPick} hint={hint} picked={picked} shade={shade} />}
    {drawn && error && <p role="status" className="m-0 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-text"><i aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-due" />{error === SLOW ? 'The chart is not updated yet.' : 'The chart could not be updated.'} It is from {moment(at)}. <Btn onClick={retry} className="max-md:min-h-11">Try again</Btn></p>}
  </div>;
}

/** Text on a canvas does not change by itself when its font comes. */
function useFonts() {
  const [ready, set] = useState(() => document.fonts.status === 'loaded');
  useEffect(() => { let live = true; document.fonts.ready.then(() => { if (live) set(true); }); return () => { live = false; }; }, []);
  return ready;
}

/** How many pixels of the screen stand in one of the page: it changes with the zoom of the browser, and from one screen to another. */
function useRatio() {
  const [ratio, set] = useState(devicePixelRatio);
  useEffect(() => {
    const media = matchMedia(`(resolution: ${ratio}dppx)`), read = () => set(devicePixelRatio);
    media.addEventListener('change', read);
    return () => media.removeEventListener('change', read);
  }, [ratio]);
  return ratio;
}

function Drawing({ drawn, waiting, className, onPick, hint, picked, shade }: Picking & { drawn?: Lined; waiting: boolean; className: string }) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), chart = useRef<Painter>(undefined), about = useId();
  const library = useLibrary(box), size = useSize(box), theme = useTheme(), fonts = useFonts(), ratio = useRatio(), [hidden] = useHidden(), [ready, setReady] = useState(false), here = ready && !!drawn;
  const plot = useMemo((): Plot | undefined => {
    if (!drawn || !size?.width || !size.height) return;
    const { a, lines, axis, of = '', level, zero } = drawn, values = [...lines.map(l => l.values), ...(level ? [[level.v.value]] : []), ...(zero ? [[0]] : [])];
    return { scope: [a.base, a.basis, a.portfolio, of].join(), about: [a.kind, a.period, a.method].join(), dates: a.dates, lines, view: view(a.dates, values, axis, size) };
  }, [drawn, size, hidden]);      // the axis writes dots while amounts are hidden
  useEffect(() => {
    if (!plot || !library || library === 'failed') return;
    if (chart.current && ready) return chart.current.draw(plot, look(), !moves());
    chart.current ??= painter(library, canvas.current!, plot, look());
    const next = setTimeout(() => setReady(true));
    return () => clearTimeout(next);
  }, [plot, library, theme, fonts, ratio, ready]);
  useEffect(() => () => { chart.current?.dispose(); chart.current = undefined; setReady(false); }, [ratio]);      // the library takes the ratio once

  // The day under the pointer, or the one that the keys have reached. Only what the keys reach is read out: with a pointer it would never stop talking.
  const [day, setDay] = useState<string | null>(null), [said, setSaid] = useState<string>();
  const dates = drawn?.a.dates ?? [], marks = tradesOf(drawn), end = dates.length - 1, find = (date?: string | null) => date ? dates.indexOf(date) : -1;
  const at = find(day) < 0 ? find(picked) : find(day), reading = find(said) < 0 ? end : find(said);
  const point = (i: number) => { setDay(dates[i]); chart.current?.finish(); };
  useAway(box, day !== null, () => setDay(null));
  const under = (e: { clientX: number }) => plot && nearest(plot.view, dates, e.clientX - box.current!.getBoundingClientRect().left);
  const move = (e: PointerEvent) => { const i = under(e); if (i !== undefined) point(i); };
  const pick = (i?: number) => {
    const line = i === undefined ? undefined : plot?.lines.find(l => l.values[i] != null), rect = box.current!.getBoundingClientRect();
    if (!plot || waiting || i === undefined || !line || !onPick) return;      // the chart that is on its way may not have this day
    setSaid(dates[i]);
    onPick(dates[i], rect.left + xOf(plot.view, dayOf(dates[i])), rect.top + yOf(plot.view, line.values[i]!));
  };
  const keys = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const from = find(day) < 0 ? reading : find(day), to = reached(e.key, from, end);
    if (e.key === 'Enter' && onPick) { e.preventDefault(); pick(from); }
    if (to === undefined || end < 0) return;
    e.preventDefault();
    point(to); setSaid(dates[to]);
  };
  const tell = (i: number) => drawn && i >= 0 ? `${dated(dates[i])}: ${drawn.lines.map(l => `${l.name} ${l.values[i] == null ? '—' : write(l.values[i]!, drawn.as, drawn.a.base)}`).join(', ')}${tradesOn(marks, dates[i]).map(action => `. ${tradeWord(action)}`).join('')}` : '';
  return <div aria-busy={waiting || !drawn || !ready && library !== 'failed'}>
    <div ref={box} tabIndex={drawn ? 0 : -1} role="slider" aria-roledescription="chart" aria-label={drawn?.name ?? 'Chart'} aria-describedby={about} aria-valuemin={0} aria-valuemax={Math.max(0, end)} aria-valuenow={Math.max(0, reading)} aria-valuetext={tell(reading)}
      className={cx('touch-pan-y select-none rounded-control', className)} onPointerMove={move} onPointerDown={move} onPointerLeave={e => { if (e.pointerType !== 'touch') setDay(null); }} onPointerCancel={() => setDay(null)} onClick={e => pick(under(e))} onKeyDown={keys}
      onFocus={e => { if (end >= 0 && e.target.matches(':focus-visible')) { setDay(dates[reading]); setSaid(dates[reading]); } }} onBlur={() => setDay(null)}>
      {!here && library !== 'failed' && <Waiting />}
      {library === 'failed' ? <p className="absolute inset-0 m-0 grid place-content-center text-center text-dim">The chart could not be loaded. The table has the same figures.</p>
        : <canvas ref={canvas} aria-hidden="true" data-fig={drawn?.fig} data-period={drawn?.a.period} data-method={drawn?.a.method ?? undefined} className={cx('absolute inset-0 h-full w-full', onPick && 'cursor-pointer!', here ? moves() && 'transition-opacity duration-(--time-move)' : 'opacity-0')} />}      {/* it goes at once: it is of another portfolio or currency, or has amounts that were hidden since */}
      {plot && drawn && ready && library !== 'failed' && <>{shade && <Shade view={plot.view} from={shade} />}{drawn.level?.v.value != null && <Level view={plot.view} value={drawn.level.v.value} />}{marks.length > 0 && <Trades plot={plot} marks={marks} />}</>}
      {plot && drawn && at >= 0 && ready && <Crosshair marks={marks} plot={plot} i={at} write={v => write(v, drawn.as, drawn.a.base)} />}
    </div>
    <p id={about} className="sr-only">{drawn && (cut(drawn.a) ? 'The latest days are being read.' : drawn.summary(drawn.a))} The arrow keys move from {drawn?.every ?? 'day'} to {drawn?.every ?? 'day'}.{onPick && hint && ` ${hint}`}</p>
  </div>;
}

/** What stands in the room of the chart until it is here: its grid lines. */
const Waiting = () => <span className="absolute inset-0 grid content-evenly gap-0 pb-6 pr-[62px]"><span className="sr-only">Loading the chart…</span>{[1, 2, 3, 4, 5].map(n => <i key={n} className="h-px bg-line/70" />)}</span>;
