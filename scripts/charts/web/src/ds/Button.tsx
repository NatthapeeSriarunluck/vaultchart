// Buttons: the look of what is chosen, a row to choose one from, a plain one, and one that is only an icon.
import type { ButtonHTMLAttributes } from 'react';
import { cx } from './cx';

/** The look of what is chosen or open, wherever something can be. Its words get no heavier, so that nothing beside it moves. */
export const ON = 'bg-acc/10 text-acc';
/** What the pointer is on changes its colour at once with a key, and in a tenth of a second under the pointer. */
export const OVER = 'hover:bg-raised hover:transition-colors hover:duration-(--time-press)';
export function Seg<T extends string>({ items, value, onChange, label }: { items: readonly (readonly [T, string])[]; value: T | T[]; onChange: (id: T) => void; label?: string }) {
  const on = (id: T) => (Array.isArray(value) ? value.includes(id) : value === id);
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full flex-wrap gap-0.5">
      {items.map(([id, text]) => (
        <button key={id} onClick={() => onChange(id)} aria-pressed={on(id)}
          className={cx('min-h-7.5 whitespace-nowrap rounded-control px-2.5 text-[13px] font-medium max-md:min-h-11 max-md:min-w-11', on(id) ? ON : cx('text-dim hover:text-ink', OVER))}>{text}</button>
      ))}
    </div>
  );
}

/** The looks of a button, for a link that stands among buttons, and of one that is only an icon. */
export const BTN = `inline-block whitespace-nowrap rounded-control border border-line px-2.5 py-[5px] text-[13px] font-medium text-text no-underline max-md:min-h-11 max-md:content-center ${OVER}`;
export const ICON = `flex h-8 min-w-8 flex-none items-center justify-center gap-1.5 rounded-control px-1.5 text-dim hover:text-text max-md:h-11 max-md:min-w-11 ${OVER}`;
export function Btn({ on, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) {
  return <button {...props} className={cx('whitespace-nowrap rounded-control border border-line px-2.5 py-[5px] text-[13px] font-medium max-md:min-h-11', OVER, on && `border-acc/40 ${ON}`, className)} />;
}
