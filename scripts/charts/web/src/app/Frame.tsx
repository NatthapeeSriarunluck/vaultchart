// What stands around every page: the bars, the main answer that most pages are drawn from, the palette, the keys, and the panel with one holding.
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { prepare, refresh, retry, turn, useSavedAnswer } from '../data/client';
import { ScopeContext, type Scope } from '../data/scope';
import { rise } from '../ds/Motion';
import { told } from '../figures/format';
import { LateAbove } from '../pages/late';
import { behind } from '../data/names';
import { lookBack } from '../data/periods';
import { store } from '../data/store';
import { BTN } from '../ds/Button';
import { Dialog } from '../ds/Dialog';
import { cx } from '../ds/cx';
import { moment } from './Controls';
import { BottomBar, Covers, Navbar, Tabs } from './Navbar';
import { Holding, MARKETS, MONEY, Palette, Place, Year } from './pages';
import { Behind, Panel } from './Panel';
import { Link, opener, pickPortfolio, visit, type Here } from './place';
import { HOLDING, TOTAL, YEAR, chartPath, holdingPath, sectionOf } from './routes';
import { useBasis, useCurrency } from './settings';
import { HomeWaiting, Waiting } from './Waiting';
import { KEYS, around, useShortcuts } from './shortcuts';

