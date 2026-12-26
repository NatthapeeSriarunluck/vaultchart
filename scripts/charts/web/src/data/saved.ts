// The last good answers, kept in this browser so that the next visit shows figures at once (docs/vaultchart/spec.md, 7.6). Each has a key
// of its own, `vc.cache.<version>.<portfolio>.<currency>.<cost basis>.<indexes>`, or for the answer of one page
// `vc.cache.<version>.<its address>`, and holds the time it came and what the server said.
// client.ts reads them, keep.ts writes them; app/Controls.tsx and middleware.js see to it that none is left after signing out.

import type { PortfolioAnswer } from './api';

export const PREFIX = 'vc.cache.', SAID = ',"said":';
export type Copy = { text: string; data: unknown; at: number };
/** Why a figure is not in the copy of a page: it moves with prices (keep.ts). Until the new answer is here its place is kept, and no old value stands there. */
export const SOON = 'It is being read.';

/** Which build wrote a copy: the hash in the name of the entry file. It changes with every file of the app, so a copy is only ever read by the code that knows its shape. */
const version = () => /-([\w-]+)\.js$/.exec(document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src ?? '')?.[1] ?? 'dev';
/** The answers of single pages that are kept too, each without what moves with prices. No other leads to anything but a look back: not a plan, not Data health, the reviews, the memos or the journal. */
export const keepsCopy = (url: string) => /^.api.(lots|trades|grid|series|holding|decisions|year)\b/.test(url);
const WEEK = 7 * 86_400_000;      // an older answer of a single page is not worth showing, nor is one from a time that is still to come
/** What the answer to a request is kept under; undefined for a request whose answer is not kept. `/own/`: what a page itself keeps of how it was laid out, never what a memo says. */
export function keyOf(url: string) {
  const [route, query] = url.split('?'), q = new URLSearchParams(query), named = ['p', 'base', 'basis'].map(name => q.get(name));
  const name = route === '/api/attention' ? 'attention' : route === '/api/portfolio' && !named.includes(null) ? [...named, q.get('bm') ?? 'usual'].join('.') : keepsCopy(url) || url.startsWith('/own/') ? url : undefined;
  return name && `${PREFIX}${version()}.${name}`;
}
/** Whether it is what was asked for. Figures of another portfolio, currency or cost basis must never stand under this name. */
function fits(url: string, data: unknown) {
  if (!data || typeof data !== 'object') return false;
  const said = data as Record<string, unknown>;
  // Whatever was asked the answer must name as well, but for the indexes. The chart of a gain has no method.
  return [...new URLSearchParams(url.split('?')[1])].every(([asked, value]) => asked === 'bm' || said[NAMED[asked] ?? asked] === value || asked === 'm' && said.method === null);
}
/** What an answer calls by another name than the request for it. */
const NAMED: Record<string, string> = { p: 'portfolio', y: 'year', r: 'period', m: 'method' };
const parsed = (text: string): unknown => { try { return JSON.parse(text); } catch { return undefined; } };
export const copies = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter(name => name.startsWith(PREFIX));
/** The answer of a single page, by its address (keyOf). */
export const ofPage = (name: string) => name.includes('./');

/** What the main answer of the Total names: the day of the first trade, what is held and what was sold; no amounts. It goes along with a request while that answer is a copy or
 *  otherwise old, so that a server that has just started can read their prices while it reads the Sheet (`remembered` in __main__.py), and no figure is made from it.
 *  Nothing when a name in it could not stand in a header, which would keep the request from leaving, or when it is longer than the server takes. */
export function knownOf(data: unknown): string {
  const a = (data ?? {}) as Partial<PortfolioAnswer>, names = (rows?: { ticker: string }[]) => Array.isArray(rows) ? rows.map(r => r?.ticker).filter(t => t && /^[A-Za-z0-9.=^-]{1,24}$/.test(t)).join() : '';
  const text = [a.first_trade, names(a.holdings), names(a.closed)].join(';');
  return a.portfolio === 'Total' && text.length <= 2000 && /^[\d-]{10};.*\w/.test(text) ? text : '';
}

/** The copy for a request. One that cannot be read, or is for something else, is taken away. */
export function readCopy(url: string): Copy | undefined {
  const name = keyOf(url);
  if (!name) return;
  try {
    const value = localStorage.getItem(name);
    if (value === null) return;
    const copy = parsed(value) as { at?: unknown; said?: unknown } | undefined, age = Date.now() - Number(copy?.at);
    if (typeof copy?.at === 'number' && copy.at > 0 && (!ofPage(name) || age >= 0 && age < WEEK) && fits(url, copy.said)) return { text: value.slice(value.indexOf(SAID) + SAID.length, -1), data: copy.said, at: copy.at };
    localStorage.removeItem(name);
  } catch { /* this browser keeps nothing */ }
}

const remove = (which: (name: string) => boolean) => { try { copies().filter(which).forEach(name => localStorage.removeItem(name)); } catch { /* there is nothing */ } };
export const dropCopy = (url: string) => remove(name => name === keyOf(url));
/** What another build of the app wrote. */
export const dropOldCopies = () => remove(name => !name.startsWith(`${PREFIX}${version()}.`));
export const dropCopies = () => remove(() => true);
