// The number of shares that the Sheet gives for each holding at Webull, beside what Webull itself reports. Read only when asked for.
import { useState } from 'react';
import { getJSON } from '../../data/json';
import { Btn } from '../../ds/Button';
import { Section } from '../../ds/Section';
import { Table, type Col } from '../../ds/Table';
import { mark, type Measure } from '../../figures/Fig';
import { amount, told, write } from '../../figures/format';
import { Who } from '../holdings/Who';

type WebullRow = { ticker: string; currency: string; sheet: number; webull: number; diff: number; match: boolean; unlabelled: number; cost: number | null; last: number | null };
type WebullResult = { account: string; rows: WebullRow[]; mismatches: number; cash: Record<string, number>; total_value: number; total_currency: string };

const qty = (v: number) => amount(v, Number.isInteger(v) ? 0 : 4).replace('-', '−');
/** With its sign, and none when amounts are hidden. */
const signed = (v: number) => qty(v).replace(/^(?=\d)/, '+');
const shown = (id: string, kind: Measure, r: WebullRow, v: number | null, text: string) => <span {...mark(id, kind, v, { row: r.ticker })} className={v == null ? 'text-dim' : 'text-ink'}>{text}</span>;
/** With its currency beside it, which need not be the one the page shows. */
const beside = (v: number, as: 'price' | 'charge', currency: string) => `${write(v, as, 'USD')} ${currency}`;
const priced = (id: string, r: WebullRow, v: number | null) => shown(id, 'price', r, v, v == null ? '—' : beside(v, 'price', r.currency));
const COLUMNS: Col<WebullRow>[] = [
  { top: { k: 'ticker', label: 'Holding', id: 'F096', by: r => r.ticker }, text: true, marked: true, draw: r => <Who r={r} /> },
  { top: { k: 'sheet', label: 'Sheet', by: r => r.sheet }, draw: r => shown('F097', 'shares', r, r.sheet, qty(r.sheet)) },
  { top: { k: 'webull', label: 'Webull', by: r => r.webull }, draw: r => shown('F098', 'shares', r, r.webull, qty(r.webull)) },
  { top: { k: 'diff', label: 'Difference', by: r => r.match ? 0 : Math.abs(r.diff) }, draw: r => r.match ? <span {...mark('F099', 'shares', r.diff, { row: r.ticker })} className="text-dim max-md:whitespace-normal">{r.unlabelled ? `Matches with ${qty(r.unlabelled)} unlabelled` : 'Matches'}</span>
    : <span className="font-medium"><i aria-hidden="true" className="mr-2 inline-block h-2 w-2 rotate-45 rounded-[2px] bg-due" />{shown('F099', 'shares', r, r.diff, signed(r.diff))}</span> },
  { top: { k: 'cost', label: 'Webull average cost', by: r => r.cost }, draw: r => priced('F100', r, r.cost) },
  { top: { k: 'last', label: 'Webull last price', by: r => r.last }, draw: r => priced('F101', r, r.last) },
];

export function WebullCheck() {
  const [d, setD] = useState<WebullResult>(), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const load = async () => { if (busy) return; setBusy(true); setError(''); try { setD(await getJSON('/api/webull')); } catch (e) { setError((e as Error).message); } setBusy(false); };
  const cash = Object.entries(d?.cash ?? {});
  return <Section title="Webull check" control={<Btn onClick={load} aria-disabled={busy}>{busy ? 'Checking' : d ? 'Check again' : 'Check against Webull'}</Btn>}
    scope={d && <span role="status" data-fig="F102">{d.rows.length} {d.rows.length === 1 ? 'holding' : 'holdings'} · {d.mismatches ? `${d.mismatches} ${d.mismatches === 1 ? 'differs' : 'differ'} from the Sheet` : 'all match the Sheet'}</span>}
    note={d ? <>The Sheet does not say which broker holds cash, so cash is shown but not compared. A positive difference means the Sheet holds more shares than Webull does. Unlabelled means Sheet rows whose note names no broker; adding Webull to those notes makes the count exact.</>
      : 'Read-only: this asks Webull for positions and cash, and never places an order.'}>
    {error && <p role="alert" className="m-0 mb-3 text-body text-text">{told(error)}</p>}
    {!d ? !error && <p className="m-0 text-body text-text">Compares share counts in the Sheet with what Webull reports now.</p> : <>
      <Table name="Webull check" cols={COLUMNS} rows={d.rows} rowKey={r => r.ticker} usual="-diff" />
      <p className="m-0 mt-4 text-note text-text">Cash at Webull: {cash.length ? cash.map(([c, a], i) => <span key={c}>{i > 0 && ' + '}<span {...mark('F103', 'money', a, { part: c })} className="text-ink">{beside(a, 'charge', c)}</span></span>) : <span {...mark('F103', 'money', null)}>none</span>}.
        {' '}Account value there: <span {...mark('F104', 'money', d.total_value)} className="text-ink">{beside(d.total_value, 'charge', d.total_currency)}</span>.</p></>}
  </Section>;
}
