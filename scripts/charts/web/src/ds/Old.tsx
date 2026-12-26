// Around figures of an earlier visit, until the new ones are here (docs/vaultchart/spec.md, 7.6): a line around all of them, with the day and time they are from on it.
// Nothing dims and nothing moves: the line and its words lie in the room between two parts of a page. What moves with prices is not there at all (data/keep.ts).
import type { ReactNode } from 'react';
import { moment } from '../app/Controls';
import { cx } from './cx';

/** `at`: when they came; 0 for figures of now, and then there is nothing to see. `late`: newer ones could not be read. `inside`: there is no room over it, so the line and its words lie in the space that its top leaves; `wide`: only where the window is wide, and on a phone the words are fewer. */
export const Old = ({ at, late, inside, className, children }: { at: number; late?: boolean; inside?: boolean | 'wide'; className?: string; children: ReactNode }) => <div data-old={at ? late ? 'late' : 'soon' : undefined} className={cx('relative min-w-0', className)}>
  {children}
  {at > 0 && <><i aria-hidden="true" className={cx('pointer-events-none absolute -inset-2 z-1 rounded-card border border-dim max-md:-inset-1.5', inside === 'wide' ? 'md:top-2! md:bottom-0!' : inside && 'top-2! bottom-0!')} />
    <p role="status" className={cx('pointer-events-none absolute right-2 z-3 m-0 whitespace-nowrap bg-bg px-1.5 text-[12px] leading-4 text-text', inside === 'wide' ? 'top-0 max-md:-top-3.5' : inside ? 'top-0' : '-top-4 max-md:-top-3.5')}>As of {moment(at)}{!late && <span className={cx(inside === 'wide' && 'max-md:hidden')}> · reading the newest</span>}</p></>}</div>;
