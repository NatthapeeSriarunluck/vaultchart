// Of a table with very many rows only those in view stand on the page, and a gap as high as the others in their place (docs/vaultchart/spec.md, 10).
import { startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { usePhone } from './phone';

/** Up to this many rows all of them stand on the page. */
export const MANY = 200;
/** Up to this many are drawn in one go. Of more, those in view are drawn first and the others right after them, a part at a time, so that a slow device does not make one wait for rows below the window. */
export const ONCE = 60;
/** The same on a phone, where a row is a card and few of them fill the window. */
const CARDS = 12;
const PARTS = 4;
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

type Heights = { wide: number; usual?: number; of: Map<string, number> };
/** The heights of the cards of a table by its name, so that a page that is opened again is as tall as it was and Back finds its place. */
const known = new Map<string, Heights>();
const mean = (of: Heights['of']) => of.size ? [...of.values()].reduce((sum, h) => sum + h, 0) / of.size : undefined;
const heightsOf = (name = ''): Heights => { const { wide = 0, of = new Map<string, number>() } = known.get(name) ?? {}; return { wide, of, usual: mean(of) }; };

/** Which of the rows with these `keys` stand on the page, in `body`; each has its key in `data-key`. Heights are measured once a row is there: a card on a phone is as high as what it says.
 *  The first row always is, so that J finds it, and so is the one last pressed or focused, so that the keys go on from there and the focus can come back to it.
 *  `turn`: the order and the choice of rows, which are drawn anew when it changes, but not when only newer figures came. `steady`: whether the columns do not depend on which rows are there, so that some of them can come later.
 *  `widths`: those of the columns when all rows were there, while some are not. The widest cell may be among the ones to come, so the columns keep them until then.
 *  `phone`: the table on a phone, where each row has the whole width to itself or the columns have set widths: its name, and about how high a row is. */
export function useInView(body: RefObject<HTMLTableSectionElement | null>, keys: string[], turn: string, steady: boolean, phone?: { name: string; high: number }) {
  const narrow = usePhone() && phone;
  const many = keys.length > MANY, parts = !many && (narrow ? keys.length > CARDS : steady && keys.length > ONCE), [heights] = useState(() => heightsOf(narrow ? narrow.name : undefined)), now = useRef(''), widths = useRef<number[]>([]);
  const [view, setView] = useState({ top: 0, bottom: innerHeight }), [kept, setKept] = useState<string>(), [drawn, setDrawn] = useState({ turn, parts: 0 });
  if (drawn.turn !== turn) setDrawn({ turn, parts: 0 });
  const high = () => keys.map(key => heights.of.get(key) ?? heights.usual ?? (narrow ? narrow.high : USUAL)), rest = parts && drawn.parts < PARTS, further = rest ? high().reduce((sum, h) => sum + h, 0) * drawn.parts / PARTS : 0;
  const found = ({ top, bottom }: typeof view) => runs(high(), top - further, bottom + further, [0, kept === undefined ? -1 : keys.indexOf(kept)].filter(i => i >= 0));
  const all: Run[] = many || rest ? found(view) : [{ from: 0, to: keys.length }];
  const look = () => {
    const el = body.current;
    if (!(many || parts) || !el) return;
    if (el.offsetWidth !== heights.wide) { heights.wide = el.offsetWidth; heights.of.clear(); heights.usual = undefined; }      // words wrap elsewhere now
    for (const row of el.rows) if (row.dataset.key !== undefined) heights.of.set(row.dataset.key, row.getBoundingClientRect().height);
    heights.usual ??= mean(heights.of);
    if (narrow) known.set(narrow.name, heights);
    if (parts && !rest) widths.current = [...el.closest('table')!.tHead!.rows[0].cells].map(th => th.getBoundingClientRect().width).filter(Boolean);      // on a phone there are none
    const { top } = el.getBoundingClientRect(), more = innerHeight / 2, next = { top: -top - more, bottom: innerHeight - top + more };      // half a window more on either side, so that scrolling shows no gap
    if ((many || rest) && JSON.stringify(found(next)) !== now.current) setView(next);
  };
  useLayoutEffect(() => { now.current = JSON.stringify(all); look(); });
  const latest = useRef(look);
  useLayoutEffect(() => { latest.current = look; });
  useEffect(() => {
    if (!(many || parts)) return;
    const again = () => latest.current(), sizes = new ResizeObserver(again);
    sizes.observe(body.current!.closest('table')!);
    addEventListener('scroll', again, { capture: true, passive: true }); addEventListener('resize', again);      // also that of a strip which holds the table
    return () => { sizes.disconnect(); removeEventListener('scroll', again, true); removeEventListener('resize', again); };
  }, [many, parts, body]);
  useEffect(() => {
    if (!rest) return;
    let timer: ReturnType<typeof setTimeout>;
    const frame = requestAnimationFrame(() => { timer = setTimeout(() => startTransition(() => setDrawn({ turn, parts: drawn.parts + 1 }))); });      // once those before them are painted
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }, [rest, turn, drawn.parts]);
  return { many, parts, runs: all, widths: rest ? widths.current : undefined, keep: useCallback((at: EventTarget) => setKept((at as Element).closest<HTMLElement>('tr[data-key]')?.dataset.key), []) };
}
