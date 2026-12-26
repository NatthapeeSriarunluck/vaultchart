import { useLayoutEffect, useState, type RefObject } from 'react';
import type { Size } from './scale';

/** The size of an element, from before the first paint on. */
export function useSize(box: RefObject<HTMLElement | null>): Size | undefined {
  const [size, set] = useState<Size>();
  useLayoutEffect(() => {
    const el = box.current!, read = () => set(was => was?.width === el.clientWidth && was.height === el.clientHeight ? was : { width: el.clientWidth, height: el.clientHeight });
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [box]);
  return size;
}
