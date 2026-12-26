// A map: tiles as large as their share, the largest first (docs/vaultchart/spec.md, 7.2, 7.7 and 8.5). Each tile is a link to its holding or opens its group.
// It is made of ordinary elements, so that each can be reached with Tab, read out and tested. What does not fit in a small tile stands in the list beside the map, or in the other views of the page.
import { useLayoutEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { Link } from '../app/place';
import { holdingPath } from '../app/routes';
import { DRAW, moves } from '../ds/Motion';
import { cx } from '../ds/cx';
import { squarify, type Rect } from './squarify';
import { useSize } from './size';

/** `size`: its share, as the server gives it. `says`: what is read out after its name. `marks`: those of its figure (figures/Fig.tsx). `bar`: the colour of its kind.
 *  `under`: what stands under the name, one line each, as far as there is room. `holding`: the ticker it opens. `open`: what a click on a group does. */
export type Tile = { id: string; name: string; size: number; says: string; under: ReactNode[]; marks?: Record<string, string | undefined>; bar?: string; style?: CSSProperties; 'data-tint'?: string; holding?: string; open?: () => void };

const GAP = 2, NAME = { w: 40, h: 26 }, LINE = 18, LARGE = { w: 190, h: 120 }, NARROW = 64;      // px
let pen: CanvasRenderingContext2D | undefined;
/** How wide a name is in a small tile, in px. */
const long = (name: string) => { pen ??= document.createElement('canvas').getContext('2d')!; pen.font = `500 13px ${getComputedStyle(document.body).fontFamily}`; return pen.measureText(name).width; };
/** `k` says which group is open: the map of another one grows out of the tile that was pressed. */
export function Treemap({ name, tiles, k = '', className = 'h-[440px] max-md:h-[360px]' }: { name: string; tiles: Tile[]; k?: string; className?: string }) {
  const box = useRef<HTMLUListElement>(null), size = useSize(box), pressed = useRef<Rect>(undefined);
  const rects = useMemo(() => size ? squarify(tiles.map(t => t.size), { x: 0, y: 0, w: size.width, h: size.height }) : [], [tiles, size]);
  useGrow(box, k, pressed, rects, tiles, size && `${size.width}x${size.height}`);
  return <ul ref={box} aria-label={name} className={cx('relative m-0 list-none overflow-hidden rounded-card p-0', className)}>
    {rects.map((r, i) => { const t = tiles[i], open = t.open && (() => { pressed.current = r; t.open!(); }); return r.w > 0 && r.h > 0 && <li key={t.id} data-tile={t.id} className="absolute" style={{ left: r.x, top: r.y, width: Math.max(1, r.w - GAP), height: Math.max(1, r.h - GAP) }}>
      <Body t={t} r={r} open={open} /></li>; })}</ul>;
}

function Body({ t, r, open }: { t: Tile; r: Rect; open?: () => void }) {
  const large = r.w >= LARGE.w && r.h >= LARGE.h, edge = r.w < NARROW ? 4 : 6;
  // A ticker that is cut looks like another one, as AAPL80 like AAPL, so it is there as a whole or not at all. The name of a group can be told from its beginning.
  const named = r.w >= NAME.w && r.h >= NAME.h && (!t.holding || large || long(t.name) <= r.w - GAP - 2 * edge), room = Math.floor((r.h - (large ? 44 : 30)) / LINE);
  const all = { ...t.marks, 'data-tint': t['data-tint'], 'aria-label': `${t.name}: ${t.says}`, style: { ...t.style, ...(t.bar ? { boxShadow: `inset 0 3px var(--color-${t.bar})` } : {}) },
    className: cx('flex h-full w-full flex-col overflow-hidden rounded-[3px] text-left text-ink no-underline -outline-offset-2! hover:brightness-115', large ? 'p-3' : edge === 4 ? 'px-1 py-1' : 'px-1.5 py-1', !t.style && 'bg-raised') };
  const words = named && <><span className={cx('block truncate font-medium', large ? 'text-[17px]/6' : 'text-note/5')}>{t.name}</span>{r.w >= 56 && t.under.slice(0, Math.max(0, room)).map((line, i) => <span key={i} className="block truncate text-[12px]/4.5">{line}</span>)}</>;
  return t.holding ? <Link to={holdingPath(t.holding)} data-holding={t.holding} {...all}>{words}</Link> : open ? <button type="button" onClick={open} {...all}>{words}</button> : <div role="img" {...all}>{words}</div>;
}

/** What was pressed opens in its place; other tiles go to where they belong now. */
function useGrow(box: { current: HTMLElement | null }, k: string, pressed: { current: Rect | undefined }, rects: Rect[], tiles: Tile[], size?: string) {
  const was = useRef<{ k: string; size: string; at: Map<string, Rect> }>(undefined);
  useLayoutEffect(() => {
    if (!size) return;
    const before = was.current, from = pressed.current, { width: W, height: H } = box.current!.getBoundingClientRect();
    was.current = { k, size, at: new Map(tiles.map((t, i) => [t.id, rects[i]])) };
    if (!before || before.size !== size || !moves()) return;
    if (before.k !== k) {
      pressed.current = undefined;
      if (from && k) box.current!.animate([{ transformOrigin: '0 0', transform: `translate(${from.x}px, ${from.y}px) scale(${from.w / W}, ${from.h / H})` }, { transformOrigin: '0 0', transform: 'none' }], DRAW);
      return;
    }
    for (const li of box.current!.children) {
      const el = li as HTMLElement, old = before.at.get(el.dataset.tile!), { offsetLeft: x, offsetTop: y, offsetWidth: w, offsetHeight: h } = el;
      if (old && (Math.abs(old.x - x) > 1 || Math.abs(old.y - y) > 1 || Math.abs(old.w - GAP - w) > 1 || Math.abs(old.h - GAP - h) > 1)) el.animate([{ left: `${old.x}px`, top: `${old.y}px`, width: `${old.w - GAP}px`, height: `${old.h - GAP}px` }, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` }], DRAW);
    }
  }, [rects, k]);      // eslint-disable-line react-hooks/exhaustive-deps
}
