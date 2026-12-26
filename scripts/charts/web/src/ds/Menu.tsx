import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ICON, ON, OVER } from './Button';
import { useLeft } from './Dialog';
import { drop } from './Motion';
import { cx } from './cx';

/** A button that opens a small panel under itself. For settings that are changed rarely, so they need not sit on the page.
 *  An open one carries `data-layer`: while there is one, the page and the candle chart under it handle no keys. */
export function Menu({ label, title, name, plain, wide, left, opens, children }: { label: ReactNode; title?: string; name?: string; plain?: boolean; wide?: boolean; left?: boolean; /** Called when it opens. */ opens?: () => void; children: ReactNode | ((close: () => void) => ReactNode) }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); button.current?.focus(); };
  useLeft(open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const keys = (e: KeyboardEvent) => {
      if (!button.current!.getClientRects().length) return setOpen(false);      // the window got another width, and the button went with its menu
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') return close();
      if (e.key !== 'Tab') return;
      // Tab goes round: from the button through the panel and back to the button.
      const stops = [button.current!, ...ref.current!.querySelectorAll<HTMLElement>('[data-layer] :is(a[href], button:not(:disabled), input:not(:disabled), select)')].filter(e => e.getClientRects().length);
      e.preventDefault();
      stops[(stops.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
    };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', keys);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', keys); };
  }, [open]);
  return (
    <div ref={ref} className={cx('relative', plain ? 'flex-none' : 'min-w-0')}>
      <button ref={button} onClick={() => { if (!open) opens?.(); setOpen(!open); }} aria-expanded={open} title={title} aria-label={name}
        className={plain ? cx(ICON, open && 'bg-acc/10 text-acc!') : cx('flex h-8 max-w-full items-center gap-1.5 whitespace-nowrap rounded-control border px-2.5 text-[13px] font-medium max-md:h-11', open ? `border-acc/40 ${ON}` : `border-line text-text ${OVER}`)}>
        {label}{!plain && <svg viewBox="0 0 20 20" aria-hidden="true" className={cx('h-3.5 w-3.5 flex-none fill-none stroke-current', open && 'rotate-180')} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m5 7.5 5 5 5-5" /></svg>}
      </button>
      {open && <div ref={drop} data-layer className={cx('absolute top-full z-20 mt-2 grid max-h-[calc(100dvh-90px)] gap-3.5 overflow-y-auto rounded-card border border-line bg-panel p-4 shadow-float max-md:fixed max-md:inset-x-3 max-md:top-14 max-md:mt-0 max-md:max-h-[calc(100dvh-120px)] max-md:w-auto', left ? 'left-0' : 'right-0', wide ? 'w-[380px]' : 'w-[340px]')}>
        {typeof children === 'function' ? children(close) : children}</div>}
    </div>
  );
}
