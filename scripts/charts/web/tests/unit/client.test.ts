// How old the prices may be that an answer is made from (docs/vaultchart/spec.md, 7.6): what the app tells the server when it asks.
import { beforeEach, expect, test, vi } from 'vitest';

/** React, as far as the hooks here need it: what a part does when it comes on screen is done at once, and `leaves` gets what it does when it goes. */
const leaves: (() => void)[] = [];
let looks = false;      // only what it would show is wanted
vi.mock('react', () => ({ useRef: (current: unknown) => ({ current }), useSyncExternalStore: (_: unknown, now: () => unknown) => now(), useEffect: (does: () => void | (() => void)) => { const leave = looks ? undefined : does(); if (leave) leaves.push(leave); } }));

type Client = typeof import('../../src/data/client');
type Asked = { url: string; beside?: string };
let client: Client, asked: Asked[], hidden: boolean, answer: (url: string) => Response | Promise<Response>;
const usual = { base: 'THB', basis: 'average', p: 'Total' }, scope = { base: 'THB', basis: 'average' }, focus = new Set<() => void>();
const fine = () => new Response('{"ok":1}');

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ now: 1_000_000_000 });
  asked = [];
  focus.clear();
  leaves.length = 0;
  hidden = false;
  answer = fine;
  vi.stubGlobal('window', { requestIdleCallback: (work: () => void) => work(), addEventListener: (_: string, does: () => void) => focus.add(does) });
  vi.stubGlobal('document', { get hidden() { return hidden; }, addEventListener: () => {}, querySelector: () => null });
  vi.stubGlobal('localStorage', { length: 0, key: () => null, getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('BroadcastChannel', class { postMessage() {} });
  vi.stubGlobal('fetch', (url: string, init?: { headers?: Record<string, string> }) => { asked.push({ url, beside: init?.headers?.['X-Beside'] }); return Promise.resolve(answer(url)); });
  client = await import('../../src/data/client');
});
const settle = () => vi.advanceTimersByTimeAsync(0);
/** Asks for a main answer, as the page does for another choice, and gives the age that was sent along. */
const choose = async (choice: object) => { client.prepare('/api/portfolio', { ...usual, ...choice }); await settle(); return asked.at(-1)!.beside; };
const later = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

test('another currency, cost basis or portfolio may be made from the prices of the last main answer, for as long as it may be on screen', async () => {
  expect(await choose({})).toBeUndefined();
  await later(25);
  expect(await choose({ base: 'USD' })).toBe('25');
  await later(15);
  expect(await choose({ basis: 'fifo' })).toBe('40');
  await later(19);
  expect(await choose({ p: 'Growth' }), 'one made after another does not begin the time again').toBe('59');
  await later(240);
  expect(await choose({ p: 'Quality' })).toBe('299');
  await later(60);
  expect(await choose({ p: 'Cash' }), 'the page looks at the clock every half minute, so it is asked for again up to that much later than after five').toBe('359');
  await later(1);
  expect(await choose({ p: 'Crypto' })).toBeUndefined();
  await later(30);
  expect(await choose({ p: 'Bitcoin' }), 'the time begins with the new ones').toBe('30');
});

test('on a slow line the time that an answer takes does not make its prices newer', async () => {
  await choose({});
  await later(40);
  answer = async () => { await new Promise(done => setTimeout(done, 15_000)); return fine(); };
  await choose({ base: 'USD' });
  await later(15);
  expect(await choose({ basis: 'fifo' })).toBe('55');
});

test('after Refresh nothing is made from what was there before, nor from an answer that was still on its way', async () => {
  await choose({});
  await later(10);
  let go = () => {};
  answer = async () => { await new Promise<void>(done => { go = done; }); return fine(); };
  expect(await choose({ base: 'USD' })).toBe('10');
  await client.refresh();
  answer = fine;
  go();
  await settle();
  expect(await choose({ basis: 'fifo' })).toBeUndefined();
  await later(5);
  expect(await choose({ p: 'Growth' })).toBe('5');
});

