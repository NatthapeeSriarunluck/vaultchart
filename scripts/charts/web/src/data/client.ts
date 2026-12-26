// Asks the server for portfolio answers and keeps them by address, so a choice that was open before shows at once and two parts of
// a page that need the same answer make one request. What is on screen is asked for again when it is five minutes old, while the tab is
// visible, and when one comes back to the tab; what was lost on the way is asked for again sooner.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Answers } from './api';
import { dropCopies, dropCopy, keepsCopy, knownOf, readCopy } from './saved';

export type Route = keyof Answers;
export type Query = Record<string, string | number | undefined>;
/** stale: from before Refresh. saved: from an earlier visit (saved.ts). ended: the server wants one to sign in again. gone: there is no such portfolio. */
type Kept = { text: string; data?: unknown; error: string; at: number; stale?: boolean; saved?: boolean; ended?: boolean; gone?: boolean };

const AGAIN = 5 * 60_000, LOOKED_AT = 60_000, TICK = 30_000;      // how old an answer may be on screen, and when one comes to it; how often that is checked
const RENEWS = 1000;      // how long after a page made from prices older than that a new reading begins: its other parts, and a quick next click, then need not wait for it
/** How long the server may be silent before the page says so and asks once more: the first answer after a pause takes up to half a minute on a slow line. */
export const SILENT = 45_000;
/** What is said then. Nothing has failed yet, so where words for a failure stand around it, others are used. */
export const SLOW = 'Still waiting for the server.';
/** The network is often not there at once when a laptop or a phone wakes up, so what was lost is asked for again after these; then at every tick, as what the server itself refused is from the start. */
export const SOON = [1000, 3000, 9000];
const NOTHING: Kept = { text: '', error: '', at: 0 }, ENDED = 'Your sign-in has ended.', UNREACHED = 'The server could not be reached.';
let refreshed = 0;            // how often Refresh was pressed
/** A request on its way. `done`: it was answered or stopped, or has been silent for too long. */
type Asked = { stop: AbortController; silent?: boolean; done?: Promise<void> };
/** `wanted`: what `prepare` is still to fetch. `asking`: the requests on their way to an address, the older one first; never more than two. */
const wanted = new Set<string>(), kept = new Map<string, Kept>(), asking = new Map<string, Asked[]>(), onScreen = new Map<string, number>(), listeners = new Set<() => void>();
/** `aged`: what is older than anything in a tab that stays open, until its new answer is here. `lost`: how often in a row it was asked for again soon. */
const aged = new Set<string>(), lost = new Map<string, number>();
const changed = () => listeners.forEach(tell => tell());
const idle = window.requestIdleCallback ?? ((work: () => void) => setTimeout(work, 200));

const address = (route: Route, q: Query) =>
  route + '?' + new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]));

/** When the main answer came whose prices are the newest here, also while a newer one is on its way; 0 when there is none, or when it must not be leaned on any more. */
let priced = 0;
const recent = () => Date.now() - priced < LOOKED_AT;
const main = (url: string) => url.startsWith('/api/portfolio?');
/** The same for an answer that may be made from those prices too: the server then need not read them all again first, and the two agree. That goes for what stands
 *  beside a main answer, and for the main answer to another choice, which takes its place. 0 when they are older than they may be in a tab that stays open.
 *  Of prices that are over a minute old the page then stands there at once, and all that is on screen is asked for again (`renew`). */
