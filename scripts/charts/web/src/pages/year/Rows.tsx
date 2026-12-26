// The slides that are lists: what each holding made, the weights at both ends of the year, and what the journal says about the rules (docs/vaultchart/spec.md, 8.6).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from '../../app/place';
import { shortName } from '../../data/names';
import { useScope } from '../../data/scope';
import type { YearAnswer } from '../../data/api';
import { Logo } from '../../ds/Logo';
import { DRAW, still } from '../../ds/Motion';
import { cx } from '../../ds/cx';
import { Fig } from '../../figures/Fig';
import { dated, day } from '../../figures/format';

/** So many rows show without scrolling on most screens. The rest are counted. */
const MOST = 12, WORST = 4;
/** The cash has no logo: there is a company with that ticker. */
const Coin = () => <span aria-hidden="true" className="grid h-[18px] w-[18px] flex-none place-items-center rounded-[5px] border border-line text-[12px] leading-none text-dim">{useScope().base === 'THB' ? '฿' : '$'}</span>;
const Held = ({ ticker }: { ticker: string }) => <span className="flex min-w-0 items-center gap-2">{ticker === 'Cash' ? <Coin /> : <Logo symbol={ticker} size={18} />}<span className="truncate font-medium text-ink">{shortName(ticker)}</span></span>;
const More = ({ children }: { children: ReactNode }) => <p className="m-0 pt-2 text-note text-dim">{children}</p>;
/** A bar that comes out of the line of nought when the slide opens. */
const grow = (el: HTMLElement | null) => { if (el && !still()) el.animate([{ transform: 'scaleX(0)' }, { transform: 'none' }], DRAW); };

export function Made({ A }: { A: YearAnswer }) {
  const all = A.made, gain = (i: number) => all[i]?.gain.value ?? 0, high = Math.max(0, gain(0)), low = Math.min(0, gain(all.length - 1)), span = high - low || 1, zero = -low / span, cut = all.length > MOST;
  const row = ({ ticker, gain }: YearAnswer['made'][number]) => {
    const v = gain.value ?? 0, wide = Math.abs(v) / span;
    return <li key={ticker} className="col-span-full grid h-8 grid-cols-subgrid items-center border-b border-line/60 text-table">
      <Held ticker={ticker} />
      <span className="relative h-3" aria-hidden="true"><i className="absolute inset-y-[-10px] w-px bg-line" style={{ left: `${zero * 100}%` }} />
        {v !== 0 && <i ref={grow} className={cx('absolute inset-y-0 rounded-[2px]', v < 0 ? 'origin-right bg-down' : 'origin-left bg-up')} style={{ left: `${(v < 0 ? zero - wide : zero) * 100}%`, width: `max(1px, ${wide * 100}%)` }} />}</span>
      <span className="text-right"><Fig id="F387" v={gain} as="gain" row={`${A.year}|${ticker}`} /></span></li>;
  };
  return <div>
    <ol className="m-0 grid list-none grid-cols-[minmax(0,9rem)_minmax(0,1fr)_minmax(6rem,auto)] gap-x-4 p-0 max-md:grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)_auto] max-md:gap-x-3">{(cut ? all.slice(0, MOST - WORST) : all).map(row)}{cut && <li className="col-span-full flex h-8 items-center border-b border-line/60 text-note text-dim">{all.length - MOST} more between them</li>}{cut && all.slice(-WORST).map(row)}</ol>
  </div>;
}