test('after a failure, or once the sign-in has ended, prices are read anew', async () => {
  for (const wrong of [() => new Response('{"error":"No rate"}', { status: 503 }), () => { throw new Error('no network'); }, () => new Response('{"error":"Sign in"}', { status: 401 })]) {
    answer = fine;
    await client.refresh();
    await choose({ p: `one ${asked.length}` });
    await later(10);
    answer = wrong;
    expect(await choose({ p: `two ${asked.length}` })).toBe('10');
    answer = fine;
    expect(await choose({ p: `three ${asked.length}` })).toBeUndefined();
  }
});

test('what needs attention never leans on older prices, Data health on those on screen, and a clock that was set back counts for nothing', async () => {
  await choose({});
  await later(10);
  for (const [route, age] of [['/api/attention', undefined], ['/api/health', '10'], ['/api/lots', '10']] as const) {
    client.prepare(route, {});
    await settle();
    expect(asked.at(-1), route).toEqual({ url: `${route}?`, beside: age });
  }
  vi.setSystemTime(900_000_000);
  expect(await choose({ base: 'USD' })).toBeUndefined();
});

// ----- a page that opens over prices more than a minute old: it is made from them, and then all is read again -----
const page = '/api/reviews', beside = '/api/memos';
/** A part comes on screen; what is given takes it away again. */
const opens = (route: import('../../src/data/client').Route) => {
  const before = leaves.length;
  client.useAnswer(route, route === '/api/portfolio' ? usual : scope);
  return () => leaves.splice(before).forEach(leave => leave());
};
/** What a part has now, without its asking for anything. */
const has = (route: import('../../src/data/client').Route) => {
  looks = true;
  const { at, error, ended } = client.useAnswer(route, route === '/api/portfolio' ? usual : scope);
  looks = false;
  return { age: (Date.now() - at) / 1000, error, ended };
};
/** Each request since the last call, as its route and the age that was sent along. */
const since = () => asked.splice(0).map(({ url, beside }) => [url.split('?')[0], beside]);
/** The main answer has been on screen for so long. */
const over = async (seconds: number) => { opens('/api/portfolio'); await settle(); await later(seconds); since(); };
const slowly = (seconds: number) => async () => { await new Promise(done => setTimeout(done, seconds * 1000)); return fine(); };

test('a page opened over prices of a minute to five minutes old comes from them, keeps their age, and a second later all is read again, once', async () => {
  await over(80);
  opens(page);
  opens(beside);
  await settle();
  expect(since()).toEqual([[page, '80'], [beside, '80']]);
  await later(0.9);
  expect(since(), 'a quick next click need not wait either').toEqual([]);
  await later(0.1);
  expect(since(), 'from new prices, the main answer too').toEqual([['/api/portfolio', undefined], [page, undefined], [beside, undefined]]);
  expect([has('/api/portfolio').age, has(page).age]).toEqual([0, 0]);
  await later(200);
  expect(since(), 'and that is all').toEqual([]);
});

test('until the new reading is there the old one keeps its time', async () => {
  await over(80);
  opens(page);
  await settle();
  answer = slowly(3);
  await later(3);
  expect(has('/api/portfolio').age).toBe(83);
  await later(1);
  expect(has('/api/portfolio').age).toBe(0);
});

test('a page opened over newer prices leads to no renewal', async () => {
  await over(59);
  opens(page);
  await later(10);
  expect(since()).toEqual([[page, '59']]);
});

test('the renewal does not depend on the page that led to it: left after its answer, or before it for another page', async () => {
  await over(80);
  const leave = opens(page);
  await settle();
  leave();
  since();
  await later(1);
  expect(since()).toEqual([['/api/portfolio', undefined]]);
  await later(80);
  answer = slowly(0.5);
  const quick = opens(page);
  quick();
  opens(beside);
  expect(since()).toEqual([[page, '80'], [beside, '80']]);
  await later(1.5);
  expect(since()).toEqual([['/api/portfolio', undefined], [beside, undefined]]);
});

/** The renewal is on its way: its main answer comes 3 s after it was asked for. Everything made from older prices is there at once. */
const renewing = async (main = slowly(3)) => {
  await over(80);
  answer = (url: string) => url.startsWith('/api/portfolio') && asked.at(-1)!.beside === undefined ? main() : fine();
  opens(page);
  await later(1);
  expect(since()).toEqual([[page, '80'], ['/api/portfolio', undefined], [page, undefined]]);
};

