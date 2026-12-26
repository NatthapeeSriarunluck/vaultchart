// What to buy and sell to get to the targets, for each company and, where it is held in two ways or as a Thai receipt, for each of them; what that costs, and the cash that is left.
import { memo, type ReactNode } from 'react';
import { Link } from '../../app/place';
import { holdingPath } from '../../app/routes';
import { useHidden } from '../../app/settings';
import type { Figure as Value, PlanListing, PlanRow, RebalanceAnswer } from '../../data/api';
import { shortName } from '../../data/names';
import { useScope } from '../../data/scope';
import { cx } from '../../ds/cx';
import { Figure, FigureCell } from '../../ds/Figure';
import { Section } from '../../ds/Section';
import { Skeleton } from '../../ds/Skeleton';
import { Fig, marks, say } from '../../figures/Fig';
import { amount } from '../../figures/format';
import { Failed, Late } from '../late';
import { counts, heldAsNamed, idle, listingOf, trades } from './rebalance.logic';

export function Result({ d, error, at, busy }: { d?: RebalanceAnswer; error: string; at: number; busy: boolean }) {
  const [hidden] = useHidden();
  return <Section title="What to buy and sell" note={d && 'This is arithmetic on the targets you set, not advice. It takes the latest prices and leaves out fees.'}>
    <div aria-busy={busy && !error}>
      {d && error && <div className="mb-4"><Late error={error} at={at} /></div>}
      {!d ? error ? <Failed error={error} /> : <Skeleton className="h-72" /> : !d.complete ? <p role="status" className="m-0 text-body text-text">No trades yet. {d.buy.withheld}{d.rows.some(r => !r.typed) && ' That leaves nothing for the others.'}</p> : <Plan d={d} hidden={hidden} />}
    </div>
  </Section>;
}

/** It is drawn again only for another answer, or when amounts are hidden or shown (`hidden`). */
const Plan = memo(function Plan({ d }: { d: RebalanceAnswer; hidden: boolean }) {
  const todo = trades(d), net = d.net.value ?? 0;
  if (!todo.length) return <p role="status" className="m-0 text-body text-text">{idle(d)}</p>;
  return <>
    <div className="grid grid-cols-2 gap-x-5 border-y border-line py-5 [&>:nth-child(n+3)]:mt-5">
      <Figure id="F225" label="To buy" v={d.buy} as="money" /><Figure id="F226" label="To sell" v={d.sell} as="size" />
      <Figure id="F233" label="Net cash needed" v={d.net} as="money" scope={!counts(net, d.base) ? 'the sales pay for the purchases' : net > 0 ? 'more is bought than sold' : 'more is sold than bought'} />
      {d.cash && <Figure id="F344" label="Cash afterwards" v={d.cash.after} as="money" scope={<><Fig id="F342" v={d.cash.value} as="money" part="amount" /> now{d.new_money.value ? ', without the new money' : ''}</>} />}
    </div>
    <table aria-label="What to buy and sell" className="mt-3 w-full border-collapse text-table">
      <thead><tr className="border-b border-line text-[12px] text-dim"><th scope="col" className="py-1.5 text-left font-medium">Holding</th><th scope="col" className={HEAD}>Shares</th><th scope="col" className={HEAD}>Buy or sell</th></tr></thead>
      <tbody>{todo.map(r => <Company key={r.id} r={r} />)}</tbody>
    </table>
  </>;
});

const HEAD = 'py-1.5 pl-4 text-right font-medium', LINE = 'cursor-pointer border-b border-line hover:bg-raised', CELL = 'h-10 whitespace-nowrap pl-4 text-right max-md:h-11';
/** One line, and under it a line for each way in which it is held, when that is not simply under its own name. */
function Company({ r }: { r: PlanRow }) {
  const alone = heldAsNamed(r);
  return <>
    <tr className={cx(LINE, !alone && 'border-b-0')}><Name ticker={listingOf(r)}>{r.id}</Name><td className={cx(CELL, 'text-text')}>{alone && <Shares l={r.listings[0]} />}</td><td className={cx(CELL, 'font-semibold text-ink')}><Trade id="F232" v={r.trade} row={r.id} /></td></tr>
    {!alone && r.listings.map((l, i) => <tr key={l.ticker} className={cx(LINE, 'text-note text-text', i < r.listings.length - 1 && 'border-b-0')}><Name ticker={l.ticker} under>{shortName(l.ticker)}</Name><td className={SUB}><Shares l={l} /></td><td className={SUB}><Trade id="F347" v={l.trade} row={l.ticker} /></td></tr>)}
  </>;
}
const SUB = 'h-8 whitespace-nowrap pl-4 text-right max-md:h-11';
const Name = ({ ticker, under, children }: { ticker: string; under?: boolean; children: ReactNode }) => <th scope="row" className={cx('text-left font-normal', under && 'pl-4')}>{under && <span className="text-dim">in </span>}<Link to={holdingPath(ticker)} data-holding={ticker} className={cx('no-underline hover:text-acc', under ? 'text-text' : 'font-semibold text-ink')}>{children}</Link></th>;

/** Which way it goes is a word, so the number has no sign. */
function Trade({ id, v, row }: { id: string; v: Value; row: string }) {
  const { base } = useScope();
  return <span {...marks(id, v, 'size', { row })}>{counts(v.value, base) ? `${v.value! > 0 ? 'Buy' : 'Sell'} ${say(v, 'size', base)}` : '–'}</span>;
}
const SMALL = 0.1;      // of a coin so few are bought that they need more decimals
const Shares = ({ l: { ticker, shares: v } }: { l: PlanListing }) => v.value === null ? <FigureCell top={{ id: 'F339', v, as: 'shares', row: ticker }} />
  : <span {...marks('F339', v, 'shares', { row: ticker })}>{amount(Math.abs(v.value), Math.abs(v.value) < SMALL ? 6 : 4)}</span>;
