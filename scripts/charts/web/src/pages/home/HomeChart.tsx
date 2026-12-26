// Home's chart: what the money is worth or how it has done, beside the same money in the S&P 500, and the transactions of a day that is clicked.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useChoice } from '../../app/place';
import { SeriesPlot, type SeriesPlotProps } from '../../charts/SeriesPlot';
import { finer } from '../../charts/scale';
import type { Currency, Figure, Period, SeriesAnswer, TradeRow } from '../../data/api';
import { PERIOD_ITEMS } from '../../data/periods';
import { useScope, useScoped } from '../../data/scope';
import { drop } from '../../ds/Motion';
import { Fig, Price, marks } from '../../figures/Fig';
import { amount, dated, formats, pct, write } from '../../figures/format';
import { shortName } from '../../data/names';
import { Seg } from '../../ds/Button';
import type { PageProps } from '../parts';

type Mode = 'value' | 'return';
const SAME = 'Same money in the S&P 500';
/** The first and the last value of a line, in words. */
const ends = (a: SeriesAnswer, id: string, as: 'money' | 'pct') => { const all = a.lines.find(l => l.id === id)?.values ?? [], say = (v?: number | null) => v == null ? '—' : write(v, as, a.base); return { first: say(all[0]), last: say(all.at(-1)) }; };
const span = (a: SeriesAnswer) => `From ${dated(a.dates[0] ?? a.as_of)} to ${dated(a.dates.at(-1) ?? a.as_of)}`;

/** The two charts, for one portfolio and currency. The names are those of the glossary: the Total, or the portfolio by its name. */
const charts = (who: string, base: Currency): Record<Mode, Pick<SeriesPlotProps, 'fig' | 'name' | 'show' | 'as' | 'axis' | 'summary'>> => ({
  value: { fig: 'F012', name: 'Value', as: 'money', axis: (v, step) => finer(formats(base).compact(v), v, step),
    show: { me: { role: 'me', name: who }, SPY: { role: 'index', name: SAME }, invested: { role: 'invested', name: 'Net invested' } },
    summary: a => `${span(a)} the value went from ${ends(a, 'me', 'money').first} to ${ends(a, 'me', 'money').last}; the same money in the S&P 500 would be ${ends(a, 'SPY', 'money').last}, and net invested is ${ends(a, 'invested', 'money').last}.` },
  return: { fig: 'F013', name: 'Simple return', as: 'pct', axis: (v, step) => pct(v, step < 0.00095 ? 2 : step < 0.0095 ? 1 : 0),
    show: { me: { role: 'me', name: who }, SPY: { role: 'index', name: SAME } },
    summary: a => `${span(a)} the simple return is ${ends(a, 'me', 'pct').last}, and that of the same money in the S&P 500 ${ends(a, 'SPY', 'pct').last}.` },
});

type Picked = { date: string; x: number; y: number; on: string };
export function HomeChart({ D }: { D: PageProps['D'] }) {
  const scope = useScope(), [mode, setMode] = useChoice<Mode>('view'), [period, setPeriod] = useChoice<Period>('r'), [open, setOpen] = useState<Picked>(), box = useRef<HTMLDivElement>(null);
  const chart = useMemo(() => charts(D.portfolio, scope.base), [D.portfolio, scope.base])[mode], on = [...Object.values(scope), mode, period].join(), picked = open?.on === on ? open : undefined;
  if (open && !picked) setOpen(undefined);      // another chart has other days
  const pick = (date: string, x: number, y: number) => { const at = box.current!.getBoundingClientRect(); setOpen({ date, x: x - at.left, y: y - at.top, on }); };
  return <section aria-label="Chart of value and return">
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
      <Seg label="Chart" items={[['value', 'Value'], ['return', 'Return']] as const} value={mode} onChange={setMode} />
      {mode === 'return' && <span className="text-[12px] text-dim">Simple return</span>}
      <span className="flex-1" /><Seg label="Period" items={PERIOD_ITEMS} value={period} onChange={setPeriod} />
    </div>
    <div ref={box} className="relative">
      <SeriesPlot {...chart} kind={mode} period={period} method={mode === 'return' ? 'simple' : undefined} others={[mode === 'value' ? { kind: 'return', method: 'simple' } : { kind: 'value' }]} className="h-80 max-md:h-[220px]" onPick={pick} hint="Enter shows the transactions of that day." picked={picked?.date} />
      {picked && <DayTrades key={picked.date} {...picked} width={box.current?.clientWidth ?? 0} close={() => setOpen(undefined)} />}
    </div>
    <p className="mb-0 mt-3 text-note text-dim"><BelowHigh v={D.falls.investments_now} base={scope.base} /></p>
  </section>;
}

