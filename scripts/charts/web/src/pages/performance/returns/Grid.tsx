// Month by month: a tile for each month and a figure for each year, tinted by how large it is. It shows the return with the first benchmark's under it, the difference
// between the two, the realized gain, or bars. Where the page is narrow the grid turns round, so that the months run down and the years across.
import { useRef, type ReactNode } from 'react';
import { useChoice } from '../../../app/place';
import { TintScale } from '../../../charts/TintScale';
import { useSize } from '../../../charts/size';
import { reach, strength, tint } from '../../../charts/tint';
import type { Figure, GridAnswer, GridRow, Index } from '../../../data/api';
import { useScope, useScoped } from '../../../data/scope';
import { Old } from '../../../ds/Old';
import { Popover } from '../../../ds/Popover';
import { Section } from '../../../ds/Section';
import { PINNED, Strip } from '../../../ds/Strip';
import { Fig, marks, say, type At } from '../../../figures/Fig';
import { MONTHS, dated, write, type Style } from '../../../figures/format';
import { shortName } from '../../../data/names';
import { Seg } from '../../../ds/Button';
import { cx } from '../../../ds/cx';
import { Failed, Late } from '../../late';
import { Bars } from './Bars';
import { monthsOf, yearsOf } from './calendar';
import { methodName, whose } from './words';
import type { ReturnsPart } from './part';

type View = 'returns' | 'gap' | 'realized' | 'bars';
const VIEWS = [['returns', 'Returns'], ['gap', 'Difference'], ['realized', 'Realized gain'], ['bars', 'Bars']] as const satisfies readonly (readonly [View, string])[];
/** What a tile shows: the figure's id for a month and for a year, its value, and how it is written there and at the end of the scale. */
type Shows = { month: string; year: string; v: (r: GridRow) => Figure | null | undefined; as: Style; total: Style; end: (top: number) => string; at: At; none?: string; under?: { id: string; name: string; v: (r: GridRow) => Figure | undefined; at: At } };

export function Grid({ main, I, method }: ReturnsPart) {
  const { base } = useScope(), [view, setView] = useChoice<View>('cols'), [size] = useChoice('by'), index: Index | undefined = I.named[0], bench = index && index.id !== 'SPY' ? index.id : undefined;
  const { data: grid, at, error, waiting, saved } = useScoped('/api/grid', { bm: I.bm }), way = methodName(method), busy = waiting || !grid || I.waiting, share = (top: number) => write(top, 'share0', base);
  const shows: Record<Exclude<View, 'bars'>, Shows> = {
    returns: { month: 'F158', year: 'F158', v: r => r.returns[method], as: 'pct1', total: 'pct1', end: share, at: { method }, under: index && { id: 'F159', name: index.name, v: r => r.index[index.id]?.[method], at: { method, bench } } },
    gap: { month: 'F160', year: 'F160', v: r => index && r.gap[index.id]?.[method], as: 'points1', total: 'points1', end: top => share(top).replace('%', ' pp'), at: { method, bench } },
    realized: { month: 'F170', year: 'F171', v: r => r.realized, as: 'gains', total: 'gains', end: top => write(top, 'compact', base), at: {}, none: 'nothing was sold' },
  };
  const beside = index ? `, beside the ${index.name}` : '', scope = { returns: way + beside, gap: `${way}${index ? `, less that of the ${index.name}` : ''}`, realized: `Sales only, after fees, in ${base}`, bars: way + beside }[view];
  const ends = `The history starts on ${dated(main.first_trade)} and goes up to ${dated(main.as_of)}, so the first and the last period may not be whole.`;
  const note = { returns: `Each figure is the return over that month or year itself, not a yearly rate. ${ends}`, gap: `By how many percentage points the return was above the index's, or below it. ${ends}`, realized: 'What sales brought over what the shares had cost. A dash stands for a month without a sale.', bars: ends }[view];
  return <Section title={`${view === 'bars' ? { quarters: 'Quarter', years: 'Year' }[size] ?? 'Month' : 'Month'} by ${view === 'bars' ? { quarters: 'quarter', years: 'year' }[size] ?? 'month' : 'month'}`} scope={scope} control={<Seg label="Show" items={VIEWS} value={view} onChange={setView} />} note={note}>
    {grid && error && <div className="mb-3"><Late error={error} at={at} /></div>}
    {!grid && error ? <Failed error={error} /> : view === 'gap' && !index && !I.waiting ? <p className="m-0 text-body text-text">Choose a benchmark at the top of the page to see the difference from it.</p>
      : <Old at={saved && grid ? at : 0} late={!!error}><div aria-busy={busy}>{view === 'bars' ? <Bars grid={grid} method={method} me={whose(main)} index={index} /> : <Tiles grid={grid} span={[main.first_trade, main.as_of]} years={grid ? grid.years.map(y => y.id).toReversed() : yearsOf(main.first_trade, main.as_of)} name={`${VIEWS.find(([id]) => id === view)![1]}, month by month`} {...shows[view]} />}</div></Old>}
  </Section>;
}

