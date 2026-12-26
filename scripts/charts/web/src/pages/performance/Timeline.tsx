// The decisions on a line of time, a lane for each kind (docs/vaultchart/spec.md, 8.5). To a screen reader and to the keyboard it is a picture with a summary: the list under it
// has every entry. With the pointer a mark says what it is and opens its holding; one that stands for several leads to them in the list.
import { useMemo, useRef, useState, type MouseEvent } from 'react';
import { visit } from '../../app/place';
import { holdingPath } from '../../app/routes';
import { dayOf, view, xOf } from '../../charts/scale';
import { useSize } from '../../charts/size';
import type { Decision, DecisionsAnswer } from '../../data/api';
import { Fig } from '../../figures/Fig';
import { dated, day } from '../../figures/format';
import { shortName } from '../../data/names';
import { cx } from '../../ds/cx';
import { HATCH } from '../holdings/HoldingMap';
import { daysOf, piled, type Lane, type Pile, type Span } from './decisions.logic';
import { LaneMark, NoMemo, TRADED, WRITTEN, laneName } from './lanes';

const HIGH = 36, GAP = 12, AXIS = 28;      // px: a lane, the room between what the ledger has and what the journal has, the dates
const SPARE = 44;                          // px that a chart keeps for its amounts, which a timeline has none of
const WORDS = 230, MOST = 6;               // px that the words of the band need, and entries named beside the pointer
const NAMES = 'w-37 flex-none pr-3 text-note text-text';

/** What the lanes of the journal say where it says nothing. */
const silence = ({ available, first }: DecisionsAnswer, from: string) => !available ? 'Not known: the journal could not be read' : !first ? 'Nothing recorded yet' : from < first ? `Not recorded before ${dated(first)}` : '';

export function Timeline({ A, span, show }: { A: DecisionsAnswer; span: Span; show: (d: Decision) => void }) {
  const box = useRef<HTMLDivElement>(null), size = useSize(box), [over, setOver] = useState<{ lane: Lane; id: string }>();
  const v = useMemo(() => size && view(daysOf(span), [], String, { width: size.width + SPARE, height: 0 }), [span, size]);
  const at = (date: string) => v ? xOf(v, dayOf(date)) : 0, none = silence(A, span.from), band = A.available && A.first ? at(A.first) : size?.width ?? 0;
  const lanes = [...TRADED, ...WRITTEN], topOf = (lane: Lane) => lanes.indexOf(lane) * HIGH + (WRITTEN.includes(lane) ? GAP : 0), count = (lane: Lane) => span.items.filter(d => d.lane === lane).length;
  const oldest = useMemo(() => [...span.items].reverse(), [span]), open = (d: Decision[], e: MouseEvent) => { e.preventDefault(); if (d.length === 1 && d[0].opens) visit(holdingPath(d[0].opens), false, e.currentTarget); else show(d.at(-1)!); };
  // What the pointer is on is looked up among the marks that are drawn now: another period may not have it, and in another currency it is worth something else.
  const piles = v ? lanes.flatMap(lane => piled(oldest.filter(d => d.lane === lane).map(item => ({ x: at(item.date), item }))).map(pile => ({ lane, pile }))) : [], on = over && piles.find(p => p.lane === over.lane && p.pile.items[0].id === over.id);
  if (over && v && !on) setOver(undefined);
  const says = `Timeline from ${dated(span.from)} to ${dated(span.to)}: ${lanes.filter(count).map(lane => `${laneName(lane, count(lane)).toLowerCase()} ${count(lane)}`).join(', ')}.${none && ` ${none}.`} The list has each of them.`;
  return <div><section aria-label="Timeline" className="max-md:hidden">
    <div role="img" aria-label={says} className="flex">
      <div className={NAMES}>{lanes.map(lane => <div key={lane} className={cx('flex items-center whitespace-nowrap', lane === WRITTEN[0] && 'mt-3')} style={{ height: HIGH }}>{laneName(lane)}</div>)}</div>
      <div ref={box} className="relative min-w-0 flex-1" style={{ height: lanes.length * HIGH + GAP + AXIS }}>
        {v?.dates.map(t => <span key={t.at} className="absolute top-0 bottom-0" style={{ left: xOf(v, t.at) }}><i className="absolute top-0 w-px bg-line/60" style={{ bottom: AXIS }} /><span className={cx('absolute bottom-0 -translate-x-1/2 whitespace-nowrap text-[12px]/4', t.strong ? 'text-text' : 'text-dim')}>{t.text}</span></span>)}
        {lanes.map(lane => <i key={lane} className="absolute inset-x-0 h-px bg-line" style={{ top: topOf(lane) + HIGH - 1 }} />)}
        {size && none && <div data-band className="absolute left-0 grid place-content-center" style={{ ...HATCH, width: band, top: topOf(WRITTEN[0]), height: WRITTEN.length * HIGH }}>
          {band >= WORDS && <span className="rounded-control bg-bg px-2.5 py-1 text-note text-text">{none}</span>}</div>}
        {piles.map(({ lane, pile }) => <span key={lane + pile.items[0].id} data-pile={lane} data-holding={pile.items.length === 1 ? pile.items[0].opens ?? undefined : undefined} tabIndex={-1} onClick={e => open(pile.items, e)} onPointerEnter={() => setOver({ lane, id: pile.items[0].id })} onPointerLeave={() => setOver(undefined)}
          className="absolute flex cursor-pointer items-center rounded-control hover:bg-raised" style={{ left: pile.x - 10, paddingInline: 3, top: topOf(lane) + 4, height: HIGH - 9 }}>
          <LaneMark lane={lane} />{pile.items.length > 1 && <b className="pr-0.5 text-[12px]/4 font-medium text-text">{pile.items.length}</b>}
          {pile.items.some(d => d.no_memo) && <span className="absolute -bottom-0.5 left-[5px] flex"><NoMemo /></span>}</span>)}
        {on && size && <Words {...on} top={topOf(on.lane) + HIGH} width={size.width} />}
      </div>
    </div></section>
    {span.items.some(d => d.no_memo) && <p className="m-0 flex items-center gap-2 text-note text-dim md:mt-3"><NoMemo />A company bought with no memo written or reviewed in the 90 days before</p>}
  </div>;
}

/** Under the lane, so that the other marks in it stay in sight: the entries of the mark at the pointer. The same stands in the list. */
function Words({ lane, pile: { x, items }, top, width }: { lane: Lane; pile: Pile<Decision>; top: number; width: number }) {
  const newest = [...items].reverse();
  return <div data-words className="pointer-events-none absolute z-10 w-max rounded-card border border-line bg-raised px-3 py-2 text-[12px] leading-5 whitespace-nowrap shadow-float" style={{ top, ...(x > width / 2 ? { right: width - x - 16 } : { left: x - 16 }) }}>
    <span className="block text-dim">{laneName(lane, items.length)}{items.length > 1 && `, ${day(items[0].date)} to ${dated(items.at(-1)!.date)}`}</span>
    {newest.slice(0, MOST).map(d => <span key={d.id} className="flex items-baseline justify-between gap-5 text-text"><span><b className="font-semibold text-ink">{d.ticker ? shortName(d.ticker) : 'Every holding'}</b> {items.length > 1 ? day(d.date) : dated(d.date)}</span>{d.amount && <Fig id="F240" v={d.amount} as="money" row={d.id} className="text-ink" />}</span>)}
    {items.length > MOST && <span className="block text-dim">and {items.length - MOST} more</span>}
  </div>;
}
