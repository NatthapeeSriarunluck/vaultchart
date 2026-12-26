// Where the app is. The address says which page, portfolio and view are shown; every link, button and key that changes one goes through here.
import { useMemo, type AnchorHTMLAttributes } from 'react';
import { navigate, useHistoryState, usePathname, useSearch } from 'wouter/use-browser-location';
import { store } from '../data/store';
import { HOLDING, TOTAL, chosen, find, moved, settled, type Param } from './routes';

/** The choice this browser used last, as an address writes it. */
const kept = (key: string) => { const v = store.get<unknown>(key, undefined); return typeof v === 'string' && v ? v : undefined; };

/** What an entry of the browser's history keeps. `inside`: it was opened from inside the app, so there is one of ours before it. For a holding that is a panel,
 *  `behind`: the full address of the page under it; `over`: the `id` of that page's own entry, by which it is known again when the panel closes. */
type State = { inside?: boolean; id?: string; behind?: string; over?: string } | null;
const state = () => history.state as State;
/** The address of the page on screen: that of the page behind when a holding is open over it. */
const shown = () => new URL(state()?.behind ?? location.href, location.origin);
const text = (url: URL) => url.pathname + url.search;

/** `panel`: the holding that is open over this page. */
export type Here = Partial<NonNullable<ReturnType<typeof find>>> & { path: string; search: string; p: string; panel?: string };
export function usePlace(): Here {
  const pathname = usePathname(), query = useSearch(), behind = useHistoryState<State>()?.behind;
  return useMemo(() => {
    const at = find(pathname), over = at?.page === HOLDING && behind ? new URL(behind, location.origin) : undefined, path = over?.pathname ?? pathname, search = over?.search ?? query;
    return { ...find(path), path, search, p: new URLSearchParams(search).get('p') || kept('last.portfolio') || TOTAL, panel: over && at!.symbol };
  }, [pathname, query, behind]);
}

/** When the app starts, a holding that was a panel before the page was loaded again is a page of its own. */
export function arrive() {
  const now = state();
  if (now?.behind) {
    navigate(location.href, { replace: true, state: { inside: now.inside } });
    history.scrollRestoration = 'manual';      // the browser would bring back how far the page under it was scrolled, until everything is loaded
    const loaded = () => setTimeout(() => { history.scrollRestoration = 'auto'; });
    if (document.readyState === 'complete') loaded(); else addEventListener('load', loaded, { once: true });
  }
  addEventListener('popstate', follow);      // before the app listens itself, so that it never shows the address that is corrected here
  settle();
}

/** Puts the address in full, in place of what is there: an old one becomes the new one, and a choice it does not name is the last one used.
 *  What it says is then remembered. The portfolio is remembered when the server has answered for it. */
export function settle() {
  const { pathname, search, hash, origin, href } = location, to = moved(pathname, search, hash), whole = settled(to ?? pathname, search, kept) ?? to, spot = to ? '' : hash;      // that of an old address is not a place on a page
  if (!whole) return;
  if (new URL(whole + spot, origin).href !== href) navigate(whole + spot, { replace: true, state: history.state });
  const { pathname: path, searchParams: q } = shown();
  for (const [name, choice] of Object.entries(find(path)?.page.choices ?? {})) { const v = q.get(name); if (choice.key && v && v !== kept(choice.key)) store.set(choice.key, v); }
}

/** The address of the page on screen with one thing changed. A group that is open belongs to its grouping and its portfolio, so with another one it is closed. */
const changed = (name: string, value: string) => { const at = shown(); at.searchParams.set(name, value); if (name === 'by' || name === 'p') at.searchParams.delete('path'); return at; };
const INSIDE: State = { inside: true };
/** Go to an address of the app. It becomes an entry of the browser's history. The portfolio goes along, and from one chart to another the interval:
 *  the last one used may be that of another window. A holding opens over the page that is there, unless it is asked for as a page (`full`).
 *  `at`: what was pressed for it. */
