// What the watchlist asks the server for: what is held now, and the quotes of the list that is open. The last answers are kept, so that the page is as tall
// as it was left when it is opened again, and Back finds its place.
import { useCallback, useEffect, useRef, useState } from 'react';
import { getJSON } from '../../data/json';
import type { Asked, Quote } from '../holding/CompanyData';

type Known = number | null;
/** A row of /api/watch with what only a list shows. `prev`: the close before. `changes`: of the price, by period. A fund has one price a day, so it has no open, high, low or volume. */
export type Watched = Quote & { prev: Known; open: Known; high: Known; low: Known; volume: Known; avg_volume: Known; changes: Partial<Record<string, Known>> };
/** `asked`: the server has answered for it. When it then has no quote, nobody knows the symbol. */
export type Row = { symbol: string; q?: Watched; asked: boolean };

const AGAIN = 5 * 60_000, MOST = 60, FIRST = 12;      // ms, how many symbols the server answers for at once, and how many of those it reads side by side (/api/watch in __main__.py)
export const batches = (symbols: readonly string[]) => Array.from({ length: Math.ceil(symbols.length / MOST) }, (_, i) => symbols.slice(i * MOST, (i + 1) * MOST));
const words = (e: unknown) => e instanceof Error ? e.message : String(e);

/** `saved`: from an earlier visit. */
type Held = { tickers: readonly string[]; at: number; saved?: boolean };
let lastHeld: Held | undefined;
/** The tickers held now, asked for again after Refresh. An answer that was asked for before that does not take the place of the newer one.
 *  Until the first one is here, which takes the server a reading of the Sheet and of every price, it is what was known last: from when this page was open before or, if that is newer,
 *  from `main`, the main answer of the Total. */
export function useHeld(main?: Held) {
  const [{ held, failed, asking }, set] = useState<{ held?: Held; failed: boolean; asking: boolean }>({ failed: false, asking: true }), turn = useRef(0);
  const again = useCallback(() => {
    const mine = ++turn.current;
    set(now => ({ ...now, asking: true }));
    getJSON('/api/holdings').then((answer: { positions: { ticker: string }[] }) => {
      if (mine === turn.current) set({ held: lastHeld = { tickers: answer.positions.map(p => p.ticker), at: Date.now() }, failed: false, asking: false });
    }).catch(() => { if (mine === turn.current) set(now => ({ ...now, failed: true, asking: false })); });
  }, []);
  useEffect(() => { again(); window.addEventListener('vc-sheet', again); return () => window.removeEventListener('vc-sheet', again); }, [again]);
  const known = held ?? (main && main.at > (lastHeld?.at ?? 0) ? main : lastHeld);
  return { held: known?.tickers, at: known?.at ?? 0, saved: !!known?.saved, failed, asking, again };
}

const kept = new Map<string, { q?: Watched; at: number }>();
/** The quotes of a list. They are read again every five minutes, after Refresh and when the window gets the focus back, but not while it is hidden.
 *  `at`: when the oldest of them came. `error`: why the last reading failed.
 *  `topFirst`: the rows keep their places as they fill, so when nothing is known yet of a long list, the first rows are asked for before the rest and do not wait for it. `partly`: they are here, and the rest is on its way. */
export function useQuotes(symbols: readonly string[], topFirst = false) {
  const key = symbols.join(), [turn, setTurn] = useState(0), [done, setDone] = useState<{ key: string; turn: number; error: string }>(), [partly, setPartly] = useState(false), top = useRef(topFirst);
  useEffect(() => { top.current = topFirst; });
  useEffect(() => {
    let here = true, busy = false;
    const load = async () => {
      if (busy || document.hidden || !key) return;
      busy = true;
      const ask = (wanted: string[]) => Promise.all(batches(wanted).map(some => getJSON('/api/watch?symbols=' + encodeURIComponent(some.join())).then((answer: Record<string, Watched | null>) => {
        for (const s of some) if (answer[s] || !kept.get(s)?.q) kept.set(s, { q: answer[s] ?? undefined, at: Date.now() });      // a quote that is missing this once does not take the last one away
      }).catch(words))).then(errors => errors.find(Boolean) ?? '');
      const all = key.split(','), first = top.current && all.length > FIRST && !all.some(s => kept.has(s)) ? FIRST : 0;
      let error = first ? await ask(all.slice(0, first)) : '';
      if (first && here && !error) setPartly(true);
      if (here && !error) error = await ask(all.slice(first));
      busy = false;
      if (here) { setDone({ key, turn, error }); setPartly(false); }
    };
    const read = () => { void load(); }, timer = setInterval(read, AGAIN), left = new AbortController(), { signal } = left;
    read();
    window.addEventListener('focus', read, { signal }); window.addEventListener('vc-sheet', read, { signal }); document.addEventListener('visibilitychange', read, { signal });
    return () => { here = false; clearInterval(timer); left.abort(); };
  }, [key, turn]);
  const error = done?.key === key ? done.error : '', times = symbols.flatMap(s => { const known = kept.get(s); return known?.q ? [known.at] : []; });
  return { rows: symbols.map((symbol): Row => ({ symbol, q: kept.get(symbol)?.q, asked: kept.has(symbol) })), partly: partly && symbols.some(s => !kept.has(s)), at: times.length ? Math.min(...times) : 0, error, asking: !!key && (done?.key !== key || done.turn !== turn), again: () => setTurn(turn + 1) };
}
/** The quote of one row, as the parts about a company take it. */
export const askedFor = ({ q, asked }: Row, { at, error, asking, again }: Omit<ReturnType<typeof useQuotes>, 'rows' | 'partly'>): Asked<Quote> => ({ data: q, at, failed: !!error || asked && !q, old: !!error && !!q, asking, again });
