// The watchlist: the quotes of what is held and of the lists that the owner keeps, which of them fell or rose, and what is known of the one that is chosen (docs/vaultchart/spec.md, 8.5).
// The pieces are in this folder: ListBar, Dips and Stocks; the company is the same block as on the page of a holding.
import { useMemo, useRef, useState, type RefObject } from 'react';
import { moment } from '../../app/Controls';
import { Link, useChoice } from '../../app/place';
import { chartPath } from '../../app/routes';
import { shortName } from '../../data/names';
import type { Portfolio } from '../../data/scope';
import { Btn } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { EmptyState } from '../../ds/EmptyState';
import { Logo } from '../../ds/Logo';
import { moves } from '../../ds/Motion';
import { PAGE, SPACED } from '../../ds/Section';
import { Skeleton } from '../../ds/Skeleton';
import { FullPage } from '../holding/Block';
import { Known } from '../holding/Company';
import { expectAbout, type Asked, type Quote } from '../holding/CompanyData';
import { Dips } from './Dips';
import { ListBar, type Said } from './ListBar';
import { AS_HELD, HOLDINGS, MAIN, changeList, holdingOf, namesOf, putBack, sharesOf, useLists } from './lists';
import { askedFor, useHeld, useQuotes } from './quotes';
import { Stocks } from './Stocks';

const NOTHING: readonly string[] = [], REST = 80;      // ms that the mouse or the focus rests on a company before what is known of it is read ahead

