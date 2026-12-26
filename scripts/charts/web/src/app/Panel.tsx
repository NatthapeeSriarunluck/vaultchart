// The panel with one holding, beside the page it was opened from (docs/vaultchart/spec.md, 6.2, 7.5 and 7.7). That page stays as it is and can be used;
// from 1440 px it makes room, under that the panel lies over it, and on a phone the panel is all there is.
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode, type TouchEvent } from 'react';
import { MOVE, moves } from '../ds/Motion';
import { shortName } from '../data/names';
import { Link, uncover, visit } from './place';
import { holdingPath } from './routes';
import { busy, typing } from './shortcuts';

const PHONE = matchMedia('(width < 720px)');
const usePhone = () => useSyncExternalStore(tell => { PHONE.addEventListener('change', tell); return () => PHONE.removeEventListener('change', tell); }, () => PHONE.matches);
const EDGE = 28, FAR = 64;      // px from the left edge where a swipe back begins, and how far it goes at least

const BAR = 'flex h-8 items-center rounded-control px-2.5 text-[13px] font-medium text-text no-underline hover:bg-raised hover:text-ink max-md:h-11';
export function Panel({ ticker, children }: { ticker: string; children: ReactNode }) {
  const box = useRef<HTMLElement>(null), swipe = useRef<{ x: number; y: number }>(undefined);
  useLayoutEffect(() => { const el = box.current!; el.focus({ preventScroll: true }); el.scrollTop = 0; }, [ticker]);
  useLayoutEffect(() => { if (moves()) box.current!.animate([{ opacity: 0, transform: 'translateX(24px)' }, { opacity: 1, transform: 'none' }], MOVE); }, []);      // only when it opens
  useEffect(() => {
    // Before anything else hears of the key, as what lies over the panel is still open then.
    const keys = (e: KeyboardEvent) => { if (e.key !== 'Escape' || e.repeat || busy() || document.querySelector(':popover-open') || typing(e.target)) return; e.preventDefault(); e.stopImmediatePropagation(); uncover(); };
    addEventListener('keydown', keys, true);
    return () => removeEventListener('keydown', keys, true);
  }, []);
  const down = ({ touches }: TouchEvent) => { const t = touches[0]; swipe.current = PHONE.matches && touches.length === 1 && t.clientX <= EDGE ? { x: t.clientX, y: t.clientY } : undefined; };
  const up = ({ changedTouches }: TouchEvent) => { const t = changedTouches[0], at = swipe.current; swipe.current = undefined; if (at && t.clientX - at.x >= FAR && Math.abs(t.clientY - at.y) < (t.clientX - at.x) / 2) uncover(); };
  return <aside ref={box} data-panel tabIndex={-1} aria-label={`Holding ${shortName(ticker)}`} onTouchStart={down} onTouchEnd={up} onTouchCancel={() => { swipe.current = undefined; }}
    className="[--bar:48px] fixed top-16 right-0 bottom-0 z-20 w-[640px] max-w-full overflow-y-auto overscroll-contain border-l border-line bg-bg max-md:inset-0 max-md:z-40 max-md:w-auto max-md:border-0">
    <div className="sticky top-0 z-10 flex h-12 items-center gap-1 border-b border-line bg-bg px-3.5 max-md:h-[52px] max-md:px-1.5">
      <button onClick={uncover} className={`${BAR} md:hidden`}><svg viewBox="0 0 20 20" aria-hidden="true" className="-ml-1 mr-1 h-5 w-5 fill-none stroke-current" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="m12 4-6 6 6 6" /></svg>Back</button>
      <Link to={holdingPath(ticker)} onClick={e => { if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); visit(holdingPath(ticker), true); }} className={`${BAR} md:-ml-1`}>Open full page</Link>
      <span className="flex-1" />
      <button onClick={uncover} aria-label="Close" title="Close (Esc)" className={`${BAR} text-dim max-md:hidden`}>✕</button>
    </div>
    {children}
  </aside>;
}

/** Everything but the panel. On a phone nothing of it can be seen or reached while a holding is open. */
export function Behind({ covered, children }: { covered: boolean; children: ReactNode }) {
  const phone = usePhone();
  return <div inert={covered && phone} className="contents">{children}</div>;
}