test('a page opened while the renewal is on its way comes from the prices on screen too, and is read again as soon as the new ones are there', async () => {
  await renewing();
  await later(1);
  opens(beside);
  await settle();
  expect(since()).toEqual([[beside, '82']]);
  expect([has('/api/portfolio').age, has(beside).age], 'the time of the prices, on both').toEqual([82, 82]);
  await later(1.9);
  expect(since(), 'nothing waits for the same prices as the main answer').toEqual([]);
  await later(0.2);
  expect(since()).toEqual([[beside, undefined]]);
  expect(Math.max(has('/api/portfolio').age, has(beside).age)).toBeLessThan(0.2);
  await later(200);
  expect(since(), 'and that is all').toEqual([]);
});

test('of a walk over many pages only the last is read again', async () => {
  await renewing();
  const walk = ['/api/lots', '/api/trades', '/api/grid', '/api/journal', beside] as const;
  for (const [i, route] of walk.entries()) { await later(0.3); const leave = opens(route); await settle(); expect(has(route).age).toBeGreaterThan(80); if (i < 4) leave(); }
  expect(since().map(([route]) => route)).toEqual([...walk]);
  await later(10);
  expect(since()).toEqual([[beside, undefined]]);
});

test('an answer from the older prices that comes after the new main answer does not stay, nor does it make those older', async () => {
  for (const late of [beside, '/api/portfolio'] as const) {
    answer = fine;
    await client.refresh();
    await renewing();
    const usd = late === beside ? undefined : { ...usual, base: 'USD' }, now = answer;
    answer = slowly(5);
    if (usd) client.useAnswer(late, usd); else opens(late);
    answer = now;
    expect(since().map(([route, age]) => [route, age])).toEqual([[late, '81']]);
    await later(4);
    expect(await choose({ p: `other ${late}` }), 'of the new ones').toBe('1');
    since();
    await later(1.1);
    expect(since().map(([route]) => route), 'at once').toContain(late);
    expect(Number(await choose({ p: `another ${late}` }) ?? 0), 'still').toBeLessThan(5);
    await later(20);
    since();
    await later(100);
    expect(since(), 'no loop').toEqual([]);
    while (leaves.length) leaves.pop()!();
  }
});

test('while a renewal hangs, other pages come from the prices on screen until those are six minutes old', async () => {
  await renewing(() => new Promise(() => {}));
  await later(30);
  const leave = opens(beside);
  await settle();
  leave();
  expect(since()).toEqual([[beside, '111']]);
  await later(250);
  since();
  opens('/api/lots');
  expect(since()).toEqual([['/api/lots', undefined]]);
});

test('a page opened during a renewal that fails is read anew right after it, once', async () => {
  await renewing(async () => { await new Promise(done => setTimeout(done, 3000)); return new Response('{"error":"No rate"}', { status: 503 }); });
  opens(beside);
  await later(1.5);
  expect(since()).toEqual([[beside, '81']]);
  await later(1.6);
  expect(since()).toEqual([['/api/portfolio', undefined], [beside, undefined]]);
  await later(20);
  expect(since().filter(([route]) => route !== '/api/portfolio'), 'no loop').toEqual([]);
});

test('Refresh during a renewal takes nothing from the prices before it', async () => {
  await renewing();
  client.refresh();
  opens(beside);
  expect(since().filter(([, age]) => age)).toEqual([]);
  await later(60);
  expect(since().filter(([, age]) => Number(age) > 5)).toEqual([]);
});

test('after the sign-in has ended during a renewal, no page comes from the prices before it', async () => {
  await renewing();
  client.signOut();
  opens(beside);
  expect(since()).toEqual([[beside, undefined]]);
});

