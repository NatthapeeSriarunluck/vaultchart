// The holdings as a ring: a slice is as long as the holding's share of the value, and a line leads from it to its logo, its ticker and that share.
import { useRef } from 'react';
import { Link } from '../../app/place';
import { holdingPath } from '../../app/routes';
import { callouts, highest } from '../../charts/callouts';
import { Donut } from '../../charts/Donut';
import { useSize } from '../../charts/size';
import { shortName } from '../../data/names';
import { cx } from '../../ds/cx';
import { Logo } from '../../ds/Logo';
import { Fig } from '../../figures/Fig';
import type { PageProps } from '../parts';
import { CASH, holdingRows } from './columns';
import { Swatch, near, paint } from './Look';
import { colours } from './shares';

const WIDE = { label: 210, step: 42, least: 520, ring: 320 }, SMALL = { label: 88, step: 44, least: 360, ring: 220 };      // px; 44 is the height of a finger
const NARROW = 640, GAP = 28;      // px: below this there is no room for the names of the companies; and what a line has beside the ring

/** What the ring is of, the largest first. `token`: its colour, and none for the cash. `holding`: the ticker it opens, whose logo it has. */
export function slicesOf(D: PageProps['D']) {
  const colour = colours(D.allocation.holdings);
  return holdingRows(D).filter(r => (r.weight.value ?? 0) > 0).sort((a, b) => b.weight.value! - a.weight.value!).map(r => { const cash = r.ticker === CASH, token = colour.get(r.ticker);
    return { id: r.ticker, name: cash ? CASH : shortName(r.ticker), share: r.weight, fig: 'F021', at: { row: r.ticker }, token, colour: token && paint(token), holding: cash ? undefined : r.ticker, company: cash ? undefined : r.name }; });
}
export const counted = (D: PageProps['D']) => `${D.holdings.length} ${D.holdings.length === 1 ? 'holding' : 'holdings'}`;

export function HoldingPie({ D }: PageProps) {
  const box = useRef<HTMLDivElement>(null), size = useSize(box), slices = slicesOf(D), shares = slices.map(s => s.share.value!);
  const width = size?.width ?? 0, small = width < NARROW, { label, step, least, ring: most } = small ? SMALL : WIDE;
  const height = highest(shares, step, least), ring = Math.max(0, Math.min(most, width - 2 * (label + GAP))), places = callouts(shares, { width, height, ring, label, step });
  return <div>
    <div ref={box} onPointerOver={near} onPointerLeave={near} onFocus={near} onBlur={near} style={{ height }} className="relative mx-auto max-w-[960px] [&_polyline[data-near]]:stroke-ink [&_svg:has(path[data-near])_path:not([data-near])]:opacity-30">
      {size && <>
        <svg aria-hidden="true" width={width} height={height} className="absolute inset-0">
          {places.map(({ line }, i) => <polyline key={slices[i].id} data-key={slices[i].id} points={line.map(p => `${p.x},${p.y}`).join(' ')} fill="none" strokeWidth="1" className="stroke-dim" />)}</svg>
        <div className="absolute top-1/2 left-1/2 -translate-1/2" style={{ width: ring }}>
          <Donut name="Ring: holdings by value" slices={slices}><span className="text-h2 font-sans font-normal text-ink">{D.holdings.length}</span><span className="text-[12px]/4 text-dim">{D.holdings.length === 1 ? 'holding' : 'holdings'}</span></Donut></div>
        <ul aria-label="Holdings by value" className="m-0 list-none p-0">{slices.map((s, i) => { const { side, y } = places[i], left = side === 'left';
          const share = <Fig id="F021" v={s.share} as="share1" row={s.id} className="text-text" />, name = <b className="min-w-0 font-semibold text-ink [overflow-wrap:anywhere]">{s.name}</b>, swatch = <Swatch colour={s.token} />, line = cx('flex items-center gap-1.5', left && 'justify-end');
          const words = small ? <><span className={line}>{s.holding && <Logo symbol={s.holding} size={18} />}{name}</span><span className={line}>{swatch}{share}</span></>
            : <span className={cx('flex items-center gap-2.5', left && 'flex-row-reverse')}>{s.holding && <Logo symbol={s.holding} size={28} />}
              <span className="min-w-0"><span className={line}>{swatch}{name}{share}</span>{s.company && <small className="block truncate text-[12px]/4 text-dim">{s.company}</small>}</span></span>;
          const look = cx('flex h-full w-full flex-col justify-center rounded-control no-underline', left ? 'pr-2 text-right' : 'pl-2 text-left', small ? 'text-[12px]/4' : 'text-note/5');
          return <li key={s.id} data-key={s.id} className="absolute data-near:bg-raised" style={{ [side]: 0, top: y - step / 2, width: label, height: step }}>
            {s.holding ? <Link to={holdingPath(s.holding)} data-holding={s.holding} className={look}>{words}</Link> : <div className={look}>{words}</div>}</li>; })}</ul></>}
    </div>
    <p className="m-0 mt-3 max-w-[84ch] text-note text-dim">A slice is as long as the holding's share of the value now. The eight largest have a colour of their own, and the smaller ones are grey.{D.cash && ' Cash is hatched.'} Table has the same shares as a list.</p>
  </div>;
}
