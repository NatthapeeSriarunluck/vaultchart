// The table of a page (docs/vaultchart/spec.md, 7.5): one or two lines in a cell, each of which can be sorted by, a heading that stays in sight, and a line of totals.
// On a phone a table of more than four columns is a list of cards, with its order chosen over it.
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement, type ReactNode, type RefObject } from 'react';
import { arrange } from '../arrange';
import type { Figure as Value } from '../data/api';
import type { At } from '../figures/Fig';
import type { Style } from '../figures/format';
import { Btn } from './Button';
import { cx } from './cx';
import { FigureCell } from './Figure';
import { useInView, type Run } from './inView';
import { DRAW, moves } from './Motion';
import { PASSED, PINNED, Strip } from './Strip';

type Key = number | string | null | undefined;
/** One line of a cell. `k`: its name in the address when the table is sorted by it. A figure gives `id`, `v` and `as`; anything else is sorted by `by`, or not at all.
 *  `unit`: the currency of a price. `first`: the way of the first click, when it is not A to Z for words and the largest first for numbers. */
export type Line<R> = { k: string; label: string; id?: string; v?: (r: R) => Value | undefined; as?: Style; toned?: boolean; unit?: (r: R) => string | undefined; at?: At | ((r: R) => At); by?: (r: R) => Key; first?: 1 | -1 };
/** `text`: words, on the left. `draw`: what is in the cell when it is not one or two figures. It marks its own figures; `marked`: it is one itself, `top.id`.
 *  `foot`: the totals of its lines, with the marks of the column and no row, or something else. `wide`: its share of the width in px. When every column says it, those of a table of very many rows do
 *  not depend on the rows, as only the ones in view stand on the page. With fewer rows a column gives way, down to what stands in it, before the table scrolls sideways. */
export type Col<R> = { top: Line<R>; under?: Line<R>; wide?: number; text?: boolean; draw?: (r: R) => ReactNode; marked?: boolean; foot?: [Value | undefined, Value?] | { is: ReactNode } };
export type Order = [order: string, choose: (order: string) => void];

const CARDS = 4;      // columns that a phone has room for
const FEW = 40;       // rows that slide to their new places
const sorts = <R,>(l?: Line<R>) => l && (l.by ?? (l.v && ((r: R) => l.v!(r)?.value)));
const said = (order: string): [string, 1 | -1] => order.startsWith('-') ? [order.slice(1), -1] : [order, 1];
const first = <R,>(c: Col<R>, l: Line<R>) => l.first ?? (c.text ? 1 : -1);

/** `name` says what the table is. `order`: the order the address has, and how to change it; `usual` when it has none that fits these columns ("-value" is value, largest first).
 *  `page`: how many rows stand on it at once; the order is of all of them. `opens`: whether a click on the row opens a holding, or which one when there may be very many rows: J and K then find it also where its row is not on the page. */
