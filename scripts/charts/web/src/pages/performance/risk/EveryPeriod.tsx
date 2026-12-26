// Every measure for every period, side by side. What the dashes stand for is said once, under the table.
import { Fragment } from 'react';
import type { Figure, Period, PeriodRow } from '../../../data/api';
import { Section } from '../../../ds/Section';
import { PINNED, Strip } from '../../../ds/Strip';
import { Fig } from '../../../figures/Fig';
import type { Style } from '../../../figures/format';
import { cx } from '../../../ds/cx';
import { GROUPS, figureOf } from './measures';
import { dashes } from './reasons';

type Row = { id: string; name: string; as: Style; of: (r: PeriodRow) => Figure; method?: 'time' };
const RETURN: Row = { id: 'F184', name: 'Return, time-weighted', as: 'pct', of: r => r.returns.time, method: 'time' };
const PARTS: { title?: string; rows: Row[] }[] = [{ rows: [RETURN] }, ...GROUPS.map(g => ({ title: g.title, rows: g.measures.map((m): Row => ({ id: m.id, name: m.name, as: m.as, of: r => figureOf(m, r.risk) })) }))];
const ROWS = PARTS.flatMap(p => p.rows), short = (id: Period) => id === 'ALL' ? 'All' : id;

export function EveryPeriod({ rows, period }: { rows: PeriodRow[]; period: Period }) {
  const why = dashes(ROWS.flatMap(row => rows.map(r => ({ measure: row.name, period: short(r.id), v: row.of(r) }))));
  return <Section title="Period by period" scope="the portfolio alone">
    <Strip name="Every measure, period by period" data-main>
      <table aria-label="Every measure, period by period" className="w-full min-w-180 table-fixed border-collapse text-table">
        <thead><tr className="border-b border-line text-[12px] text-dim"><th scope="col" className={cx('w-[24%] py-1.5 pr-4 text-left font-medium', PINNED)}>Measure</th>
          {rows.map(r => <th key={r.id} scope="col" className={cx('py-1.5 pl-4 text-right font-medium', r.id === period && 'text-ink')}>{short(r.id)}{r.id === period && <span className="sr-only">, the chosen period</span>}</th>)}</tr></thead>
        <tbody>{PARTS.map(part => <Fragment key={part.title ?? ''}>
          {part.title && <tr><th scope="colgroup" colSpan={rows.length + 1} className="border-b border-line pt-5 pb-1.5 text-left text-[12px] font-medium text-dim"><span className="sticky left-0">{part.title}</span></th></tr>}
          {part.rows.map(row => <tr key={row.id} className="group/row border-b border-line hover:bg-raised">
            <th scope="row" className={cx('h-9 whitespace-nowrap py-1.5 pr-4 text-left font-normal text-text group-hover/row:bg-raised max-md:whitespace-normal', PINNED)}>{row.name}</th>
            {rows.map(r => <td key={r.id} className={cx('h-9 whitespace-nowrap py-1.5 pl-4 text-right', r.id === period ? 'text-ink' : 'text-text')}><Fig id={row.id} v={row.of(r)} as={row.as} toned={row.method ? undefined : false} period={r.id} method={row.method} /></td>)}</tr>)}</Fragment>)}</tbody>
      </table>
    </Strip>
    {why.length > 0 && <div className="mt-4 text-note text-dim"><p className="m-0">Where there is a dash:</p>
      <ul className="m-0 mt-1 grid list-none gap-1 p-0">{why.map(w => <li key={w.reason + w.measures.join()} className="max-w-[100ch]"><span className="text-text">{w.periods.join(', ')}</span> · {w.measures.length === ROWS.length ? 'every measure' : w.measures.join(', ')}: {w.reason}</li>)}</ul></div>}
  </Section>;
}
