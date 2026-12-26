// What is known of a company or a symbol from outside, asked for where it is shown: its quote (/api/watch) and its key figures, multiples, next
// earnings and headlines (/api/details). The watchlist and the view of a holding both use it. With it, how such figures are written.
import { useEffect, useRef, useState } from 'react';
import { SOON } from '../../data/client';
import { getJSON } from '../../data/json';
import { grouped } from '../../figures/format';

type Known = number | null;
/** One row of /api/watch. `ext`: the price before or after the hours of the exchange. */
export type Quote = {
  symbol: string; name: string; currency: string; decimals: number; last: Known; change: Known; pct: Known; year_low: number; year_high: number; from_high: Known;
  spark: number[]; spark_change: Known; ext: { price: number; pct: number; session: 'pre' | 'post' } | null;
};
export type Multiple = { name: string; now: number; low: number; high: number; quarters: number; label: string };
export type Headline = { title: string; publisher: string; link: string; t: Known };
/** /api/details. `symbol` is the company behind a Thai receipt; `currency` that of its shares, `reports_in` that of its accounts and of the estimates. `partial`: its figures could not be read. A field may be missing for what is no company. */
export type About = {
  symbol: string; partial?: true; name?: string; exchange?: string; market_cap?: Known; currency?: string; reports_in?: string; pe?: Known; forward_pe?: Known; ev_ebitda?: Known; growth?: Known; consensus?: string;
  earnings?: { t: number; eps: Known; revenue: Known } | null; valuation: Multiple[]; news: Headline[];
};

/** `at`: when `data` came. `failed`: the last time it could not be read, or not whole. `old`: so what is shown is the last good answer. */
export type Asked<T> = { data?: T; at: number; failed: boolean; old: boolean; asking: boolean; again: () => void };
type Read<T> = (answer: unknown) => { data?: T; whole: boolean };
const kept = new Map<string, { data: unknown; whole: boolean; at: number }>();      // for when it is opened again
const AGAIN = 5 * 60_000, LOOKED_AT = 60_000, TICK = 30_000;      // as in client.ts
const aboutOf = (symbol: string) => '/api/details?symbol=' + encodeURIComponent(symbol), aboutIn = (answer: unknown) => ({ data: answer as About, whole: !(answer as About).partial });

// The company that is likely to be chosen next is read before it is asked for: one at a time, and only so many a minute that were not chosen after all.
const MOST_AHEAD = 6, WAIT = 5000;      // companies, and ms after which one that is chosen no longer waits for the reading ahead of it
let ahead: { url: string; at: number; answer: Promise<unknown> } | undefined, then = '';      // the one that is on its way, and the symbol after it
let guesses: { url: string; at: number }[] = [];      // read ahead and not chosen yet
const going = new Set<string>();      // what was asked for because it is on screen
/** Not for a page that nobody looks at, not where a finger does the choosing, and not on a line that has to be spared. */
function spared() {
  const line = (navigator as { connection?: { saveData?: boolean; effectiveType: string; downlink: number } }).connection;
  return document.hidden || matchMedia('(hover: none)').matches || !!line && (!!line.saveData || /2g/.test(line.effectiveType) || line.downlink < 1);
}
export function expectAbout(symbol: string) {
  const url = aboutOf(symbol), now = Date.now();
  guesses = guesses.filter(guess => Math.abs(now - guess.at) < 60_000);
  if (kept.has(url) || going.has(url) || ahead?.url === url || guesses.length >= MOST_AHEAD || spared()) return;
  if (ahead && Math.abs(now - ahead.at) < 2 * WAIT) { then = symbol; return; }
  const mine = ahead = { url, at: now, answer: getJSON(url) };
  guesses.push(mine);
  mine.answer.then(answer => { const { data, whole } = aboutIn(answer); if (whole && !kept.has(url)) kept.set(url, { data, whole, at: Date.now() }); }, () => {}).finally(() => {
    if (ahead !== mine) return;
    const next = then;
    ahead = undefined;
    then = '';
    if (next) expectAbout(next);
  });
}
/** The answer to what is on screen: that of the reading ahead, while that is on its way. */
function answerTo(url: string): Promise<unknown> {
  guesses = guesses.filter(guess => guess.url !== url);
  if (ahead?.url === url && Math.abs(Date.now() - ahead.at) < WAIT) return ahead.answer.catch(() => getJSON(url));
  going.add(url);
  return getJSON(url).finally(() => { going.delete(url); });
}