export function Table<R>(props: { name: string; cols: Col<R>[]; rows: R[]; rowKey: (r: R) => string; order?: Order; usual: string; page?: number; foot?: string; main?: boolean; opens?: (r: R) => boolean | string }) {
  const { name, cols, rows, rowKey, order: given, usual, page = Infinity, foot, main, opens } = props;
  const own = useState(''), [asked, choose] = given ?? own, body = useRef<HTMLTableSectionElement>(null);
  const lines = cols.flatMap(c => [c.top, c.under].flatMap(l => l && sorts(l) ? [{ c, l }] : [])), order = lines.some(({ l }) => l.k === said(asked)[0]) ? asked : usual, [k, way] = said(order);
  const sorted = arrange(rows, sorts(lines.find(({ l }) => l.k === k)?.l), way), turn = [order, rows.length].join(), [at, setAt] = useState({ turn, from: 0 }), from = at.turn === turn ? at.from : 0;
  const shown = sorted.slice(from, from + page), cards = cols.length > CARDS, width = cols.every(c => c.wide) ? cols.reduce((sum, c) => sum + c.wide!, 0) : 0, { many, parts, runs, widths, keep } = useInView(body, shown.map(rowKey), `${turn},${from}`, width > 0, cards ? { name, high: 60 + 27 * cols.length } : undefined);
  const sort = (c: Col<R>, l: Line<R>) => { const to = l.k === k ? -way : first(c, l); choose((to < 0 ? '-' : '') + l.k); };
  useSlide(body, order, shown.length <= FEW);
  const fixed = many && width > 0 ? cols.map(c => c.wide!) : widths?.length === cols.length ? widths : undefined, most = fixed ? fixed.reduce((sum, w) => sum + w, 0) : width;
  // A row is drawn once while only which of them are on the page changes. When what holds the table draws again, `props` is another object and so is every row: a cell may read more than its row, as whether amounts are hidden.
  const made = useMemo(() => new Map<R, ReactElement>(), [props, turn, from, many]);
  const row = (r: R, i: number) => { if (!made.has(r)) made.set(r, draw(r, i, rowKey(r))); return made.get(r)!; };
  const draw = (r: R, i: number, key: string) =>
    <tr key={key} data-key={key} aria-rowindex={many ? i + 2 : undefined} className={cx('group/row border-b border-line hover:bg-raised', opens?.(r) && 'cursor-pointer', cards && CARD)}>
      {cols.map((c, i) => <Cell key={c.top.k} c={c} first={!i} cards={cards}>{c.draw ? drawn(c, r, key) : <FigureCell top={figure(c.top, r, key)} under={c.under && figure(c.under, r, key)} />}</Cell>)}</tr>;
  /** In the place of rows that are not in view. It says which holdings they are of (app/shortcuts.ts). */
  const gap = ({ from, to, gap }: Run) => <tr key={`gap${from}`} aria-hidden="true" data-holdings={[...new Set(shown.slice(from, to).map(r => opens?.(r)).filter(name => typeof name === 'string' && name))].join(' ')} style={{ height: gap }} className="max-md:block"><td colSpan={cols.length} className="p-0" /></tr>;
  return <div>
    {cards && <div className="mb-2 flex items-center gap-2 text-note text-dim md:hidden">
      <label className="flex items-center gap-2">Order <select value={k} onChange={e => { const { c, l } = lines.find(({ l }) => l.k === e.target.value)!; choose((first(c, l) < 0 ? '-' : '') + l.k); }} className="h-11 min-w-0 rounded-control border border-line bg-bg px-2 text-[16px] text-ink">
        {lines.map(({ c, l }) => <option key={l.k} value={l.k}>{l === c.under && !l.label.includes(c.top.label) ? `${c.top.label}: ${l.label}` : l.label}</option>)}</select></label>
      <Btn aria-label="Turn the order round" className="min-w-11" onClick={() => choose((way > 0 ? '-' : '') + k)}><span aria-hidden="true">{way > 0 ? '▲' : '▼'}</span></Btn></div>}
    <Strip name={name} tall data-main={main}>
      <table aria-label={name} aria-rowcount={many ? shown.length + 1 + (foot ? 1 : 0) : undefined} style={width ? { '--wide': `${most}px` } as CSSProperties : undefined} className={cx('w-full border-collapse text-table', cards && 'max-md:block', fixed && (cards ? 'md:min-w-(--wide) md:table-fixed' : 'table-fixed'))}>
        {width > 0 && <colgroup className={cx(cards && 'max-md:hidden')}>{cols.map((c, i) => <col key={c.top.k} style={{ width: fixed?.[i] ?? c.wide }} />)}</colgroup>}
        <thead className={cx(cards && 'max-md:hidden')}><tr>{cols.map((c, i) => { const by = [c.top, c.under].find(l => l?.k === k); return <th key={c.top.k} scope="col" aria-sort={!sorts(c.top) && !sorts(c.under) ? undefined : !by ? 'none' : way > 0 ? 'ascending' : 'descending'}
          className={cx('sticky top-(--bar,64px) z-2 border-b border-line whitespace-nowrap bg-bg px-2.5 py-1.5 align-bottom text-[12px] font-medium text-dim first:pl-0 last:pr-0 group-data-[tight]/strip:top-0 max-md:top-13', c.text ? 'text-left' : 'text-right', !i && cx('group-data-[tight]/strip:left-0 group-data-[tight]/strip:z-3', PASSED))}>
          {[c.top, c.under].flatMap((l, n) => l ? [<span key={l.k} className={cx('inline-flex items-baseline whitespace-nowrap', c.under && 'block')}>
            {n > 0 && <span className="mx-1">/</span>}{!sorts(l) ? <span className="py-0.5">{l.label}</span> : <button type="button" onClick={() => sort(c, l)} className={cx('min-h-6 rounded-control font-medium hover:text-ink', l === by && 'text-ink')}>
              {l.label}{l === by && <><span aria-hidden="true"> {way > 0 ? '▲' : '▼'}</span>{c.under && <span className="sr-only">, sorted</span>}</>}</button>}</span>] : [])}</th>; })}</tr></thead>
        <tbody ref={body} {...((many || parts) && { onFocus: e => keep(e.target), onPointerDown: e => keep(e.target) })} className={cx(cards && 'max-md:block')}>{runs.flatMap(run => run.gap === undefined ? shown.slice(run.from, run.to).map((r, i) => row(r, run.from + i)) : [gap(run)])}</tbody>
        {foot && <tfoot className={cx(cards && 'max-md:block')}><tr className={cx('font-medium', cards && cx(CARD, 'max-md:border-b-0'))}>{cols.map((c, i) => !i ? <Cell key={c.top.k} c={c} first cards={cards}><span className="text-ink">{foot}</span></Cell>
          : c.foot ? <Cell key={c.top.k} c={c} cards={cards}>{'is' in c.foot ? c.foot.is : <FigureCell top={total(c.top, c.foot[0])} under={c.under && c.foot[1] ? total(c.under, c.foot[1]) : undefined} />}</Cell> : <td key={c.top.k} className={cx(cards && 'max-md:hidden')} />)}</tr></tfoot>}
      </table>
    </Strip>
    {rows.length > page && <div className="mt-3 flex flex-wrap items-center gap-3 text-note text-dim"><span role="status">{from + 1} to {Math.min(from + page, rows.length)} of {rows.length}</span>
      <Btn disabled={!from} className="disabled:opacity-40" onClick={() => setAt({ turn, from: Math.max(0, from - page) })}>Previous</Btn><Btn disabled={from + page >= rows.length} className="disabled:opacity-40" onClick={() => setAt({ turn, from: from + page })}>Next</Btn></div>}
  </div>;
}

