// One breaker, drawn: its readings as dots in the order they were recorded, its limit as a line, and the side on which it fails hatched (docs/vaultchart/spec.md, 8.3).
import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { Breaker } from '../../data/api';
import { cx } from '../../ds/cx';
import { LINE, broken, plot } from './BreakerGeometry';

/** The width of an element, from before the first paint on. */
function useWidth() {
  const box = useRef<HTMLDivElement>(null), [width, set] = useState(0);
  useLayoutEffect(() => {
    const el = box.current!, read = () => set(el.clientWidth), watch = new ResizeObserver(read);
    read();
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [box, width] as const;
}

/** The same for one who cannot see it. */
const told = ({ name, op, limit, readings }: Breaker) => `${name}, in the order it was read: ${readings.map(r => [r.period, r.text].filter(Boolean).join(' ')).join(', ')}. It fails ${op === '<' ? 'below' : 'above'} ${limit}.`;

const HALO = 'stroke-bg [paint-order:stroke] [stroke-linejoin:round] [stroke-width:4px]';      // so that a value can be read over the hatching
export function BreakerPlot({ b }: { b: Breaker }) {
  const [box, width] = useWidth(), id = useId(), { limit, readings } = b, g = width > 0 && plot(b, width), marked = broken(b), end = readings.length - 1;
  return <div ref={box} className="min-w-0">{g && <svg role="img" aria-label={told(b)} data-fig="F333" width={width} height={g.height} className="block fill-dim text-[12px]">
    <pattern id={id} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M.5 0v5" className="stroke-dim" opacity=".4" /></pattern>
    <rect x="0" y={g.fails.y} width={g.right} height={g.fails.height} fill={`url(#${id})`} />
    <path d={`M0 ${g.limit}H${g.right}`} className="stroke-dim" />
    <text x={g.right + 8} y={g.limit + 4}>{limit}</text>
    {g.labels.map(l => <g key={l.i} textAnchor="middle">
      {l.value && <text x={l.at} y={l.y} className={cx(HALO, l.i === end ? 'fill-ink font-medium' : 'fill-text')}>{l.value}</text>}
      {l.lines.map((line, i) => <text key={i} x={l.x} y={g.axis + i * LINE}>{line}</text>)}</g>)}
    {g.dots.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={i === end ? 4.5 : 3.5} strokeWidth="4" className={cx('stroke-bg [paint-order:stroke]', marked(i) ? b.state === 'fired' ? 'fill-fired' : 'fill-due' : i === end ? 'fill-ink' : 'fill-text')} />)}
  </svg>}</div>;
}
