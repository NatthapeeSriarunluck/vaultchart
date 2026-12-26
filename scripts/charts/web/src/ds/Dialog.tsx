// A window over the page, and what everything that opens has in common.
import { useEffect, useRef, type ReactNode } from 'react';

/** A window on its way. It counts as open, so that what is typed meanwhile does not act on the page, and Esc calls it off. */
export function Coming({ close }: { close: () => void }) {
  useEffect(() => { const off = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); }; window.addEventListener('keydown', off); return () => window.removeEventListener('keydown', off); });
  return <i hidden data-layer />;
}

/** What is open closes when another page is asked for, or the one that is there already, and with Back and Forward. */
export function useLeft(open: boolean, close: () => void) {
  const latest = useRef(close);
  useEffect(() => { latest.current = close; });
  useEffect(() => {
    if (!open) return;
    const left = () => latest.current();
    window.addEventListener('vc-visit', left); window.addEventListener('popstate', left);
    return () => { window.removeEventListener('vc-visit', left); window.removeEventListener('popstate', left); };
  }, [open]);
}

export function Dialog({ open, onClose, title, children, width = 380 }: { open: boolean; onClose: () => void; title: string; children: ReactNode; width?: number }) {
  const ref = useRef<HTMLDialogElement>(null), pressed = useRef<EventTarget>(null);      // where the mouse went down: text selected past the edge ends in a click beside the window
  useLeft(open, onClose);
  // The browser tells of a closed window a moment later. By then it may be open again, for the next holding.
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) { d.showModal(); d.querySelector<HTMLElement>('input:not([type="checkbox"]), select')?.focus(); } if (!open && d.open) d.close(); }, [open]);
  return (
    <dialog ref={ref} aria-label={title} onClose={e => { if (!e.currentTarget.open) onClose(); }} onCancel={e => { e.preventDefault(); ref.current!.close(); onClose(); }} onMouseDown={e => { pressed.current = e.target; }} onClick={e => { if (e.target === ref.current && pressed.current === ref.current) onClose(); }} style={{ width }}>
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <b className="text-[14px] font-semibold text-ink">{title}</b>
        <button onClick={onClose} aria-label="Close" className="rounded-control px-1.5 text-dim hover:text-text max-md:-my-3 max-md:-mr-3 max-md:h-11 max-md:w-11 max-md:-outline-offset-2!">✕</button>
      </div>
      <div className="p-4">{open && children}</div>
    </dialog>
  );
}
