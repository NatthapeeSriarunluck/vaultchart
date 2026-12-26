// How a group or a holding looks wherever it stands on the page of the allocation: the same colour in the map, the ring and the list. The cash has none and is hatched.
import type { CSSProperties, SyntheticEvent } from 'react';
import type { Tile } from '../../charts/Treemap';
import { HATCH } from './HoldingMap';

const FILL = 26;      // how much of its colour a tile has, in hundredths: the words on it can be read in both looks
// Written out in full, as only a token whose whole name stands somewhere in the code gets into the CSS.
const PAINTS: Record<string, string> = { c1: 'var(--color-c1)', c2: 'var(--color-c2)', c3: 'var(--color-c3)', c4: 'var(--color-c4)', c5: 'var(--color-c5)', c6: 'var(--color-c6)', c7: 'var(--color-c7)', c8: 'var(--color-c8)', dim: 'var(--color-dim)' };
export const paint = (colour: string) => PAINTS[colour];
export const tiled = (colour?: string): Pick<Tile, 'bar' | 'style'> => colour ? { bar: colour, style: { background: `color-mix(in srgb, ${paint(colour)} ${FILL}%, var(--color-panel))` } } : { style: HATCH };
const swatch = (colour?: string): CSSProperties => colour ? { background: paint(colour) } : { ...HATCH, boxShadow: 'inset 0 0 0 1px var(--color-dim)' };
export const Swatch = ({ colour }: { colour?: string }) => <i aria-hidden="true" style={swatch(colour)} className="h-3 w-3 flex-none rounded-[3px]" />;

const keyOf = (el: Element | null) => { const at = el?.closest<HTMLElement>('[data-tile], [data-key]')?.dataset; return at?.tile ?? at?.key; };
/** What the pointer or the focus is on, and the same group in the other drawings, are marked. This changes no state, so the map is not laid out again. */
export function near(e: SyntheticEvent<HTMLElement>) {
  const id = e.type === 'pointerleave' || e.type === 'blur' ? undefined : keyOf(e.target as Element);
  for (const el of e.currentTarget.querySelectorAll<HTMLElement>('[data-tile], [data-key]')) el.toggleAttribute('data-near', id !== undefined && keyOf(el) === id);
}
