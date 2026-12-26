// A part of a page: its heading, what it covers, and at most one control (docs/vaultchart/spec.md, 7.5 and 8.5). Between parts there is room and a hairline, no box.
import { useId, type ReactNode } from 'react';
import { useSaved } from '../data/store';
import { cx } from './cx';

/** The column of a page, the same as Home's. `SPACED`: its parts stand as far apart as Home's do. */
export const PAGE = 'mx-auto grid max-w-[1120px] grid-cols-[minmax(0,1fr)] pb-4 pt-8 max-md:pt-4', SPACED = 'gap-12 max-md:gap-9';

const HEAD = 'm-0 font-serif text-h2 text-ink';
/** `fold`: the part can be closed. It is so at first, and this browser remembers it under that name. */
export function Section({ title, scope, control, note, fold, children, className }: { title: string; scope?: ReactNode; control?: ReactNode; note?: ReactNode; fold?: string; children: ReactNode; className?: string }) {
  const id = useId(), [opened, setOpened] = useSaved(`open.${fold}`, false), open = !fold || opened;
  return <section aria-labelledby={id} className={cx('min-w-0', fold && 'border-t border-line', className)}>
    <header className={cx('flex flex-wrap items-center gap-x-4 gap-y-2', open && (fold ? 'pb-3' : 'mb-3'))}>
      {fold ? <h2 className={cx(HEAD, 'min-w-0 flex-1')}><button type="button" id={id} aria-expanded={open} onClick={() => setOpened(!open)} className="flex min-h-14 w-full items-center justify-between gap-4 rounded-control text-left hover:text-acc">
        {title}<svg viewBox="0 0 12 12" aria-hidden="true" className={cx('h-3 w-3 flex-none fill-none stroke-dim', open && 'rotate-180')} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="m2 4 4 4 4-4" /></svg></button></h2>
        : <h2 id={id} className={cx(HEAD, 'mr-auto')}>{title}</h2>}
      {open && !fold && scope && <span className="text-note text-dim">{scope}</span>}{open && !fold && control}
      {open && fold && (scope || control) && <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2"><span className="text-note text-dim">{scope}</span>{control}</div>}
    </header>
    {open && <div className={cx(fold && 'pb-8')}>{children}{note && <p className="m-0 mt-4 max-w-[84ch] text-note text-dim">{note}</p>}</div>}
  </section>;
}
