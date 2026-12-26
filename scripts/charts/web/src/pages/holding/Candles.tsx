// The price of a holding as candles (docs/vaultchart/spec.md, 6.4, 8.3 and 9.4): the engine of the chart page, read-only. It can be moved, zoomed and read;
// indicators and drawing are on the chart page.
import { useEffect, useId, useRef, useState } from 'react';
import * as E from '../../candle/engine.js';
import { useHidden } from '../../app/settings';
import { shortName } from '../../data/names';
import { ICON } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { Bars, Message, Status, Words } from '../markets/chart/Summary';
import { useEngine, useFrame } from '../markets/chart/engine';

/** `cost`: the average cost of a share, as the rest of the holding has it. */
export function Candles({ ticker, interval, cost, className }: { ticker: string; interval: string; cost?: number; className: string }) {
  useEngine();
  const canvas = useRef<HTMLCanvasElement>(null), words = useId(), [table, setTable] = useState(false), [hidden] = useHidden(), name = shortName(ticker);
  useEffect(() => { E.start(canvas.current!, { symbol: ticker, interval, readOnly: true, hideAmounts: hidden, cost }); return E.stop; }, [ticker]);      // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => E.setIntervalId(interval), [interval]);
  useEffect(() => E.setHideAmounts(hidden), [hidden]);
  useEffect(() => E.setCost(cost), [cost]);
  return <>
    <div className={cx('relative', table ? 'h-96' : className)}>
      {/* A finger that goes up or down scrolls the page, and one that goes sideways moves the chart. */}
      <canvas ref={canvas} role="img" aria-label={`Candle chart of ${name}`} aria-describedby={words} aria-hidden={table} className="absolute inset-0 block h-full w-full cursor-crosshair touch-pan-y" />
      {table ? <div data-bars className="absolute inset-0 z-[5] flex flex-col bg-bg"><Words id={words} table /><Bars symbol={name} /></div> : <><Reading /><Words id={words} table={false} /></>}
      <Message />
    </div>
    <div className="mt-2 flex h-8 items-center gap-1 text-[12px] max-md:h-11">
      {!table && <><button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => E.zoom(-1)} className={ICON}><Sign /></button>
        <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => E.zoom(1)} className={ICON}><Sign plus /></button></>}
      <button type="button" onClick={() => setTable(!table)} className="ml-auto rounded-control px-2 font-medium leading-6 text-acc hover:bg-raised max-md:min-h-11 max-md:px-3">{table ? 'Show as chart' : 'Show as table'}</button>
    </div>
    <p className="m-0 flex min-h-10 text-[12px] text-dim max-md:min-h-14"><Status /></p>      {/* as many lines as it takes: nothing under it moves when it comes */}
  </>;
}

/** The bar under the pointer, or else the latest one, and the owner's trades on it. */
function Reading() {
  useEngine(); useFrame();
  const L = E.legend();
  return L && <div className="pointer-events-none absolute left-0 right-[82px] top-1 text-[12px] leading-5">
    <div className="flex flex-wrap gap-x-2 text-text">{L.ohlc.map(([k, v]) => <span key={k}><span className="text-dim">{k}</span> {v}</span>)}<span className="text-ink">{L.change}</span></div>
    {L.trades.map((t, k) => <div key={k} className="text-ink">{t}</div>)}
  </div>;
}

const Sign = ({ plus }: { plus?: boolean }) => <svg viewBox="0 0 16 16" aria-hidden="true" className="h-4 w-4 fill-none stroke-current" strokeWidth="1.5" strokeLinecap="round"><path d={plus ? 'M3 8h10M8 3v10' : 'M3 8h10'} /></svg>;
