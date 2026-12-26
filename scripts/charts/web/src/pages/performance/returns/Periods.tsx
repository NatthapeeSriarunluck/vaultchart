// Every period at once: the owner's return, that of each benchmark, the difference between them, and the gains in money (docs/vaultchart/spec.md, 8.5).
// On a phone the names stay where they are and the periods scroll beside them, three at a time or two on the narrowest, so that none is cut in half; where the page is not wide enough for all of them, six.
import { useEffect, useRef, type ReactNode } from 'react';
import { useChoice } from '../../../app/place';
import type { Figure, PeriodRow } from '../../../data/api';
import { FigureCell } from '../../../ds/Figure';
import { Section } from '../../../ds/Section';
import { PINNED, Strip } from '../../../ds/Strip';
import { Fig, type At } from '../../../figures/Fig';
import { dated, type Style } from '../../../figures/format';
import { ON } from '../../../ds/Button';
import { cx } from '../../../ds/cx';
import type { ReturnsPart } from './part';
import { methodName, whose } from './words';

/** One line of the table: its figure for a period, and as a rate a year. */
type Line = { k: string; name: ReactNode; id: string; as: Style; of: (r: PeriodRow) => Figure; year?: Figure; own?: boolean; at?: At };
const HERE = 'bg-raised', SIDES = 'px-2.5 md:@max-[900px]:px-1.5 max-md:px-1', CELL = cx('h-9 text-right whitespace-nowrap md:last:pr-0', SIDES), NAMES = 'min-w-28 md:min-w-36';
const COLUMN = 'w-[10%] snap-start text-right font-medium whitespace-nowrap md:@max-[900px]:min-w-[calc((100cqw-9rem)/6)] max-md:min-w-[calc((100cqw-7rem)/3)] max-md:@max-[360px]:min-w-[calc((100cqw-7rem)/2)]';

/** `point`: a period is pointed at, or none any more; its first day is shaded in the chart. */
export function Periods({ D, I, period, method, point }: ReturnsPart & { point: (start?: string) => void }) {
  const [, choose] = useChoice('r'), table = useRef<HTMLTableElement>(null);
  const returns: Line[] = [{ k: 'me', name: whose(D), id: 'F154', as: 'pct', of: r => r.returns[method], year: D.yearly.me[method], own: true },
    ...I.named.map(({ id, name }): Line => ({ k: id, name: <span data-fig="F153" data-bench={id}>{name}</span>, id: 'F154', as: 'pct', of: r => r.index[id].returns[method], year: D.yearly[id][method], at: { bench: id } }))];
  const against = I.named.map(({ id, name }): Line => ({ k: id, name: `Against ${name}`, id: 'F168', as: 'points', of: r => r.index[id].gap[method], own: true, at: { bench: id } }));
  const money: Line[] = [{ k: 'gain', name: 'Total gain', id: 'F069', as: 'gain', of: r => r.gain, own: true }];
  if (I.named.some(i => i.id === 'SPY')) money.push({ k: 'theirs', name: 'S&P 500 gain, same money', id: 'F071', as: 'gain', of: r => r.index.SPY.gain });
  const start = (r: PeriodRow) => r.gain.value == null ? undefined : r.start;      // a period that began before the first trade has nothing to shade
  // Where the periods scroll, the chosen one is in the middle.
  useEffect(() => {
    const frame = requestAnimationFrame(() => { const strip = table.current!.parentElement!, names = table.current!.rows[0].cells[0].offsetWidth, head = table.current!.querySelector<HTMLElement>('[aria-current]')!.closest('th')!; strip.scrollLeft = head.offsetLeft - names - (strip.clientWidth - names - head.offsetWidth) / 2; });
    return () => cancelAnimationFrame(frame);
  }, [period]);
  const cell = ({ id, as, own, at }: Line, v: Figure, over: string) => v.value == null || own ? <FigureCell top={{ id, v, as, period: over, ...at }} /> : <Fig id={id} v={v} as={as} toned={false} period={over} {...at} />;
  return <Section title="Over each period" scope={`${methodName(method).toLowerCase()}${method === 'time' || !I.named.length ? '' : ', the same money in each benchmark'}`}
    note={<>A period counts from the close of the day under it, and All from the first entry. {I.named.length > 0 && <>The lines that begin with Against are {whose(D) === 'You' ? 'your' : 'its'} return less that of the benchmark, in percentage points (pp). </>}{NOTE[method]}</>}>
    <Strip name="Return over each period" className="@container snap-x snap-mandatory scroll-pl-28 md:scroll-pl-36">
      <table ref={table} aria-label="Return over each period" className="w-full border-collapse text-table" onPointerLeave={() => point()} onBlur={() => point()}>
        <thead><tr className="border-b border-line align-bottom text-[12px]/4 text-dim"><td className={cx(NAMES, PINNED)} />
          {D.periods.map(r => <th key={r.id} scope="col" className={cx(COLUMN, 'p-0', r.id === period && HERE)} onPointerEnter={() => point(start(r))} onFocus={() => point(start(r))}>
            <button type="button" onClick={() => choose(r.id)} aria-current={r.id === period || undefined} className={cx('min-h-11 w-full rounded-control py-1.5 text-right', SIDES, r.id === period ? ON : 'hover:bg-raised hover:text-ink')}>
              <span data-fig="F164" data-period={r.id} className="block text-[13px]/5 text-ink">{r.id === 'ALL' ? 'All' : r.id}</span>{dated(r.start)}</button></th>)}
          <th scope="col" className={cx(COLUMN, 'py-1.5 md:pr-0!', SIDES)} onPointerEnter={() => point()}><span className="block text-[13px]/5 text-ink">A year</span>{dated(D.first_trade)}</th></tr></thead>
        {[returns, against, money].filter(lines => lines.length).map((lines, i) => <tbody key={i} className="border-b border-line">{lines.map(line => <tr key={line.k} className={line.own ? 'text-ink' : 'text-text'}>
          <th scope="row" className={cx('py-1.5 pr-2 text-left font-normal', PINNED)}>{line.name}</th>
          {D.periods.map(r => <td key={r.id} className={cx(CELL, r.id === period && HERE)} onPointerEnter={() => point(start(r))} onFocus={() => point(start(r))}>{cell(line, line.of(r), r.id)}</td>)}
          <td className={CELL} onPointerEnter={() => point()}>{line.year && cell({ ...line, id: 'F155' }, line.year, 'ALL')}</td></tr>)}</tbody>)}
      </table>
    </Strip>
  </Section>;
}
const NOTE = {
  simple: 'A year is the return since the start as a steady rate a year.',
  time: 'A year is the return since the start as a steady rate a year. This method knows no amounts, so a benchmark is simply held throughout.',
  money: 'Over a year or longer a money-weighted return is a rate a year, so All and A year say the same. A shorter period is not yet a full year and shows the rate for itself.',
};