/** How far the investments stand below their high. The words say which way, so the figure has no sign. */
function BelowHigh({ v, base }: { v: Figure; base: Currency }) {
  if (v.value == null) return <>How far the investments are below their high is not known: <Fig id="F011" v={v} as="share1" /> {v.withheld ?? v.missing}</>;
  const text = write(Math.abs(v.value), 'share1', base), high = !/[1-9]/.test(text), mark = marks('F011', v, 'share1');
  return high ? <>The investments are <span {...mark}>at their high</span></> : <>The investments are <span {...mark} className="font-semibold text-text">{text}</span> below their high</>;
}

const SIDES: Record<TradeRow['action'], string> = { BUY: 'Bought', SELL: 'Sold', DIVIDEND: 'Dividend', INTEREST: 'Interest', FEE: 'Fee', DEPOSIT: 'Deposit', WITHDRAW: 'Withdrawal' };
const ROOMY = 340;      // px, the width of the layer where there is room for it
/** The transactions of one day, never from a copy, as that there were none may not be true any more. They stand in a small layer at that day of the chart. Esc closes it and goes back to the chart; so does a click elsewhere, or moving on with Tab. */
function DayTrades({ date, x, y, width, close }: Picked & { width: number; close: () => void }) {
  const { data, saved, error } = useScoped('/api/trades'), T = saved ? undefined : data, layer = useRef<HTMLDivElement>(null), rows = T?.rows.filter(r => r.date === date), latest = useRef(close), from = useRef<HTMLElement>(null), back = () => { from.current?.focus({ preventScroll: true }); latest.current(); };
  useEffect(() => { latest.current = close; });
  useEffect(() => {
    from.current ??= document.activeElement as HTMLElement | null;
    layer.current!.focus({ preventScroll: true });
    drop(layer.current);
    const away = (e: MouseEvent) => { if (!layer.current?.contains(e.target as Node)) latest.current(); };
    const keys = (e: globalThis.KeyboardEvent) => { if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return; back(); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', keys);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', keys); };
  }, []);
  const wide = Math.min(ROOMY, width), left = Math.max(0, Math.min(width - wide, x - wide / 2));
  return <div ref={layer} data-layer role="dialog" aria-label={`Transactions on ${dated(date)}`} tabIndex={-1} aria-busy={!T && !error} onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close(); }}
    className="absolute z-20 rounded-card border border-line bg-raised px-4 py-3 text-note shadow-float outline-none" style={{ left, width: wide, top: y + 14 }}>
    <div className="flex items-start justify-between gap-3">{rows?.length === 0 ? <span>No transactions on {dated(date)}</span> : <b className="font-semibold text-ink">{dated(date)}</b>}
      <button onClick={back} aria-label="Close" className="-mr-2 -mt-0.5 h-6 w-6 rounded-control text-dim hover:text-text max-md:-mr-3 max-md:-mt-2.5 max-md:h-11 max-md:w-11">✕</button></div>
    {!rows ? <p className="m-0 mt-1 text-dim">{error || 'Loading the transactions…'}</p>
      : rows.length > 0 && <ul className="m-0 mt-1 grid max-h-52 list-none grid-cols-[minmax(0,1fr)] overflow-y-auto p-0">{rows.map(r => <Trade key={r.id} r={r} />)}</ul>}
  </div>;
}
/** A purchase or sale with its shares and price, anything else with its amount. It says so when the app worked the row out, or left it out of every figure. */
const Trade = ({ r }: { r: TradeRow }) => <li className="border-b border-line py-1.5 last:border-0"><div className="flex flex-wrap items-baseline justify-between gap-x-4">
  <span className="min-w-0"><span data-fig="F236" data-row={r.id} className="text-dim">{SIDES[r.action]}</span>{r.ticker && <> <b data-fig="F235" data-row={r.id} className="font-semibold text-ink">{shortName(r.ticker)}</b></>}
    {r.inferred && <span className="text-dim"> · worked out</span>}</span>
  <span className="whitespace-nowrap text-ink">{r.shares?.value && r.price?.value ? <><span {...marks('F237', r.shares, 'shares', { row: r.id })}>{amount(r.shares.value, 6)}</span> <span className="text-dim">at</span> <Price id="F238" v={r.price} ccy={r.currency} row={r.id} /></>
    : <Fig id="F240" v={r.amount} as="money" row={r.id} />}</span></div>
  {r.amount.value == null && <p className="m-0 text-[12px]/4 text-dim">{r.amount.withheld ?? r.amount.missing}</p>}
</li>;
