// What holds a table or a grid that may be wider than the page. While it fits it is not there at all, so a heading that sticks does so to the window.
// Where it does not fit it scrolls sideways inside this strip: the edges that go on fade, and the arrow keys scroll it.
// What stands in it reads `data-tight` through the group `strip`, to pin its first column, and `data-past`, that some columns lie under that one (docs/vaultchart/spec.md, 6.3 and 7.5).
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cx } from './cx';

/** `tall`: it may have more rows than the window is high, so its heading sticks inside it. `fill`: it has the room that it stands in, and scrolls down in it as well, also while it is not too wide. */
export function Strip({ name, tall, fill, className, children, ...rest }: { name: string; tall?: boolean; fill?: boolean; className?: string; children: ReactNode; 'data-main'?: boolean }) {
  const box = useRef<HTMLDivElement>(null), [tight, setTight] = useState(false), [more, setMore] = useState(false), [past, setPast] = useState(false);
  // The width of what it holds, not `scrollWidth`: that also counts the room around a small button, which reaches past the edge.
  const look = () => { const el = box.current!, wide = (el.firstElementChild as HTMLElement).offsetWidth; setTight(wide > el.clientWidth + 1); setMore(el.scrollLeft + el.clientWidth < wide - 1); setPast(el.scrollLeft > 1); };
  useLayoutEffect(() => {
    const el = box.current!, watch = new ResizeObserver(look);
    look();
    watch.observe(el); watch.observe(el.firstElementChild!);
    return () => watch.disconnect();
  }, []);
  return <div ref={box} {...rest} data-tight={tight || undefined} data-past={tight && past || undefined} onScroll={look} {...((tight || fill) && { tabIndex: 0, role: fill ? 'region' : 'group', 'aria-label': name })}
    className={cx('group/strip relative min-w-0', (tight || fill) && 'overflow-auto overscroll-x-contain', tight && tall && 'max-h-[calc(100dvh-120px)]', tight && more && 'mask-[linear-gradient(to_left,transparent,#000_32px)]', className)}>{children}</div>;
}
/** The edge of the first column while others lie under it: they fade out there, as they do at the other end. */
export const PASSED = 'group-data-[past]/strip:after:pointer-events-none group-data-[past]/strip:after:absolute group-data-[past]/strip:after:inset-y-0 group-data-[past]/strip:after:left-full group-data-[past]/strip:after:w-6 group-data-[past]/strip:after:bg-linear-to-r group-data-[past]/strip:after:from-bg group-data-[past]/strip:after:to-transparent';
/** For the cells of the first column: they stay where they are while the others scroll under them. */
export const PINNED = PASSED + ' group-data-[tight]/strip:group-hover/row:bg-raised group-data-[tight]/strip:sticky group-data-[tight]/strip:left-0 group-data-[tight]/strip:z-1 group-data-[tight]/strip:bg-bg';