const beside = (url: string) => { const age = Date.now() - priced; return age > 0 && age < AGAIN + 2 * TICK && !url.startsWith('/api/attention?') ? priced : 0; };
/** The last answer stays with its own time, and the reason it is old. */
const failed = (url: string, error: string): Kept => ({ ...kept.get(url) ?? NOTHING, error, ended: false });
/** For a server that may have just started: which prices the figures here are made from, while they are a copy or otherwise old (knownOf in saved.ts). */
function known(): Record<string, string> {
  for (const [url, { data }] of kept) { const text = url.startsWith('/api/portfolio?') && old(url) && knownOf(data); if (text) return { 'X-Known': text }; }
  return {};
}
/** `silent` is called when nothing has come for SILENT ms; after `most` ms of that it is given up. */
async function read(url: string, from: number, stop: AbortController, most: number, silent: () => void): Promise<Kept> {
  const came = () => from || Date.now();      // it counts as old as the prices in it, however often one is made after another, so all are asked for again together
  let timers: ReturnType<typeof setTimeout>[] = [], text = '';
  const wait = () => { timers.forEach(clearTimeout); timers = [setTimeout(silent, SILENT), setTimeout(() => stop.abort(), most)]; };
  try {
    wait();
    const response = await fetch(url, { signal: stop.signal, cache: 'no-store', headers: { ...known(), ...from && { 'X-Beside': String(Math.floor((Date.now() - from) / 1000)) } } }), { status } = response, body = response.body!.pipeThrough(new TextDecoderStream()).getReader();      // without `no-store` Chrome holds a second request back for 20 s, to see whether the first brings something for its cache
    for (let part; !(part = await body.read()).done; text += part.value) wait();      // a long answer on a slow line is not silence
    const before = kept.get(url);
    if (text && text === before?.text) return { ...before, error: '', at: came(), saved: false };          // the same object, so nothing is drawn again
    let data;
    try { data = JSON.parse(text); } catch { /* it is said below */ }
    if (status === 401) return { ...NOTHING, error: data?.error ?? ENDED, ended: true };
    if (!data) return failed(url, `The server gave no answer (${status}).`);
    if (status === 404 && data.error) { dropCopy(url); return { ...NOTHING, error: data.error, gone: true }; }      // there is no such portfolio, or not any more
    return data.error ? failed(url, data.error) : { text, data, error: '', at: came() };
  } catch { return failed(url, UNREACHED); } finally { timers.forEach(clearTimeout); }
}
/** Parts that need the same answer share one request. When that has been silent for too long, or with `anew`, there is a second one beside it: the server may still be at work on
 *  the first, and to begin again each time might never end. Of two, `anew` replaces the second. The first good answer settles it and stops the other, so nothing older can come after it. */
function ask(url: string, anew = false, from = beside(url)): Promise<void> {
  const before = kept.get(url), on = asking.get(url) ?? [], last = on.at(-1);
  if (before?.data && !before.error && !before.saved && Date.now() - before.at > AGAIN + 2 * TICK) { aged.add(url); changed(); }
  if (last && !anew && (on[1] || !last.silent)) return last.done!;
  if (on[1]) on.pop()!.stop.abort();
  const since = refreshed, older = from > 0 && !recent(), me: Asked = { stop: new AbortController() };
  asking.set(url, on);
  on.push(me);
  const put = (answer: Kept) => {
    aged.delete(url);
    if (!answer.error) lost.delete(url);
    if (main(url) && (answer.error || since !== refreshed)) priced = 0; else if (main(url) && !from) priced = answer.at;      // one made from older prices, which may come after newer ones, does not take their place
    if (answer.data || onScreen.has(url)) kept.set(url, { ...answer, stale: since !== refreshed });      // that something could not be fetched ahead is no news to anyone
    changed();
    if (main(url) && (held || renewing && !from)) renewNow();
    else if (older && onScreen.has(url)) if (priced > from) renewNow(); else renew();      // it came after the new prices
  };
  return me.done = new Promise<void>(done => {
    read(url, from, me.stop, on[1] ? 2 * 60_000 : AGAIN, () => {      // what is given up is asked for again at the next tick
      me.silent = true;
      if (on.at(-1) === me) {
        put(failed(url, SLOW));
        if (onScreen.has(url) && !document.hidden) ask(url, false, from);
      }
      done();
    }).then(answer => {
      const quiet = me.stop.signal.aborted, i = on.indexOf(me), newer = on[i + 1], late = since !== refreshed;      // quiet: it was given up after minutes of silence, and waits for the tick; late: it left before Refresh, so it may bring what was there before
      if (i < 0) return;            // it was stopped, or the sign-in has ended
      if (answer.ended) return end(answer.error);
      for (const settled of answer.error ? on.splice(i, 1) : on.splice(0, late ? i + 1 : 2)) settled.stop.abort();
      if (answer.error && newer) return;
      put(answer);
      if (answer.error === UNREACHED && !quiet && !renewing && onScreen.has(url)) soon(url);      // a renewal asks for it as soon
      if (late && onScreen.has(url)) return ask(url);
    }).finally(done);
  });
}
/** Not for a hidden tab: it asks when one comes back to it. */
function soon(url: string) {
  const n = lost.get(url) ?? 0;
  lost.set(url, n + 1);
  if (n < SOON.length) setTimeout(() => { if (!document.hidden && onScreen.has(url) && kept.get(url)?.error === UNREACHED) ask(url); }, SOON[n]);
}
const old = (url: string, age = LOOKED_AT) => { const k = kept.get(url); return !k || !!k.error || !!k.stale || !!k.saved || Math.abs(Date.now() - k.at) >= age; };      // a clock that was set back counts too
/** Ask again for what is on screen and too old. What could not be read counts as too old. */
const look = (age?: number) => {
  const due = document.hidden ? [] : [...onScreen.keys()].filter(url => old(url, age));
  if (recent() && due.some(main)) priced = 0;
  for (const url of due) ask(url, false, recent() ? beside(url) : 0);      // so what is asked for again is never made from older prices, and leads to no further renewal. Another page may be until they are here
};
/** The same by itself, so not once the sign-in has ended. */
const lookUnasked = (age?: number) => { if (![...onScreen.keys()].some(url => kept.get(url)?.ended)) look(age); };
/** `held`: a renewal waits for the main answer that is on its way, so that a quick walk over many pages does not leave a request of each waiting for the same prices. */
let renewing: ReturnType<typeof setTimeout> | undefined, held = false;
/** Something on screen was made from prices over a minute old, or could not be. Whatever became of it, all that is too old is asked for again, once for all that came meanwhile:
 *  after a second, or as soon as a main answer brings new prices. */