/** Asks for it once it is on screen. `live`: and again after Refresh, when one comes back to the tab, every five minutes while it is visible, and soon after a request was lost. */
function useAsked<T>(url: string, read: Read<T>, live: boolean): Asked<T> {
  const [turn, setTurn] = useState(0), [got, setGot] = useState<{ url: string; turn: number; failed: boolean }>(), again = () => setTurn(n => n + 1), last = useRef({ asked: 0, lost: 0 });
  useEffect(() => {
    let here = true, timer: ReturnType<typeof setTimeout> | undefined;
    const mine = last.current;
    mine.asked = Date.now();
    const done = (failed: boolean) => { if (here) setGot({ url, turn, failed }); };
    answerTo(url).then(answer => {
      const { data, whole } = read(answer);
      if (data && (whole || !kept.get(url)?.whole)) kept.set(url, { data, whole, at: Date.now() });      // half an answer does not take the place of a whole one
      mine.lost = 0;
      done(!whole);
    }).catch(e => {
      done(true);
      if (here && live && e instanceof TypeError && mine.lost < SOON.length) timer = setTimeout(() => { mine.asked = 0; if (!document.hidden) again(); }, SOON[mine.lost++]);      // it never reached the server; a hidden tab asks when one comes back to it
    });
    return () => { here = false; clearTimeout(timer); };
  }, [url, turn, live]);
  useEffect(() => {
    if (!live) return;
    const look = (age: number) => { if (!document.hidden && Math.abs(Date.now() - Math.max(last.current.asked, kept.get(url)?.at ?? 0)) >= age) again(); }, back = () => { last.current.lost = 0; look(LOOKED_AT); };
    const timer = setInterval(() => look(AGAIN), TICK), left = new AbortController(), { signal } = left;
    window.addEventListener('vc-sheet', again, { signal }); window.addEventListener('focus', back, { signal }); document.addEventListener('visibilitychange', back, { signal });
    return () => { clearInterval(timer); left.abort(); };
  }, [live, url]);
  const now = got?.url === url ? got : undefined, known = kept.get(url), failed = !!now?.failed;
  return { data: known?.data as T | undefined, at: known?.at ?? 0, failed, old: failed && !!known?.whole, asking: now?.turn !== turn, again };
}
export const useQuote = (symbol: string) => useAsked<Quote>('/api/watch?symbols=' + encodeURIComponent(symbol), answer => { const row = (answer as Record<string, Quote | null>)[symbol] ?? undefined; return { data: row, whole: !!row }; }, true);
export const useAbout = (symbol: string, live = false) => useAsked<About>(aboutOf(symbol), aboutIn, live);

export const num = (v: number | null | undefined, d = 2) => v == null ? '–' : grouped(v, d, d);
export const signed = (v: number | null | undefined, d: number) => v == null ? '–' : `${v >= 0 ? '+' : '−'}${num(Math.abs(v), d)}`;
export const big = (v: number | null | undefined) => v == null ? '–' : v >= 1e12 ? (v / 1e12).toFixed(2) + 'T' : v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : String(Math.round(v));
/** How many decimals a price of it has. */
export const digits = (r: { decimals?: number | null }) => Math.min(4, r.decimals ?? 2);
/** Where a price sits between a low and a high, from 0 to 1. */
export const within = (v: number, low: number, high: number) => Math.max(0, Math.min(1, (v - low) / (high - low || 1)));
/** The points of a small line in a box of 300 by 66. */
export function trend(data: number[]) {
  const lo = Math.min(...data), hi = Math.max(...data);
  return data.map((v, i) => `${(i / (data.length - 1) * 300).toFixed(1)},${(62 - (v - lo) / (hi - lo || 1) * 56).toFixed(1)}`).join(' ');
}
export const ago = (t: number) => { const h = (Date.now() / 1000 - t) / 3600; return h < 1 ? 'just now' : h < 24 ? `${Math.floor(h)}h ago` : `${Math.floor(h / 24)}d ago`; };
