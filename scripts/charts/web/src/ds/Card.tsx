// A box on the page (docs/vaultchart/spec.md, 7.5): its label on the left, on the right what it covers and at most one control, and a note at its foot.
import { useId, type ReactNode } from 'react';
import { cx } from './cx';

export function Card({ label, scope, control, foot, children, className }: { label: string; scope?: ReactNode; control?: ReactNode; foot?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return <section aria-labelledby={id} className={cx('min-w-0 rounded-card border border-line bg-panel p-6 max-md:p-4', className)}>
    <header className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1">
      <h2 id={id} className="m-0 mr-auto text-label text-dim uppercase">{label}</h2>
      {scope && <span className="text-note text-dim">{scope}</span>}{control}
    </header>
    {children}
    {foot && <p className="m-0 mt-5 border-t border-line pt-4 text-note text-dim">{foot}</p>}
  </section>;
}