const renew = () => { renewing ??= setTimeout(renewNow, RENEWS); };
function renewNow() {
  clearTimeout(renewing);
  renewing = undefined;
  held = [...asking].some(([url, on]) => main(url) && on.length);
  if (!held) lookUnasked();
}
setInterval(() => lookUnasked(AGAIN), TICK);
const back = () => { lost.clear(); look(); };
document.addEventListener('visibilitychange', back);
for (const comes of ['focus', 'online']) window.addEventListener(comes, back);      // from another window beside this one, or after signing in again elsewhere; or the network is back

/** The sign-in has ended: nothing of the owner's stays on screen, in memory or among the copies in this browser. */
function end(error: string) {
  for (const on of asking.values()) for (const { stop } of on.splice(0)) stop.abort();
  priced = 0;
  dropCopies();
  kept.clear();
  wanted.clear();
  aged.clear();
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
  priced = 0;
  for (const k of kept.values()) k.stale = true;
  await Promise.all([...onScreen.keys()].map(url => ask(url, true)));
}
/** Ask again for what is on screen and could not be read. */
export async function retry() { await Promise.all([...onScreen.keys()].filter(url => kept.get(url)?.error).map(url => ask(url, true))); }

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
 *  Not for a plan: the amounts and targets typed into it belong to one currency and one portfolio.
 *  `ahead`: the control for it was opened, so the choice is likely and nothing that was to be fetched is given up. */
export function turn(choice: Query, ahead = false) {
  if (!ahead) for (const url of wanted) { const q = new URLSearchParams(url.split('?')[1]); if (q.get('base') !== choice.base || q.get('basis') !== choice.basis) wanted.delete(url); }      // no longer likely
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
function useKept<R extends Route>(route: R, q: Query | null, copies: boolean, stays = false) {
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
    if (copies && url && found.data && !found.saved && !found.stale && !found.error) setTimeout(() => idle(() => import('./keep').then(({ saveCopy }) => { if (kept.get(url) === found) saveCopy(url, found.text, found.at); }, () => {})), 500);      // not before the first figures are drawn
  }, [copies, url, found]);
  const keeps = stays && !now.ended && !now.gone, shown = now.data || now.error && !keeps ? now : last.current;
  return { data: shown.data as Answers[R] | undefined, at: shown.at, saved: !!shown.saved, error: now.error, ended: !!now.ended, gone: !!now.gone, waiting: !!url && !now.error && (!now.data || !!now.saved) };
}
/** When the oldest figures on screen came of those that are from before one was away, until the new ones are here or could not be read; 0 when there are none. */
export const useAged = () => useSyncExternalStore(listen, () => [...aged].reduce((first, url) => onScreen.has(url) ? Math.min(first || Infinity, kept.get(url)!.at) : first, 0));
/** The answer to a request (none when `q` is null). `gone`: the server knows no such thing. While a new one is on its way the previous answer stays, with `waiting` on.
 *  Of some routes (saved.ts) the copy of an earlier visit is given meanwhile, with `saved` on and without what moves with prices; the place that shows it says so (ds/Old.tsx). `at` is when what is given came. After a failure it is still the last good one to this request, with the reason in `error`. */
export const useAnswer = <R extends Route>(route: R, q: Query | null) => useKept(route, q, keepsCopy(route));
/** The same, and until the first answer is here the copy of an earlier visit, with `saved` on. When a new request fails, the answer to the one before
 *  stays as well. Only for a place that says what its figures are of and how old they are (`at`). */
export const useSavedAnswer = <R extends '/api/portfolio' | '/api/attention'>(route: R, q: Query) => useKept(route, q, true, true);
