// The drawing tools: a rail beside the chart, and on a phone a sheet over it, with their names and how they are used, that closes once a tool is in hand.
import { useEffect, useRef, type ReactNode } from 'react';
import * as E from '../../../candle/engine.js';
import { Icon } from '../../../app/Controls';
import { ON, OVER } from '../../../ds/Button';
import { drop } from '../../../ds/Motion';
import { cx } from '../../../ds/cx';
import { useEngine } from './engine';

const TOOLS: [id: string, title: string, shape: ReactNode][] = [
  ['', 'Select and move (Esc)', <path d="M5 3l10 7-4.5 1L13 16l-2 1-2.5-5L5 15z" />],
  ['trend', 'Trend line: click two points', <><path d="M4 15 16 5" /><circle cx="4" cy="15" r="1.6" /><circle cx="16" cy="5" r="1.6" /></>],
  ['ray', 'Ray: starts at the first point and runs on through the second', <><path d="M4 15 18 3" /><circle cx="4" cy="15" r="1.6" /><circle cx="11" cy="9" r="1.6" /></>],
  ['ext', 'Extended line: runs on in both directions', <><path d="M2 17 18 3" /><circle cx="7" cy="12.6" r="1.6" /><circle cx="13" cy="7.4" r="1.6" /></>],
  ['arrow', 'Arrow: click start, then tip', <path d="M4 16 16 4M9 4h7v7" />],
  ['hline', 'Horizontal line: click a price', <><path d="M2 10h16" /><circle cx="10" cy="10" r="1.6" /></>],
  ['vline', 'Vertical line: click a date', <><path d="M10 2v16" /><circle cx="10" cy="10" r="1.6" /></>],
  ['channel', 'Parallel channel: two points for the line, a third for the width', <path d="M3 12 15 3M5 17 17 8" />],
  ['rect', 'Rectangle: click two corners', <rect x="3" y="5" width="14" height="10" rx="1" />],
  ['ellipse', 'Ellipse: click two corners', <ellipse cx="10" cy="10" rx="7.5" ry="5" />],
  ['fib', 'Fibonacci retracement: click two points', <path d="M3 4h14M3 8h14M3 11h14M3 16h14" />],
  ['measure', 'Measure price change and bars between two points', <path d="M5 3v14M3 5l2-2 2 2M3 15l2 2 2-2M10 6h7M10 10h5M10 14h7" />],
  ['text', 'Text: click where it should go', <path d="M5 5h10M10 5v11" />],
  ['brush', 'Brush: hold and drag to draw freehand', <path d="M3 15c3-9 5 3 8-3s4-6 6-6" />],
];
const TOOL = 'grid h-8 w-8 flex-none place-items-center rounded-control max-md:flex max-md:h-auto max-md:min-h-11 max-md:w-auto max-md:items-start max-md:gap-2.5 max-md:px-2 max-md:py-1.5 max-md:text-left';
const Tool = ({ title, on, onClick, children }: { title: string; on?: boolean; onClick: () => void; children: ReactNode }) => {
  const [name, how] = title.replace(/ \(.*\)$/, '').split(': ');      // a phone has no key for it
  return <button title={title} aria-label={title} aria-pressed={on} onClick={onClick} className={cx(TOOL, on ? ON : cx('text-text', OVER))}><Icon>{children}</Icon>
    <span className="text-[13px] leading-tight md:hidden">{name}{how && <span className="mt-0.5 block text-[12px] text-dim">{how}</span>}</span></button>;
};

function removeAll() {
  const n = E.dlist().length;
  if (n && confirm(`Remove all ${n} drawing(s) on ${E.state.symbol}? Undo brings them back.`)) E.clearDrawings();
}

export function Tools({ open, close }: { open: boolean; close: () => void }) {
  useEngine();
  const s = E.state, box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) drop(box.current); }, [open]);
  return (
    <div ref={box} role="group" aria-label="Drawing tools" className={cx('flex w-11 flex-none flex-col items-center gap-0.5 overflow-y-auto border-r border-line bg-panel py-2',
      'max-md:absolute max-md:inset-x-2 max-md:top-2 max-md:z-[6] max-md:grid max-md:max-h-[calc(100%-1rem)] max-md:w-auto max-md:grid-cols-2 max-md:items-stretch max-md:gap-1 max-md:rounded-card max-md:border max-md:p-2 max-md:shadow-float', !open && 'max-md:hidden')}>
      {TOOLS.map(([id, title, shape]) => <Tool key={id} title={title} on={s.tool === id} onClick={() => { E.setTool(id); close(); }}>{shape}</Tool>)}
      <hr className="my-1 w-6 border-line max-md:col-span-2 max-md:w-full" />
      <Tool title="Magnet: snap new points to the nearest open, high, low or close" on={s.magnet} onClick={() => E.toggle('magnet')}><path d="M5 4v6a5 5 0 0 0 10 0V4h-3v6a2 2 0 0 1-4 0V4z" /></Tool>
      <Tool title="Hide or show all drawings" on={s.hideDraw} onClick={() => E.toggle('hideDraw')}><path d="M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5z" /><circle cx="10" cy="10" r="2" /></Tool>
      <Tool title="Undo the last change to the drawings (Ctrl+Z)" onClick={() => E.undo()}><path d="M8 4 4 8l4 4M4 8h8a4 4 0 0 1 0 8H8" /></Tool>
      <Tool title="Remove all drawings on this symbol" onClick={removeAll}><path d="M5 6h10M8 6V4h4v2M6 6l1 10h6l1-10" /></Tool>
    </div>
  );
}
