// The price in the currency it is quoted in, with the owner's trades and what a share cost on average: a line since the first purchase, or candles.
import { useMemo } from 'react';
import { Place, later } from '../../app/pages';
import { Link, usePlace } from '../../app/place';
import { SYMBOL, chartPath } from '../../app/routes';
import { SeriesChart, type Drawn } from '../../charts/SeriesChart';
import type { HoldingAnswer } from '../../data/api';
import { useSaved } from '../../data/store';
import { Seg } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { dated, write } from '../../figures/format';
import { Block } from './Block';
import type { PartProps } from './Holding';

const VIEWS = [['line', 'Line'], ['1d', 'Daily candles'], ['1w', 'Weekly'], ['1M', 'Monthly']] as const, OFFERED = VIEWS.map(([id]) => id), ROOM = 'h-64 max-md:h-[220px]';
/** The engine is large, so it comes when candles are asked for. Until then their room, with that of the two rows under them, is kept. */
const Candles = later(() => import('./Candles').then(m => m.Candles), ({ className }) => <div role="status" className={cx('mb-20 grid place-content-center text-dim max-md:mb-27', className)}>Loading the chart…</div>);

export function Price({ a }: PartProps) {
  const drawn = useMemo(() => chart(a), [a]), none = !!a.price.withheld, charted = !none && SYMBOL.test(a.ticker), { page } = usePlace(), [kept, setView] = useSaved('holding.price', 'line', OFFERED);
  // The engine draws one chart at a time, and over the chart page it draws that one. A fund has one price a day, which makes no candle.
  const candles = charted && page?.id !== 'chart' && !a.ticker.endsWith('.BKFUND'), view = candles ? kept : 'line';
  return <Block title="Price" scope={view === 'line' ? `Since your first purchase, in ${a.currency}` : `With your trades${a.now ? ' and average cost' : ''}, in ${a.currency}`} fold>
    {candles && <div className="mb-3"><Seg label="Price as" items={VIEWS} value={view} onChange={setView} /></div>}
    {view === 'line' ? <SeriesChart drawn={drawn} className={none ? 'py-4' : ROOM} />
      : <Place name="The candle chart" what={a.ticker + view}><Candles ticker={a.ticker} interval={view} cost={a.now?.avg_cost.value ?? undefined} className={ROOM} /></Place>}
    {charted && <Link to={chartPath(a.ticker)} className="mt-2 inline-flex min-h-6 items-center text-note text-acc no-underline hover:underline max-md:min-h-11">Open chart</Link>}
  </Block>;
}

function chart({ price, now, ticker, currency }: HoldingAnswer): Drawn {
  const say = (v?: number | null) => v == null ? '—' : `${write(v, 'price', price.base)} ${currency}`;
  return { a: price, fig: 'F325', name: `Price in ${currency}`, of: ticker, as: 'price', show: { me: { role: 'me', name: `Price in ${currency}` } },
    ...(now?.avg_cost.value != null ? { level: { fig: 'F076', name: 'Average cost', v: now.avg_cost } } : {}),
    axis: (v, step) => { const digits = Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)); return v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }); },
    summary: s => {
      const all = s.lines[0]?.values;
      return `From ${dated(s.dates[0] ?? s.as_of)} to ${dated(s.dates.at(-1) ?? s.as_of)} the price went from ${say(all?.[0])} to ${say(all?.at(-1))}${now ? `; your average cost is ${say(now.avg_cost.value)}` : ''}.`;
    } };
}
