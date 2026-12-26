// A ring: how a whole is divided, clockwise from the top (docs/vaultchart/spec.md, 7.2). A slice says its name and its value to a screen reader and under the pointer.
// The list beside a ring has the same in words, and what a slice opens can be opened there with the keyboard.
import { useId, type ReactNode } from 'react';
import type { Figure } from '../data/api';
import { useScope } from '../data/scope';
import { marks, say, type At } from '../figures/Fig';

/** `share`: of the whole, as the server gives it, and `fig` its id. `colour`: a colour of CSS, and none for the cash, which is hatched. `holding`: the ticker it opens. `open`: what a click on a group does. */
export type Slice = { id: string; name: string; share: Figure; fig: string; at: At; colour?: string; holding?: string; open?: () => void };

const SIZE = 200, OUT = 99, IN = 68, TURN = 2 * Math.PI, SEAM = 1e-4;      // a slice that is the whole ring stops just short of its own start
const at = (radius: number, angle: number) => `${SIZE / 2 + radius * Math.sin(angle)} ${SIZE / 2 - radius * Math.cos(angle)}`;
/** The outline of a slice, from one part of the turn to another. */
export function slice(from: number, to: number) {
  const a = from * TURN, b = Math.min(to * TURN, a + TURN - SEAM), long = b - a > Math.PI ? 1 : 0;
  return `M${at(OUT, a)}A${OUT} ${OUT} 0 ${long} 1 ${at(OUT, b)}L${at(IN, b)}A${IN} ${IN} 0 ${long} 0 ${at(IN, a)}Z`;
}

/** `one`: the slice that is open; the others step back. `children` stand in the middle. */
export function Donut({ name, slices, one, className, children }: { name: string; slices: Slice[]; one?: string; className?: string; children?: ReactNode }) {
  const { base } = useScope(), hatch = useId(), sizes = slices.map(s => s.share.value ?? 0), start = (i: number) => sizes.slice(0, i).reduce((a, b) => a + b, 0);
  return <div className={`relative aspect-square ${className ?? ''}`}>
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} role="group" aria-label={name} className="block w-full">
      <defs><pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" className="fill-panel" /><rect width="1.5" height="6" className="fill-dim" /></pattern></defs>
      {slices.map((s, i) => sizes[i] > 0 && <path key={s.id} role="img" data-key={s.id} data-holding={s.holding} {...marks(s.fig, s.share, 'share1', s.at)} d={slice(start(i), start(i) + sizes[i])} onClick={s.open}
        fill={s.colour ?? `url(#${hatch})`} strokeWidth={slices.length > 1 ? 2 : 0} className={`stroke-bg ${s.open || s.holding ? 'cursor-pointer' : ''} ${one && one !== s.id ? 'opacity-30' : ''}`}><title>{`${s.name}: ${say(s.share, 'share1', base)}`}</title></path>)}
    </svg>
    <div className="pointer-events-none absolute inset-[19%] grid place-content-center text-center">{children}</div>
  </div>;
}
