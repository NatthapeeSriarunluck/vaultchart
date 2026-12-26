// How the parts of the chart page hold on to the engine (candle/engine.js): it is drawn anew when something of it changes, and runs only while the page is open.
import { useEffect, useSyncExternalStore, type RefObject } from 'react';
import * as E from '../../../candle/engine.js';
import { usePlace, visit } from '../../../app/place';
import { chartPath, find } from '../../../app/routes';
import { useHidden } from '../../../app/settings';

export const useEngine = () => useSyncExternalStore(E.subscribe, E.getVersion);
/** Also when the pointer is on another bar. */
export const useFrame = () => useSyncExternalStore(E.subscribeFrame, E.getFrame);
export const chart = (symbol: string) => visit(chartPath(symbol));

/** The look of a field or a select. On a phone its letters are large enough that the browser does not zoom the page to it. */
export const FIELD = 'h-8 min-w-0 rounded-control border border-line bg-bg px-2 text-[13px] text-ink max-md:h-11 max-md:text-[16px]';

/** The address says which symbol and interval; the engine is told. */
export function useRun(canvas: RefObject<HTMLCanvasElement | null>, symbol: string, interval: string) {
  const [hidden] = useHidden(), { panel } = usePlace();
  useEffect(() => { E.start(canvas.current!, { symbol, interval, hideAmounts: hidden }); return E.stop; }, []);      // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => E.setSymbol(symbol, interval), [symbol]);      // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => E.setIntervalId(interval), [interval]);
  // The address stays the same when a chart that did not load is chosen again. This is told before the page is drawn anew, so it goes by the address.
  useEffect(() => { const again = () => { const now = find(location.pathname); if (now?.page.id === 'chart' && now.symbol) E.setSymbol(now.symbol); }; window.addEventListener('vc-visit', again); return () => window.removeEventListener('vc-visit', again); }, []);
  useEffect(() => E.setHideAmounts(hidden), [hidden]);
  useEffect(() => E.setCovered(!!panel), [panel]);
}

/** A pinch on a trackpad over what lies on the chart does not zoom the page. Over the chart itself the engine zooms the chart. */
export function useNoPageZoom(box: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const at = box.current!, stay = (e: WheelEvent) => { if (e.ctrlKey) e.preventDefault(); };
    at.addEventListener('wheel', stay, { passive: false });
    return () => at.removeEventListener('wheel', stay);
  }, [box]);
}
