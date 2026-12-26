// The price of the S&P 500 fund, or of anything ever held here, with the days on which something was bought or sold.
import { useMemo, useState } from 'react';
import { useChoice } from '../../app/place';
import { SeriesPlot, type SeriesPlotProps } from '../../charts/SeriesPlot';
import { finer } from '../../charts/scale';
import type { Currency, Period, SeriesAnswer } from '../../data/api';
import { PERIOD_ITEMS } from '../../data/periods';
import type { Portfolio } from '../../data/scope';
import { Section } from '../../ds/Section';
import { dated, pct, priced, write } from '../../figures/format';
import { shortName } from '../../data/names';
import { Seg } from '../../ds/Button';

const FUND = { ticker: 'SPY', name: 'S&P 500 fund (SPY)' };
const VIEWS = [['price', 'Price'], ['off', 'Below the high']] as const;
type View = typeof VIEWS[number][0];
/** The first and the last day of a line, each with what `say` makes of its value. */
const ends = (a: SeriesAnswer, say: (v: number) => string) => ([[0, 'On'], [-1, 'on']] as const).map(([i, on]) => { const v = a.lines[0]?.values.at(i); return `${on} ${dated(a.dates.at(i) ?? a.as_of)} ${v == null ? '—' : say(v)}`; }).join(', ');

/** Prices may be of any size, from a fund at ฿11 to a bitcoin at ฿2.5M: short ones where the grid lines are far apart, and else as many decimals as tell those lines apart. */
const axis = (base: Currency) => (v: number, step: number) => step >= 1000 ? finer(priced(base).compact(v), v, step) : priced(base).money(v, Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)));
const charts = (id: string, who: string, base: Currency): Record<View, Pick<SeriesPlotProps, 'kind' | 'name' | 'show' | 'as' | 'axis' | 'summary' | 'zero'>> => ({
  price: { kind: 'index', name: `Price of ${who}`, as: 'price', axis: axis(base), show: { [id]: { role: 'me', name: `${who}, in ${base}` } },
    summary: a => `The price of ${who}. ${ends(a, v => `${write(v, 'price', base)} ${base}`)}.` },
  off: { kind: 'index_fall', name: `${who}, below its high`, as: 'pct1', zero: true, axis: (v, step) => pct(v, step < 0.00095 ? 2 : step < 0.0095 ? 1 : 0), show: { [id]: { role: 'me', name: `${who}, below its high` } },
    summary: a => `How far ${who} stands below its highest price since ${dated(a.first_trade)}. ${ends(a, v => write(Math.abs(v), 'share1', base))}.` },
});

export function PriceChart({ D }: { D: Portfolio }) {
  const [asked, setOf] = useChoice('of'), [view, setView] = useChoice<View>('view'), [period, setPeriod] = useChoice<Period>('r'), [marked, setMarked] = useState(true);
  // What the address names may be in another portfolio, or never have been held: then the chart is of the fund.
  const of = [...D.holdings, ...D.closed].find(h => h.ticker === asked.toUpperCase()), id = of?.ticker ?? FUND.ticker, who = of ? shortName(of.ticker) : FUND.name;
  const { kind, ...chart } = useMemo(() => charts(id, who, D.base), [id, who, D.base])[view];
  return <Section title={`${view === 'off' ? 'How far below the high' : 'Price'}${marked ? ', with your purchases and sales' : ''}`} note={`Prices are in ${D.base}, so moves of the currency are in them. The high counts from ${dated(D.first_trade)}.`}>
    <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2">
      <label className="flex min-w-0 items-center gap-2 text-note text-dim max-md:w-full">Chart of
        <select aria-label="Chart of" value={of?.ticker ?? ''} onChange={e => setOf(e.target.value)} className="h-8 w-56 min-w-0 rounded-control border border-line bg-bg px-2 text-[13px] text-ink max-md:h-11 max-md:flex-1 max-md:text-[16px]">
          <option value="">{FUND.name}</option>
          {([['Held now', D.holdings], ['Sold', D.closed]] as const).map(([name, all]) => all.length > 0 && <optgroup key={name} label={name}>
            {[...all].sort((a, b) => a.ticker.localeCompare(b.ticker)).map(h => <option key={h.ticker} value={h.ticker}>{[shortName(h.ticker), h.name].filter(Boolean).join(' · ')}</option>)}</optgroup>)}
        </select></label>
      <Seg label="Chart" items={VIEWS} value={view} onChange={setView} />
      <label className="flex items-center gap-2 text-note text-dim max-md:min-h-11"><input type="checkbox" checked={marked} onChange={e => setMarked(e.target.checked)} className="m-0 h-4 w-4 accent-acc" />Mark purchases and sales</label>
      <span className="md:ml-auto"><Seg label="Period" items={PERIOD_ITEMS} value={period} onChange={setPeriod} /></span>
    </div>
    <SeriesPlot {...chart} fig="F201" kind={kind} period={period} ticker={of?.ticker} trades={marked} className="h-80 max-md:h-[220px]" />
  </Section>;
}
