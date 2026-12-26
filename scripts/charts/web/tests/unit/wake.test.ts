// Coming back to the app after a while (docs/vaultchart/spec.md, 7.6): figures say how old they are, what was lost is asked for again soon but never on and on, what
// stands beside the figures is asked for again as well, and when the app may load itself again.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

// ----- React without a page: one component at a time, whose hooks keep their place and whose effects run after it -----
type Slot = { value?: unknown; deps?: readonly unknown[]; undo?: (() => void) | void };
const r = vi.hoisted(() => ({ slots: [] as unknown[], at: 0, after: [] as (() => void)[], again: () => {} }));
vi.mock('react', () => {
  const slot = () => (r.slots[r.at++] ??= {}) as Slot, same = (a?: readonly unknown[], b?: readonly unknown[]) => !!a && !!b && a.every((x, i) => Object.is(x, b[i]));
  return {
    useRef: (first: unknown) => slot().value ??= { current: first },
    useState: (first: unknown) => { const s = slot(); if (!('value' in s)) s.value = first; return [s.value, (to: unknown) => { s.value = typeof to === 'function' ? to(s.value) : to; r.again(); }]; },
    useSyncExternalStore: (listen: (tell: () => void) => () => void, now: () => unknown) => { slot().value ??= listen(() => r.again()); return now(); },
    useMemo: (make: () => unknown) => make(),
    useEffect: (does: () => (() => void) | void, deps?: readonly unknown[]) => { const s = slot(); if (!same(s.deps, deps)) r.after.push(() => { s.undo?.(); s.deps = deps; s.undo = does(); }); },
  };
});
/** Draws it now and each time something it uses has changed. */
function draw<T>(component: () => T) {
  const shown = { now: undefined as T, close: () => { r.again = () => {}; for (const s of r.slots as Slot[]) s.undo?.(); } };
  let due = false;
  const once = () => { due = false; r.at = 0; shown.now = component(); for (const does of r.after.splice(0)) does(); };
  r.slots = [];
  r.again = () => { if (!due) { due = true; queueMicrotask(() => { if (due) once(); }); } };
  once();
  return shown;
}