const CARD = 'max-md:grid max-md:grid-cols-2 max-md:gap-x-6 max-md:gap-y-3 max-md:py-4';
const figure = <R,>(l: Line<R>, r: R, row: string) => ({ id: l.id!, v: l.v!(r), as: l.as!, toned: l.toned, unit: l.unit?.(r), row, ...(typeof l.at === 'function' ? l.at(r) : l.at) });
const total = <R,>(l: Line<R>, v: Value | undefined) => ({ id: l.id!, v, as: l.as!, toned: l.toned, ...(typeof l.at === 'object' ? l.at : {}), row: undefined });
const drawn = <R,>(c: Col<R>, r: R, row: string) => { const is = c.draw!(r); return is == null || is === '' ? null : <span {...(c.marked && { 'data-fig': c.top.id, 'data-row': row })}>{is}</span>; };
/** The first cell names the row and stays in sight when the table scrolls sideways. In a card each other cell has its name over it. */
function Cell<R>({ c, first, cards, children }: { c: Col<R>; first?: boolean; cards: boolean; children: ReactNode }) {
  const Tag = first ? 'th' : 'td';
  return <Tag scope={first ? 'row' : undefined} className={cx('h-10 px-2.5 py-1.5 first:pl-0 last:pr-0', c.text ? 'text-left' : 'text-right whitespace-nowrap', first && cx('font-normal group-hover/row:bg-raised', PINNED), cards && cx('max-md:block max-md:h-auto max-md:p-0 max-md:text-left max-md:[&_span]:text-left', first ? 'max-md:col-span-2' : 'max-md:has-[>:last-child:empty]:hidden max-md:has-[>:only-child]:hidden'))}>
    {cards && !first && <span className="mb-0.5 block text-[12px]/4 text-dim md:hidden">{c.top.label}{c.under && ` / ${c.under.label}`}</span>}{children}</Tag>;
}
/** Rows go to their new places when a click changes the order. */
function useSlide(body: RefObject<HTMLTableSectionElement | null>, order: string, few: boolean) {
  const was = useRef<{ order: string; tops: Map<string, number> }>(undefined);
  useLayoutEffect(() => {
    const rows = [...body.current!.rows], before = was.current;
    if (!few) { was.current = undefined; return; }
    was.current = { order, tops: new Map(rows.map(row => [row.dataset.key!, row.offsetTop])) };
    if (!before || before.order === order || !moves()) return;
    for (const row of rows) { const from = before.tops.get(row.dataset.key!), by = (from ?? row.offsetTop) - row.offsetTop; if (by) row.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], DRAW); }
  });
}
