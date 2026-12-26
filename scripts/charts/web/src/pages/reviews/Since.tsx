// What is new since the last review: the Total, the trades, the readings of breakers and the dates of memos. What there is none of is said in one line.
import { useState, type ReactNode } from 'react';
import { Link } from '../../app/place';
import { chartPath, holdingPath } from '../../app/routes';
import type { PortfolioAnswer, ReviewsAnswer, TradeRow } from '../../data/api';
import { Figure } from '../../ds/Figure';
import { Fig, Price } from '../../figures/Fig';
import { dated, day } from '../../figures/format';
import { shortName } from '../../data/names';
import { BTN } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { BreakerMark } from '../holding/marks';
import { OrWhy, Part, together } from './parts';

const SIDES: Partial<Record<TradeRow['action'], string>> = { BUY: 'Buy', SELL: 'Sell' };
const MOST = 8;

export function Since({ R, D }: { R: ReviewsAnswer; D: PortfolioAnswer }) {
  const held = new Set([...D.holdings, ...D.closed].map(r => r.ticker));
  const { since: s, available, unread } = R, read = available && !unread.length, none = [!s.trades.length && 'trades', read && !s.readings.length && !s.undated && 'breaker readings', read && !s.memos.length && 'memo dates'].filter(x => x !== false);
  return <Part title="Since your last review" scope={s.reviewed && dated(s.date)}>
    {s.note && <p className="m-0 mb-4 max-w-[70ch] text-body text-text">{s.note}</p>}
    <div className="grid grid-cols-3 gap-x-8 border-y border-line py-6 max-md:grid-cols-2 max-md:gap-x-5 max-md:[&>:first-child]:col-span-2 max-md:[&>:nth-child(n+2)]:mt-5">
      <Figure id="F326" part="change" label="Change in the Total" v={s.change} as="gain" toned={false} size="l" scope={`since the close of ${day(s.date)}`} />
      <Figure id="F326" part="added" label="Money added" v={s.added} as="gain" toned={false} size="l" scope="deposits minus withdrawals" />
      <Figure id="F326" part="gain" label="Gain or loss" v={s.gain} as="gain" size="l" scope="the change without the money added" />
    </div>
    {s.trades.length > 0 && <News title="Trades" lines={s.trades.map(t => <Trade key={t.id} t={t} held={held.has(t.ticker)} />)} />}
    {s.readings.length > 0 && <News title="Breaker readings" lines={s.readings.map((r, i) => <Told key={i} date={r.recorded} name={r.name} ticker={r.tickers[0]} mark={<BreakerMark state={r.state} worded />}>{r.measure}: <span className="text-ink">{r.text}</span> ({r.period})</Told>)} />}
    {s.memos.length > 0 && <News title="Memos" lines={s.memos.map(m => <Told key={m.name} date={m.date} name={m.name} ticker={m.tickers[0]} mark="Memo">Written or reviewed on this day.</Told>)} />}
    {none.length > 0 && <p className="m-0 mt-5 text-note text-dim">No new {together(none, 'or')} since then.</p>}
    {unread.length > 0 && <p className="m-0 mt-2 max-w-[70ch] text-note text-text">Not all that the memo file says about {together(unread.map(shortName), 'and')} could be used, so new readings of breakers and new memo dates may be missing here.</p>}
    {available && s.undated > 0 && <p className="m-0 mt-2 max-w-[70ch] text-note text-dim">{s.undated} breaker {s.undated === 1 ? 'reading has' : 'readings have'} no date in the memo file, so whether any of them is new is not known.</p>}
    {!available && <p className="m-0 mt-5 text-note text-dim">The memos could not be read, so new readings of breakers and new memo dates are not known.</p>}
  </Part>;
}

function News({ title, lines }: { title: string; lines: ReactNode[] }) {
  const [all, setAll] = useState(false);
  return <div className="mt-6"><h3 className="m-0 mb-1 text-label text-dim uppercase">{title}</h3>
    <ul className="m-0 grid list-none p-0">{all ? lines : lines.slice(0, MOST)}</ul>
    {lines.length > MOST && <button className={cx(BTN, 'mt-3 max-md:min-h-11')} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${lines.length}`}</button>}
  </div>;
}

// The link in a line covers all of it, so that a click anywhere opens the holding.
const LINE = 'relative -mx-3 grid items-baseline gap-x-4 border-b border-line px-3 py-2.5 text-table text-text last:border-0 hover:bg-raised max-md:mx-0 max-md:items-center max-md:gap-x-3 max-md:px-0 max-md:py-1.5';
/** `held`: now or before. Of what was sold but never bought there is only a chart. */
const Named = ({ name, ticker, held = true }: { name: string; ticker: string; held?: boolean }) => <Link to={held ? holdingPath(ticker) : chartPath(ticker)} data-holding={held ? ticker : undefined} className="inline-flex items-center font-semibold text-ink no-underline after:absolute after:inset-0 max-md:min-h-11 max-md:min-w-11">{name}</Link>;

function Trade({ t, held }: { t: TradeRow; held: boolean }) {
  const row = t.id;
  return <li className={cx(LINE, 'grid-cols-[56px_40px_160px_minmax(0,1fr)_120px] max-md:grid-cols-[56px_minmax(0,1fr)_auto]')}>
    <span data-fig="F234" data-row={row} className="text-dim">{day(t.date)}</span>
    <span data-fig="F236" data-row={row} className="max-md:col-start-1 max-md:row-start-2">{SIDES[t.action]}</span>
    <span data-fig="F235" data-row={row} className="max-md:col-start-2 max-md:row-start-1"><Named name={shortName(t.ticker)} ticker={t.ticker} held={held} /></span>
    <span className="text-dim max-md:col-span-2 max-md:row-start-2"><span className="text-text"><Fig id="F237" v={t.shares} as="shares" row={row} /></span> at <span className="text-text"><Price id="F238" v={t.price} ccy={t.currency} row={row} /></span>
      {t.fee?.value ? <span className="whitespace-nowrap">, fee <Price id="F239" v={t.fee} as="charge" ccy={t.currency} row={row} /></span> : ''}</span>
    <span className="text-right text-ink max-md:col-start-3 max-md:row-start-1"><OrWhy v={t.amount}><Fig id="F240" v={t.amount} as="money" row={row} worded /></OrWhy></span>
  </li>;
}
const Told = ({ date, name, ticker, mark, children }: { date: string; name: string; ticker: string; mark: ReactNode; children: ReactNode }) => <li className={cx(LINE, 'grid-cols-[56px_80px_120px_minmax(0,1fr)] max-md:grid-cols-[56px_minmax(0,1fr)_auto]')}>
  <span className="text-dim">{day(date)}</span><span className="max-md:col-start-3 max-md:row-start-1">{mark}</span>
  <span className="max-md:col-start-2 max-md:row-start-1"><Named name={name} ticker={ticker} /></span><span className="wrap-anywhere max-md:col-span-2 max-md:col-start-2 max-md:pb-1.5">{children}</span></li>;
