// The holdings as a map: a tile is as large as the holding's share of the value, and its colour is the holding's return over a period.
import { useMemo, type CSSProperties } from 'react';
import { TintScale } from '../../charts/TintScale';
import { reach, strength, tint } from '../../charts/tint';
import { Treemap, type Tile } from '../../charts/Treemap';
import type { HoldingPeriod } from '../../data/api';
import { PERIOD_NAME } from '../../data/periods';
import { useScope } from '../../data/scope';
import { Fig, marks, say } from '../../figures/Fig';
import { write } from '../../figures/format';
import { shortName } from '../../data/names';
import type { PageProps } from '../parts';
import { CASH, holdingRows } from './columns';

/** How the cash is drawn wherever it stands among holdings: it is no holding, so it wears no colour. */
export const HATCH: CSSProperties = { background: 'repeating-linear-gradient(135deg, var(--color-line) 0 1.5px, var(--color-panel) 1.5px 7px)' };

export function HoldingMap({ D, period }: PageProps & { period: HoldingPeriod }) {
  const { base } = useScope(), top = reach(D.holdings.map(r => r.periods[period].pct.value)), when = PERIOD_NAME[period].toLowerCase();
  const tiles = useMemo(() => holdingRows(D).filter(r => (r.weight.value ?? 0) > 0).sort((a, b) => b.weight.value! - a.weight.value!).map((r): Tile => {
    const share = <Fig key="share" id="F021" v={r.weight} as="share1" row={r.ticker} />, of = `${say(r.weight, 'share1', base)} of the value`;
    if (!r.periods) return { id: r.ticker, name: CASH, size: r.weight.value!, says: of, under: [share], style: HATCH };
    const pct = r.periods[period].pct;
    return { id: r.ticker, name: shortName(r.ticker), size: r.weight.value!, holding: r.ticker, says: `${of}, ${when}: ${say(pct, 'pct1', base)}`, marks: marks('F018', pct, 'pct1', { row: r.ticker }),
      under: [say(pct, 'pct1', base), share], ...tint(strength(pct.value, top)) };
  }), [D, period, base, top, when]);
  return <div>
    <Treemap name={`Holdings by value, coloured by their simple return, ${when}`} tiles={tiles} className="h-[560px] max-md:h-[460px]" />
    <TintScale end={write(top, 'share0', base)} />
    <p className="m-0 mt-3 max-w-[84ch] text-note text-dim">A tile is as large as the holding's share of the value. Its colour is the simple return of the holding over the period: {when}. Bars has the same returns, and Table has each share of the value.</p>
  </div>;
}
