// Every decision as a list under its months, the newest first. It says all that the timeline does, for a screen reader, the keyboard and a phone.
import { useEffect, useRef, useState } from 'react';
import { Link } from '../../app/place';
import { holdingPath } from '../../app/routes';
import type { Decision } from '../../data/api';
import { Fig } from '../../figures/Fig';
import { MONTHS, dated, day } from '../../figures/format';
import { shortName } from '../../data/names';
import { Btn } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { rowsOf, type Row } from './decisions.logic';
import { LaneMark, NoMemo, laneName } from './lanes';

const AT_ONCE = 100;
const COLS = [['Date', 'w-20'], ['What', 'w-40'], ['Holding', 'w-34'], ['Amount', 'w-32 text-right'], ['Note', 'pl-10']];
const monthOf = (id: string) => `${MONTHS[+id.slice(5) - 1]} ${id.slice(0, 4)}`;

/** `shown`: an entry that was chosen in the timeline: its page of the list is turned to, and it has the focus. */
export function DecisionList({ items, begins, shown }: { items: Decision[]; begins?: string; shown?: { id: string } }) {
  const body = useRef<HTMLTableSectionElement>(null), about = [items, shown], [at, setAt] = useState({ about, from: 0 }), found = shown ? items.findIndex(d => d.id === shown.id) : -1;
  const same = at.about.every((x, i) => x === about[i]), from = same ? at.from : Math.max(0, Math.floor(found / AT_ONCE) * AT_ONCE), turn = (from: number) => setAt({ about, from });
  useEffect(() => {
    const row = shown && [...body.current!.rows].find(row => row.dataset.key === shown.id);
    if (!row) return;
    row.tabIndex = -1;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'center' });
  }, [shown]);
  const page = items.slice(from, from + AT_ONCE), ends = from + AT_ONCE >= items.length, border = begins && (page[0]?.date >= begins && (ends || page.at(-1)!.date < begins)) ? begins : undefined;
  return <div data-main>
    <table aria-label="Decisions, the newest first" className="w-full table-fixed border-collapse text-table max-md:block">
      <thead className="max-md:hidden"><tr className="border-b border-line text-[12px] text-dim">{COLS.map(([name, look]) => <th key={name} scope="col" className={cx('py-2 text-left font-medium', look)}>{name}</th>)}</tr></thead>
      <tbody ref={body} className="max-md:block">{rowsOf(page, border).map((row, i, all) => { if ('d' in row) return <Entry key={row.d.id} d={row.d} />; const next = all[i + 1]; return <Over key={'month' in row && next && 'd' in next ? 'over ' + next.d.id : 'begins'} row={row} />; })}</tbody>
    </table>
    {items.length > AT_ONCE && <div className="mt-3 flex flex-wrap items-center gap-3 text-note text-dim"><span role="status">{from + 1} to {Math.min(from + AT_ONCE, items.length)} of {items.length}</span>
      <Btn disabled={!from} className="disabled:opacity-40" onClick={() => turn(from - AT_ONCE)}>Previous</Btn><Btn disabled={ends} className="disabled:opacity-40" onClick={() => turn(from + AT_ONCE)}>Next</Btn></div>}
  </div>;
}

/** What stands over some of the rows. J and K pass over it (app/shortcuts.ts). */
const Over = ({ row }: { row: Exclude<Row, { d: Decision }> }) => <tr className="max-md:block"><th scope="colgroup" colSpan={COLS.length} className={cx('text-left text-note max-md:block', 'month' in row ? 'pt-6 pb-2 font-medium text-dim' : 'pt-6 font-normal text-text')}>
  {'month' in row ? monthOf(row.month) : `The journal begins on ${dated(row.begins)}. What was thought before that is not recorded.`}</th></tr>;

const CELL = 'py-2.5 align-baseline max-md:p-0';
function Entry({ d }: { d: Decision }) {
  return <tr data-key={d.id} className={cx('border-t border-line hover:bg-raised max-md:grid max-md:min-h-11 max-md:grid-cols-[64px_minmax(0,1fr)_auto] max-md:items-baseline max-md:gap-x-3 max-md:gap-y-1 max-md:py-3', d.opens && 'cursor-pointer')}>
    <td className={cx(CELL, 'whitespace-nowrap text-ink')}>{day(d.date)}</td>
    <td className={cx(CELL, 'max-md:col-span-2 max-md:col-start-2 max-md:row-start-2')}><span className="inline-flex items-baseline gap-2 whitespace-nowrap"><LaneMark lane={d.lane} />{laneName(d.lane, 1)}</span></td>
    <td className={cx(CELL, 'max-md:col-start-2 max-md:row-start-1')}>{d.opens ? <Link to={holdingPath(d.opens)} data-holding={d.opens} className="font-semibold text-ink no-underline hover:text-acc">{shortName(d.ticker)}</Link>
      : d.ticker ? <span className="font-semibold text-ink">{shortName(d.ticker)}</span> : <span className="text-dim">Every holding</span>}</td>
    <td className={cx(CELL, 'text-right whitespace-nowrap text-ink max-md:col-start-3 max-md:row-start-1')}>{d.amount && <Fig id="F240" v={d.amount} as="money" row={d.id} />}</td>
    <td className={cx(CELL, 'wrap-anywhere md:pl-10 max-md:col-span-2 max-md:col-start-2 max-md:row-start-3 max-md:text-note max-md:empty:hidden')}>
      {d.no_memo && <span className="inline-flex items-center gap-2 text-ink"><NoMemo />No memo at purchase</span>}
      {d.breaker && <span className="text-ink">{d.breaker}{d.note && ': '}</span>}{d.note}</td>
  </tr>;
}
