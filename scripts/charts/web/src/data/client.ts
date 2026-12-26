// Asks the server for portfolio answers and keeps them by address, so a choice that was open before shows at once and two parts of
// a page that need the same answer make one request. What is on screen is asked for again when it is five minutes old, while the tab is
// visible, and when one comes back to the tab.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Answers } from './api';
import { dropCopies, dropCopy, readCopy, saveCopy } from './saved';

export type Route = keyof Answers;
export type Query = Record<string, string | number | undefined>;
/** stale: from before Refresh. saved: from an earlier visit (saved.ts). ended: the server wants one to sign in again. gone: there is no such portfolio. */
type Kept = { text: string; data?: unknown; error: string; at: number; stale?: boolean; saved?: boolean; ended?: boolean; gone?: boolean };

const AGAIN = 5 * 60_000, LOOKED_AT = 60_000, TICK = 30_000;      // how old an answer may be on screen, and when one comes to it; how often that is checked
const NOTHING: Kept = { text: '', error: '', at: 0 }, ENDED = 'Your sign-in has ended.';
let refreshed = 0, endings = 0;            // how often Refresh was pressed, and how often the sign-in ended
/** `wanted`: what `prepare` is still to fetch. */
const wanted = new Set<string>(), kept = new Map<string, Kept>(), asking = new Map<string, Promise<void>>(), onScreen = new Map<string, number>(), listeners = new Set<() => void>();
const changed = () => listeners.forEach(tell => tell());
const idle = window.requestIdleCallback ?? ((work: () => void) => setTimeout(work, 200));

const address = (route: Route, q: Query) =>
  route + '?' + new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]));

async function read(url: string): Promise<Kept> {
  const failed = (error: string): Kept => ({ ...kept.get(url) ?? NOTHING, error, ended: false });      // the last answer stays with its own time, and the reason it is old
  try {
    const response = await fetch(url), text = await response.text(), { status } = response, before = kept.get(url);
    if (text && text === before?.text) return { ...before, error: '', at: Date.now(), saved: false };          // the same object, so nothing is drawn again
    let data;
    try { data = JSON.parse(text); } catch { /* it is said below */ }
    if (status === 401) return { ...NOTHING, error: data?.error ?? ENDED, ended: true };
    if (!data) return failed(`The server gave no answer (${status}).`);
    if (status === 404 && data.error) { dropCopy(url); return { ...NOTHING, error: data.error, gone: true }; }      // there is no such portfolio, or not any more
    return data.error ? failed(data.error) : { text, data, error: '', at: Date.now() };
  } catch { return failed('The server could not be reached.'); }
}
function ask(url: string): Promise<void> {
  const running = asking.get(url);
  if (running) return running;
  const since = refreshed, ending = endings;
  const work = read(url).then(answer => {
    asking.delete(url);
    if (answer.ended) return end(answer.error);
    if (ending !== endings) return;             // it left before the sign-in ended
    const late = since !== refreshed;           // it left before Refresh, so it may bring what was there before
    if (answer.data || onScreen.has(url)) kept.set(url, { ...answer, stale: late });      // that something could not be fetched ahead is no news to anyone
    changed();
    if (late && onScreen.has(url)) return ask(url);
  });
  asking.set(url, work);
  return work;
}
const old = (url: string, age = LOOKED_AT) => { const k = kept.get(url); return !k || !!k.error || !!k.stale || !!k.saved || Math.abs(Date.now() - k.at) >= age; };      // a clock that was set back counts too
/** Ask again for what is on screen and too old. What could not be read counts as too old. */
const look = (age?: number) => { if (!document.hidden) for (const url of onScreen.keys()) if (old(url, age)) ask(url); };
setInterval(() => { if (![...onScreen.keys()].some(url => kept.get(url)?.ended)) look(AGAIN); }, TICK);
document.addEventListener('visibilitychange', () => look());
window.addEventListener('focus', () => look());      // from another window beside this one, or after signing in again elsewhere

/** The sign-in has ended: nothing of the owner's stays on screen, in memory or among the copies in this browser. */
function end(error: string) {
  endings++;
  dropCopies();
  kept.clear();
  wanted.clear();
  for (const url of onScreen.keys()) kept.set(url, { ...NOTHING, error, ended: true });
  changed();
}
const windows = new BroadcastChannel('vc-sign-in');
windows.onmessage = () => end(ENDED);
/** To be called when one signs out, before the way there: also the other windows of the app then show nothing. */
export function signOut() { end(ENDED); windows.postMessage('ended'); }