const REST = 500;      // ms that the weights of the start stand before they move
type Weight = YearAnswer['weights'][number];
/** The weights as they were when the year began, which then move to where they are at its end. Both numbers stand beside them all the time. */
export function Weights({ A }: { A: YearAnswer }) {
  const began = A.weights.some(w => w.start.value != null), [late, setLate] = useState(!began || still()), rows = useRef<HTMLTableSectionElement>(null), was = useRef(new Map<string, number>());
  const size = (w: Weight, at: 'start' | 'end') => w[at].value ?? 0, most = (w: Weight) => Math.max(size(w, 'start'), size(w, 'end')), at = late ? 'end' : 'start';
  const shown = [...A.weights].sort((a, b) => most(b) - most(a)).slice(0, MOST), widest = most(shown[0] ?? { id: '', start: { value: 1 }, end: { value: 1 } }) || 1, order = [...shown].sort((a, b) => size(b, at) - size(a, at) || size(b, 'end') - size(a, 'end'));
  useEffect(() => { if (late) return; const timer = setTimeout(() => setLate(true), REST); return () => clearTimeout(timer); }, [late]);
  useLayoutEffect(() => {
    const now = new Map([...rows.current!.rows].map(tr => [tr.dataset.id!, tr.offsetTop]));
    if (!still()) for (const tr of rows.current!.rows) { const from = was.current.get(tr.dataset.id!), to = tr.offsetTop; if (from !== undefined && from !== to) tr.animate([{ transform: `translateY(${from - to}px)` }, { transform: 'none' }], DRAW); }
    was.current = now;
  }, [late]);
  const HEAD = 'h-8 whitespace-nowrap border-b border-line text-label font-medium text-dim';
  return <div>
    <table className="w-full border-collapse text-table">
      <thead><tr><th scope="col" className={cx(HEAD, 'w-36 text-left max-md:w-26')}>Holding</th><th aria-hidden="true" className={HEAD} /><th scope="col" className={cx(HEAD, 'w-24 text-right max-md:w-18')}>At the start</th><th scope="col" className={cx(HEAD, 'w-24 text-right max-md:w-18')}>{A.over ? 'At the end' : day(A.end)}</th></tr></thead>
      <tbody ref={rows}>{order.map(w => <tr key={w.id} data-id={w.id} className="h-8 border-b border-line/60">
        <th scope="row" className="max-w-0 text-left font-normal"><Held ticker={w.id} /></th>
        <td aria-hidden="true" className="px-4 max-md:px-3"><span className="relative block h-3"><i className="absolute inset-y-0 left-0 rounded-[2px] bg-dim transition-[width] duration-(--time-draw) ease-(--ease-draw)" style={{ width: `${size(w, at) / widest * 100}%` }} />
          {began && <i className="absolute inset-y-[-3px] w-0.5 bg-ink" style={{ left: `${size(w, 'start') / widest * 100}%` }} />}</span></td>
        <td className="text-right text-text"><Fig id="F388" v={w.start} as="share1" row={`${A.year}|${w.id}`} part="start" /></td>
        <td className="text-right text-ink"><Fig id="F388" v={w.end} as="share1" row={`${A.year}|${w.id}`} part="end" /></td></tr>)}</tbody>
    </table>
    {began && <p className="m-0 pt-2 text-note text-dim"><i aria-hidden="true" className="mr-2 inline-block h-3 w-0.5 bg-ink align-[-2px]" />Where it stood at the start{A.weights.length > MOST && `. ${A.weights.length - MOST} smaller ones are left out`}</p>}
    {!began && A.weights.length > MOST && <More>{A.weights.length - MOST} smaller ones are left out.</More>}
  </div>;
}

/** What the journal says fired, and the purchases it has no memo for. Nothing moves here. */
export function Rules({ A }: { A: YearAnswer }) {
  const LINE = 'flex flex-wrap items-baseline gap-x-4 gap-y-0.5 border-b border-line/60 py-2 text-table', DAY = 'w-24 flex-none text-dim', HEAD = 'm-0 border-b border-line pb-2 text-note font-medium text-text';
  const many = A.no_memo.length > MOST;
  return <div className="grid gap-8">
    {A.fired.length > 0 && <section><h3 className={HEAD}>Breakers that fired</h3><ul className="m-0 list-none p-0">{A.fired.map((x, i) => <li key={i} className={LINE}>
      <span className={DAY}>{x.date ? dated(x.date) : 'No date'}</span><b className="w-24 flex-none truncate font-medium text-ink">{shortName(x.opens || x.ticker)}</b><span className="min-w-0 flex-1 basis-60 break-words">{x.breaker || 'The journal does not name the breaker'}</span>
      <span className="text-dim">{x.acted ? `Acted on ${dated(x.acted)}` : 'Not acted on'}</span></li>)}</ul></section>}
    {A.no_memo.length > 0 && <section><h3 className={HEAD}>Purchases with no memo</h3><ul className="m-0 list-none p-0">{(many ? A.no_memo.slice(0, MOST) : A.no_memo).map((x, i) => <li key={i} className={LINE}>
      <span className={DAY}>{dated(x.date)}</span><b className="font-medium text-ink">{shortName(x.ticker)}</b></li>)}</ul>
      {many && <More>{A.no_memo.length - MOST} more are under <Link to="/performance/decisions" className="text-acc underline underline-offset-2">Performance, Decisions</Link>.</More>}</section>}
  </div>;
}
