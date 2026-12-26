// The code of each page, fetched when it is first opened. Once the first page is up the rest is fetched while the browser has nothing better to do.
import { Component, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import type { Portfolio } from '../data/scope';
import type { PageProps } from '../pages/parts';
import { SILENT } from '../data/client';
import { BTN } from '../ds/Button';
import { Coming } from '../ds/Dialog';
import { cx } from '../ds/cx';
import { dropCopies } from '../data/saved';
import { HomeWaiting, Waiting } from './Waiting';

/** A component whose code comes when it is first shown, or before that with `load`. Not React's `lazy`: that holds a page back for 0.3 s
 *  once it has shown that it is waiting, and does so even when the code is here already. A file that does not come cannot be asked for twice in one
 *  page, so after a while there is a way to load the app again; when it comes after all, it is shown.
 *  When the code of a whole page is gone because a newer version was put online, the app loads itself again; a part of a page and a window over it leave that to the person, who may be at work on the rest. */
export function later<P extends object>(code: () => Promise<ComponentType<P>>, meanwhile: (props: P) => ReactNode = Waiting) {
  let here: ComponentType<P> | undefined;
  const load = async () => (here ??= await code());
  function Later(props: P) {
    const [{ Body, failed, slow }, set] = useState<{ Body?: ComponentType<P>; failed?: unknown; slow?: boolean }>(() => ({ Body: here }));
    useEffect(() => {
      if (Body) return fetchRest();
      let live = true;
      load().then(Body => { if (live) set({ Body }); }, async failed => {
        if (whole(Later) && await newer(() => live)) location.reload();
        else if (live) set({ failed });
      });
      const timer = setTimeout(() => set({ slow: true }), SILENT);
      return () => { live = false; clearTimeout(timer); };
    }, [Body]);
    if (failed) throw failed;
    return Body ? <Body {...props} /> : <>{meanwhile(props)}{slow && <div role="status" className={OVER}>Still waiting for a file of the app.<Again /></div>}</>;
  }
  return Object.assign(Later, { load });
}

/** The pages about the owner's money are given the main answer. The two under Markets ask for what they need themselves; the watchlist takes from that of the Total what is held, until it has asked. */
export const MONEY: Record<string, ReturnType<typeof later<PageProps>>> = {
  home: later(() => import('../pages/home/Home').then(m => m.Home), HomeWaiting),
  queue: later(() => import('../pages/reviews/Queue').then(m => m.Queue)),
  every: later(() => import('../pages/reviews/Every').then(m => m.Every)),
  calendar: later(() => import('../pages/reviews/Calendar').then(m => m.Calendar)),
  holding: later(() => import('../pages/holding/Holding').then(m => m.HoldingPage)),
  holdings: later(() => import('../pages/holdings/Table').then(m => m.Table)),
  allocation: later(() => import('../pages/holdings/Allocation').then(m => m.Allocation)),
  closed: later(() => import('../pages/holdings/Closed').then(m => m.Closed)),
  returns: later(() => import('../pages/performance/Returns').then(m => m.Returns)),
  risk: later(() => import('../pages/performance/Risk').then(m => m.Risk)),
  income: later(() => import('../pages/performance/Income').then(m => m.Income)),
  purchases: later(() => import('../pages/performance/Purchases').then(m => m.Purchases)),
  decisions: later(() => import('../pages/performance/Decisions').then(m => m.Decisions)),
  rebalance: later(() => import('../pages/plan/Rebalance').then(m => m.Rebalance)),
  goal: later(() => import('../pages/plan/Goal').then(m => m.Goal)),
  transactions: later(() => import('../pages/ledger/Transactions').then(m => m.Transactions)),
  health: later(() => import('../pages/ledger/Health').then(m => m.Health)),
  method: later(() => import('../pages/ledger/Method').then(m => m.Method)),
};
export const MARKETS: Record<string, ReturnType<typeof later<{ symbol?: string; D?: Portfolio; at?: number; saved?: boolean }>>> = {
  watchlist: later(() => import('../pages/markets/Watchlist').then(m => m.Watchlist)),
  chart: later(() => import('../pages/markets/Chart').then(m => m.Chart)),
};
const whole = (one: unknown) => Object.values<unknown>({ ...MONEY, ...MARKETS, Year }).includes(one);
/** The list of shortcuts, which comes with the palette. */
export const Keys = later(() => import('./Palette').then(m => m.Keys), () => null);
export const Palette = later(() => import('./Palette').then(m => m.Palette), props => <Coming close={props.close} />);
/** One holding, in the panel. */
export const Holding = later(() => import('../pages/holding/Holding').then(m => m.Holding), () => <p role="status" className="m-0 p-6 text-note text-dim">Loading the holding…</p>);

/** One year to look back on, over the whole window. */
export const Year = later(() => import('../pages/year/Year').then(m => m.Year), () => <p role="status" className="m-0 p-6 text-note text-dim">Loading the year…</p>);

let asked = false;
/** Its code comes with the rest, as it would be gone when it is needed. */
let newer: typeof import('./newer').newer = async () => false;
/** Everything but the chart, whose engine is large and needed nowhere else. What does not come is asked for again when it is opened
 *  (Safari and Firefox do that only after "Load the app again"). */
function fetchRest() {
  if (asked) return;
  asked = true;
  const rest = [...Object.values(MONEY), MARKETS.watchlist, Palette, Keys, Holding, Year];
  (window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 500)))(() => { for (const { load } of rest) load().catch(() => {}); import('./newer').then(m => { newer = m.newer; }, () => {}); });
}

const PATIENCE = 5000;      // ms, for a connection that takes requests and does not answer
/** Safari keeps a file that did not come as failed, also when the page is loaded again, until it is fetched in some other way.
 *  `reload`: from the server, and the answer takes the place of whatever the browser kept under that name. */
const again = async () => { dropCopies(); await Promise.allSettled([...document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]')].map(link => fetch(link.href, { cache: 'reload', signal: AbortSignal.timeout(PATIENCE) }))); location.reload(); };
const Again = () => <button className={BTN} onClick={again}>Load the app again</button>;
const SAID = 'grid place-content-center justify-items-center gap-4 text-center text-[13.5px] text-dim', OVER = cx(SAID, 'fixed inset-x-3 bottom-3 z-40 mx-auto max-w-[480px] rounded-2xl border border-line bg-panel p-5 shadow-2xl max-md:bottom-17');      // the second stands over the page

/** A page that fails, or whose code is gone because a newer version was put online, leaves the rest of the app standing.
 *  For a window (`shut` takes it away) the message stands over the page. `name`: what it is, when it is only a part of one. It is tried afresh for another portfolio, currency, cost basis, symbol or holding (`what` it shows). */
export class Place extends Component<{ children: ReactNode; what?: string | null; shut?: () => void; name?: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  componentDidUpdate(before: { what?: string | null }) { if (this.state.failed && before.what !== this.props.what) this.setState({ failed: false }); }
  render() {
    const { children, shut, name = shut ? 'This window' : 'This page' } = this.props;
    return this.state.failed ? <div role="alert" className={shut ? OVER : cx(SAID, 'min-h-[60vh] p-10')}>
      {name} could not be shown. There may be a newer version of the app.
      <span className="flex justify-center gap-2"><Again />{shut && <button className={BTN} onClick={shut}>Close</button>}</span></div> : children;
  }
}
