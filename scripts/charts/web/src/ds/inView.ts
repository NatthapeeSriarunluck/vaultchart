// Of a table with very many rows only those in view stand on the page, and a gap as high as the others in their place (docs/vaultchart/spec.md, 10).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** Up to this many rows all of them stand on the page. */
export const MANY = 200;
const USUAL = 41;      // px of a row before one was measured
/** Rows from `from` up to `to`, which is not one of them. `gap`: the height of what stands in their place. */
export type Run = { from: number; to: number; gap?: number };

/** `heights` of all rows; `top` and `bottom`: what is in view, from the top of the first. The rows of `always` stand on the page wherever that is, each with the one before and after it. */
export function runs(heights: number[], top: number, bottom: number, always: number[] = []): Run[] {
  const kept = new Set(always.flatMap(i => [i - 1, i, i + 1])), all: Run[] = [];
  let at = 0;
  heights.forEach((height, i) => {
    const on = kept.has(i) || at + height > top && at < bottom, last = all.at(-1);
    at += height;
    if (last && on === (last.gap === undefined)) all[all.length - 1] = { ...last, to: i + 1, ...(!on && { gap: last.gap! + height }) };
    else all.push({ from: i, to: i + 1, ...(!on && { gap: height }) });
  });
  return all;
}

/** Which of the rows with these `keys` stand on the page, in `body`; each has its key in `data-key`. Heights are measured once a row is there: a card on a phone is as high as what it says.
 *  The first row always is, so that J finds it, and so is the one last pressed or focused, so that the keys go on from there and the focus can come back to it. */
export function useInView(body: RefObject<HTMLTableSectionElement | null>, keys: string[]) {
  const many = keys.length > MANY, heights = useRef(new Map<string, number>()), usual = useRef<number>(undefined), wide = useRef(0), now = useRef('');
  const [view, setView] = useState({ top: 0, bottom: innerHeight }), [kept, setKept] = useState<string>();
  const found = (top: number, bottom: number) => runs(keys.map(key => heights.current.get(key) ?? usual.current ?? USUAL), top, bottom, [0, kept === undefined ? -1 : keys.indexOf(kept)].filter(i => i >= 0));
  const all: Run[] = many ? found(view.top, view.bottom) : [{ from: 0, to: keys.length }];
  const look = () => {
    const el = body.current;
    if (!many || !el) return;
    if (el.offsetWidth !== wide.current) { wide.current = el.offsetWidth; heights.current.clear(); usual.current = undefined; }      // words wrap elsewhere now
    for (const row of el.rows) if (row.dataset.key !== undefined) heights.current.set(row.dataset.key, row.getBoundingClientRect().height);
    if (heights.current.size) usual.current ??= [...heights.current.values()].reduce((sum, h) => sum + h, 0) / heights.current.size;
    const { top } = el.getBoundingClientRect(), more = innerHeight / 2, next = { top: -top - more, bottom: innerHeight - top + more };      // half a window more on either side, so that scrolling shows no gap
    const said = JSON.stringify(found(next.top, next.bottom));
    if (said !== now.current) setView(next);
  };
  useLayoutEffect(() => { now.current = JSON.stringify(all); look(); });
  const latest = useRef(look);
  useLayoutEffect(() => { latest.current = look; });
  useEffect(() => {
    if (!many) return;
    const again = () => latest.current(), sizes = new ResizeObserver(again);
    sizes.observe(body.current!.closest('table')!);
    addEventListener('scroll', again, { capture: true, passive: true }); addEventListener('resize', again);      // also that of a strip which holds the table
    return () => { sizes.disconnect(); removeEventListener('scroll', again, true); removeEventListener('resize', again); };
  }, [many, body]);
  return { many, runs: all, keep: useCallback((at: EventTarget) => setKept((at as Element).closest<HTMLElement>('tr[data-key]')?.dataset.key), []) };
}