test('a page opened while everything is read again, after five minutes or when one comes back to the tab, comes from the prices on screen', async () => {
  for (const begins of [async () => {}, async () => { await later(120); focus.forEach(does => does()); }]) {
    opens('/api/portfolio');
    await settle();
    await later(1);
    since();
    answer = url => asked.at(-1)!.beside === undefined ? slowly(3)() : fine();
    await begins();
    while (!since().length) await later(1);
    opens(beside);
    await settle();
    expect(has(beside).error).toBe('');
    const [[route, age]] = since();
    expect(route).toBe(beside);
    expect(Number(age)).toBeGreaterThan(100);
    await later(10);
    expect(has(beside).age).toBeLessThan(10);
    answer = fine;
    while (leaves.length) leaves.pop()!();
    await client.refresh();
  }
});

test('a part whose answer is slower than the renewal is renewed after it', async () => {
  await over(80);
  opens(page);
  answer = slowly(2);
  opens(beside);
  answer = fine;
  await later(1);
  expect(since()).toEqual([[page, '80'], [beside, '80'], ['/api/portfolio', undefined], [page, undefined]]);
  await later(2);
  expect(since(), 'from the prices that the others have by now, and at once').toEqual([[beside, '1']]);
  await later(30);
  expect(since()).toEqual([]);
});

test('what is only fetched ahead leads to no renewal, unless it came on screen meanwhile', async () => {
  await over(80);
  answer = slowly(0.5);
  client.prepare(page, scope);
  await later(5);
  expect(since()).toEqual([[page, '80']]);
  client.prepare(beside, scope);
  await later(0.1);
  opens(beside);
  expect(since(), 'one request').toEqual([[beside, '85']]);
  await later(1.4);
  expect(since()).toEqual([['/api/portfolio', undefined], [beside, undefined]]);
});

test('in a hidden tab the renewal waits until one comes back', async () => {
  await over(80);
  opens(page);
  await settle();
  hidden = true;
  since();
  await later(100);
  expect(since()).toEqual([]);
  hidden = false;
  focus.forEach(does => does());
  await settle();
  expect(since()).toEqual([['/api/portfolio', undefined], [page, undefined]]);
});

test('after a failure everything is read anew once, and after that at the usual time', async () => {
  await over(80);
  answer = () => { throw new Error('no network'); };
  opens(page);
  await later(1);
  expect(since()).toEqual([[page, '80'], ['/api/portfolio', undefined], [page, undefined]]);
  expect(has('/api/portfolio').age, 'the figures on screen keep their time').toBe(81);
  await later(4);
  expect(since(), 'what was lost, after 1 and 3 s more').toEqual([1, 2].flatMap(() => [['/api/portfolio', undefined], [page, undefined]]));
  await later(4);
  expect(since(), 'no loop').toEqual([]);
  answer = fine;
  await later(30);
  expect(since().map(([route]) => route)).toEqual(['/api/portfolio', page]);
  expect(has('/api/portfolio').error).toBe('');
});

test('one that hangs does not keep the others from being read again', async () => {
  await over(80);
  answer = () => new Promise(() => {});
  opens(page);
  answer = fine;
  opens(beside);
  await later(1);
  expect(since()).toEqual([[page, '80'], [beside, '80'], ['/api/portfolio', undefined], [beside, undefined]]);
});

test('when the only part of a page hangs, the main answer is read again no later than it would have been', async () => {
  await over(80);
  answer = url => url.startsWith(page) ? new Promise(() => {}) : fine();
  opens(page);
  let oldest = 0;
  for (let i = 0; i < 400; i++) { await later(1); oldest = Math.max(oldest, has('/api/portfolio').age); }
  expect(oldest).toBeLessThanOrEqual(330);      // five minutes, and the half minute between two looks at the clock
});

test('once the sign-in has ended nothing is asked for by itself, also not a renewal that was due', async () => {
  await over(80);
  opens(beside);
  await settle();
  answer = () => new Response('{"error":"Sign in"}', { status: 401 });
  opens(page);
  since();
  await later(100);
  expect(since()).toEqual([]);
  expect(has(page).ended).toBe(true);
});

test('Refresh between the page and its renewal reads everything once', async () => {
  await over(80);
  opens(page);
  await settle();
  since();
  answer = slowly(3);
  client.refresh();
  await later(60);
  expect(since()).toEqual([['/api/portfolio', undefined], [page, undefined]]);
});