export function Frame({ page, symbol, p, path, search: choices, panel }: Here) {
  const [base] = useCurrency(), [basis] = useBasis(), [syncing, setSyncing] = useState(false), [searching, setSearching] = useState(false), [listing, setListing] = useState(false);
  const covers = !page || page.every ? TOTAL : p, asked = useMemo<Scope>(() => ({ base, basis, p: covers }), [base, basis, covers]);
  const { data: D, saved, error, ended, waiting, at } = useSavedAnswer('/api/portfolio', asked);
  // The page follows the answer on screen, not the choice just made, so an amount never stands beside the wrong currency. It never shows another portfolio's.
  const scope = useMemo<Scope>(() => D ? { base: D.base, basis: D.basis, p: D.portfolio } : asked, [D?.base, D?.basis, D?.portfolio, asked]);      // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => turn(asked), [asked]);
  useEffect(() => { if (D?.portfolio === p && !saved) store.set('last.portfolio', p); }, [D?.portfolio, saved, p]);      // the server knows it still
  const markets = !!page && sectionOf(page).name === 'Markets', portfolios = D?.portfolios.map(line => line.id).join('\n') ?? '';
  useEffect(() => { if (portfolios && !waiting && !markets) for (const id of portfolios.split('\n')) prepare('/api/portfolio', { base, basis, p: id }); }, [portfolios, base, basis, waiting, markets]);
  const Money = page && MONEY[page.id], Markets = page && MARKETS[page.id];
  useEffect(() => { (Money ?? Markets)?.load().catch(() => {}); }, [Money, Markets]);      // beside the answer, not after it; the page itself says when this failed
  useEffect(() => { setSearching(false); }, [path, p]);

  const sync = async () => {
    if (syncing) return;
    setSyncing(true);
    try { await fetch('/api/sync'); } catch { /* the dot turns amber */ }
    window.dispatchEvent(new Event('vc-sheet'));      // for the two pages under Markets, which ask for what they need themselves
    await refresh();
    setSyncing(false);
  };
  // The rows of the watchlist name the company behind a holding, or one that was never held. Everywhere else a row has the ticker itself; of what was sold but
  // never bought there is only a chart, and the answer of the Total has everything that was ever held.
  const named = (name: string) => { const all = D ? [...D.holdings, ...D.closed] : []; return (all.find(r => r.ticker === name) ?? all.find(r => behind(r.ticker) === name))?.ticker ?? (markets || D?.portfolio === TOTAL ? undefined : name); };
  const open = (name: string, full: boolean, at?: Element) => { const ticker = named(name); visit(ticker ? holdingPath(ticker) : chartPath(name), full, at); };
  const step = (by: 1 | -1) => { const next = around(panel!, named)[by > 0 ? 'after' : 'before']; if (next) visit(holdingPath(next)); };
  /** Asks ahead for a holding that is likely to be opened next, so that it is there at once. */
  const likely = (name?: string) => { const ticker = name && named(name); if (ticker) prepare('/api/holding', { base: scope.base, basis: scope.basis, ticker }); };
  useEffect(() => { if (page === HOLDING) likely(symbol); if (panel) { const next = around(panel, named); likely(next.after); likely(next.before); } });
  useGiveBack(panel, path, named);
  const review = D && lookBack(D).year, bars = { page, p, fresh: { D, error, ended, at, saved, syncing, sync }, search: () => setSearching(true), list: () => setListing(true), review };
  useShortcuts({ ...bars, choices, open, step: panel ? step : undefined });

  const chart = page?.id === 'chart', shows = !Markets && !!D && D.portfolio === covers;
  const signIn = <Stopped error={error}><button className={PRESS} onClick={() => location.reload()}>Sign in again</button></Stopped>;      // middleware.js then leads to the sign-in page, and back here
  const body = ended ? signIn : page === YEAR ? <Year year={symbol!} />
    : Markets ? <Markets key={page.id} symbol={symbol} />
    : !Money ? <Nothing path={path} />
    : D && shows ? <div aria-busy={waiting}>{error && <Late error={error} at={at} />}<LateAbove value={!!error}><Money key={page.id} D={D} symbol={symbol} /></LateAbove></div>
    : error ? <Stopped error={error}><Retry />{covers !== TOTAL && <button className={PRESS} onClick={() => pickPortfolio(TOTAL)}>Show the Total</button>}</Stopped>
    : page.id === 'home' ? <HomeWaiting key={covers} /> : <Waiting key={covers} />;
  // What is on screen until the figures asked for are here. It stands in the margin over the page, so nothing moves when it goes.
  const until = D && shows && (waiting || error) && [saved && !error && `As of ${moment(at)}`, D.base !== base && `Still in ${D.base}`, D.basis !== basis && STILL[D.basis]].filter(Boolean).join(' · ');
  return (
    <ScopeContext value={scope}>
      {page === YEAR ? <main tabIndex={-1}><Place what={symbol}>{body}</Place></main> : <div className={cx('flex min-h-dvh flex-col', chart && 'h-dvh overflow-hidden')}><Behind covered={!!panel}>
        <Navbar {...bars} />
        <div className={cx('flex flex-1 flex-col', chart && 'min-h-0', panel && 'min-[1440px]:pr-[640px]')}>
        {/* On a phone the title of the page is shown, and beside it whether the page follows the picker. Elsewhere the tabs say both. */}
        {page && page !== HOLDING && <div className={cx('flex items-baseline justify-between gap-3 px-3 pb-1 pt-3 md:sr-only', chart && 'sr-only')}><h1 className="m-0 text-[17px] font-semibold text-ink">{page.title}</h1>{page.every && <Covers className="md:hidden" />}</div>}
        {page && page !== HOLDING && !chart && <Tabs page={page} p={p} />}
        <main onClick={Money && (e => { const name = pressed(e); if (name) open(name, false, e.target as Element); })} onPointerOver={Money && (e => likely(holdingAt(e.target as Element)))} className={chart ? 'flex min-h-0 flex-1 flex-col' : 'relative mx-auto w-full max-w-[1400px] flex-1 px-5 pb-10 pt-4 max-md:px-3 max-md:pb-20'}>
          {until && <p className="absolute right-5 top-0 m-0 text-[12px] leading-4 text-dim max-md:right-3">{until}</p>}
          <Place key={page?.id ?? path} what={symbol ?? [covers, ...Object.values(scope), saved].join()}>{chart ? body : <div ref={rise}>{body}</div>}</Place></main></div>
        <BottomBar page={page} list={bars.list} review={review} />
      </Behind></div>}
      {panel && <Panel ticker={panel}>{ended ? signIn : <Place what={panel}><Holding ticker={panel} /></Place>}</Panel>}
      {searching && <Place shut={() => setSearching(false)}><Palette page={page} choices={choices} asked={asked} sync={sync} close={() => setSearching(false)} /></Place>}
      <Dialog open={listing} onClose={() => setListing(false)} title="Keyboard shortcuts">
        <dl className="m-0 grid grid-cols-[auto_1fr] items-baseline gap-x-5 gap-y-2 text-[13px]">{KEYS.map(([keys, does]) => <div key={keys} className="contents"><dt><kbd className="whitespace-nowrap rounded bg-raised px-1.5 py-0.5 font-sans text-[12px] font-semibold text-ink">{keys}</kbd></dt><dd className="m-0 text-dim">{does}</dd></div>)}</dl>
        <p className="mb-0 mt-4 text-[12px] leading-normal text-dim">Single keys do nothing while you type, on the chart page, or when they are turned off.</p>
      </Dialog>
    </ScopeContext>
  );
}

