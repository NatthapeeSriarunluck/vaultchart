// A chart as a table: a row for each date and a column for each line, in the room of the chart.
import { useMemo } from 'react';
import type { Mark, SeriesAnswer, SeriesKind } from '../data/api';
import { SOON } from '../data/saved';
import { Fig, type At } from '../figures/Fig';
import { dated, type Style } from '../figures/format';
import { cx } from '../ds/cx';
import { tradeWord, tradesOn } from './Crosshair';
import { tableRows, type Line } from './scale';

/** Which of the figures with one id a line has: the three lines of a value, the measures of risk, the price of a fund or a holding and its fall. */
const PARTS: Partial<Record<SeriesKind, string>> = { volatility: 'volatility', sharpe: 'sharpe', sortino: 'sortino', beta: 'beta', alpha: 'alpha', index: 'price', index_fall: 'fall' };
/** What tells a line's figures from those of the others, as the expected values of the tests have it. */
export const markOf = (a: SeriesAnswer, { id, role }: Line): At => ({ period: a.kind.startsWith('holding_') ? undefined : a.period, method: a.method ?? undefined, bench: role === 'index' ? id : undefined,
  view: /^index/.test(a.kind) && id !== 'SPY' ? id : undefined, part: a.kind !== 'value' ? PARTS[a.kind] : role === 'me' ? 'value' : role });
const last = (values: (number | null)[]) => values.findLastIndex(v => v != null);
/** Whether it is a copy of an earlier visit, which has no value of the latest days (data/keep.ts): then no line comes to the end. Of one that is of now at least one does. */
export const cut = (a: SeriesAnswer) => !a.withheld && a.lines.length > 0 && a.lines.every(l => l.values.at(-1) == null);
/** The value of a line on a day, as a figure with its marks. An index is nobody's gain or loss, and a column of green says nothing: no colour. */
export function Point({ a, line, i, fig, as, of }: { a: SeriesAnswer; line: Line; i: number; fig: string; as: Style; of?: string }) {
  const value = line.values[i] ?? null, soon = cut(a) && i > last(line.values);
  return <Fig id={fig} v={{ value, ...(value == null ? { missing: soon ? SOON : 'There is no value for this day.' } : {}) }} as={as} toned={false} row={of ? `${of}|${a.dates[i]}` : a.dates[i]} {...markOf(a, line)} />;
}

const NONE: Mark[] = [];
/** `trades`: the purchases and sales that the chart marks. */
export function SeriesTable({ a, lines, fig, name, as, of, trades = NONE, className }: { a: SeriesAnswer; lines: Line[]; fig: string; name: string; as: Style; of?: string; trades?: Mark[]; className?: string }) {
  const { rows, thinned } = useMemo(() => tableRows(a.dates, trades.map(m => m.date)), [a, trades]), head = 'sticky top-0 z-[1] border-b border-line bg-bg py-2 text-[12px] font-medium text-dim';
  return <div role="region" aria-label={`${name}, as a table`} tabIndex={0} className={cx('overflow-auto', className)}>
    <table className="w-full border-collapse text-note">
      {thinned && <caption className="pb-1 text-left text-[12px] text-dim">The last day of each month, the first day and the latest{trades.length > 0 && ', and each day with a trade'}. The chart has every day.</caption>}
      <thead><tr><th scope="col" className={cx(head, 'pr-3 text-left')}>Date</th>{lines.map(line => <th key={line.id} scope="col" className={cx(head, 'pl-3 text-right')}>{line.name}</th>)}{trades.length > 0 && <th scope="col" className={cx(head, 'pl-6 text-left')}>Trades</th>}</tr></thead>
      <tbody>{rows.map(i => <tr key={a.dates[i]} className="border-b border-line/60 last:border-0">
        <th scope="row" className="whitespace-nowrap py-1.5 pr-3 text-left font-normal text-dim">{dated(a.dates[i])}</th>
        {lines.map(line => <td key={line.id} className={cx('py-1.5 pl-3 text-right', line.role === 'me' ? 'text-ink' : 'text-text')}><Point a={a} line={line} i={i} fig={fig} as={as} of={of} /></td>)}
        {trades.length > 0 && <td className="py-1.5 pl-6 text-text">{tradesOn(trades, a.dates[i]).map(tradeWord).join(', ')}</td>}
      </tr>)}</tbody>
    </table>
  </div>;
}