/** Ask again for everything on screen; what is not on screen is asked for when it is next shown. A request already on its way
 *  may bring what was there before, so its answer counts as old and the question is put once more. */
export async function refresh() {
  refreshed++;
  for (const k of kept.values()) k.stale = true;
  await Promise.all([...onScreen.keys()].map(ask));
}
/** Ask again for what is on screen and could not be read. */
export async function retry() { await Promise.all([...onScreen.keys()].filter(url => kept.get(url)?.error).map(ask)); }

let fetching = false;
/** Fetch an answer that is likely to be wanted next: one after another, each when the browser has nothing better to do. */
export function prepare(route: Route, q: Query) {
  const url = address(route, q);
  if (kept.has(url)) return;
  wanted.add(url);
  fetchNext();
}
function fetchNext() {
  if (fetching || !wanted.size) return;
  fetching = true;
  idle(async () => {
    const [url] = wanted;
    wanted.delete(url);
    if (url && !kept.has(url)) await ask(url);
    fetching = false;
    fetchNext();
  });
}

/** The page is about to show another portfolio, currency or cost basis: ask now, under the new choice, for everything on screen.
 *  Not for a plan: the amounts and targets typed into it belong to one currency and one portfolio. */
export function turn(choice: Query) {
  for (const url of wanted) { const q = new URLSearchParams(url.split('?')[1]); if (q.get('base') !== choice.base || q.get('basis') !== choice.basis) wanted.delete(url); }      // no longer likely
  for (const url of [...onScreen.keys()]) {
    const [route, query] = url.split('?'), q = new URLSearchParams(query);
    if (!q.has('p') || route.startsWith('/api/plan/')) continue;
    for (const [k, v] of Object.entries(choice)) q.set(k, String(v));
    if (old(`${route}?${q}`)) ask(`${route}?${q}`);
  }
}

const listen = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
const opened = new Set<string>();
/** What there is for a request. With `copies` on that may be the copy of an earlier visit, which is looked for once. */
function find(url: string, copies: boolean) {
  if (copies && !kept.has(url) && !opened.has(url)) { const copy = readCopy(url); opened.add(url); if (copy) kept.set(url, { ...copy, error: '', saved: true }); }
  return kept.get(url) ?? NOTHING;
}
function useKept<R extends Route>(route: R, q: Query | null, copies: boolean) {
  const url = q && address(route, q), found = useSyncExternalStore(listen, () => url ? find(url, copies) : NOTHING), last = useRef(NOTHING);
  const now = found.saved && !copies ? { ...NOTHING, error: found.error } : found;      // who does not ask for a copy does not get one
  useEffect(() => {
    if (!url) return;
    onScreen.set(url, (onScreen.get(url) ?? 0) + 1);
    if (old(url)) ask(url);
    return () => { const n = onScreen.get(url)! - 1; if (n) onScreen.set(url, n); else onScreen.delete(url); };
  }, [url]);
  useEffect(() => { if (now.data || now.ended) last.current = now; });      // once the sign-in has ended there is nothing to go back to
  useEffect(() => {
    if (copies && url && found.data && !found.saved && !found.stale && !found.error) idle(() => { if (kept.get(url) === found) saveCopy(url, found.text, found.at); });
  }, [copies, url, found]);
  const keeps = copies && !now.ended && !now.gone, shown = now.data || now.error && !keeps ? now : last.current;
  return { data: shown.data as Answers[R] | undefined, at: shown.at, saved: !!shown.saved, error: now.error, ended: !!now.ended, gone: !!now.gone, waiting: !!url && !now.error && (!now.data || !!now.saved) };
}
/** The answer to a request (none when `q` is null). `gone`: the server knows no such thing. While a new one is on its way the previous answer stays, with `waiting` on.
 *  `at` is when what is given came. After a failure it is still the last good one to this request, with the reason in `error`. */
export const useAnswer = <R extends Route>(route: R, q: Query | null) => useKept(route, q, false);
/** The same, and until the first answer is here the copy of an earlier visit, with `saved` on. When a new request fails, the answer to the one before
 *  stays as well. Only for a place that says what its figures are of and how old they are (`at`). */
export const useSavedAnswer = <R extends '/api/portfolio' | '/api/attention'>(route: R, q: Query) => useKept(route, q, true);
