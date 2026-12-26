// The two tables of Income: what each holding is projected to pay in each of the coming twelve months, and what each one pays altogether.
import { useRef } from 'react';
import { Link } from '../../../app/place';
import { holdingPath } from '../../../app/routes';
import type { Income, PayerRow } from '../../../data/api';
import { useInView } from '../../../ds/inView';
import { Section } from '../../../ds/Section';
import { PINNED, Strip } from '../../../ds/Strip';
import { Table, type Col } from '../../../ds/Table';
import { Fig, Price } from '../../../figures/Fig';
import { MONTHS, dated } from '../../../figures/format';
import { shortName } from '../../../data/names';
import { cx } from '../../../ds/cx';
import { Who } from '../../holdings/Who';

const COLS: Col<PayerRow>[] = [
  { top: { k: 'ticker', id: 'F146', label: 'Holding', by: r => r.ticker }, text: true, marked: true, draw: r => <Who r={r} /> },
  { top: { k: 'annual', label: 'Income a year, est.', by: r => r.annual.value }, draw: r => <Fig id="F150" v={r.annual} as="money" row={r.ticker} /> },
  { top: { k: 'yield', label: 'Yield on value', by: r => r.yield_on_value.value }, draw: r => <Fig id="F151" v={r.yield_on_value} as="share" row={r.ticker} /> },
  { top: { k: 'cost', label: 'Yield on cost', by: r => r.yield_on_cost.value }, draw: r => <Fig id="F152" v={r.yield_on_cost} as="share" row={r.ticker} /> },
  { top: { k: 'share', label: 'Paid a share, 12 months', by: r => r.per_share.value }, draw: r => <Price id="F147" v={r.per_share} ccy={r.currency} row={r.ticker} /> },
  { top: { k: 'payments', id: 'F148', label: 'Payments', by: r => r.payments }, marked: true, draw: r => r.payments },
  { top: { k: 'last', id: 'F149', label: 'Last paid', by: r => r.last_paid, first: -1 }, marked: true, draw: r => dated(r.last_paid) }];

export const EachHolding = ({ rows }: { rows: PayerRow[] }) => <Section title="Each holding" scope="what it paid over the last twelve months, and what that comes to in a year" note="The yields are the income projected for a year over what the holding is worth now, and over what it cost. A payment for a share is in the currency the holding trades in.">
  <Table name="Each holding" cols={COLS} rows={rows} rowKey={r => r.ticker} usual="-annual" main opens={() => true} /></Section>;

const CELL = 'h-10 px-2 py-1.5 text-right whitespace-nowrap last:pr-0';
/** A month is named without its year, as there are only twelve: the first one is this month, and the same month next year as far as today's date. */
export function ByMonth({ income: { rows, months }, today }: { income: Income; today: string }) {
  const month = (name: string) => MONTHS[+name.slice(5, 7) - 1], body = useRef<HTMLTableSectionElement>(null), { runs } = useInView(body, rows.map(r => r.ticker), '', false, { name: 'months', high: 45 });
  return <Section title="By holding and month" scope={`projected, all of it estimates · the twelve months from ${dated(today)}`}
    note={`${month(today)} has what is due from today to the end of the month, and what is due in the same month next year up to ${+today.slice(8)} ${month(today)}.`}>
    <Strip name="Projected dividends by holding and month">
      <table aria-label="Projected dividends by holding and month" className="w-full min-w-230 table-fixed border-collapse text-table">
        <thead><tr className="border-b border-line text-[12px] text-dim"><th scope="col" className={cx('w-28 py-1.5 text-left font-medium', PINNED)}>Holding</th>{months.map(m => <th key={m.name} scope="col" className="px-2 py-1.5 text-right font-medium last:pr-0">{month(m.name)}</th>)}</tr></thead>
        <tbody ref={body}>{runs.flatMap(({ from, to, gap }) => gap !== undefined ? [<tr key={`gap${from}`} aria-hidden="true" style={{ height: gap }}><td colSpan={months.length + 1} className="p-0" /></tr>] : rows.slice(from, to).map(r => <tr key={r.ticker} data-key={r.ticker} tabIndex={-1} className="group/row cursor-pointer border-b border-line hover:bg-raised max-md:h-11">
          <th scope="row" className={cx('truncate py-1.5 text-left font-normal group-hover/row:bg-raised', PINNED)}><Link to={holdingPath(r.ticker)} data-holding={r.ticker} className="font-semibold text-ink no-underline hover:text-acc">{shortName(r.ticker)}</Link></th>
          {months.map(m => <td key={m.name} className={CELL}><Fig id="F141" v={r.months[m.name]} as="money" row={r.ticker} view={m.name} /></td>)}</tr>))}</tbody>
        <tfoot><tr className="font-medium"><th scope="row" className={cx('py-1.5 text-left font-medium text-ink', PINNED)}>Total</th>{months.map(m => <td key={m.name} className={CELL}><Fig id="F142" v={m.value} as="money" view={m.name} className={m.value.value ? undefined : 'text-dim'} /></td>)}</tr></tfoot>
      </table>
    </Strip></Section>;
}