/** The holding of the row that something stands in. */
const holdingAt = (at: Element) => at.closest('tbody tr')?.querySelector<HTMLElement>('[data-holding]')?.dataset.holding ?? at.closest<HTMLElement>('[data-holding]')?.dataset.holding;
/** A click anywhere in the row of a holding opens it, but for what has a use of its own there, and for the end of selecting text. */
function pressed(e: MouseEvent) {
  const at = e.target as Element;
  return at.closest('a, button, input, select, label, [popover]') || e.defaultPrevented || getSelection()?.toString() ? undefined : holdingAt(at);
}
/** When the panel closes, the focus goes to the row of the holding it showed last: the one it was opened from when that is of this holding, as there may be several.
 *  Without one it goes to what had it before, or else to the page. */
function useGiveBack(panel: string | undefined, path: string, named: (name: string) => string | undefined) {
  const last = useRef<{ panel: string; path: string }>(undefined), latest = useRef(named);
  useEffect(() => { latest.current = named; });
  useEffect(() => {
    const was = last.current;
    last.current = panel ? { panel, path } : undefined;
    if (!was || panel || was.path !== path) return;
    const main = document.querySelector('main')!, from = opener(), own = from?.isConnected && from !== document.body ? from : undefined, near = own?.closest('tr, li');
    // A page that has a holding both as a tile and as a row has its main table, which is where it is looked for first.
    const lines = [own, ...near?.querySelectorAll('[data-holding]') ?? [], ...main.querySelectorAll('[data-main] [data-holding]'), ...main.querySelectorAll('[data-holding]')].filter(el => el instanceof HTMLElement);
    const line = lines.find(el => el.dataset.holding && latest.current(el.dataset.holding) === was.panel && el.getClientRects().length), to = line?.closest('tr') ?? line ?? own?.closest('tr') ?? (own instanceof HTMLElement ? own : main);
    if (to instanceof HTMLTableRowElement || to === main) to.tabIndex = -1;
    to.focus({ preventScroll: true });
    if (document.activeElement !== to) { main.tabIndex = -1; main.focus({ preventScroll: true }); }      // what was pressed cannot have it
    if (to === main) return;
    const seen = requestAnimationFrame(() => to.scrollIntoView({ block: 'nearest' }));      // the browser puts the page back to where it was, but J or K may have gone further
    return () => cancelAnimationFrame(seen);
  }, [panel, path]);
}

const STILL = { average: 'Still at average cost', fifo: 'Still first in, first out' };
const PRESS = cx(BTN, 'max-md:min-h-11');
/** In place of a page that has nothing to show. */
const Stopped = ({ error, children }: { error: string; children: ReactNode }) => <div role="alert" className="grid min-h-[60vh] place-content-center justify-items-center gap-4 p-10 text-center text-[13.5px] text-dim">{told(error)}<span className="flex justify-center gap-2">{children}</span></div>;
/** Over the last good figures, when newer ones could not be read. */
const Late = ({ error, at }: { error: string; at: number }) => <div role="status" className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card border border-due/40 bg-due/10 px-4 py-2.5 text-[13px] leading-snug text-ink">
  <span className="min-w-0 flex-1">Could not read the newest figures. These are from {moment(at)}. <span className="text-text">{told(error)}</span></span><Retry /></div>;
function Retry() {
  const [trying, setTrying] = useState(false);
  return <button className={PRESS} aria-disabled={trying} onClick={async () => { if (trying) return; setTrying(true); await retry(); setTrying(false); }}>{trying ? 'Reading…' : 'Retry'}</button>;
}
const Nothing = ({ path }: { path: string }) => <div className="grid min-h-[60vh] place-content-center justify-items-center gap-3 p-10 text-center">
  <h1 className="m-0 text-[20px] font-semibold text-ink">Nothing here</h1>
  <p className="m-0 max-w-[60ch] break-words text-[13.5px] text-dim">There is no page at <b className="font-semibold text-text">{path}</b>.</p><Link to="/" className={BTN}>Go to Home</Link></div>;
