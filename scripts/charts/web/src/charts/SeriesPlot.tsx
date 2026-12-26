// One chart of /api/series: asks for it, and for its other periods when there is time.
import { useEffect, useMemo, useRef } from 'react';
import type { Method, Period, SeriesKind } from '../data/api';
import { prepare } from '../data/client';
import { PERIODS } from '../data/periods';
import { useScope, useScoped } from '../data/scope';
import { SeriesChart, type Drawn, type Picking, type Shown } from './SeriesChart';

/** `bm`: the symbols beside the owner's line, when they are not the usual ones. `ticker`: what the chart of a price is about. */
export type SeriesPlotProps = Shown & Picking & { kind: SeriesKind; period: Period; method?: Method; bm?: string; ticker?: string; className?: string };
export function SeriesPlot({ kind, period, method, bm, ticker, className, onPick, hint, picked, shade, fig, name, show, as, axis, summary, zero, trades }: SeriesPlotProps) {
  const scope = useScope(), { data: a, at, error, waiting } = useScoped('/api/series', { kind, r: period, m: method, bm, ticker }), ready = !!a && !waiting;
  useEffect(() => { if (ready) for (const r of PERIODS) prepare('/api/series', { ...scope, kind, r, m: method, bm, ticker }); }, [ready, scope, kind, method, bm, ticker]);
  // While another chart is on its way the last one stays, with its own labels: its numbers never stand under the new name.
  const now = useMemo((): Drawn | undefined => a?.kind === kind && (!method || a.method === method) && (a.withheld || a.lines.some(l => l.id in show)) ? { a, fig, name, show, as, axis, summary, zero, trades } : undefined, [a, kind, method, fig, name, show, as, axis, summary, zero, trades]), last = useRef(now);
  useEffect(() => { if (now) last.current = now; });
  const drawn = now ?? (a && last.current?.a === a ? last.current : undefined);
  return <SeriesChart drawn={drawn} asked={{ fig, show, period, method }} at={at} error={error} waiting={waiting} className={className} onPick={onPick} hint={hint} picked={picked} shade={shade} />;
}