/** `D`: the main answer of the Total, if it is here, `at` when it came, and `saved` when that was in an earlier visit. */
export function Watchlist({ D, at = 0, saved }: { D?: Portfolio; at?: number; saved?: boolean }) {
  const main = useMemo(() => D?.holdings.length ? { tickers: D.holdings.map(h => h.ticker), at, saved } : undefined, [D, at, saved]);      // that there are none is only said when it was asked just now
  const { watch, lists } = useLists(), holdings = useHeld(main), { held } = holdings, [asked, open] = useChoice('list'), list = namesOf(lists).includes(asked) ? asked : HOLDINGS, filled = list === HOLDINGS || list === AS_HELD;
  const symbols = useMemo(() => list === HOLDINGS ? held && sharesOf(held) : list === AS_HELD ? held : list === MAIN ? watch : lists[list], [list, held, watch, lists]);
  const [view] = useChoice('view'), { rows, partly, ...quotes } = useQuotes(symbols ?? NOTHING, view === 'simple'), [picked, pick] = useState(''), [said, say] = useState<Said>(), chosen = rows.find(r => r.symbol === picked) ?? rows[0];
  const remove = (symbol: string) => {
    const at = symbols!.indexOf(symbol);
    changeList(list, now => now.filter(s => s !== symbol));
    say({ text: `${shortName(symbol)} was removed.`, undo: () => changeList(list, now => now.includes(symbol) ? now : putBack(now, symbol, at)) });
  };
  const rest = useRef({ symbol: '', timer: 0 }), near = (symbol = '') => {
    if (symbol === rest.current.symbol) return;
    clearTimeout(rest.current.timer);
    rest.current = { symbol, timer: symbol ? window.setTimeout(() => expectAbout(symbol), REST) : 0 };
  };
  const choose = (symbol: string) => {
    const from = rows.findIndex(r => r === chosen), to = rows.findIndex(r => r.symbol === symbol), next = Math.abs(to - from) === 1 ? rows[2 * to - from] : undefined;
    pick(symbol);
    if (next) expectAbout(next.symbol);      // who went from one row to the one beside it is likely to go on
  };
  const of = { chosen: chosen?.symbol ?? '', onChoose: choose, near }, company = useRef<HTMLElement>(null), unread = filled && holdings.failed;
  return <div className={PAGE}>
    {filled && holdings.saved && !holdings.failed && <p className="absolute right-5 top-0 m-0 text-[12px] leading-4 text-dim max-md:right-3">Holdings as of {moment(holdings.at)}</p>}      {/* in the margin, where the other pages say it */}
    <ListBar list={list} lists={lists} symbols={symbols ?? NOTHING} open={open} say={say} />
    <div className="mt-2 mb-7 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 text-note text-dim max-md:mb-5">
      <p role="status" className="m-0 text-text empty:hidden">{said?.text}</p>{said?.undo && <Btn onClick={() => { said.undo!(); say(undefined); }}>Undo</Btn>}
      {quotes.error && rows.length > 0 && <><p role="alert" className="m-0 text-ink"><i aria-hidden="true" className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-due align-[.12em]" />Update failed: {quotes.error}</p><Again of={quotes} /></>}
      {unread && held && <><span className="text-ink"><i aria-hidden="true" className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-due align-[.12em]" />Your holdings could not be read again. These are from {moment(holdings.at)}.</span><Again of={holdings} /></>}
      {rows.length > 0 && <span>Prices may be delayed{quotes.at > 0 && ` · updated ${moment(quotes.at)}`}</span>}
    </div>
    {symbols && !rows.length || !symbols && unread ? <Empty filled={filled} failed={unread && !held} again={<Again of={holdings} />} /> : <div className="grid gap-x-12 gap-y-9 min-[1000px]:grid-cols-[minmax(0,1fr)_320px]">
      <div className={cx('grid min-w-0 grid-cols-[minmax(0,1fr)] content-start', SPACED)}>
        <Dips rows={partly ? [] : rows} waiting={!symbols || partly || !quotes.error && rows.every(r => !r.asked)} {...of} />      {/* its bars stand in the order of their values, so they come all at once */}
        <Stocks rows={symbols && rows} {...of} onChoose={symbol => { choose(symbol); if (UNDER.matches) company.current!.scrollIntoView({ behavior: moves() ? 'smooth' : 'auto' }); }} holding={filled && held ? symbol => holdingOf(symbol, held) : undefined} remove={filled ? undefined : remove}
          note={!filled ? undefined : list === HOLDINGS ? 'A Thai DR stands here as the US share behind it, and funds are left out. “Holdings (as held)” has them all.' : undefined} />
      </div>
      <Chosen box={company} symbol={chosen?.symbol} quote={chosen && askedFor(chosen, quotes)} />
    </div>}
  </div>;
}

const Again = ({ of: { asking, again } }: { of: { asking: boolean; again: () => void } }) => <Btn aria-disabled={asking} onClick={() => { if (!asking) again(); }}>{asking ? 'Trying…' : 'Try again'}</Btn>;
const Empty = ({ filled, failed, again }: { filled: boolean; failed: boolean; again: React.ReactNode }) => failed ? <EmptyState action={again}>Your holdings could not be read just now.</EmptyState>
  : <EmptyState>{filled ? 'No holdings found yet.' : 'This list is empty. Add a symbol above.'}</EmptyState>;

const NO_COMPANY = /\.BKFUND$|[=^]|-(USD|THB|EUR)$/;
/** Where the company stands under the list and not beside it. There it comes into sight when a row is pressed, as it would else seem that nothing happened. */
const UNDER = matchMedia('(width < 1000px)');
/** What is known of the chosen company, beside the list or under it. */
function Chosen({ box, symbol, quote }: { box: RefObject<HTMLElement | null>; symbol?: string; quote?: Asked<Quote> }) {
  return <aside ref={box} aria-label="Selected company" className="min-w-0 max-[999.98px]:border-t max-[999.98px]:border-line max-[999.98px]:pt-7">
    {!symbol || !quote ? <><Skeleton className="h-9 w-40" /><Skeleton className="mt-6 h-72" /></> : <>
      <header className="mb-4 flex items-center gap-3"><Logo symbol={symbol} size={36} /><h2 className="m-0 min-w-0 flex-1 truncate font-serif text-h2 text-ink">{shortName(symbol)}</h2>
        <Link to={chartPath(symbol)} className="flex-none rounded-control text-note text-acc no-underline hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center">Open chart</Link></header>
      <FullPage value><div data-narrow className="group/known"><Known key={symbol} ticker={symbol} company={!NO_COMPANY.test(symbol)} quote={quote} priceFirst /></div></FullPage></>}
  </aside>;
}
