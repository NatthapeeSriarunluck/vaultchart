// The last good answers, kept in this browser so that the next visit shows figures at once (docs/vaultchart/spec.md, 7.6). Each has a key
// of its own, `vc.cache.<version>.<portfolio>.<currency>.<cost basis>.<indexes>`, and holds the time it came and what the server said.
// The same storage has the only copy of the owner's drawings, so the copies give way: they stay under MOST and always leave ROOM free.
// client.ts reads and writes them; app/Controls.tsx and middleware.js see to it that none is left after signing out.

const PREFIX = 'vc.cache.', MOST = 2_000_000, ROOM = 250_000;      // characters. Browsers allow about 5 million for a site, Safari half of that
const SAID = ',"said":';
export type Copy = { text: string; data: unknown; at: number };

/** Which build wrote a copy: the hash in the name of the entry file. It changes with every file of the app, so a copy is only ever read by the code that knows its shape. */
const version = () => /-([\w-]+)\.js$/.exec(document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src ?? '')?.[1] ?? 'dev';
/** What the answer to a request is kept under; undefined for a request whose answer is not kept. */
function keyOf(url: string) {
  const [route, query] = url.split('?'), q = new URLSearchParams(query), named = ['p', 'base', 'basis'].map(name => q.get(name));
  const name = route === '/api/attention' ? 'attention' : route === '/api/portfolio' && !named.includes(null) ? [...named, q.get('bm') ?? 'usual'].join('.') : undefined;
  return name && `${PREFIX}${version()}.${name}`;
}
/** Whether it is what was asked for. Figures of another portfolio, currency or cost basis must never stand under this name. */
function fits(url: string, data: unknown) {
  if (!data || typeof data !== 'object') return false;
  if (!url.startsWith('/api/portfolio?')) return true;
  const q = new URLSearchParams(url.split('?')[1]), said = data as Record<string, unknown>;
  return said.portfolio === q.get('p') && said.base === q.get('base') && said.basis === q.get('basis');
}
const parsed = (text: string): unknown => { try { return JSON.parse(text); } catch { return undefined; } };
const copies = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter(name => name.startsWith(PREFIX));

/** The copy for a request. One that cannot be read, or is for something else, is taken away. */
export function readCopy(url: string): Copy | undefined {
  const name = keyOf(url);
  if (!name) return;
  try {
    const value = localStorage.getItem(name);
    if (value === null) return;
    const copy = parsed(value) as { at?: unknown; said?: unknown } | undefined;
    if (typeof copy?.at === 'number' && copy.at > 0 && fits(url, copy.said)) return { text: value.slice(value.indexOf(SAID) + SAID.length, -1), data: copy.said, at: copy.at };
    localStorage.removeItem(name);
  } catch { /* this browser keeps nothing */ }
}

/** Puts it there, if that still leaves room for a new drawing. */
function put(name: string, value: string) {
  const room = PREFIX + 'room';
  try { localStorage.setItem(name, value); localStorage.setItem(room, ' '.repeat(ROOM)); return true; } catch { return false; } finally { localStorage.removeItem(room); }
}
/** Keeps an answer in place of the one before it. The oldest copies of others go when there is no room; when there is none without them either, this one is not kept. */
export function saveCopy(url: string, text: string, at: number) {
  const name = keyOf(url), value = `{"at":${at}${SAID}${text}}`;      // JSON like everything the app keeps, without writing the answer out anew
  if (!name) return;
  try {
    if (value.length > MOST) return localStorage.removeItem(name);
    const others = copies().filter(other => other !== name).map(name => { const value = localStorage.getItem(name)!; return { name, at: Number(/^{"at":(\d+),/.exec(value)?.[1] ?? 0), size: value.length }; }).sort((a, b) => b.at - a.at);
    const drop = () => localStorage.removeItem(others.pop()!.name);
    while (value.length + others.reduce((sum, o) => sum + o.size, 0) > MOST) drop();
    while (!put(name, value)) { if (!others.length) return localStorage.removeItem(name); drop(); }
  } catch { /* this browser keeps nothing */ }
}

const remove = (which: (name: string) => boolean) => { try { copies().filter(which).forEach(name => localStorage.removeItem(name)); } catch { /* there is nothing */ } };
export const dropCopy = (url: string) => remove(name => name === keyOf(url));
/** What another build of the app wrote. */
export const dropOldCopies = () => remove(name => !name.startsWith(`${PREFIX}${version()}.`));
export const dropCopies = () => remove(() => true);