export function visit(to: string, full = false, at?: Element) {
  const url = new URL(to, location.origin), here = shown(), over = state()?.behind;
  for (const name of ['p', 'i']) if (here.searchParams.has(name) && !url.searchParams.has(name)) url.searchParams.set(name, here.searchParams.get(name)!);
  const whole = new URL(settled(url.pathname, url.search, kept) ?? text(url), location.origin), leaves = whole.pathname !== location.pathname, holding = find(whole.pathname)?.page === HOLDING;
  if (holding && !full && find(here.pathname)?.page !== HOLDING) return cover(whole, at);
  if (over || whole.href !== location.href) navigate(text(whole), { replace: holding && !!over, state: INSIDE });      // the page of a holding takes the place of its panel
  if (leaves || over && full) window.scrollTo(0, 0);
  window.dispatchEvent(new Event('vc-visit'));      // also when it is the address that is there already
}

// ----- a holding over a page -----
/** The page under the panel: the `id` of its entry, and its address now, as one may change its choices meanwhile. `from`: what was pressed to open the panel, or had the focus then. */
let under: { id: string; address: string } | undefined, from: Element | null = null, leaving = false;
/** Open a holding over the page that is there. Another one takes the place of the one that is open, so that one step back always closes the panel. */
function cover(to: URL, at?: Element) {
  const now = state();
  if (now?.behind) { from = at ?? from; if (to.pathname !== location.pathname) navigate(text(to), { replace: true, state: now }); return; }
  const id = now?.id ?? `${Date.now()}-${Math.random()}`, behind = location.pathname + location.search;
  from = at ?? document.activeElement;
  under = { id, address: behind };
  navigate(behind, { replace: true, state: { ...now, id } });
  navigate(text(to), { state: { ...INSIDE, behind, over: id } });
}
/** Back to the page under the panel. Its entry is the one before. The browser goes there a moment later: a second call before that would leave the page as well. */
export function uncover() { if (!leaving) { leaving = true; history.back(); } }
/** What the panel was opened from. */
export const opener = () => from;
function follow() {
  const now = state();
  leaving = false;
  if (under && now?.id === under.id && location.pathname + location.search !== under.address) navigate(under.address, { replace: true, state: now });      // the choices made while the panel was open
  under = now?.behind && now.over ? { id: now.over, address: now.behind } : undefined;
}

/** Another page in the place of this one, so that Back leads to where this one was opened from. */
export const instead = (to: string) => navigate(settled(to, location.search, kept) ?? to, { replace: true, state: history.state });
/** The page before this one, or `otherwise` when the app was opened here. */
export const back = (otherwise: string) => { if (state()?.inside) history.back(); else visit(otherwise); };
export const pickPortfolio = (p: string) => { store.set('last.portfolio', p); visit(text(changed('p', p))); };
/** Change one of the page's choices. It takes the place of the entry in the history, so Back never walks through clicks on a control. */
export function choose(name: Param, value: string) {
  const at = changed(name, value), whole = settled(at.pathname, at.search, kept)!, now = state();
  if (!now?.behind) return navigate(whole, { replace: true, state: now });
  if (now.over) under = { id: now.over, address: whole };
  navigate(location.pathname + location.search, { replace: true, state: { ...now, behind: whole } });
}
/** Open a group inside a grouping, or with '' go back to all of them. Unlike a choice it is a step that Back undoes, except while a holding is open over the page: then Back closes that. */
export const drill = (path: string) => { if (state()?.behind) choose('path', path); else visit(text(changed('path', path))); };
/** One of the page's choices, as the address has it, and how to change it. */
export function useChoice<T extends string = string>(name: Param): [T, (value: T) => void] {
  const { page, search } = usePlace(), choice = page?.choices[name];
  return [(choice ? chosen(choice, new URLSearchParams(search).get(name), kept) : '') as T, value => choose(name, value)];
}

/** A link inside the app. It takes the portfolio along, unless `to` has choices of its own, and opens without loading the app again. */
export function Link({ to, onClick, ...rest }: { to: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  const { p } = usePlace();
  return <a {...rest} href={to.includes('?') ? to : `${to}?p=${encodeURIComponent(p)}`} onClick={e => {
    onClick?.(e);
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;      // a new tab or window is the browser's business
    e.preventDefault();
    visit(e.currentTarget.href, false, e.currentTarget);
  }} />;
}
