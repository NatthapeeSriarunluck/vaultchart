// One compact row for each holding. On a phone each row is three short lines, and the order is chosen above them.
import type { ReactNode } from 'react';
import { Link, useChoice } from '../../app/place';
import { holdingPath } from '../../app/routes';
import { arrange } from '../../arrange';
import { Mark } from '../../ds/Mark';
import { Fig } from '../../figures/Fig';
import { MONTHS } from '../../figures/format';
import { cx } from '../../ds/cx';
import { called, company, rank, type Holding } from './lines';
import { Breakers, Heading, NotKnown, OrWhy, Questions, Verdict, unknown } from './parts';

/** `wide`: narrow beside an open panel, where the name takes what is left, and in shares of the table where there is room. `first`: the way a first click sorts. Words from A to Z, dates from the soonest, numbers from the largest. */
type Col = { k: string; label: string; wide: string; left?: boolean; first?: 1 | -1; by?: (h: Holding) => number | string | null | undefined };
const COLS: Col[] = [
  { k: 'name', label: 'Holding', wide: '@min-[960px]:w-[22%]', left: true, first: 1, by: called },
  { k: 'weight', label: 'Weight', wide: 'w-[58px] @min-[960px]:w-[8%]', first: -1, by: h => h.weight.value },
  { k: 'verdict', label: 'Verdict', wide: 'w-24 @min-[960px]:w-[13%]', left: true, first: 1, by: rank },
  { k: 'questions', label: 'Questions', wide: 'w-23 @min-[960px]:w-[12%]', left: true, first: -1, by: h => h.memo?.questions.filter(q => q.answered).length },
  { k: 'breakers', label: 'Breakers', wide: 'w-18 @min-[960px]:w-[9%]', left: true },
  { k: 'age', label: 'Memo age', wide: 'w-19 @min-[960px]:w-[10%]', first: -1, by: h => h.memo?.age },
  { k: 'gap', label: 'To fair value', wide: 'w-22 @min-[960px]:w-[11%]', first: -1, by: h => h.memo?.fair_gap.value },
  { k: 'next', label: 'Next check', wide: 'w-33 @min-[960px]:w-[15%]', first: 1, by: h => h.memo?.next },
];
const SORTS = COLS.filter(c => c.by), USUAL = 'verdict';
/** An order as the address writes it: "-weight" is weight, largest first. */
const said = (order: string): [k: string, way: 1 | -1] => order.startsWith('-') ? [order.slice(1), -1] : [order, 1];
const month = (iso: string) => `${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;

export function Rows({ groups, today }: { groups: [string, Holding[]][]; today: string }) {
  const [asked, choose] = useChoice('sort'), [k, way] = said(SORTS.some(c => c.k === said(asked)[0]) ? asked : USUAL), by = SORTS.find(c => c.k === k)!.by;
  const sort = (c: Col, to = c.first!) => choose((to < 0 ? '-' : '') + c.k);
  return <div data-main className="@container">
    <label className="flex items-center gap-2 text-note text-dim md:hidden">Order <select value={k} onChange={e => sort(SORTS.find(c => c.k === e.target.value)!)} className="h-11 rounded-control border border-line bg-bg px-2 text-[16px] text-ink">
      {SORTS.map(c => <option key={c.k} value={c.k}>{c.label}</option>)}</select></label>
    <table className="-mx-3 w-[calc(100%+24px)] table-fixed border-collapse text-table max-md:mx-0 max-md:block max-md:w-full">
      <thead className="max-md:hidden"><tr className="border-b border-line text-[12px] text-dim">{COLS.map(c => <th key={c.k} scope="col" aria-sort={!c.by ? undefined : k !== c.k ? 'none' : way > 0 ? 'ascending' : 'descending'}
        className={cx(c.wide, 'px-2 pb-1 font-medium first:pl-3 last:pr-3', c.k === 'verdict' && 'pl-5 @min-[960px]:pl-7', c.left ? 'text-left' : 'text-right')}>
        {c.by ? <button onClick={() => sort(c, k === c.k ? -way as 1 | -1 : undefined)} className="min-h-6 whitespace-nowrap font-medium hover:text-ink">{c.label}{k === c.k && <span aria-hidden="true"> {way > 0 ? '▲' : '▼'}</span>}</button> : c.label}</th>)}</tr></thead>
      <tbody className="max-md:block">{groups.map(([name, of]) => [<Heading key={name} across={COLS.length}>{name}</Heading>, ...arrange(of, by, way).map(h => <Row key={h.id} h={h} today={today} />)])}</tbody>
    </table>
  </div>;
}

const CELL = 'px-2 py-2 md:h-10.5 md:first:pl-3 md:last:pr-3 max-md:p-0', NUM = 'text-right whitespace-nowrap', SMALL = 'max-md:text-[12px]/4 max-md:pt-1 max-md:text-dim';
const Phone = ({ children }: { children: ReactNode }) => <span className="md:hidden">{children} </span>;

function Row({ h, today }: { h: Holding; today: string }) {
  const { memo: m, tickers: [first] } = h, row = m?.id ?? h.id, due = !!m?.next && m.next <= today, who = <b className="font-semibold text-ink">{called(h)}</b>;
  return <tr className={cx('border-b border-line max-md:grid max-md:grid-cols-3 max-md:items-center max-md:py-2', first && 'cursor-pointer hover:bg-raised')}>
    <td className={cx(CELL, 'max-md:col-span-2')}><div className="flex items-baseline gap-2">
      {first ? <Link to={holdingPath(first)} data-holding={first} className="inline-flex max-w-full flex-none items-center text-ink no-underline max-md:min-h-11 max-md:min-w-11">{who}</Link> : who}<span className="min-w-0 truncate text-dim md:@max-[740px]:hidden">{company(h)}</span></div></td>
    <td className={cx(CELL, NUM, 'text-ink')}><span className="sr-only md:hidden">Weight </span><OrWhy v={h.weight}><Fig id="F330" v={h.weight} as="share1" row={row} worded /></OrWhy></td>
    {!m ? <td colSpan={6} className="max-md:hidden" /> : <>
      <td className={cx(CELL, 'md:pl-5 @min-[960px]:pl-7')}>{first && <Verdict memo={m} />}</td>
      <td className={CELL}><Questions memo={m} /></td>
      <td className={cx(CELL, 'max-md:text-right')}><Breakers memo={m} /></td>
      <td className={cx(CELL, NUM, SMALL, 'max-md:text-left')}>{unknown(m) ? <><Phone>memo</Phone><NotKnown /></> : !m.written || m.age == null ? <span className="text-dim">{m.written ? 'no date' : 'no memo'}</span> : <><Phone>memo</Phone><Fig id="F329" v={{ value: m.age }} as="days" row={m.id} /></>}</td>
      <td className={cx(CELL, NUM, SMALL, 'max-md:text-center')}><Phone>fair value</Phone><OrWhy v={m.fair_gap}><Fig id="F093" v={m.fair_gap} as="pct1" toned={false} row={first ?? m.id} worded /></OrWhy></td>
      <td className={cx(CELL, NUM, SMALL)}>{!m.next ? unknown(m) ? <><Phone>next</Phone><NotKnown /></> : <span className="text-dim">none set</span> : due ? <span className="text-ink"><span aria-hidden="true" className="mr-1.5"><Mark of="due" /></span>Due {month(m.next)}</span> : <><Phone>next</Phone>{month(m.next)}</>}</td></>}
  </tr>;
}
