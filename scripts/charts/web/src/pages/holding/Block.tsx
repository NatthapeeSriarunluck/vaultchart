// The parts of a holding (docs/vaultchart/spec.md, 8.3). On its page they are all open; in the panel those that come last show their heading, which opens them.
import { createContext, useContext, useId, type ReactNode } from 'react';
import { cx } from '../../ds/cx';

/** Whether the holding has a page of its own, and is not in the panel. */
export const FullPage = createContext(false);
export const useFull = () => useContext(FullPage);
/** The parts that were opened in the panel, by title. Kept above the parts, which are not there while the next holding is on its way. */
export const Opened = createContext<{ titles: readonly string[]; turn: (title: string) => void }>({ titles: [], turn: () => {} });

const HEAD = 'm-0 text-body font-medium text-ink';
/** `scope`: what its figures cover, in a few words beside the heading. `fold`: closed at first in the panel. What was opened there stays open for the next holding. */
export function Block({ title, scope, fold, children }: { title: string; scope?: ReactNode; fold?: boolean; children: ReactNode }) {
  const full = useFull(), { titles, turn } = useContext(Opened), open = titles.includes(title), id = useId(), H = full ? 'h2' : 'h3', folds = fold && !full, shown = open || !folds;
  return <section aria-labelledby={id} className={cx('min-w-0 border-t border-line first:border-t-0', folds ? 'py-1' : 'py-6 max-md:py-5')}>
    <header className={cx('flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1', shown && !folds && 'mb-3')}>
      {folds ? <H className="m-0 flex-1"><button type="button" id={id} aria-expanded={open} onClick={() => turn(title)} className="flex min-h-11 w-full items-center justify-between rounded-control text-left text-body font-medium text-ink hover:text-acc">
        {title}<svg viewBox="0 0 12 12" aria-hidden="true" className={cx('h-3 w-3 fill-none stroke-dim', open && 'rotate-180')} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="m2 4 4 4 4-4" /></svg></button></H>
        : <H id={id} className={HEAD}>{title}</H>}
      {shown && scope && <span className={cx('text-note text-dim', folds && 'mb-3 w-full')}>{scope}</span>}
    </header>
    {shown && <div className={cx(folds && 'pb-5')}>{children}</div>}
  </section>;
}
