// The chart in words, which a screen reader reads with it, and in its place the latest bars as a table when that is asked for.
import { moment } from '../../../app/Controls';
import * as E from '../../../candle/engine.js';
import { Btn } from '../../../ds/Button';
import { cx } from '../../../ds/cx';
import { PASSED, PINNED, Strip } from '../../../ds/Strip';
import { mark } from '../../../figures/Fig';
import { useEngine } from './engine';
import { inWords } from './words';

const MOST = 60;      // bars
const HEAD = 'sticky top-0 z-[1] border-b border-line bg-bg py-2 text-[12px] font-medium text-dim', PRICES = ['Open', 'High', 'Low', 'Close'];

/** What stands in place of the chart while it loads, or when it does not come. */
export function Message() {
  useEngine();
  return E.ui.msg ? <div className="pointer-events-none absolute inset-0 grid place-content-center justify-items-center gap-3 p-6 text-center text-dim"><p role="status" className="m-0">{E.ui.msg}</p><Btn onClick={() => E.reload()} className="pointer-events-auto text-text">Try again</Btn></div> : null;
}

/** The line under the chart: since when its prices are what they are, and where they come from. */
export function Status() {
  useEngine();
  const { status, at, late, old } = E.ui;
  return <span className="min-w-0 flex-1 py-1 leading-4">
    {late || old ? <span role="status" className="text-ink"><i aria-hidden="true" className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-due align-[.12em]" />{old ? 'Not the latest, from' : 'Not updated since'} {moment(at)}</span> : at > 0 && `Live, updated ${moment(at)}`}{at > 0 && ' · '}{status}</span>;
}

/** `id`: what the chart is described by. In sight only beside the table. */
export function Words({ id, table }: { id: string; table: boolean }) {
  useEngine();
  const { view } = E.ui;
  return <p id={id} data-fig="F365" className={table ? 'm-0 max-w-[84ch] px-4 pb-3 pt-4 text-note text-text max-md:px-3' : 'sr-only'}>
    {view && inWords(view)}{!table && ' “Show as table” under the chart has the latest bars.'}</p>;
}

export function Bars({ symbol }: { symbol: string }) {
  useEngine();
  const rows = E.lastBars(MOST), count = E.state.bars.length;
  return <Strip name={`${symbol}, as a table`} fill className="mx-4 mb-4 min-h-0 flex-1 -outline-offset-2! max-md:mx-3">
    <table className="w-full max-w-[760px] border-collapse text-note">
      <caption className="pb-1 text-left text-[12px] text-dim">{count > MOST ? `The latest ${MOST} bars, the newest first. The chart has all ${count.toLocaleString('en-US')}.` : 'Every bar, the newest first.'}</caption>
      <thead><tr><th scope="col" className={cx(HEAD, 'pr-3 text-left group-data-[tight]/strip:left-0 group-data-[tight]/strip:z-3', PASSED)}>Date</th>{[...PRICES, 'Volume'].map(name => <th key={name} scope="col" className={cx(HEAD, 'pl-3 text-right')}>{name}</th>)}</tr></thead>
      <tbody>{rows.map(({ t, at, prices, volume }) => <tr key={t} className="border-b border-line/60 last:border-0">
        <th scope="row" className={cx('whitespace-nowrap py-1.5 pr-3 text-left font-normal text-dim', PINNED)}>{at}</th>
        {prices.map((p, i) => <td key={PRICES[i]} className={cx('py-1.5 pl-3 text-right', i === 3 ? 'text-ink' : 'text-text')}><span {...mark('F366', 'price', p.value, { row: String(t), part: PRICES[i].toLowerCase() })}>{p.text}</span></td>)}
        <td className="py-1.5 pl-3 text-right text-text"><span {...mark('F367', 'ratio', volume.value, { row: String(t) })}>{volume.text}</span></td>
      </tr>)}</tbody>
    </table>
  </Strip>;
}
