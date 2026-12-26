// Fetches the chart library: when a chart is close to what the reader sees, and otherwise once the browser has nothing better to do.
import { useEffect, useState, type RefObject } from 'react';

export type Library = typeof import('./echarts');
let here: Library | undefined, coming: Promise<Library> | undefined;
/** The library. When it did not come it is asked for again the next time. */
export const load = () => coming ??= import('./echarts').then(all => here = all, why => { coming = undefined; throw why; });

const NEAR = '600px 0px';
/** The library for the chart in `box`; undefined while it is on its way. */
export function useLibrary(box: RefObject<Element | null>): Library | 'failed' | undefined {
  const [library, set] = useState<Library | 'failed' | undefined>(() => here);
  useEffect(() => {
    if (here) return set(here);
    let live = true;
    const get = () => { load().then(all => { if (live) set(all); }, () => { if (live) set('failed'); }); };
    // Never at once: the page is still being put up, and what is asked for now would come before its figures.
    const near = new IntersectionObserver(seen => { if (seen.some(e => e.isIntersecting)) get(); }, { rootMargin: NEAR });
    near.observe(box.current!);
    const idle = window.requestIdleCallback?.(get);
    return () => { live = false; near.disconnect(); if (idle !== undefined) cancelIdleCallback(idle); };
  }, [box]);
  return library;
}
