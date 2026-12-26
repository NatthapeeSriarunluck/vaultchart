// Beside the chart: every holding with its price and gain, and the watchlist, which is docked under it so that neither moves the other when it
// arrives. A row opens its chart. On a phone this is a sheet over the chart, under the bar that opened it.
import { useEffect, useRef, type ReactNode } from 'react';
import * as E from '../../../candle/engine.js';
import type { Position } from '../../../candle/engine.js';
import { Link } from '../../../app/place';
import { chartPath, holdingPath } from '../../../app/routes';
import { shortName } from '../../../data/names';
import { Logo } from '../../../ds/Logo';
import { drop } from '../../../ds/Motion';
import { Popover } from '../../../ds/Popover';
import { cx, tone } from '../../../ds/cx';
import { mark } from '../../../figures/Fig';
import { dated, pct, told } from '../../../figures/format';
import { MAIN, changeList, useLists, useUnsaved } from '../lists';
import { useEngine } from './engine';

const REST = 80;      // ms that the mouse or the focus rests on a row before its chart is read ahead
const ROW = 'flex items-center border-l-2 hover:bg-raised/60', COLS = 'grid min-w-0 flex-1 grid-cols-[20px_minmax(0,1fr)_minmax(58px,auto)_54px] items-center gap-1.5 pl-2.5';
const HEAD = 'flex min-h-9 items-center justify-between gap-3 px-3 pt-1 max-md:min-h-11', NAME = 'm-0 text-[13px] font-semibold text-ink', SIDE = 'grid h-8 w-7 flex-none place-items-center text-dim hover:text-ink max-md:h-11 max-md:w-11';

/** The price and today's move. `figs` are their ids; with one id for both they are its parts. The move of what one only watches is nobody's gain. */
function Quote({ symbol, figs: [price, day], held }: { symbol: string; figs: [string, string]; held?: boolean }) {
  const q = E.state.quotes[symbol], move = q?.pct ?? null, one = price === day, places = !q || q.price == null ? 2 : q.price < 1 ? Math.max(4, q.decimals) : Math.min(4, q.decimals);
  if (q === null) return <span className="col-span-2 text-right text-[12px] text-dim"><span {...mark(price, 'price', null, { row: symbol, part: one ? 'price' : undefined })}>—</span> No price found</span>;
  return <>
    <span {...mark(price, 'price', q?.price, { row: symbol, part: one ? 'price' : undefined })} className="text-right text-text">{q?.price == null ? '—' : q.price.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places })}</span>
    <span {...mark(day, 'ratio', move, { row: symbol, part: one ? 'pct' : undefined })} className={cx('text-right', held ? tone(move) : 'text-text')}>{move == null ? '—' : pct(move)}</span>
  </>;
}
const Row = ({ symbol, name, pick, quote, children, ...link }: { symbol: string; name: string; pick: () => void; quote: ReactNode; children: ReactNode; title?: string; 'data-fig'?: string; 'data-row'?: string }) => {
  const on = symbol === E.state.symbol, timer = useRef(0);
  const leave = () => clearTimeout(timer.current), rest = () => { leave(); timer.current = window.setTimeout(() => E.expectSymbol(symbol), REST); };
  return <div className={cx(ROW, on ? 'border-acc bg-raised/60' : 'border-transparent')}>
    <Link {...link} to={chartPath(symbol)} onClick={pick} onFocus={rest} onBlur={leave} onPointerEnter={e => { if (e.pointerType === 'mouse') rest(); }} onPointerLeave={leave} aria-current={on ? 'true' : undefined} className={cx(COLS, 'min-h-8 text-[13px] text-text no-underline -outline-offset-2! max-md:min-h-11')}><span aria-hidden="true"><Logo symbol={symbol} /></span><span className="truncate font-semibold text-ink">{name}</span>{quote}</Link>{children}</div>;
};

/** What is held, line by line: the shares and their average cost, and where they are. */
const held = (p: Position) => [`${E.fmtQty(p.qty)} held at an average cost of ${p.avg_cost.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${p.currency}`, p.brokers.join(', ') || 'Broker not recorded'];
/** The same behind the gain, for a finger and for the keyboard, and what the gain is. */
const Held = ({ p }: { p: Position }) => <div className="grid gap-1">{held(p).map((line, i) => <p key={i} className={cx('m-0', !i && 'text-ink')}>{line}</p>)}
  <p className="m-0 text-dim">{p.gain === undefined ? 'The gain is still being worked out.' : p.gain === null ? E.state.quotes[p.symbol] === null ? `No price of ${shortName(p.ticker)} was found, so there is no gain.` : 'No gain: there is no quote in the currency of your cost.' : 'Gain: unrealized, in the holding’s own currency. Simple return on your average cost, all time.'}</p></div>;