const NOW = 1_800_000_000_000, MIN = 60_000;
let page: EventTarget & { hidden: boolean }, frame: EventTarget, asked: { url: string; at: number }[], answer: (url: string) => Response | Promise<Response>;
const lost = () => { throw new TypeError('Failed to fetch'); }, said = (what: unknown, status = 200) => () => new Response(JSON.stringify(what), { status });
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ now: NOW });
  asked = [];
  answer = said({ ok: 1 });
  page = Object.assign(new EventTarget(), { hidden: false, querySelector: () => null });
  frame = Object.assign(new EventTarget(), { requestIdleCallback: () => {} });
  vi.stubGlobal('window', frame);
  vi.stubGlobal('document', page);
  vi.stubGlobal('localStorage', { length: 0, key: () => null, getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('BroadcastChannel', class { postMessage() {} });
  vi.stubGlobal('fetch', async (url: string) => { asked.push({ url, at: Date.now() }); return answer(url); });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const settle = () => vi.advanceTimersByTimeAsync(0), wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** A laptop that sleeps: the clock goes on and no timer runs. */
const sleep = (ms: number) => { page.hidden = true; vi.setSystemTime(Date.now() + ms); };
/** The browser tells it twice. */
const back = () => { page.hidden = false; page.dispatchEvent(new Event('visibilitychange')); frame.dispatchEvent(new Event('focus')); };
/** When it was asked for since `from`, in seconds. */
const times = (from: number) => asked.filter(a => a.at >= from).map(a => (a.at - from) / 1000);

const Q = { base: 'THB', basis: 'average', p: 'Total' };
/** The page's main answer on screen, and since when its figures are from before one was away. */
async function figures() {
  const { useSavedAnswer, useAged, ...client } = await import('../../src/data/client'), shown = draw(() => ({ ...useSavedAnswer('/api/portfolio', Q), aged: useAged() }));
  await settle();
  return { shown, client };
}

// ----- how old they are -----
test('after hours away the figures say at once when they are from, until the new ones are here', async () => {
  const { shown } = await figures();
  expect(shown.now).toMatchObject({ data: { ok: 1 }, aged: 0 });
  sleep(8 * 60 * MIN);
  let go = () => {};
  answer = async () => { await new Promise<void>(done => { go = done; }); return said({ ok: 1 })(); };      // the same figures as before
  back();
  await settle();
  expect(shown.now, 'they stay, with their time').toMatchObject({ data: { ok: 1 }, at: NOW, aged: NOW, error: '' });
  go();
  await settle();
  expect(shown.now).toMatchObject({ at: Date.now(), aged: 0 });
  expect(asked).toHaveLength(2);
});

test('nothing is said of their age in a tab that stays open, nor after a few minutes away, nor when the clock was set back', async () => {
  const { shown } = await figures(), seen: number[] = [];
  for (let s = 0; s < 1200; s += 5) { await wait(5000); seen.push(shown.now.aged); }
  answer = () => new Promise(() => {});
  sleep(4 * MIN);
  back();
  await settle();
  expect([...new Set(seen), shown.now.aged]).toEqual([0, 0]);
  vi.setSystemTime(NOW - 9 * 60 * MIN);
  back();
  await settle();
  expect(shown.now.aged, 'a time that is still to come would be wrong').toBe(0);
});

test('when the new ones cannot be read, that is said in place of their age, and they keep the time they are from', async () => {
  const { shown } = await figures();
  sleep(8 * 60 * MIN);
  answer = said({ error: 'No rate' }, 503);
  back();
  await settle();
  expect(shown.now).toMatchObject({ data: { ok: 1 }, at: NOW, aged: 0, error: 'No rate' });
  answer = () => new Promise(() => {});
  await wait(MIN);
  expect(shown.now, 'also while it is tried again').toMatchObject({ aged: 0, error: 'No rate' });
});

test('once the sign-in has ended nothing is left of them', async () => {
  const { shown } = await figures();
  sleep(8 * 60 * MIN);
  answer = said({ error: 'Your sign-in has ended.' }, 401);
  back();
  await settle();
  expect(shown.now).toMatchObject({ data: undefined, aged: 0, ended: true });
});

// ----- what was lost -----
test('a request that is lost on waking is made again after 1, 3 and 9 s, and then only every half minute', async () => {
  const { shown } = await figures();
  sleep(60 * MIN);
  const woke = Date.now();
  answer = lost;
  back();
  await wait(4 * MIN);
  const all = times(woke);
  expect(all.slice(0, 4)).toEqual([0, 1, 4, 13]);
  expect(all.slice(4).every((t, i, rest) => !i || t - rest[i - 1] === 30), String(all)).toBe(true);
  expect(all.length, 'three more than without this').toBeLessThanOrEqual(3 + 1 + 8);
  expect(shown.now).toMatchObject({ at: NOW, error: 'The server could not be reached.' });
  answer = said({ ok: 2 });
  await wait(30_000);
  expect(shown.now).toMatchObject({ data: { ok: 2 }, error: '' });
  const now = asked.length;
  await wait(4 * MIN);
  expect(asked, 'and then no more').toHaveLength(now);
});

test.each([['an error', said({ error: 'No rate' }, 503)], ['nothing that can be read', () => new Response('<html>', { status: 502 })]])('a server that answers with %s is not asked more often than before', async (_, does) => {
  await figures();
  sleep(60 * MIN);
  const woke = Date.now();
  answer = does;
  back();
  await wait(29_000);
  expect(times(woke).filter(t => t > 0 && t < 13).length).toBeLessThanOrEqual(1);      // the tick of half a minute, wherever it falls
});

test('one answer that comes does not begin the count anew for another that stays away', async () => {
  const { useSavedAnswer } = await import('../../src/data/client');
  draw(() => { useSavedAnswer('/api/portfolio', Q); useSavedAnswer('/api/attention', {}); });
  await settle();
  sleep(60 * MIN);
  const woke = Date.now();
  answer = url => url.startsWith('/api/portfolio') ? lost() : said({ ok: 1 })();
  back();
  await wait(13_500);
  expect(asked.filter(a => a.at >= woke && a.url.startsWith('/api/portfolio')).map(a => (a.at - woke) / 1000)).toEqual([0, 1, 4, 13]);
  expect(asked.filter(a => a.at >= woke && a.url.startsWith('/api/attention'))).toHaveLength(1);
});

test('a hidden tab asks for nothing, and one that comes back at once', async () => {
  await figures();
  sleep(60 * MIN);
  answer = lost;
  back();
  await settle();
  page.hidden = true;
  const hid = Date.now();
  await wait(5 * MIN);
  expect(times(hid + 1)).toEqual([]);
  const woke = Date.now();
  back();
  await wait(1500);
  expect(times(woke)).toEqual([0, 1]);
});

test('nothing is asked for once the sign-in has ended, or once it has left the screen', async () => {
  const { shown, client } = await figures();
  sleep(60 * MIN);
  answer = lost;
  back();
  await wait(1500);
  const before = asked.length;
  client.signOut();
  await wait(5 * MIN);
  expect(asked).toHaveLength(before);
  back();
  await wait(100);
  shown.close();
  const left = asked.length;
  await wait(5 * MIN);
  expect(asked).toHaveLength(left);
});

// ----- the Company block -----
async function company(live = true) {
  const { useAbout } = await import('../../src/pages/holding/CompanyData'), shown = draw(() => useAbout('KO', live));
  await settle();
  return shown;
}
test('what is known of a company is asked for again when one comes back to it, once, and not within a minute', async () => {
  await company();
  sleep(30_000);
  back();
  await wait(1000);
  expect(asked).toHaveLength(1);
  sleep(60 * MIN);
  back();
  await wait(1000);
  expect(asked).toHaveLength(2);
  const open = Date.now();
  await wait(11 * MIN);
  expect(times(open), 'and every five minutes, give or take the half that it looks').toHaveLength(2);
});
test('where it is not kept up to date, coming back asks for nothing', async () => {
  await company(false);
  sleep(60 * MIN);
  back();
  await wait(10 * MIN);
  expect(asked).toHaveLength(1);
});
test('when it is lost on waking it is asked for again after 1, 3 and 9 s; what the server cannot say, and a hidden tab, wait', async () => {
  const shown = await company();
  sleep(60 * MIN);
  let woke = Date.now();
  answer = lost;
  back();
  await wait(MIN);
  expect(times(woke)).toEqual([0, 1, 4, 13]);
  expect(shown.now).toMatchObject({ failed: true, old: true, at: NOW });
  sleep(60 * MIN);
  woke = Date.now();
  back();
  await settle();
  page.hidden = true;
  await wait(20_000);
  expect(times(woke)).toEqual([0]);
  back();
  await wait(5000);
  expect(times(woke), 'it tries afresh').toEqual([0, 20, 21, 24]);
  answer = said({ error: 'Could not reach Yahoo Finance' });
  back();
  await wait(9000);
  const last = asked.length;
  await wait(MIN);
  expect(asked).toHaveLength(last);
});

// ----- another version -----
const MINE = '/assets/index-Aaaaaaa1.js', index = (entry: string) => `<!doctype html><html><head><script type="module" crossorigin src="${entry}"></script></head><body><div id="root"></div></body></html>`;
async function versions(theirs = '/assets/index-Bbbbbbb2.js') {
  const kept = new Map<string, string>(), busy = { now: false }, leave = new EventTarget();
  Object.assign(page, { querySelector: (what: string) => what.startsWith('script') ? { getAttribute: () => MINE } : busy.now ? {} : null });
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } });
  vi.stubGlobal('dispatchEvent', (e: Event) => leave.dispatchEvent(e));
  vi.stubGlobal('addEventListener', leave.addEventListener.bind(leave));
  answer = () => new Response(index(theirs));
  return { ...await import('../../src/app/newer'), busy };
}
test('the app loads itself again when the server has another version, once in ten minutes', async () => {
  const { newer } = await versions();
  expect(await newer(() => true)).toBe(true);
  expect(await newer(() => true), 'never twice in a row').toBe(false);
  vi.setSystemTime(NOW + 9 * MIN);
  expect(await newer(() => true)).toBe(false);
  vi.setSystemTime(NOW + 11 * MIN);
  expect(await newer(() => true), 'the next one').toBe(true);
  vi.setSystemTime(NOW + 6 * MIN);
  expect(await newer(() => true), 'a clock that was set back').toBe(false);
});
const redirected = () => Object.defineProperty(new Response(index('/assets/index-Bbbbbbb2.js')), 'redirected', { value: true });
test.each<[string, () => Response]>([
  ['has the same version', () => new Response(index(MINE))], ['cannot be reached', lost], ['wants one to sign in', () => new Response('<!doctype html><script>location.hash</script><a href="/auth/google">')],
  ['sends one elsewhere', redirected], ['says that something is wrong', () => new Response(index('/assets/index-Bbbbbbb2.js'), { status: 500 })], ['says nothing', () => new Response('')],
])('it does not when the server %s', async (_, does) => {
  const { newer } = await versions();
  answer = does;
  expect(await newer(() => true)).toBe(false);
  answer = () => new Response(index('/assets/index-Bbbbbbb2.js'));
  expect(await newer(() => true), 'and that does not count as a time').toBe(true);
});
test('it does not while something is typed or open, nor when one has gone on to another page', async () => {
  const { newer, busy } = await versions();
  expect(await newer(() => false)).toBe(false);
  busy.now = true;
  expect(await newer(() => true)).toBe(false);
  busy.now = false;
  expect(await newer(() => true)).toBe(true);
});
test('it does not while a list or a drawing could not be kept in this browser, nor where it cannot remember that it did', async () => {
  const { newer } = await versions(), { store } = await import('../../src/data/store');
  let full = true;
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { if (full) throw new DOMException('full', 'QuotaExceededError'); } });
  store.set('watch', ['KO']);
  expect(await newer(() => true)).toBe(false);
  full = false;
  store.set('watch', ['KO']);
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => { throw new DOMException('blocked', 'SecurityError'); } });
  expect(await newer(() => true)).toBe(false);
  await versions();
  expect(await newer(() => true)).toBe(true);
});
