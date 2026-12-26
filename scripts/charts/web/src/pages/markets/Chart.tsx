// The chart page (docs/vaultchart/spec.md, 8.5): the candle chart of any symbol, with drawing tools, indicators, and the holdings and the watchlist
// beside it. What the chart does is in candle/engine.js; the parts in chart/ show its state and call it. Only this page and the price of a holding load the engine.
import { useEffect, useId, useRef, useState } from 'react';
import * as E from '../../candle/engine.js';
import type { Inst } from '../../candle/engine.js';
import { useChoice } from '../../app/place';
import { shortName } from '../../data/names';
import { Btn } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { DrawBar } from './chart/DrawBar';
import { IndicatorPicker, IndicatorSettings } from './chart/Indicators';
import { Legend } from './chart/Legend';
import { SidePanel } from './chart/SidePanel';
import { Bars, Message, Status, Words } from './chart/Summary';
import { Toolbar, type Interval, type Sheet } from './chart/Toolbar';
import { Tools } from './chart/Tools';
import { useEngine, useNoPageZoom, useRun } from './chart/engine';
import { useLists } from './lists';

/** Drawings are kept in this browser and nowhere else, so it is said when that did not work. */
function Unsaved() {
  useEngine();
  const [read, setRead] = useState(0), { unsaved } = E.ui;
  if (!unsaved || unsaved === read) return null;
  return <div role="alert" className="flex flex-none items-center justify-between gap-3 border-t border-line bg-raised px-4 py-1.5 text-[13px] text-ink max-md:px-3">
    <span>Your drawings could not be saved: this browser’s storage is full or blocked. They stay on the chart until you close or reload this window.</span><Btn onClick={() => setRead(unsaved)}>Close</Btn></div>;
}

/** The room of the line under the chart, as many lines as it takes at each width: the chart must not move when it comes. */
const LINES = 'min-h-8 max-[950px]:min-h-[41px] max-md:min-h-[57px] max-[400px]:min-h-[73px]';

export function Chart({ symbol = 'AAPL' }: { symbol?: string }) {
  useEngine();
  const canvas = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), words = useId(), [interval, setInterval] = useChoice<Interval>('i');
  const [picker, setPicker] = useState(false), [editing, setEditing] = useState<Inst | null>(null), [table, setTable] = useState(false), [sheet, setSheet] = useState<Sheet>(''), { watch } = useLists();
  useRun(canvas, symbol, interval);
  useEffect(() => E.setWatch(watch), [watch]);
  useEffect(() => setSheet(''), [symbol]);
  useNoPageZoom(box);
  const name = shortName(symbol);
  const open = (id: Sheet) => { if (id === 'tools') setTable(false); setSheet(id); };      // the tools are for the chart itself
  const turn = () => { E.setTool(''); E.select(null); setSheet(''); setTable(!table); };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Toolbar interval={interval} setInterval={setInterval} sheet={sheet} setSheet={open} indicators={() => { setSheet(''); setPicker(true); }} />
      <div ref={box} className="relative flex min-h-0 flex-1 max-md:overflow-clip">
        <div className="relative flex min-w-0 flex-1">
          <div inert={table} className="flex min-w-0 flex-1">
            <Tools open={sheet === 'tools'} close={() => setSheet('')} />
            <section aria-label="Chart" className="relative min-w-0 flex-1 touch-none">
              <canvas ref={canvas} role="img" aria-label={`Candle chart of ${name}`} aria-describedby={words} className="absolute inset-0 block h-full w-full cursor-crosshair touch-none" />
              {!table && <><Legend edit={setEditing} /><DrawBar /><Message /><Words id={words} table={false} /></>}
              {sheet === 'tools' && <div aria-hidden="true" onClick={() => setSheet('')} className="absolute inset-0 z-[5] md:hidden" />}
            </section>
          </div>
          {table && <div data-bars className="absolute inset-0 z-[5] flex flex-col bg-bg"><Words id={words} table /><Bars symbol={name} /><Message /></div>}
        </div>
        <SidePanel open={sheet === 'lists'} close={() => setSheet('')} />
      </div>
      <Unsaved />
      <footer className={cx('flex flex-none items-center gap-3 border-t border-line bg-panel pl-4 pr-2 text-[12px] text-dim max-md:pl-3 max-md:pr-1', LINES)}>
        <Status />
        <button onClick={turn} className="min-h-6 flex-none rounded-control px-2 font-medium text-text hover:bg-raised hover:text-ink max-md:min-h-11">{table ? 'Show as chart' : 'Show as table'}</button>
      </footer>
      <IndicatorPicker open={picker} onClose={() => setPicker(false)} edit={inst => { setPicker(false); setEditing(inst); }} />
      <IndicatorSettings inst={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