const NARROW = 740, YEAR = 76;      // px; under the first twelve months do not fit beside each other, and the second is what a year needs then
/** `span`: the first and the last day of the history, for the room that is kept until the grid is here. */
function Tiles({ grid, span, years, name, month, year, v, as, total, end, at, none, under }: Shows & { grid?: GridAnswer; span: [string, string]; years: string[]; name: string }) {
  const box = useRef<HTMLDivElement>(null), size = useSize(box), turned = !!size && size.width < NARROW, rows = new Map([...grid?.months ?? [], ...grid?.years ?? []].map(r => [r.id, r]));
  const top = reach(grid?.months.map(r => v(r)?.value) ?? []), HEAD = 'px-1 py-1.5 text-[12px] font-medium text-dim', SIDE = cx('pt-0.5 pr-2 text-left align-top font-medium', PINNED);
  const cell = (id: string, whole?: boolean) => { const r = rows.get(id), soon = !grid && (whole || id >= span[0].slice(0, 7) && id <= span[1].slice(0, 7)); return <td key={id} className={cx('px-0.5 pt-0.5 text-center align-top', turned ? 'text-note' : 'text-[12px] lg:text-table', under ? 'pb-1.5' : 'pb-0.5')}>
    {soon && <span data-waiting={whole ? undefined : ''} className={cx('block h-9 rounded-[4px]', !whole && 'bg-raised')} />}{r && <Value v={v(r)} none={none} tile={whole ? undefined : top} id={whole ? year : month} as={whole ? total : as} at={{ ...at, row: id }} />}
    {under && (r || soon) && <span className="block min-h-5 text-[12px]/5 text-dim">{r && <><span className="sr-only">{under.name}: </span><Fig id={under.id} v={under.v(r)} as={as} toned={false} row={id} {...under.at} /></>}</span>}</td>; };
  const side = (text: string, names = true): ReactNode => <th key="side" scope="row" className={SIDE}><span className="flex h-9 items-center text-note text-ink">{text}</span>{under && names && <span aria-hidden="true" className="block text-[12px]/5 font-normal text-dim">{shortName(under.at.bench ?? 'SPY')}</span>}</th>;
  const head = (text: string) => <th key={text} scope="col" className={HEAD}>{text}</th>, corner = <th scope="col" className={cx(HEAD, 'w-11 pl-0 text-left', PINNED)}><span className="sr-only">{turned ? 'Month' : 'Year'}</span></th>;
  return <div ref={box}>
    <Strip name={name}>
      <table aria-label={name} className="w-full table-fixed border-separate border-spacing-0" style={turned ? { minWidth: (years.length + 1) * YEAR } : undefined}>
        {turned ? <><thead><tr>{corner}{years.map(head)}</tr></thead><tbody>{MONTHS.map((m, i) => <tr key={m}>{side(m, !i)}{years.map(y => cell(monthsOf(y)[i]))}</tr>)}<tr>{side('Year', false)}{years.map(y => cell(y, true))}</tr></tbody></>
          : <><thead><tr>{corner}{MONTHS.map(head)}{head('Year')}</tr></thead><tbody>{years.map(y => <tr key={y}>{side(y)}{monthsOf(y).map(id => cell(id))}{cell(y, true)}</tr>)}</tbody></>}
      </table>
    </Strip>
    <div className={cx(!grid && 'invisible')}><TintScale end={end(top)} /></div>
  </div>;
}

/** One value: on a tile as strong as it is large (`tile`: the end of the scale), or for a year by itself. A dash opens its reason. */
function Value({ v, none, tile, id, as, at }: { v: Figure | null | undefined; none?: string; tile?: number; id: string; as: Style; at: At }) {
  const { base } = useScope(), box = 'flex h-9 items-center justify-center whitespace-nowrap';
  if (!v) return <span className={cx(box, 'text-dim')}>{none && <><span aria-hidden="true">—</span><span className="sr-only">{none}</span></>}</span>;
  if (v.value == null) return <span className={box}><Popover label="Why there is no figure" content={v.withheld ?? v.missing}><Fig id={id} v={v} as={as} worded {...at} /></Popover></span>;
  if (tile === undefined) return <span className={cx(box, 'font-semibold')}><Fig id={id} v={v} as={as} {...at} /></span>;
  return <span {...marks(id, v, as, at)} {...tint(strength(v.value, tile))} className={cx(box, 'rounded-[4px] text-ink')}>{say(v, as, base)}</span>;
}
