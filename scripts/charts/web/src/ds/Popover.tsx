// A detail that is not on the page until it is asked for: with the pointer, with the keyboard or with a tap (docs/vaultchart/spec.md, 7.5).
// To a screen reader it is a disclosure, not a tooltip or a dialog: a button that says whether it is open, and right after it a named group.
// A tooltip may hold no link and is read out as one long line; a dialog takes the focus, which must stay where it is when one only passes by.
import { useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent, type PointerEvent, type ReactNode } from 'react';
import { useLeft } from './Dialog';
import { cx } from './cx';
import { drop, pointed } from './Motion';

const SOON = 150;            // ms that the pointer rests on it before it opens, and is away before it closes, so that it can cross the gap
const GAP = 6, EDGE = 8;     // px to what it belongs to, and to the edge of the window
type Size = { width: number; height: number };

/** Where it goes: under what it belongs to, or above when it does not fit below and there is more room there, and moved along to stay in the window.
 *  `room` is as tall as it may be. What is taller scrolls inside it, so that it never lies over what it belongs to. */
export function place(at: { left: number; top: number; bottom: number }, { width, height }: Size, window: Size) {
  const below = window.height - EDGE - GAP - at.bottom, above = at.top - GAP - EDGE, under = height <= below || below >= above, room = Math.max(0, under ? below : above);
  return { left: Math.max(EDGE, Math.min(at.left, window.width - EDGE - width)), top: under ? at.bottom + GAP : at.top - GAP - Math.min(height, room), room };
}

let shut: (() => void) | undefined;      // closes the one that is open: there is never more than one

/** `label` names what is in it. `content` may hold links and figures, but no other popover. An open one does not carry `data-layer`: the page keeps its keys. */
export function Popover({ label, content, children, className }: { label: string; content: ReactNode | (() => ReactNode); children: ReactNode; className?: string }) {
  const [by, setBy] = useState<'pointer' | 'focus' | 'press' | null>(null), open = by !== null;      // what opened it, which is also what closes it
  const id = useId(), root = useRef<HTMLSpanElement>(null), button = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined), giving = useRef(false);
  const close = () => { clearTimeout(timer.current); setBy(null); };
  useLeft(open, close);
  useEffect(() => () => clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    if (!open) return;
    shut?.();
    shut = close;
    const box = panel.current!, at = button.current!;
    const put = () => {
      const { left, top, room } = place(at.getBoundingClientRect(), { width: box.offsetWidth, height: box.scrollHeight + box.offsetHeight - box.clientHeight }, { width: document.documentElement.clientWidth, height: innerHeight });
      Object.assign(box.style, { left: `${left}px`, top: `${top}px`, maxHeight: `${room}px` });
      box.tabIndex = box.scrollHeight > box.clientHeight ? 0 : -1;      // what scrolls can be reached with Tab
    };
    const away = (e: Event) => { if (!root.current!.contains(e.target as Node)) close(); };
    const keys = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const over = [...document.querySelectorAll('dialog[open], [data-layer]')].some(layer => !layer.contains(at));
      close();
      if (over) return;                    // a window or a menu came over it, and this Esc is for that
      e.preventDefault(); e.stopImmediatePropagation();
      if (root.current!.contains(document.activeElement)) { giving.current = true; at.focus(); giving.current = false; }
    };
    box.showPopover();                     // the browser puts it over everything, so no scrolling strip cuts it and no window hides it
    put();
    drop(box);
    const sizes = new ResizeObserver(put), sight = new IntersectionObserver(seen => { if (!seen.at(-1)!.isIntersecting) close(); });
    sizes.observe(box); sizes.observe(at); sight.observe(at);
    addEventListener('scroll', put, { capture: true, passive: true }); addEventListener('resize', put); addEventListener('pointerdown', away, true); addEventListener('keydown', keys, true);
    return () => {
      if (shut === close) shut = undefined;
      sizes.disconnect(); sight.disconnect();
      removeEventListener('scroll', put, true); removeEventListener('resize', put); removeEventListener('pointerdown', away, true); removeEventListener('keydown', keys, true);
    };
  }, [open]);

  const over = (e: PointerEvent) => { if (e.pointerType === 'touch') return; clearTimeout(timer.current); if (!open) timer.current = setTimeout(() => { pointed(); setBy(now => now ?? 'pointer'); }, SOON); };
  const out = () => { clearTimeout(timer.current); if (by === 'pointer') timer.current = setTimeout(() => setBy(now => now === 'pointer' ? null : now), SOON); };
  const focus = (e: FocusEvent) => { if (!giving.current && (e.target !== button.current || e.target.matches(':focus-visible'))) setBy(now => now === 'press' ? now : 'focus'); };      // a press gives the focus as well, and says itself what it wants
  const blur = (e: FocusEvent) => { if (e.relatedTarget && !root.current!.contains(e.relatedTarget)) close(); };
  const press = () => { clearTimeout(timer.current); setBy(by === null || by === 'pointer' ? 'press' : null); };
  return (
    <span ref={root} onPointerEnter={over} onPointerLeave={out} onFocus={focus} onBlur={blur}>
      <button ref={button} type="button" id={id} aria-labelledby={`${id} ${id}name`} aria-expanded={open} aria-controls={open ? `${id}panel` : undefined} onClick={press}
        className={cx('-mx-1.5 min-h-6 rounded-control px-1.5 [text-align:inherit] hover:bg-raised aria-expanded:bg-raised max-md:min-h-11 max-md:min-w-11', className)}>{children}</button>
      <span id={`${id}name`} hidden>{label}</span>
      {open && <div ref={panel} popover="manual" id={`${id}panel`} role="group" aria-labelledby={`${id}name`}
        className="inset-auto w-max max-w-[min(340px,calc(100vw-16px))] rounded-card border border-line bg-raised p-4 text-left font-sans text-note font-normal tracking-normal whitespace-normal text-text normal-case shadow-float">
        {typeof content === 'function' ? content() : content}</div>}
    </span>
  );
}
