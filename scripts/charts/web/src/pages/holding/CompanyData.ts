// What is known of a company or a symbol from outside, asked for where it is shown: its quote (/api/watch) and its key figures, multiples, next
// earnings and headlines (/api/details). The watchlist and the view of a holding both use it. With it, how such figures are written.
import { useEffect, useState } from 'react';
import { getJSON } from '../../data/json';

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
const AGAIN = 5 * 60_000;
/** Asks for it once it is on screen. `live`: and again after Refresh, and every five minutes while the tab is visible. */
function useAsked<T>(url: string, read: Read<T>, live: boolean): Asked<T> {
  const [turn, setTurn] = useState(0), [got, setGot] = useState<{ url: string; turn: number; failed: boolean }>(), again = () => setTurn(n => n + 1);
  useEffect(() => {
    let here = true;
    const done = (failed: boolean) => { if (here) setGot({ url, turn, failed }); };
    getJSON(url).then(answer => {
      const { data, whole } = read(answer);
      if (data && (whole || !kept.get(url)?.whole)) kept.set(url, { data, whole, at: Date.now() });      // half an answer does not take the place of a whole one
      done(!whole);
    }).catch(() => done(true));
    return () => { here = false; };
  }, [url, turn]);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => { if (!document.hidden) again(); }, AGAIN);
    window.addEventListener('vc-sheet', again);
    return () => { clearInterval(timer); window.removeEventListener('vc-sheet', again); };
  }, [live]);
  const now = got?.url === url ? got : undefined, last = kept.get(url), failed = !!now?.failed;
  return { data: last?.data as T | undefined, at: last?.at ?? 0, failed, old: failed && !!last?.whole, asking: now?.turn !== turn, again };
}
export const useQuote = (symbol: string) => useAsked<Quote>('/api/watch?symbols=' + encodeURIComponent(symbol), answer => { const row = (answer as Record<string, Quote | null>)[symbol] ?? undefined; return { data: row, whole: !!row }; }, true);
export const useAbout = (symbol: string, live = false) => useAsked<About>('/api/details?symbol=' + encodeURIComponent(symbol), answer => ({ data: answer as About, whole: !(answer as About).partial }), live);

export const num = (v: number | null | undefined, d = 2) => v == null ? '–' : v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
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