function Holdings({ pick }: { pick: () => void }) {
  const { holdings: H, unread } = E.state;
  if (!H.generated) return <p role="status" className="m-0 px-3 py-3 text-[13px] text-dim">{unread ? 'Your holdings could not be read. They are asked for again every 15 seconds.' : ''}</p>;
  return <>
    <div className={HEAD}><h2 className={NAME}>Holdings</h2>
      <Popover label="Where the holdings come from" className="text-[12px] text-dim" content={() => [`From the holdings Sheet: trades up to ${H.latest_trade}, read ${H.generated}.`, ...H.warnings.map(told)].map((line, i) => <p key={i} className="m-0 not-first:mt-2">{line}</p>)}>
        <span data-fig="F311">trades to {dated(H.latest_trade ?? '')}</span></Popover></div>
    <div aria-hidden="true" className="flex border-l-2 border-transparent pb-1 text-right text-[12px] text-dim"><span className={COLS}><span /><span /><span>Price</span><span>Today</span></span><span className="w-17 flex-none pr-1">Gain</span><span className="w-7 flex-none max-md:w-11" /></div>
    <ul className="m-0 list-none p-0">{H.positions.map(p => <li key={p.ticker}>
      <Row symbol={p.symbol} name={shortName(p.ticker)} pick={pick} data-fig="F315" data-row={p.ticker} title={[p.ticker, ...held(p)].join('\n')} quote={<Quote symbol={p.symbol} figs={['F312', 'F313']} held />}>
        <span className="w-17 flex-none text-right text-[13px]"><Popover label={`${shortName(p.ticker)}: what you hold`} content={() => <Held p={p} />} className="mx-0 px-1">
          <span {...mark('F314', 'return', p.gain, { row: p.ticker, period: 'ALL', method: 'simple' })} className={tone(p.gain)}>{p.gain == null ? '—' : pct(p.gain, 1)}</span></Popover></span>
        <Link to={holdingPath(p.ticker)} data-holding={p.ticker} aria-label={`Open ${shortName(p.ticker)} as a holding`} title="Open the holding" className={SIDE}><svg viewBox="0 0 16 16" aria-hidden="true" className="h-3.5 w-3.5 fill-none stroke-current" strokeWidth="1.5"><path d="M2.5 3.5h11v9h-11zM9 3.5v9" /></svg></Link>
      </Row></li>)}</ul>
    <p className="m-0 px-3 pb-3 pt-2 text-[12px] text-dim">The holdings of every portfolio. Gain: unrealized, in the holding's own currency. Simple return on your average cost, all time.</p>
  </>;
}

function Watchlist({ pick }: { pick: () => void }) {
  const { watch } = useLists(), unsaved = useUnsaved(), { symbol, bars } = E.state;
  return <>
    <div className={HEAD}><h2 className={NAME}>Watchlist</h2>
      <button title="Add the current symbol" disabled={watch.includes(symbol) || !bars.length} onClick={() => changeList(MAIN, now => now.includes(symbol) ? now : [...now, symbol])} className="min-h-6 rounded-control px-1.5 text-[13px] font-medium text-acc hover:bg-raised disabled:invisible max-md:min-h-11">+ Add</button></div>
    {unsaved && <p role="alert" className="m-0 px-3 pb-2 text-[12px] text-ink">{unsaved}</p>}
    <ul className="m-0 list-none p-0 pb-2">{watch.map(id => <li key={id} className="group">
      <Row symbol={id} name={id} pick={pick} quote={<Quote symbol={id} figs={['F316', 'F316']} />}>
        <button title={`Remove ${id}`} aria-label={`Remove ${id}`} onClick={() => changeList(MAIN, now => now.filter(x => x !== id))} className={cx(SIDE, 'text-[12px] opacity-0 focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100 [@media(hover:none)]:opacity-100')}>✕</button>
      </Row></li>)}</ul>
  </>;
}

export function SidePanel({ open, close }: { open: boolean; close: () => void }) {
  useEngine();
  const box = useRef<HTMLElement>(null), { holdings: H } = E.state, none = !!H.generated && !H.positions.length;      // then there is only the watchlist
  useEffect(() => { if (open) drop(box.current); }, [open]);
  return (
    <aside ref={box} aria-label="Holdings and watchlist" className={cx('flex w-80 flex-none flex-col border-l border-line bg-panel max-md:absolute max-md:inset-0 max-md:z-20 max-md:w-full max-md:border-l-0', !open && 'max-md:hidden')}>
      {!none && <div className="min-h-0 flex-1 overflow-y-auto border-b border-line"><Holdings pick={close} /></div>}
      <div className={cx('min-h-0 overflow-y-auto', !none && 'max-h-1/2 flex-none')}><Watchlist pick={close} /></div>
    </aside>
  );
}
