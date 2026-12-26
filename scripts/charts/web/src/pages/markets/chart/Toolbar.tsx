// The bar over the chart: which symbol, which interval, how it is drawn and what is shown on it. On a phone it also has the way back, and
// opens what stands beside the chart on a wide screen.
import { Fragment, useId, type ReactNode } from 'react';
import * as E from '../../../candle/engine.js';
import { Icon } from '../../../app/Controls';
import { back } from '../../../app/place';
import { INTERVALS } from '../../../app/routes';
import { Btn, ICON, ON, Seg } from '../../../ds/Button';
import { Menu } from '../../../ds/Menu';
import { cx } from '../../../ds/cx';
import { Search } from './Search';
import { FIELD, useEngine } from './engine';

export type Interval = typeof INTERVALS[number][0];
/** What is open over the chart on a phone. */
export type Sheet = '' | 'tools' | 'lists';
const TYPES = [['candles', 'Candles'], ['ha', 'Heikin Ashi'], ['bars', 'Bars'], ['line', 'Line'], ['area', 'Area']];
const SHOWN = [
  ['log', 'Log scale', 'Logarithmic price scale'], ['showTrades', 'My trades', 'Mark your own buys and sales on the chart'],
  ['showLevels', 'Entry levels', 'Mark up to three planned entry prices: demand zones, long-term averages and the valuation model\'s prices'],
  ['showExt', 'Extended hours', 'Show pre-market and after-hours trading: extra bars on intraday charts, and the latest extended price on every chart']] as const;

const Options = ({ name, className, children }: { name: string; className?: string; children: ReactNode }) =>
  <div className={className}><div className="mb-1.5 text-[12px] font-medium text-dim">{name}</div><div className="flex flex-wrap gap-2">{children}</div></div>;
const Type = ({ className }: { className?: string }) => <select value={E.state.type} aria-label="Chart type" onChange={e => E.setType(e.target.value)} className={cx(FIELD, className)}>
  {TYPES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>;

export function Toolbar({ interval, setInterval, sheet, setSheet, indicators }: { interval: Interval; setInterval: (id: Interval) => void; sheet: Sheet; setSheet: (id: Sheet) => void; indicators: () => void }) {
  useEngine();
  const s = E.state, id = useId(), count = SHOWN.filter(([key]) => s[key]).length;
  const opens = (id: Sheet, name: string, shape: string, on = sheet === id) =>
    <button title={name} aria-label={name} aria-expanded={sheet === id} onClick={() => setSheet(sheet === id ? '' : id)} className={cx(ICON, 'md:hidden', on && ON)}><Icon><path d={shape} /></Icon></button>;
  return (
    <div className="vc-bar relative z-10 max-md:z-25 flex min-h-11 flex-none flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-line bg-panel px-4 py-1.5 max-md:flex-nowrap max-md:gap-x-1 max-md:px-2">
      <button onClick={() => back('/markets')} aria-label="Back" title="Back" className={cx(ICON, 'md:hidden')}><Icon><path d="m12 4-6 6 6 6" /></Icon></button>
      <Search />
      <span className="max-[979.98px]:hidden"><Seg label="Interval" items={INTERVALS} value={interval} onChange={id => id === interval ? E.reload() : setInterval(id)} /></span>
      <select value={interval} aria-label="Interval" onChange={e => setInterval(e.target.value as Interval)} className={cx(FIELD, 'flex-none font-medium min-[980px]:hidden')}>{INTERVALS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      <Type className="max-md:hidden" />
      <Btn onClick={indicators} className="max-md:hidden">Indicators</Btn>
      {opens('tools', 'Drawing tools', 'M3 17l3.5-1 9-9-2.5-2.5-9 9zM12 6l2.5 2.5', sheet === 'tools' || !!s.tool)}
      {opens('lists', 'Holdings and watchlist', 'M7 5h10M7 10h10M7 15h10M3 5h.01M3 10h.01M3 15h.01')}
      <span className="ml-auto flex-none"><Menu name="Chart options" title="What the chart shows, zoom and snapshot"
        label={<><span className="md:hidden"><Icon><path d="M4 6h12M4 14h12M8 4v4M12 12v4" /></Icon></span><span className="max-md:hidden">Options</span>{count > 0 && <span className="rounded-full bg-raised px-1.5 text-[12px] text-ink max-md:hidden">{count}</span>}</>}>
        {close => <>
          <Options name="How it is drawn" className="md:hidden"><Type /><Btn onClick={() => { close(); indicators(); }}>Indicators</Btn></Options>
          <Options name="Show on the chart"><div className="grid w-full grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-3 gap-y-2">{SHOWN.map(([key, name, does]) => <Fragment key={key}>
            <Btn on={s[key]} aria-pressed={s[key]} aria-describedby={id + key} onClick={() => E.toggle(key)}>{name}</Btn><span id={id + key} className="text-[12px] leading-snug text-dim">{does}</span></Fragment>)}</div></Options>
          <Options name="View">
            <Btn onClick={() => E.zoom(-1)} title="Zoom out (− key, or scroll)" aria-label="Zoom out" className="max-md:min-w-11">−</Btn>
            <Btn onClick={() => E.zoom(1)} title="Zoom in (+ key, or scroll)" aria-label="Zoom in" className="max-md:min-w-11">+</Btn>
            <Btn onClick={() => E.resetView()} title="Reset zoom and price scale (or double-click the chart)">Reset</Btn>
            <Btn onClick={() => E.snapshot()} title="Save the chart as an image">Snapshot</Btn>
          </Options>
        </>}
      </Menu></span>
    </div>
  );
}
