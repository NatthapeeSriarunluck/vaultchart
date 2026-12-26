// The candle engine (docs/vaultchart/spec.md, 6.4, 9.4 and 11.6) on a page made by hand, which counts who is still listening.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

type Listener = (event: Record<string, unknown>) => void;
class Target {
  listeners: [string, Listener][] = [];
  addEventListener(type: string, fn: Listener) { this.listeners.push([type, fn]); }
  removeEventListener(type: string, fn: Listener) { this.listeners = this.listeners.filter(([t, f]) => t !== type || f !== fn); }
  fire(type: string, event: Record<string, unknown> = {}) { for (const [t, fn] of this.listeners) if (t === type) fn({ preventDefault() {}, ...event }); }
}
type Painted = { colour: unknown; x: number; y: number; w: number; h: number };
class Canvas extends Target {
  clientWidth = 900; clientHeight = 600; width = 0; height = 0; style = { cursor: '' };
  /** `ground`: the last thing that was painted before the words. */
  texts: { text: string; x: number; y: number; ground?: Painted }[] = []; fills: unknown[] = []; shapes = 0; last?: Painted;
  getBoundingClientRect() { return { left: 0, top: 0 }; }
  setPointerCapture() {}
  picture = Promise.resolve();
  toBlob(done: (blob: Blob) => void) { void this.picture.then(() => done(new Blob())); }
  getContext() {
    const known: Record<string, unknown> = { fillText: (text: string, x: number, y: number) => { this.texts.push({ text, x, y, ground: this.last }); }, fill: () => { this.shapes++; },
      fillRect: (x: number, y: number, w: number, h: number) => { this.fills.push(known.fillStyle); this.last = { colour: known.fillStyle, x, y, w, h }; }, measureText: () => ({ width: 50 }), createLinearGradient: () => GRADIENT };
    return new Proxy(known, {
      get: (of, key) => typeof of[String(key)] === 'string' || typeof of[String(key)] === 'number' ? of[String(key)] : (...args: unknown[]) => { this.did.push([key, ...args]); return (of[String(key)] as Listener | undefined)?.(...args as [never]); },
      set: (of, key, value) => { this.did.push([key, value]); of[String(key)] = value; return true; },
    });
  }
  /** Everything a pen did here since this was last emptied. */
  did: unknown[][] = [];
  after(el: Glass) { glass = el; }
}
const GRADIENT = { addColorStop() {} };
/** What the engine lays over the chart, for the crosshair. */
class Glass { style = { display: '' }; children: Canvas[] = []; gone = false; append(c: Canvas) { this.children.push(c); } remove() { this.gone = true; } }
let glass: Glass;

const DAY = 86400, START = Date.UTC(2026, 0, 1) / 1000;
/** Forty days, up from 100 to `last`. */
const daily = (last: number) => Array.from({ length: 40 }, (_, i) => { const c = 100 + (last - 100) * i / 39; return { t: START + i * DAY, o: c - 1, h: c + 2, l: c - 2, c, v: 1000 + i }; });
const dateOf = (i: number) => new Date((START + i * DAY) * 1000).toISOString().slice(0, 10);

let page: Target & { hidden: boolean; title: string; activeElement: { tagName: string; id: string; blur: () => void }; layer: string }, win: Target, kept: Map<string, string>;
let frames: Map<number, () => void>, observers: Set<object>, touched: string[], asked: string[];
let answers: Record<string, unknown>, held: Promise<void> | null, heldPath: string, theme: Record<string, string>;
const LAYERS = ['dialog[open]', '[data-layer]'], TABLE = '[data-bars]';

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  kept = new Map(); frames = new Map(); observers = new Set(); touched = []; asked = []; held = null; heldPath = ''; theme = {};
  win = Object.assign(new Target(), { devicePixelRatio: 1 });
  page = Object.assign(new Target(), {
    hidden: false, title: 'Chart · Vaultchart', activeElement: { tagName: 'BODY', id: '', blur() {} }, layer: '', documentElement: { dataset: {} },
    querySelector: (selector: string) => [...LAYERS, TABLE].includes(page.layer) && selector.split(',').some(s => s.trim() === page.layer) ? {} : null,
    createElement: (tag: string) => tag === 'canvas' ? new Canvas() : tag === 'div' ? new Glass() : { click() {} },
  });
  const meta = { symbol: 'AAPL', name: 'Demo', currency: 'USD', timezone: 'UTC', decimals: 2 };
  answers = {
    '/api/chart': { bars: daily(125), meta }, '/api/ext': {}, '/api/quotes': {}, '/api/levels': { levels: [] },
    '/api/trades': [{ date: dateOf(39), action: 'BUY', qty: 7.25, price: 150.25, currency: 'USD' }],
    '/api/holdings': { positions: [{ ticker: 'AAPL', symbol: 'AAPL', qty: 7.25, avg_cost: 100, currency: 'USD', brokers: [] }], warnings: [] },
  };
  vi.stubGlobal('window', win); vi.stubGlobal('document', page);
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => theme[name] ?? '' }));
  let frame = 0;
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { frames.set(++frame, fn); return frame; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
  vi.stubGlobal('ResizeObserver', class { constructor(private seen: () => void) {} observe() { observers.add(this); this.seen(); } disconnect() { observers.delete(this); } });
  const watched = (name: string) => new Proxy({}, { get: (_, key) => { touched.push(`${name}.${String(key)}`); }, set: (_, key) => { touched.push(`${name}.${String(key)}`); return true; } });
  vi.stubGlobal('location', watched('location')); vi.stubGlobal('history', watched('history'));
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    const answer = answers[url.split('?')[0]], wait = url.startsWith(heldPath) ? held : null;
    if (wait) await wait;
    return { json: async () => structuredClone(answer) };
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const engine = () => import('../../src/candle/engine.js');
type Engine = Awaited<ReturnType<typeof engine>>;
const on = (canvas: Canvas) => canvas as unknown as HTMLCanvasElement;
const paint = () => { const now = [...frames.values()]; frames.clear(); now.forEach(fn => fn()); };
/** Lets every answer land, then paints. */
const settle = async () => { await vi.advanceTimersByTimeAsync(0); paint(); };
const AAPL = { symbol: 'AAPL', interval: '1d' };
async function started(options: Parameters<Engine['start']>[1] = AAPL) {
  const E = await engine(), canvas = new Canvas();
  E.start(on(canvas), options);
  await settle();
  return { E, canvas };
}
const put = (key: string, value: unknown) => kept.set('vc.' + key, JSON.stringify(value));
const got = (key: string) => { const v = kept.get('vc.' + key); return v === undefined ? undefined : JSON.parse(v); };
const charts = () => asked.filter(url => url.startsWith('/api/chart?')).length;
const left = (...canvases: Canvas[]) => ({ listeners: [page, win, ...canvases].flatMap(t => t.listeners.map(l => l[0])), timers: vi.getTimerCount(), observers: observers.size, frames: frames.size });
const NOTHING = { listeners: [], timers: 0, observers: 0, frames: 0 };
/** A fresh painting, and what is written on it that starts like this. */
const written = (canvas: Canvas, start: RegExp) => { canvas.texts = []; win.fire('vc-theme'); paint(); return canvas.texts.map(t => t.text).filter(t => start.test(t)); };
const costLabel = (canvas: Canvas) => written(canvas, /^Avg cost/);
/** From here on, answers wait until the function returned is called: all of them, or those of one route. */
const holdBack = (path = '') => { let land = () => {}; heldPath = path; held = new Promise(done => { land = done; }); return () => land(); };
/** Presses at a point and lets go a little further on. */
const drag = (canvas: Canvas, x: number, y: number) => { canvas.fire('pointerdown', { button: 0, pointerId: 1, clientX: x, clientY: y }); canvas.fire('pointermove', { clientX: x + 40, clientY: y + 30 }); canvas.fire('pointerup'); };
const press = (key: string, more: Record<string, unknown> = {}) => page.fire('keydown', { key, ...more });

test('importing the engine listens to nothing', async () => {
  await engine();
  expect(left()).toEqual(NOTHING);
});

test('start draws the symbol it is given, asks for its bars once, and remembers it', async () => {
  put('symbol', 'KO'); put('interval', '1w');
  const { E, canvas } = await started({ symbol: 'aapl', interval: '1d' });
  expect([E.state.symbol, E.state.interval, got('symbol'), got('interval')]).toEqual(['AAPL', '1d', 'AAPL', '1d']);
  expect(asked.filter(url => url.startsWith('/api/chart'))).toEqual(['/api/chart?symbol=AAPL&interval=1d']);
  expect(canvas.texts.map(t => t.text)).toContain('125.00');
  expect(page.title).toBe('AAPL 125.00 · Vaultchart');
});

test('stop leaves no listener, timer, observer or frame behind', async () => {
  const { E, canvas } = await started(), timers = vi.getTimerCount(), freed = vi.spyOn(URL, 'revokeObjectURL');
  E.snapshot(); await canvas.picture;         // the timer that frees the picture is running
  E.zoom(1);                                  // and a painting is on its way
  expect(left(canvas)).toMatchObject({ timers: timers + 1, observers: 1, frames: 1 });
  expect(left(canvas).listeners).toEqual(expect.arrayContaining(['keydown', 'visibilitychange', 'vc-theme', 'pointerdown', 'wheel']));
  E.stop();
  expect(left(canvas)).toEqual(NOTHING);
  expect(freed).toHaveBeenCalledTimes(1);
  E.stop();                                   // a second stop has nothing to do
  E.start(on(canvas), AAPL); await settle();
  E.snapshot(); E.stop(); await canvas.picture;
  expect(left(canvas)).toEqual(NOTHING);
});

test('it starts again on a new canvas, and leaves the old one alone', async () => {
  const { E, canvas } = await started(), once = left(canvas).listeners.length, timers = vi.getTimerCount();
  E.stop();
  canvas.texts = [];
  const second = new Canvas();
  E.start(on(second), { symbol: 'KO', interval: '1w' });
  expect(E.legend()).toBeNull();              // not the bars of the last symbol
  await settle();
  expect(second.texts.map(t => t.text)).toContain('125.00');
  expect([canvas.texts, canvas.listeners, page.title]).toEqual([[], [], 'KO 125.00 · Vaultchart']);
  const third = new Canvas();
  E.start(on(third), AAPL);                   // without a stop in between
  await settle();
  expect(third.texts.length).toBeGreaterThan(0);
  expect(second.listeners).toEqual([]);
  expect([left(third).listeners.length, vi.getTimerCount(), observers.size]).toEqual([once, timers, 1]);
});

test('the same symbol again starts from nothing: no error before the first painting, and its legends have their places', async () => {
  const { E } = await started(), panes = E.ui.panes, second = new Canvas();
  expect(panes.length).toBeGreaterThan(1);
  E.stop(); E.start(on(second), AAPL);
  await vi.advanceTimersByTimeAsync(0);
  expect([E.state.bars.length, second.texts.length]).toEqual([40, 0]);
  const { right } = E.state;
  drag(second, 300, 200);                     // on nothing yet: the panes of the last run are gone
  expect(E.state.right).toBe(right);
  paint();
  expect(E.ui.panes).toEqual(panes);
});

test('the address is not read and not changed', async () => {
  const { E } = await started();
  E.setSymbol('KO'); E.setIntervalId('1h');
  await settle();
  E.stop();
  expect(touched).toEqual([]);
});

const everything = (E: Engine) => JSON.stringify([E.getVersion(), E.getFrame(), E.ui, E.state, page.title, [...kept]]);
test.each(['an answer', 'an error'])('%s that lands after stop changes nothing', async kind => {
  if (kind === 'an error') answers = Object.fromEntries(Object.keys(answers).map(path => [path, { error: 'no' }]));
  let land = () => {};
  held = new Promise(done => { land = done; });
  const { E } = await started(), count = asked.length;
  expect(count).toBeGreaterThan(4);
  E.stop();
  const before = everything(E);
  land();
  await settle();
  expect([everything(E), asked.length]).toEqual([before, count]);
});

test('a live price that lands after stop changes nothing', async () => {
  const { E } = await started();
  let land = () => {};
  held = new Promise(done => { land = done; });
  answers['/api/chart'] = { bars: daily(140).slice(-3), meta: {} };
  await vi.advanceTimersByTimeAsync(5000);
  expect(asked.at(-1)).toContain('recent=1');
  E.stop();
  page.title = 'Home · Vaultchart';
  const before = everything(E);
  land();
  await settle();
  expect(everything(E)).toBe(before);
});

test('an answer for the last run does not reach the next one, which asks for itself', async () => {
  let land = () => {};
  held = new Promise(done => { land = done; });
  const { E } = await started();
  E.stop();
  held = null;
  answers['/api/holdings'] = { positions: [], warnings: ['new'] };
  E.start(on(new Canvas()), { symbol: 'KO', interval: '1d' });
  await settle();
  land();
  await settle();
  expect([E.state.holdings.warnings, page.title]).toEqual([['new'], 'KO 125.00 · Vaultchart']);
});

test('shares and average costs are there before the gains, once, and never take the place of the whole answer', async () => {
  const first = '/api/holdings?gain=0', own = (more = {}) => ({ positions: [{ ticker: 'AAPL', symbol: 'AAPL', qty: 7.25, avg_cost: 100, currency: 'USD', brokers: [], ...more }], warnings: [], generated: '2026-02-09' });
  const gates: Record<string, (answer: object) => void> = {}, plain = fetch, asks = () => asked.filter(url => url.startsWith('/api/holdings'));
  vi.stubGlobal('fetch', (url: string) => url.startsWith('/api/holdings') ? (asked.push(url), new Promise(land => { gates[url] = answer => land({ json: async () => answer }); })) : plain(url));
  const { E } = await started();
  expect(asks()).toEqual([first, '/api/holdings']);
  gates[first]!(own());
  await settle();
  expect([E.getFrame() && E.state.holdings.positions[0]!.avg_cost, E.state.holdings.positions[0]!.gain]).toEqual([100, undefined]);
  gates['/api/holdings']!(own({ gain: 0.25 }));
  await settle();
  expect(E.state.holdings.positions[0]!.gain).toBe(0.25);
  asked = [];
  await vi.advanceTimersByTimeAsync(15_000);
  expect(asks()).toEqual(['/api/holdings']);
});

test.each([['late', { positions: [], warnings: [], generated: 'old' }], ['failed', { error: 'The splits of AAPL could not be read.' }]])('shares and costs alone that come %s change nothing', async (_, answer) => {
  let land = (_: object) => {};
  const plain = fetch;
  vi.stubGlobal('fetch', (url: string) => url.endsWith('?gain=0') ? new Promise(done => { land = answer => done({ json: async () => answer }); }) : plain(url));
  answers['/api/holdings'] = { ...answers['/api/holdings'] as object, generated: '2026-02-09' };
  const { E } = await started();
  land(answer);
  await settle();
  expect([E.state.holdings.generated, E.state.holdings.positions.length, E.state.unread]).toEqual(['2026-02-09', 1, false]);
});

test('while a holding lies over the chart its title stays, and then the price is back at once', async () => {
  const { E } = await started({ symbol: 'KO', interval: '1d' });
  page.title = 'MSFT · Vaultchart';
  E.setCovered(true);
  await vi.advanceTimersByTimeAsync(10_000);      // it goes on reading prices
  expect(page.title).toBe('MSFT · Vaultchart');
  E.setCovered(false);
  expect(page.title).toBe('KO 125.00 · Vaultchart');
});

test('nothing asked of a stopped engine loads a chart or writes a title', async () => {
  const { E } = await started({ symbol: 'AAPL', interval: '1h' });      // extended hours change the bars of this interval
  E.stop();
  page.title = 'Home · Vaultchart';
  const count = charts();
  E.setSymbol('KO'); E.setIntervalId('1d'); E.toggle('showExt'); E.toggle('showExt'); E.setHideAmounts(true); E.setCovered(true); E.setCovered(false);
  await settle();
  expect([charts(), page.title, got('symbol'), got('interval')]).toEqual([count, 'Home · Vaultchart', 'AAPL', '1h']);
});

test('the symbol and interval already shown are not loaded again', async () => {
  const { E } = await started(), before = [charts(), E.getVersion()];
  E.setSymbol('aapl '); E.setIntervalId('1d');
  await settle();
  expect([charts(), E.getVersion()]).toEqual(before);
  E.setSymbol('KO'); await settle();
  E.setIntervalId('1w'); await settle();
  expect([charts(), got('symbol'), got('interval')]).toEqual([Number(before[0]) + 2, 'KO', '1w']);
});

test('it keeps asking for the newest bars, quotes, holdings, extended hours, trades and levels, and for nothing while the tab is hidden', async () => {
  const { E } = await started({ symbol: 'AAPL', interval: '1h' });
  expect(asked).toContain('/api/chart?symbol=AAPL&interval=1h&ext=1');
  const during = async (ms: number, first = () => {}) => { asked = []; first(); await vi.advanceTimersByTimeAsync(ms); return [...new Set(asked.map(url => url.split('?')[0]))].sort(); };
  expect(await during(5000)).toEqual(['/api/chart']);
  expect(asked).toEqual(['/api/chart?symbol=AAPL&interval=1h&recent=1&ext=1']);
  expect(await during(10000)).toEqual(['/api/chart', '/api/holdings', '/api/quotes']);
  expect(await during(15000)).toEqual(['/api/chart', '/api/ext', '/api/holdings', '/api/quotes']);
  expect(await during(270000)).toEqual(['/api/chart', '/api/ext', '/api/holdings', '/api/levels', '/api/quotes', '/api/trades']);
  page.hidden = true;
  expect(await during(300000)).toEqual([]);
  page.hidden = false;
  expect(await during(0, () => page.fire('visibilitychange'))).toEqual(['/api/chart', '/api/holdings', '/api/quotes']);
  await during(0, () => E.toggle('showExt'));
  expect(asked).toContain('/api/chart?symbol=AAPL&interval=1h');
});

/** How often the chart, the quotes, the holdings and the extended hours are asked for in this long. The shares alone (gain=0) come with the first holdings only. */
const counted = async (ms: number) => { asked = []; await vi.advanceTimersByTimeAsync(ms); return ['chart', 'quotes', 'holdings', 'ext'].map(k => asked.filter(url => url.split('?')[0] === `/api/${k}` && !url.endsWith('gain=0')).length); };
const MINUTE = 60_000, USUAL = [12, 4, 4, 2], SLOW = [1, 1, 1, 1];

test('data that has not changed for ten minutes is asked for once a minute', async () => {
  answers['/api/quotes'] = { AAPL: { price: 125 } };
  await started();
  expect(await counted(10 * MINUTE)).toEqual(USUAL.map(n => 10 * n));
  expect(await counted(50 * MINUTE)).toEqual(SLOW.map(n => 50 * n));
  expect(await counted(60 * MINUTE)).toEqual(SLOW.map(n => 60 * n));
});

test('each kind of answer goes back to its usual pace by itself, when it changes or fails', async () => {
  answers['/api/quotes'] = { AAPL: { price: 125 } };
  answers['/api/holdings'] = { ...answers['/api/holdings'] as object, generated: '2026-02-09' };
  await started();
  await vi.advanceTimersByTimeAsync(11 * MINUTE);
  const after = async (path: string, answer: unknown) => { answers[path] = answer; await vi.advanceTimersByTimeAsync(MINUTE); return counted(MINUTE); };
  expect(await after('/api/quotes', { AAPL: { price: 126 } })).toEqual([1, 4, 1, 1]);
  expect(await after('/api/chart', { ...answers['/api/chart'] as object, bars: daily(130) })).toEqual([12, 4, 1, 1]);
  await vi.advanceTimersByTimeAsync(11 * MINUTE);
  expect(await after('/api/holdings', { positions: [], warnings: [], generated: '2026-02-09' })).toEqual([1, 1, 4, 1]);
  expect(await after('/api/ext', { AAPL: { price: 126, pct: 0.01, session: 'post' } })).toEqual([1, 1, 4, 2]);
  await vi.advanceTimersByTimeAsync(11 * MINUTE);
  for (const path of Object.keys(answers)) answers[path] = { error: 'no' };
  await vi.advanceTimersByTimeAsync(MINUTE);
  expect(await counted(MINUTE)).toEqual(USUAL);
});

test('still data is asked for at the usual pace again once someone looks, or asks for something else', async () => {
  const { E, canvas } = await started(), point = { button: 0, pointerId: 1, clientX: 300, clientY: 200 };
  E.setWatch(['KO']);
  const wakers = { visibility: () => page.fire('visibilitychange'), move: () => canvas.fire('pointermove', point), press: () => { canvas.fire('pointerdown', point); canvas.fire('pointerup', point); },
    wheel: () => canvas.fire('wheel', { ...point, deltaX: 0, deltaY: -10 }), sheet: () => win.fire('vc-sheet'), watchlist: () => E.setWatch(['KO', 'PEP']), symbol: () => E.setSymbol('KO'), interval: () => E.setIntervalId('1w'), reload: () => E.reload() };
  for (const [name, wake] of Object.entries(wakers)) {
    await vi.advanceTimersByTimeAsync(11 * MINUTE);
    expect.soft(await counted(MINUTE), name).toEqual(SLOW);
    wake(); await settle();
    expect.soft(await counted(MINUTE), name).toEqual(USUAL);
  }
});

test('the newest bars, the quotes and the holdings are not asked for again while the last answer is on its way', async () => {
  answers['/api/holdings'] = { ...answers['/api/holdings'] as object, generated: '2026-02-09' };
  await started();
  holdBack(); asked = [];
  await vi.advanceTimersByTimeAsync(60000);
  expect(['/api/chart', '/api/quotes', '/api/holdings'].map(path => asked.filter(url => url.startsWith(path)).length)).toEqual([1, 1, 1]);
});

test('the chart has the colours of the theme, also when it changes while it runs', async () => {
  theme['--color-bg'] = 'black';
  const { canvas } = await started();
  expect(canvas.fills[0]).toBe('black');
  canvas.fills = []; theme['--color-bg'] = 'white';
  win.fire('vc-theme'); paint();
  expect(canvas.fills[0]).toBe('white');
  expect(canvas.fills).not.toContain('black');
});

test('a letter opens the symbol search, and a later visit does not open it by itself', async () => {
  const { E } = await started();
  press('k');
  expect(E.ui.focusSearch).toBe(1);
  E.stop();
  E.start(on(new Canvas()), AAPL);
  expect([E.ui.focusSearch, E.ui.focusText]).toEqual([0, 0]);
});

test.each(LAYERS)('keys do nothing under %s', async layer => {
  put('drawings', { AAPL: [{ id: 'a', type: 'hline', style: { color: '#e8a33d', width: 2 }, pts: [{ t: 0, p: 110 }] }] });
  const { E } = await started();
  E.select('a');
  const all = () => ['k', '+', 'ArrowLeft', 'Escape', 'Delete'].forEach(key => press(key)), before = [E.state.barW, E.state.right];
  page.layer = layer; all();
  expect([E.ui.focusSearch, E.state.barW, E.state.right, E.state.sel, E.dlist().length]).toEqual([0, ...before, 'a', 1]);
  page.layer = ''; press('Delete'); all();
  expect([E.ui.focusSearch, E.state.barW === before[0], E.state.right === before[1], E.dlist().length]).toEqual([1, false, false, 0]);
  press('z', { metaKey: true });
  expect(E.dlist().length).toBe(1);
});

test('keys do nothing in a field, and Ctrl or Cmd with a key of the app is left to the app', async () => {
  const { E } = await started(), prevented = vi.fn();
  press('k', { ctrlKey: true, preventDefault: prevented }); press('k', { metaKey: true, preventDefault: prevented }); press('=', { metaKey: true, preventDefault: prevented }); press('k', { altKey: true, preventDefault: prevented });
  page.activeElement.tagName = 'INPUT';
  press('k'); press('+');
  expect([E.ui.focusSearch, E.state.barW, prevented.mock.calls.length]).toEqual([0, 8, 0]);
});

const LINE = { AAPL: [{ id: 'line', type: 'hline', style: { color: '#e8a33d', width: 2, dash: 'solid' }, pts: [{ t: 0, p: 111.11 }] }] };
test.each([false, true])('drawings can be picked, moved and removed unless the chart is read-only (%s)', async readOnly => {
  put('drawings', LINE);
  const { E, canvas } = await started({ ...AAPL, readOnly }), y = canvas.texts.find(t => t.text === '111.11')!.y;      // it is drawn either way
  drag(canvas, 100, y);
  expect(E.state.sel).toBe(readOnly ? null : 'line');
  expect(E.dlist()[0].pts[0].p === 111.11).toBe(readOnly);
  paint();
  E.setTool('hline'); drag(canvas, 100, y - 60);
  expect(E.dlist().length).toBe(readOnly ? 1 : 2);
  canvas.fire('contextmenu', { clientX: 100, clientY: canvas.texts.findLast(t => t.text.startsWith('1') && t.x > 820 && t.text === E.dlist()[0].pts[0].p.toFixed(2))!.y });
  expect(E.dlist().length).toBe(1);
  if (readOnly) expect(got('drawings')).toEqual(LINE);
});

test('a read-only chart takes no keys, remembers no symbol or interval, and can be panned and zoomed', async () => {
  put('symbol', 'KO'); put('interval', '1w');
  const { E, canvas } = await started({ ...AAPL, readOnly: true });
  expect(left(canvas).listeners).not.toContain('keydown');
  const { right, barW } = E.state;
  drag(canvas, 300, 200);
  expect(E.state.right).toBeLessThan(right);
  const prevented = vi.fn();          // or the page itself would scroll, or a trackpad's pinch would zoom it
  canvas.fire('wheel', { clientX: 300, clientY: 200, deltaX: 0, deltaY: -100, ctrlKey: true, preventDefault: prevented });
  expect(E.state.barW).toBeGreaterThan(barW);
  expect(prevented).toHaveBeenCalledTimes(1);
  canvas.fire('dblclick', { clientX: 300, clientY: 200 });
  expect([E.state.barW, E.state.right]).toEqual([barW, right]);
  E.setSymbol('MSFT'); E.setIntervalId('1h');
  await settle();
  expect([E.state.symbol, E.state.interval, got('symbol'), got('interval')]).toEqual(['MSFT', '1h', 'KO', '1w']);
});

test('a read-only chart leaves the title and the kept zoom to the page it stands on', async () => {
  put('barW', 8);
  const { E, canvas } = await started({ ...AAPL, readOnly: true });
  canvas.fire('wheel', { clientX: 300, clientY: 200, deltaX: 0, deltaY: -100, ctrlKey: true });
  expect(E.state.barW).not.toBe(8);
  E.zoom(1); E.resetView(); E.zoom(1);
  E.setHideAmounts(true); E.setHideAmounts(false);
  expect([page.title, got('barW')]).toEqual(['Chart · Vaultchart', 8]);
});

test('a read-only chart shows candles with the trades and the average cost, whatever the chart page was set to, and asks for nothing else', async () => {
  for (const [key, value] of Object.entries({ type: 'line', log: true, barW: 30, showTrades: false, showLevels: true, showExt: true, inds: [{ uid: 'a', id: 'rsi', params: { len: 14 }, colors: ['#fff'] }] })) put(key, value);
  const { E, canvas } = await started({ ...AAPL, readOnly: true }), { type, log, barW, showTrades, showLevels, showExt, inds } = E.state;
  expect({ type, log, barW, showTrades, showLevels, showExt, inds }).toEqual({ type: 'candles', log: false, barW: 8, showTrades: true, showLevels: false, showExt: false, inds: [] });
  expect(E.ui.panes).toHaveLength(1);
  expect(costLabel(canvas)).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(301_000);
  expect([...new Set(asked.map(url => url.split('?')[0]))].sort()).toEqual(['/api/chart', '/api/holdings', '/api/trades']);
  E.stop();
  await started();
  expect([E.state.type, E.state.barW, E.state.inds.map(i => i.id), E.state.showTrades]).toEqual(['line', 30, ['rsi'], false]);
});

test('the average cost that it is given stands in place of the one in the list of holdings, which counts it in one way only', async () => {
  const { E, canvas } = await started({ ...AAPL, readOnly: true, cost: 80 }), told = async () => { paint(); await vi.advanceTimersByTimeAsync(400); return E.ui.view!.cost; };
  expect([costLabel(canvas), await told()]).toEqual([['Avg cost · 7.25 held · +56.3%'], { price: '80.00', pct: 0.5625 }]);
  E.setCost(62.5);
  expect([costLabel(canvas), await told()]).toEqual([['Avg cost · 7.25 held · +100.0%'], { price: '62.50', pct: 1 }]);
  E.stop();
  expect(costLabel((await started()).canvas)).toEqual(['Avg cost · 7.25 held · +25.0%']);
});

test('a wheel over a read-only chart scrolls the page it stands on, and moves the chart only sideways', async () => {
  const { E, canvas } = await started({ ...AAPL, readOnly: true }), prevented = vi.fn(), { barW, right } = E.state;
  const wheel = (more: Record<string, unknown>) => canvas.fire('wheel', { clientX: 300, clientY: 200, deltaX: 0, deltaY: 0, preventDefault: prevented, ...more });
  wheel({ deltaY: 120 }); wheel({ deltaY: 120, clientX: 880 });
  expect([E.state.barW, E.state.right, E.state.yr, prevented.mock.calls.length]).toEqual([barW, right, null, 0]);
  wheel({ deltaX: -80, deltaY: 4 });
  expect([E.state.barW, E.state.right, prevented.mock.calls.length]).toEqual([barW, right - 10, 1]);
});

test('a finger that turns out to scroll the page leaves the chart where it was', async () => {
  const { E, canvas } = await started({ ...AAPL, readOnly: true }), { right } = E.state;
  touch(canvas, 'down', [1, 500, 200]); touch(canvas, 'move', [1, 508, 214]);
  expect(E.state.right).not.toBe(right);
  touch(canvas, 'cancel', [1, 508, 214]);
  expect(E.state.right).toBe(right);
});

test('a symbol and its interval are asked for together, and the chart that is shown is read again only when that is asked', async () => {
  const { E } = await started(), charts = () => asked.filter(url => url.startsWith('/api/chart?')).map(url => new URL(url, 'http://x').searchParams).map(q => `${q.get('symbol')} ${q.get('interval')}`);
  asked.length = 0;
  E.setSymbol('KO', '1w'); E.setIntervalId('1w');
  expect([charts(), E.state.symbol, E.state.interval, got('symbol'), got('interval')]).toEqual([['KO 1w'], 'KO', '1w', 'KO', '1w']);
  await settle();
  E.setSymbol('KO'); E.setSymbol('KO', '1w');
  expect(charts()).toEqual(['KO 1w']);
  E.reload();
  expect(charts()).toEqual(['KO 1w', 'KO 1w']);
  E.stop(); E.reload();
  expect(charts()).toHaveLength(2);
});

test('what can be taken back belongs to one run', async () => {
  put('drawings', LINE);
  const { E } = await started();
  E.removeDrawing('line');
  expect(E.dlist()).toHaveLength(0);
  E.stop();
  await started();
  E.undo();
  expect(E.dlist()).toHaveLength(0);
});

test('the average-cost line gives the gain against the live bar (F300)', async () => {
  const { E, canvas } = await started();
  expect(costLabel(canvas)).toEqual(['Avg cost · 7.25 held · +25.0%']);
  answers['/api/chart'] = { bars: [{ ...daily(125)[39], c: 90, l: 89 }], meta: {} };
  await vi.advanceTimersByTimeAsync(5000);
  expect(costLabel(canvas)).toEqual(['Avg cost · 7.25 held · −10.0%']);
  expect([page.title, E.legend()!.change]).toEqual(['AAPL 90.00 · Vaultchart', '−34.36 (−27.63%)']);
  E.setType('ha');                            // the drawn bars are averages now; the gain is still of the price
  expect(costLabel(canvas)).toEqual(['Avg cost · 7.25 held · −10.0%']);
});

test('another symbol starts with no tool, nothing selected and the automatic price range, another interval with that range', async () => {
  put('drawings', LINE);
  const { E, canvas } = await started(), stretch = () => { drag(canvas, 860, 200); return E.state.yr; };
  E.select('line'); E.setTool('trend');
  expect(stretch()).not.toBeNull();
  E.setSymbol('KO'); await settle();
  expect([E.state.tool, E.state.sel, E.state.yr]).toEqual(['', null, null]);
  expect(stretch()).not.toBeNull();
  E.setIntervalId('1h');
  expect(E.state.yr).toBeNull();
});

test('hide amounts covers the shares held and traded, and the title carries no number', async () => {
  const symbol = 'META80.BK';
  answers['/api/holdings'] = { positions: [{ ticker: symbol, symbol, qty: 7.25, avg_cost: 100, currency: 'USD', brokers: [] }], warnings: [] };
  const { E, canvas } = await started({ symbol, interval: '1d', hideAmounts: true });
  const seen = () => [costLabel(canvas), E.legend()!.trades, page.title, E.fmtQty(7.25)];
  const HIDDEN = [['Avg cost · ••••• held · +25.0%'], ['Bought ••••• at 150.25 USD'], 'META80 · Vaultchart', '•••••'];
  const OPEN = [['Avg cost · 7.25 held · +25.0%'], ['Bought 7.25 at 150.25 USD'], 'META80.BK 125.00 · Vaultchart', '7.25'];
  expect(seen()).toEqual(HIDDEN);
  const told = vi.fn();
  E.subscribe(told);
  E.setHideAmounts(false);
  expect([told.mock.calls.length, frames.size]).toEqual([1, 1]);
  expect(seen()).toEqual(OPEN);
  E.setHideAmounts(true);
  expect(seen()).toEqual(HIDDEN);
  answers['/api/chart'] = { bars: [{ ...daily(125)[39], c: 90, l: 89 }], meta: {} };
  await vi.advanceTimersByTimeAsync(5000);
  expect(page.title).toBe('META80 · Vaultchart');
});

test('while another symbol loads, the title stays with the bars that are shown', async () => {
  const { E } = await started();
  let land = () => {};
  held = new Promise(done => { land = done; });
  E.setSymbol('KO'); E.setHideAmounts(true); E.setHideAmounts(false);
  expect(page.title).toBe('AAPL 125.00 · Vaultchart');
  land(); await settle();
  expect(page.title).toBe('KO 125.00 · Vaultchart');
});

test('while another symbol loads, no live price of it is mixed into the bars that are still shown', async () => {
  const { E } = await started(), land = holdBack();
  E.setSymbol('KO');
  held = null;
  answers['/api/chart'] = { bars: [{ ...daily(125)[39], c: 45, l: 44 }, { ...daily(125)[39], t: START + 40 * DAY, c: 46 }], meta: {} };
  await vi.advanceTimersByTimeAsync(5000);          // the newest bars are quicker than all of them
  expect([E.state.bars.length, E.state.bars.at(-1)!.c, page.title]).toEqual([40, 125, 'AAPL 125.00 · Vaultchart']);
  land(); await settle();
  expect(page.title).toBe('KO 125.00 · Vaultchart');
  const { right } = E.state;
  await vi.advanceTimersByTimeAsync(5000);
  expect([E.state.bars.length, E.state.right, page.title]).toEqual([41, right + 1, 'KO 46.00 · Vaultchart']);      // live again, and still at the newest bar
});

test('while another symbol loads, its average cost is not set against the bars that are still shown', async () => {
  answers['/api/holdings'] = { positions: [['AAPL', 100], ['KO', 50]].map(([symbol, avg_cost]) => ({ ticker: symbol, symbol, qty: 7.25, avg_cost, currency: 'USD', brokers: [] })), warnings: [] };
  const { E, canvas } = await started(), land = holdBack();
  answers['/api/chart'] = { bars: daily(60), meta: { currency: 'USD', timezone: 'UTC', decimals: 2 } };
  E.setSymbol('KO');
  expect(costLabel(canvas)).toEqual([]);          // 125 against 50 would read +150%
  land(); await settle();
  expect(costLabel(canvas)).toEqual(['Avg cost · 7.25 held · +20.0%']);
});

test('while another symbol loads, its trades, its entry levels and its price outside regular hours do not stand on the bars that are still shown', async () => {
  put('inds', []);
  const { E, canvas } = await started(), land = holdBack('/api/chart');
  const over = () => { canvas.shapes = 0; return [written(canvas, /^(Entry|After hours|126\.00$|111\.50$)/), canvas.shapes, E.legend()!.trades]; };
  answers['/api/ext'] = { KO: { price: 126, pct: 0.008, session: 'post' } };
  answers['/api/levels'] = { levels: [{ price: 111.5, gap: -0.12, reasons: ['Demand zone'], model_return: null }] };
  E.setSymbol('KO'); await settle();
  expect([E.state.trades.length, E.legend()!.symbol, over()]).toEqual([1, 'AAPL', [[], 0, []]]);
  land(); await settle();
  expect(over()).toEqual([['Entry 1 · 111.50 · 12% below · Demand zone', 'After hours 126.00 (+0.80%)', '126.00', '111.50'], 1, ['Bought 7.25 at 150.25 USD']]);
});

test('while another interval loads, the bars that are shown keep their own name, dates and step', async () => {
  const { E, canvas } = await started(), place = () => { E.setTool('vline'); canvas.fire('pointerdown', { button: 0, pointerId: 1, clientX: 798, clientY: 200 }); return E.dlist().at(-1)!.pts[0].t; };
  const shown = () => [E.legend()!.interval, E.lastBars(1)[0].at, place()], day = ['D', '9 Feb 2026', START + 44 * DAY];      // five days after the last bar
  await vi.advanceTimersByTimeAsync(400);
  expect(shown()).toEqual(day);
  for (const [interval, name, step] of [['1w', 'W', 7 * DAY], ['1h', '1h', 3600]] as const) {
    const land = holdBack('/api/chart');
    if (interval === '1h') answers['/api/chart'] = { ...answers['/api/chart'] as object, bars: daily(125).map((b, i) => ({ ...b, t: START + 39 * DAY - (39 - i) * step })) };
    E.setIntervalId(interval); paint(); await vi.advanceTimersByTimeAsync(400);
    expect.soft(interval === '1w' ? [shown(), E.ui.view!.interval] : [shown()[0], shown()[1]], `${interval} on its way`).toEqual(interval === '1w' ? [day, '1d'] : ['W', '9 Feb 2026']);
    land(); await settle(); await vi.advanceTimersByTimeAsync(400);
    expect.soft([E.legend()!.interval, place(), E.ui.view!.interval], interval).toEqual([name, START + 39 * DAY + 5 * step, interval]);
  }
});

test('when the newest bars cannot be read, that is said with the time of the last ones, until they can be again', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(1000), { E } = await started(), good = answers['/api/chart'];
  const after = async (ms: number, answer: unknown) => { now.mockReturnValue(ms); answers['/api/chart'] = answer; await vi.advanceTimersByTimeAsync(5000); return [E.ui.at, E.ui.late]; };
  expect([E.ui.at, E.ui.late]).toEqual([1000, false]);
  expect(await after(6000, good)).toEqual([6000, false]);
  expect(await after(11_000, { error: 'no answer' })).toEqual([6000, true]);
  expect(await after(16_000, { error: 'no answer' })).toEqual([6000, true]);
  expect(await after(21_000, good)).toEqual([21_000, false]);
  await after(26_000, { error: 'no answer' });
  const land = holdBack('/api/chart');
  E.setSymbol('KO');
  expect([E.ui.at, E.ui.late, E.ui.status], 'nothing of KO is late yet').toEqual([0, false, 'Loading KO…']);
  land(); now.mockRestore();
});

test('the words beside the lines on the chart stand on a ground of their own', async () => {
  theme['--color-bg'] = 'black';
  answers['/api/ext'] = { AAPL: { price: 126, pct: -0.008, session: 'pre' } };
  answers['/api/levels'] = { levels: [{ price: 111.5, gap: -0.12, reasons: ['Demand zone'], model_return: -0.06 }] };
  const { canvas } = await started(), said = canvas.texts.filter(t => /^(Entry|Pre-market|Avg cost)/.test(t.text));
  expect(said.map(t => t.text)).toEqual(['Entry 1 · 111.50 · 12% below · Demand zone · model −6% a year', 'Pre-market 126.00 (−0.80%)', 'Avg cost · 7.25 held · +25.0%']);
  for (const { text, x, y, ground } of said) {
    expect.soft(ground!.colour, text).toBe('black');
    expect.soft([ground!.x < x, ground!.x + ground!.w > x + 50, ground!.y < y, ground!.y + ground!.h > y, ground!.h < 20], text).toEqual([true, true, true, true, true]);      // every text is 50 wide here
  }
});

test('the words of the average cost stand over its line, and under it where the reading of the bar is', async () => {
  const E = await engine(), canvas = new Canvas(), READING = 44;      // on a phone it takes two lines of 20 px, 4 px from the top
  canvas.clientWidth = 334; canvas.clientHeight = 220;
  E.start(on(canvas), { ...AAPL, readOnly: true });
  await settle();
  for (const [cost, place] of [[110, 'over'], [126, 'over'], [127, 'under'], [129, 'under'], [200, 'out of sight']] as const) {
    E.setCost(cost);
    canvas.texts = []; paint();
    const at = canvas.texts.find(t => /^Avg cost/.test(t.text))!.y, line = canvas.texts.find(t => t.text === `${cost}.00` && t.ground!.h === 18)?.y;
    if (place === 'over') expect.soft(at, `${cost}`).toBeCloseTo(line! - 9, -1);
    if (place === 'under') { expect.soft(at, `${cost}`).toBeGreaterThan(line!); expect.soft(at - 8, `${cost}`).toBeGreaterThanOrEqual(READING); }
    if (place === 'out of sight') expect.soft(at, `${cost}`).toBeLessThan(-8);
  }
});

test('no price of the axis looks out from under a tag', async () => {
  answers['/api/levels'] = { levels: [{ price: 111.5, gap: -0.12, reasons: ['Demand zone'], model_return: null }] };
  const { canvas } = await started(), axis = canvas.texts.filter(t => t.x === 900 - 74 + 8), tags = axis.filter(t => t.ground!.h === 18), names = axis.filter(t => t.ground!.h !== 18 && t.y < 400);
  expect(tags.map(t => t.text)).toEqual(['100.00', '111.50', '125.00']);
  expect(names.length).toBeGreaterThan(2);
  for (const { text, y } of names) for (const tag of tags) expect.soft(Math.abs(y - tag.y), `${text} beside ${tag.text}`).toBeGreaterThanOrEqual(14);
});

test('the marks of the trades stay when they cannot be read again, but not for another symbol', async () => {
  const { E } = await started();
  expect(E.state.trades).toHaveLength(1);
  answers['/api/trades'] = { error: 'no' };
  win.fire('vc-sheet'); await settle();
  expect(E.state.trades).toHaveLength(1);
  E.setSymbol('KO'); await settle();
  expect(E.state.trades).toHaveLength(0);
});

test('extended hours and entry levels are those of the symbol shown, whatever comes late or not at all', async () => {
  const after = (price: number) => ({ price, pct: 0.008, session: 'post' }), level = (price: number) => ({ levels: [{ price, gap: -0.12, reasons: ['Demand zone'], model_return: null }] });
  answers['/api/ext'] = { AAPL: after(126), KO: after(127) }; answers['/api/levels'] = level(110);
  const { E, canvas } = await started(), drawn = () => written(canvas, /^(Entry|After hours)/);
  expect(drawn()).toEqual(['Entry 1 · 110.00 · 12% below · Demand zone', 'After hours 126.00 (+0.80%)']);
  const land = holdBack();
  await vi.advanceTimersByTimeAsync(300000);        // both are asked for again
  held = null; answers['/api/levels'] = level(115);
  E.setSymbol('KO'); await settle();
  land(); await settle();
  expect(drawn()).toEqual(['Entry 1 · 115.00 · 12% below · Demand zone', 'After hours 127.00 (+0.80%)']);
  answers['/api/ext'] = answers['/api/levels'] = { error: 'no' };
  E.setSymbol('MSFT'); await settle();
  expect(drawn()).toEqual([]);
});

test('a symbol without prices leaves only its name in the title, not the price of the one before', async () => {
  const { E } = await started();
  answers['/api/chart'] = { error: 'not found' };
  E.setSymbol('NONE.BK'); await settle();
  expect([page.title, E.ui.msg, E.ui.status, E.legend()]).toEqual(['NONE · Vaultchart', 'Could not load NONE.BK: not found', 'Update failed: not found', null]);
  answers['/api/chart'] = { bars: [], meta: {} };
  E.setSymbol('KO'); await settle();
  expect([page.title, E.ui.msg, E.ui.status]).toEqual(['KO · Vaultchart', 'No 1d price data for KO.', 'No prices']);
});

test('a chart that could not be read again keeps its bars, says that they are late, and goes on asking for the newest', async () => {
  const good = answers['/api/chart'], { E } = await started();
  answers['/api/chart'] = { error: 'no answer' };
  E.reload(); await settle();
  expect([E.state.bars.length, E.ui.msg, E.ui.late, page.title]).toEqual([40, '', true, 'AAPL 125.00 · Vaultchart']);
  answers['/api/chart'] = { ...good as object, bars: daily(126) };
  await vi.advanceTimersByTimeAsync(5000);
  expect([E.state.bars.at(-1)!.c, E.ui.late]).toEqual([126, false]);
  answers['/api/chart'] = { error: 'no answer' };
  E.setIntervalId('1w'); await settle();
  expect([E.state.bars.length, E.ui.msg], 'the bars of another interval do not stand in').toEqual([0, 'Could not load AAPL: no answer']);
});

test('a drawing in the days to come stays on its day when that day is there, over a weekend and a holiday', async () => {
  const noon = (iso: string) => Date.parse(iso + 'T12:00:00Z') / 1000, open = (t: number) => ![0, 6].includes(new Date(t * 1000).getUTCDay()) && t !== noon('2026-02-16');
  const until = (iso: string) => { const all = []; for (let t = noon('2026-01-01'); t <= noon(iso); t += DAY) if (open(t)) all.push({ t, o: 99, h: 102, l: 98, c: 100, v: 1 }); return all; };
  answers['/api/chart'] = { ...answers['/api/chart'] as object, bars: until('2026-02-19') };                       // a Thursday, after a Monday without trade
  const { E, canvas } = await started(), at = (x: number) => { E.setTool('vline'); canvas.fire('pointerdown', { button: 0, pointerId: 1, clientX: x, clientY: 200 }); return E.dlist().at(-1)!.pts[0].t; };
  const places = Array.from({ length: 60 }, (_, i) => at(400 + 8 * i)).filter(t => t > noon('2026-02-19'));
  expect([...new Set(places)].slice(0, 6).map(t => new Date(t * 1000).toISOString().slice(0, 10))).toEqual(['2026-02-20', '2026-02-23', '2026-02-24', '2026-02-25', '2026-02-26', '2026-02-27']);
});

test('each change of the look of a drawing is taken back by itself, and what is typed or picked in one go at once', async () => {
  put('drawings', LINE);
  const { E } = await started(), style = () => E.dlist()[0].style, was = { ...LINE.AAPL[0].style };
  E.select('line');
  E.setStyle('width', 6); E.setStyle('width', 4);
  for (const color of ['#111111', '#222222', '#333333']) E.setStyle('color', color);
  E.undo(); expect([style().color, style().width]).toEqual([was.color, 4]);
  E.undo(); expect(style().width).toBe(6);
  E.undo(); expect(style()).toEqual(was);
  E.select('line'); E.setStyle('width', was.width);
  E.undo(); expect(style(), 'the same value again was no change').toEqual(was);
});

test('a read-only chart keeps its own indicators when another window changes those of the chart page', async () => {
  const { E } = await started({ ...AAPL, readOnly: true });
  put('inds', [{ uid: 'rsi', id: 'rsi', params: { len: 14 }, colors: ['#e8a33d'] }]);
  win.fire('storage', { key: 'vc.inds' });
  expect(E.state.inds).toEqual([]);
});

const STYLE = { color: '#5aa9e6', width: 3, dash: 'dashed', fill: true, text: 'Text', size: 14 };
const SAVED = {
  AAPL: [{ id: 'a1', type: 'trend', style: STYLE, pts: [{ t: START, p: 101 }, { t: START + 9 * DAY, p: 109 }] }, { type: 'trend', a: { t: START, p: 102 }, b: { t: START + 5 * DAY, p: 104 } }],
  'META80.BK': [{ type: 'hline', p: 12.5 }, { id: 'm1', type: 'text', style: { ...STYLE, text: 'Demo' }, pts: [{ t: START, p: 13 }] }],
};
test('a chart that could not be loaded is asked for again when its symbol is chosen again, but not while an answer is on its way', async () => {
  const good = answers['/api/chart'];
  answers['/api/chart'] = { error: 'no answer' };
  const { E } = await started();
  expect([charts(), E.state.bars.length]).toEqual([1, 0]);
  answers['/api/chart'] = good;
  E.setSymbol('AAPL'); await settle();
  expect([charts(), E.state.bars.length, page.title]).toEqual([2, 40, 'AAPL 125.00 · Vaultchart']);
  E.setSymbol('AAPL'); await settle();
  expect(charts()).toBe(2);
  const land = holdBack();
  E.setSymbol('KO'); E.setSymbol('KO');
  expect(charts()).toBe(3);
  land(); await settle();
});

test('every saved drawing is there after start, in the old form too, and after going to another symbol and back', async () => {
  put('drawings', SAVED);
  const { E } = await started(), OLD = { color: '#e8a33d', width: 2, dash: 'solid', fill: true, text: 'Text', size: 14 };
  const check = (all: unknown) => expect(all).toEqual({
    AAPL: [SAVED.AAPL[0], { id: expect.any(String), type: 'trend', style: OLD, pts: [{ t: START, p: 102 }, { t: START + 5 * DAY, p: 104 }] }],
    'META80.BK': [{ id: expect.any(String), type: 'hline', style: OLD, pts: [{ t: 0, p: 12.5 }] }, SAVED['META80.BK'][1]],
  });
  check(E.state.drawings);
  E.setSymbol('META80.BK'); await settle();
  expect(E.dlist().length).toBe(2);
  E.setSymbol('AAPL'); await settle();
  check(E.state.drawings);
  E.select('a1'); E.setStyle('width', STYLE.width);          // saves them all
  check(got('drawings'));
  E.stop(); E.start(on(new Canvas()), { symbol: 'META80.BK', interval: '1d' }); await settle();
  check(E.state.drawings);
});

test('every stored setting is read under its own name, and written back under it in the same form', async () => {
  const RSI = { uid: 'r', id: 'rsi', params: { len: 9 }, colors: ['#c77dff'] }, TREND = { trend: { color: '#5aa9e6', width: 3, dash: 'dashed', fill: true, size: 14 } };
  const stored = { type: 'ha', log: true, watch: ['KO'], toolStyle: TREND, showTrades: false, showLevels: false, showExt: false, barW: 12, magnet: true };
  for (const [key, value] of Object.entries(stored)) put(key, value);
  put('inds', [RSI, { uid: 'x', id: 'gone', params: {}, colors: [] }]);        // an indicator that is no longer there
  const { E } = await started();
  expect(E.state).toMatchObject({ ...stored, inds: [RSI] });
  E.setType('line'); E.zoom(1); E.updateInst(E.state.inds[0], { len: 21 }, ['#5aa9e6']);
  for (const key of ['log', 'magnet', 'showTrades', 'showLevels', 'showExt'] as const) E.toggle(key);
  expect(Object.fromEntries(['type', 'log', 'inds', 'showTrades', 'showLevels', 'showExt', 'barW', 'magnet'].map(key => [key, got(key)]))).toEqual({
    type: 'line', log: false, inds: [{ ...RSI, params: { len: 21 }, colors: ['#5aa9e6'] }], showTrades: true, showLevels: true, showExt: true, barW: 15, magnet: false });
});

test('a list changed on another page since the last visit is read again, not written over', async () => {
  put('watch', ['SPY']);
  const { E } = await started();
  E.stop();
  put('watch', ['SPY', 'KO']);
  E.start(on(new Canvas()), AAPL);
  expect(E.state.watch).toEqual(['SPY', 'KO']);
});

test('a change of the watchlist is shown with the quotes of what came, and is not written here: the lists have one place where they are kept', async () => {
  put('watch', ['SPY', 'KO']);
  const { E } = await started();
  asked = [];
  let told = 0;
  E.subscribe(() => { told++; });
  E.setWatch(['KO', 'VT']);
  expect([E.state.watch, told, got('watch')]).toEqual([['KO', 'VT'], 1, ['SPY', 'KO']]);
  expect(asked).toEqual(['/api/quotes?symbols=VT']);
});

// ----- fingers -----
type Finger = [id: number, x: number, y: number];
const touch = (canvas: Canvas, type: string, [pointerId, clientX, clientY]: Finger) => canvas.fire('pointer' + type, { pointerType: 'touch', button: 0, pointerId, clientX, clientY });
/** The bar under a point, as a number with a fraction: what must stay under the fingers. */
const barAt = (E: Engine, x: number) => E.state.right - (900 - 74 - x - E.state.barW / 2) / E.state.barW;
const drawn = (E: Engine) => [E.dlist().length, E.state.draft, E.state.drawings.AAPL];

test('two fingers zoom around the point between them and move with it, and the one that stays goes on panning', async () => {
  const { E, canvas } = await started();
  touch(canvas, 'down', [1, 500, 200]); touch(canvas, 'down', [2, 600, 200]);
  const held = barAt(E, 550), { barW } = E.state;
  touch(canvas, 'move', [1, 450, 200]); touch(canvas, 'move', [2, 650, 200]); paint();
  expect(E.state.barW).toBeCloseTo(barW * 2);
  expect(barAt(E, 550)).toBeCloseTo(held);
  touch(canvas, 'move', [1, 410, 200]); touch(canvas, 'move', [2, 610, 200]); paint();       // both 40 px to the left
  expect(E.state.barW).toBeCloseTo(barW * 2);
  expect(barAt(E, 510)).toBeCloseTo(held);
  touch(canvas, 'up', [2, 610, 200]);
  const { right } = E.state;
  touch(canvas, 'move', [1, 442, 200]); paint();                                            // 32 px back, at 16 px a bar
  expect([E.state.barW, E.state.right]).toEqual([barW * 2, right - 2]);
  touch(canvas, 'up', [1, 442, 200]);
  touch(canvas, 'move', [1, 300, 200]);
  expect(E.state.right).toBe(right - 2);
  expect(got('barW')).toBeCloseTo(barW * 2);
});

test('a tap reads the bar under it, as the pointer does, until the chart is moved or something else is touched', async () => {
  const { E, canvas } = await started(), read = () => { paint(); return E.ui.hover; }, LATEST = 39;
  const lift = (...finger: Finger) => { touch(canvas, 'up', finger); touch(canvas, 'leave', finger); }, tap = (x: number) => { touch(canvas, 'down', [1, x, 200]); lift(1, x, 200); return read(); };
  expect(tap(500)).toBe(Math.round(barAt(E, 500)));
  expect(tap(600)).toBe(Math.round(barAt(E, 600)));
  touch(canvas, 'down', [1, 600, 200]); touch(canvas, 'move', [1, 640, 200]); lift(1, 640, 200);
  expect(read(), 'after one finger moved it').toBe(LATEST);
  expect(tap(500)).not.toBe(LATEST);
  touch(canvas, 'down', [1, 500, 200]); touch(canvas, 'cancel', [1, 500, 200]); touch(canvas, 'leave', [1, 500, 200]);
  expect(read(), 'after the page was scrolled').toBe(LATEST);
  expect(tap(500)).not.toBe(LATEST);
  page.fire('pointerdown', { pointerType: 'touch', target: canvas });
  expect(read()).not.toBe(LATEST);
  page.fire('pointerdown', { pointerType: 'touch', target: {} });
  expect(read(), 'after a touch elsewhere').toBe(LATEST);
});

test('a pinch goes no further than the zoom does, also with fingers that begin at one point', async () => {
  const { E, canvas } = await started();
  touch(canvas, 'down', [1, 500, 200]); touch(canvas, 'down', [2, 500, 200]);
  touch(canvas, 'move', [2, 820, 200]); paint();
  expect(E.state.barW).toBe(60);
  touch(canvas, 'move', [2, 501, 200]); touch(canvas, 'move', [1, 500, 200]); paint();
  expect(E.state.barW).toBeGreaterThanOrEqual(1.5);
  expect(Number.isFinite(E.state.right)).toBe(true);
});

test('with a price range set by hand, two fingers move the chart up and down as well', async () => {
  const { E, canvas } = await started();
  drag(canvas, 860, 200);                     // on the price axis
  const { a, b } = E.state.yr!;
  touch(canvas, 'down', [1, 500, 200]); touch(canvas, 'down', [2, 600, 200]);
  touch(canvas, 'move', [1, 500, 230]); touch(canvas, 'move', [2, 600, 230]);
  expect(E.state.yr!.a).toBeGreaterThan(a);
  expect(E.state.yr!.b - E.state.yr!.a).toBeCloseTo(b - a);
});

test.each(['trend', 'hline', 'text', 'brush', 'channel'])('a pinch with the tool %s in hand draws nothing, and the tool stays in hand', async tool => {
  const { E, canvas } = await started();
  E.setTool(tool);
  touch(canvas, 'down', [1, 300, 200]); touch(canvas, 'move', [1, 320, 210]);
  touch(canvas, 'down', [2, 500, 200]); touch(canvas, 'move', [2, 560, 200]);
  touch(canvas, 'up', [2, 560, 200]); touch(canvas, 'move', [1, 250, 200]); touch(canvas, 'up', [1, 250, 200]);
  expect([...drawn(E).slice(0, 2), E.state.tool]).toEqual([0, null, tool]);
  expect(got('drawings')).toBeUndefined();
});

test('a finger places a point where it is lifted, and a pinch between two points keeps the first', async () => {
  const { E, canvas } = await started();
  E.setTool('trend');
  touch(canvas, 'down', [1, 300, 200]);
  expect(E.state.draft).toBeNull();
  touch(canvas, 'move', [1, 340, 220]); touch(canvas, 'up', [1, 340, 220]);
  const first = structuredClone(E.state.draft!.pts);
  expect(first).toHaveLength(1);
  touch(canvas, 'down', [1, 300, 200]); touch(canvas, 'down', [2, 400, 200]); touch(canvas, 'move', [2, 500, 200]);
  touch(canvas, 'up', [1, 300, 200]); touch(canvas, 'up', [2, 500, 200]); paint();
  expect(E.state.draft!.pts).toEqual(first);
  touch(canvas, 'down', [1, 600, 150]); touch(canvas, 'up', [1, 600, 150]);
  expect([E.dlist()[0].pts[0], E.dlist()[0].pts.length, E.state.tool]).toEqual([first[0], 2, '']);
});

test('a pinch that begins on a drawing leaves it where it is, and nothing of it can be taken back', async () => {
  put('drawings', LINE);
  const { E, canvas } = await started(), y = canvas.texts.find(t => t.text === '111.11')!.y;
  touch(canvas, 'down', [1, 100, y]); touch(canvas, 'move', [1, 100, y + 30]);
  expect(E.dlist()[0].pts[0].p).not.toBe(111.11);
  touch(canvas, 'down', [2, 300, y]);
  expect([E.dlist()[0].pts[0].p, E.state.sel]).toEqual([111.11, null]);
  touch(canvas, 'move', [2, 350, y]); touch(canvas, 'up', [1, 100, y + 30]); touch(canvas, 'up', [2, 350, y]);
  E.undo();
  expect([E.dlist(), got('drawings')]).toEqual([LINE.AAPL, LINE]);
});

test('a touch that the system takes away draws nothing and moves nothing', async () => {
  put('drawings', LINE);
  const { E, canvas } = await started(), y = canvas.texts.find(t => t.text === '111.11')!.y;
  touch(canvas, 'down', [1, 100, y]); touch(canvas, 'move', [1, 100, y + 30]); touch(canvas, 'cancel', [1, 100, y + 30]);
  for (const tool of ['hline', 'brush']) { E.setTool(tool); touch(canvas, 'down', [1, 300, 100]); touch(canvas, 'move', [1, 340, 140]); touch(canvas, 'cancel', [1, 340, 140]); }
  expect([E.dlist(), got('drawings')]).toEqual([LINE.AAPL, LINE]);
});

test('a finger that rests on a drawing does not remove it, as the other button of a mouse does', async () => {
  put('drawings', LINE);
  const { E, canvas } = await started(), clientY = canvas.texts.find(t => t.text === '111.11')!.y;
  canvas.fire('contextmenu', { pointerType: 'touch', clientX: 100, clientY });
  touch(canvas, 'down', [1, 100, clientY]); canvas.fire('contextmenu', { clientX: 100, clientY }); touch(canvas, 'up', [1, 100, clientY]);
  expect(E.dlist()).toHaveLength(1);
  canvas.fire('contextmenu', { pointerType: 'mouse', clientX: 100, clientY });
  expect(E.dlist()).toHaveLength(0);
});

test('a read-only chart can be pinched, and keeps the zoom to itself', async () => {
  put('barW', 8);
  const { E, canvas } = await started({ ...AAPL, readOnly: true });
  touch(canvas, 'down', [1, 500, 200]); touch(canvas, 'down', [2, 600, 200]); touch(canvas, 'move', [2, 700, 200]); touch(canvas, 'up', [2, 700, 200]); touch(canvas, 'up', [1, 500, 200]);
  expect([E.state.barW, got('barW')]).toEqual([16, 8]);
});

test('a pinch on a trackpad zooms around the pointer in small steps, and a wheel with Ctrl does not leap', async () => {
  const { E, canvas } = await started(), wheel = (deltaY: number, more = {}) => { canvas.fire('wheel', { clientX: 500, clientY: 200, deltaX: 0, deltaY, ...more }); paint(); return E.state.barW; };
  const under = barAt(E, 500), was = E.state.barW, plain = wheel(-4) / was, pinched = wheel(-4, { ctrlKey: true }) / (was * plain);
  expect(pinched - 1).toBeGreaterThan(5 * (plain - 1));
  expect(barAt(E, 500)).toBeCloseTo(under);
  const before = E.state.barW;
  expect(wheel(-120, { ctrlKey: true }) / before).toBeLessThan(1.3);
  const { barW } = E.state;
  expect(wheel(-4, { ctrlKey: true, deltaX: 30 }), 'fingers that drift sideways still zoom').toBeGreaterThan(barW);
});

test('the number pad zooms and moves the chart, with Num Lock on as well as off', async () => {
  const { E } = await started(), { barW, right } = E.state;
  press('+', { code: 'NumpadAdd' }); expect(E.state.barW).toBe(barW * 1.25);
  press('-', { code: 'NumpadSubtract' }); expect(E.state.barW).toBe(barW);
  for (const key of ['4', 'ArrowLeft']) press(key, { code: 'Numpad4' });
  expect(E.state.right).toBe(right - 6);
  for (const key of ['6', 'ArrowRight']) press(key, { code: 'Numpad6' });
  expect(E.state.right).toBe(right);
  press('4', { code: 'Digit4' });
  expect([E.state.right, E.ui.focusSearch]).toEqual([right, 0]);
});

// ----- drawings that must not be lost -----
test('while another symbol loads, its drawings do not stand over the bars of the old one, and none can be made or taken back there', async () => {
  put('drawings', { KO: [{ ...LINE.AAPL[0], pts: [{ t: 0, p: 110 }] }] });
  const { E, canvas } = await started(), line = () => written(canvas, /^110\.00$/), y = canvas.texts.find(t => t.text.startsWith('110'))?.y ?? 200;
  const land = holdBack(), grid = line().length;
  E.setSymbol('KO');
  expect(line()).toHaveLength(grid);
  drag(canvas, 100, y); expect(E.state.sel).toBeNull();
  E.setTool('hline'); canvas.fire('pointerdown', { button: 0, pointerId: 1, clientX: 300, clientY: 200 });
  expect(E.dlist()).toHaveLength(1);
  E.setTool(''); land(); await settle();
  expect(line()).toHaveLength(grid + 1);
});

test('two windows that draw at once keep the drawings of both, and taking one back leaves those of the other', async () => {
  put('drawings', LINE);
  const { E } = await started(), theirs = { ...LINE.AAPL[0], id: 'theirs' }, ids = () => got('drawings').AAPL.map((d: { id: string }) => d.id);
  E.select('line'); E.duplicateSelected();
  const mine = E.state.sel;
  put('drawings', { ...got('drawings'), AAPL: [...got('drawings').AAPL, theirs], KO: [theirs] });      // the other window writes, and this one is not told in time
  E.setStyle('color', '#5aa9e6');
  expect([ids(), got('drawings').KO, got('drawings').AAPL[1].style.color]).toEqual([['line', mine, 'theirs'], [theirs], '#5aa9e6']);
  E.undo();
  expect([ids(), got('drawings').AAPL[1].style.color], 'first the colour is taken back').toEqual([['line', mine, 'theirs'], LINE.AAPL[0].style.color]);
  E.undo();
  expect(ids()).toEqual(['line', 'theirs']);
  put('drawings', { ...got('drawings'), AAPL: [theirs] });                                             // the other one removes a line
  win.fire('storage', { key: 'vc.drawings' });
  expect(E.dlist().map(d => d.id)).toEqual(['theirs']);
  E.clearDrawings(); E.undo();
  expect(ids()).toEqual(['theirs']);
});

test('while the drawings are hidden, taking up a tool brings them back, and hiding them puts the tool down', async () => {
  put('drawings', LINE);
  const { E, canvas } = await started(), line = () => written(canvas, /^111\.11$/).length;
  E.toggle('hideDraw');
  expect([line(), E.state.hideDraw]).toEqual([0, true]);
  E.setTool('');
  expect(E.state.hideDraw, 'putting nothing down changes nothing').toBe(true);
  E.setTool('trend');
  expect([line(), E.state.hideDraw, E.state.tool]).toEqual([1, false, 'trend']);
  canvas.fire('pointerdown', { button: 0, pointerId: 1, clientX: 300, clientY: 200 });
  E.toggle('hideDraw');
  expect([line(), E.state.hideDraw, E.state.tool, E.state.draft]).toEqual([0, true, '', null]);
});

test('drawings of the first version are the same ones at every reading, so that two windows do not double them', async () => {
  put('drawings', SAVED);
  const { E } = await started(), count = E.dlist().length;
  win.fire('storage', { key: 'vc.drawings' });
  expect(E.dlist()).toHaveLength(count);
  E.select(E.dlist()[1].id); E.setStyle('width', 4);
  expect([got('drawings').AAPL.length, got('drawings').AAPL[1].style.width, got('drawings')['META80.BK'].length]).toEqual([2, 4, 2]);
});

test('a drawing that cannot be saved stays on the chart, that is said once, and it is kept with the next one that can', async () => {
  put('drawings', LINE);
  const { E, canvas } = await started(), store = localStorage.setItem, place = (y: number) => { E.setTool('hline'); drag(canvas, 300, y); };
  localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  place(200); expect(E.ui.unsaved).toBe(1);
  place(260); expect([E.ui.unsaved, E.dlist().length, got('drawings')]).toEqual([1, 3, LINE]);
  E.stop(); E.start(on(new Canvas()), AAPL); await settle();
  expect(E.dlist()).toHaveLength(3);                     // the page was left and opened again
  localStorage.setItem = store;
  E.select('line'); E.setStyle('width', 3);
  expect([E.ui.unsaved, got('drawings').AAPL.length]).toEqual([0, 3]);
});

test('what cannot be read in the storage does not take the drawings away', async () => {
  put('drawings', LINE);
  const { E } = await started();
  for (const text of ['', 'not json', '[1]']) { kept.set('vc.drawings', text); win.fire('storage', { key: 'vc.drawings' }); expect(E.dlist(), text).toHaveLength(1); }
  expect(got('drawings.unread'), 'and is itself put aside').toBe('[1]');
  kept.delete('vc.drawings'); E.select('line'); E.setStyle('width', 3);
  expect(got('drawings').AAPL).toHaveLength(1);
});

// ----- indicators, words and table -----
test('the settings of every indicator can be applied as they are, and the labels of the zones can be turned on and off', async () => {
  const { E } = await started();
  for (const [id, { params }] of Object.entries(E.INDICATORS)) for (const [key, , usual, step, onOff] of params) {
    const steps = (usual - step) / step;
    if (!onOff) expect.soft([usual >= step, Math.abs(steps - Math.round(steps)) < 1e-9], `${id} ${key}: what its field starts with`).toEqual([true, true]);
  }
  expect(E.INDICATORS.smc.params.find(([key]) => key === 'labels')).toEqual(['labels', 'Swing labels', 0, 1, true]);
  E.addInd('smc');
  const zones = E.state.inds.at(-1)!;
  for (const labels of [1, 0]) { E.updateInst(zones, { labels }, zones.colors); expect(got('inds').at(-1).params.labels).toBe(labels); }
});

/** What each of the 26 indicators draws, and its lines of reference (B28 and B29 of docs/vaultchart/research/gaps-current-app.md). */
const DRAWS: Record<string, [series: string, levels?: number[]]> = {
  vol: ['Vol Avg'], sma: ['SMA'], ema: ['EMA'], wma: ['WMA'], hma: ['HMA'], vwma: ['VWMA'], bb: ['Basis Upper Lower'], kc: ['Basis Upper Lower'], dc: ['Upper Lower Mid'], vwap: ['VWAP'], ichi: ['Conv Base Lag A B'], psar: ['SAR'], st: ['Up Down'], smc: [''],
  rsi: ['RSI', [30, 70]], macd: ['Hist MACD Signal', [0]], stoch: ['%K %D', [20, 80]], stochrsi: ['%K %D', [20, 80]], atr: ['ATR'], adx: ['ADX +DI -DI', [25]], cci: ['CCI', [-100, 100]], obv: ['OBV'], mfi: ['MFI', [20, 80]], willr: ['%R', [-80, -20]], roc: ['ROC', [0]], mom: ['Mom', [0]],
};
test('all 26 indicators draw what they did, with their lines of reference', async () => {
  const { E } = await started(), wave = Array.from({ length: 200 }, (_, i) => 100 + (10 + i / 10) * Math.sin(i / 6)), shifted = (by: number) => wave.map(v => v + by);
  const series = { n: wave.length, t: wave.map((_, i) => START + i * DAY), o: shifted(-1), h: shifted(2), l: shifted(-2), c: wave, v: shifted(900), hl2: wave, hlc3: wave, session: (i: number) => i < 100 ? 1 : 2 };
  type Drawn = { plots: { label: string; data: number[] }[]; levels?: { v: number }[]; zones?: { text: string }[]; segs?: { text: string }[]; marks?: { text: string }[] };
  const drawn = (id: string, more = {}) => { const { params, colors, calc } = E.INDICATORS[id] as unknown as Engine['INDICATORS'][string] & { calc: (s: typeof series, p: object, colours: string[]) => Drawn }; return calc(series, { ...Object.fromEntries(params.map(([key, , usual]) => [key, usual])), ...more }, colors.map(c => c[1])); };
  expect(Object.keys(E.INDICATORS).sort()).toEqual(Object.keys(DRAWS).sort());
  for (const [id, [labels, levels = []]] of Object.entries(DRAWS)) {
    const { plots, levels: lines = [] } = drawn(id);
    expect.soft([plots.map(p => p.label).join(' '), lines.map(l => l.v).sort((a, b) => a - b)], id).toEqual([labels, levels]);
    for (const p of plots) expect.soft(p.data.some(Number.isFinite), `${id} ${p.label} has values`).toBe(true);
  }
  expect(drawn('vwap').plots[0].data[100], 'VWAP begins again with a session').toBeCloseTo(wave[100]);
  const { zones, segs, marks } = drawn('smc', { swing: 5, labels: 1 }), said = (all: { text: string }[] = []) => [...new Set(all.map(z => z.text))].sort();
  expect([said(zones).every(t => ['DEMAND', 'SUPPLY'].includes(t)), said(zones).length > 0, said(segs).every(t => t === 'BOS'), said(marks).every(t => /^[HL][HL]$/.test(t)), said(marks).length > 0]).toEqual([true, true, true, true, true]);
  expect(drawn('smc', { swing: 5, labels: 0 }).marks).toEqual([]);
});

test('an indicator can be there several times, each moving average in the next colour, and one that is not known is left out', async () => {
  put('inds', [{ uid: 'x', id: 'nothing', params: {}, colors: [] }]);
  const { E } = await started();
  expect(E.state.inds).toEqual([]);
  for (let i = 0; i < 3; i++) E.addInd('sma');
  expect([new Set(E.state.inds.map(i => i.colors[0])).size, new Set(E.state.inds.map(i => i.uid)).size]).toEqual([3, 3]);
  E.removeInd(E.state.inds[1].uid);
  expect(got('inds')).toHaveLength(2);
});

test('an indicator that another window adds is here as well, and what is changed or added here does not take it away', async () => {
  const { E } = await started(), kinds = () => got('inds').map((inst: { id: string }) => inst.id), [volume] = E.state.inds;
  put('inds', [...E.state.inds, { uid: 'theirs', id: 'macd', params: { fast: 12, slow: 26, sig: 9 }, colors: ['#5aa9e6', '#e8a33d'] }]);
  win.fire('storage', { key: 'vc.inds' });
  expect(E.legend()!.items.map(item => item.inst.id)).toEqual(['vol', 'sma', 'rsi', 'macd']);
  E.addInd('cci');
  expect(kinds()).toEqual(['vol', 'sma', 'rsi', 'macd', 'cci']);
  E.updateInst(volume, { len: 30 }, volume.colors);          // its settings were open before the other window wrote
  expect([kinds().length, got('inds')[0].params.len, E.state.inds[0].params.len]).toEqual([5, 30, 30]);
  put('inds', got('inds').slice(1)); win.fire('storage', { key: 'vc.inds' });
  E.updateInst(volume, { len: 40 }, volume.colors);
  expect(kinds(), 'one that the other window took away does not come back').toEqual(['sma', 'rsi', 'macd', 'cci']);
});

test('the three indicators of a first visit are the same ones in every window', async () => {
  const uids = async () => { const { E } = await started(), all = E.state.inds.map(inst => inst.uid); E.stop(); vi.resetModules(); return all; };
  expect(await uids()).toEqual(await uids());
});

test('extended hours bring bars of their own up to one hour, and only the price above that', async () => {
  const { E } = await started({ symbol: 'AAPL', interval: '1h' }), last = () => asked.filter(url => url.startsWith('/api/chart?') && !url.includes('recent')).at(-1);
  expect(last()).toContain('ext=1');
  E.setIntervalId('4h'); await settle();
  expect(last()).not.toContain('ext=1');
  E.setIntervalId('5m'); await settle(); E.toggle('showExt'); await settle();
  expect([last()!.includes('5m'), last()!.includes('ext=1')]).toEqual([true, false]);
});

test('every tool draws once and is put down, and the next drawing of its kind looks as the last was made', async () => {
  const { E, canvas } = await started(), at = (x: number, y: number) => canvas.fire('pointerdown', { button: 0, pointerId: 1, clientX: x, clientY: y });
  expect(Object.keys(E.TOOLS)).toHaveLength(13);
  for (const [tool, { n }] of Object.entries(E.TOOLS)) {
    const before = E.dlist().length;
    E.setTool(tool);
    if (tool === 'brush') { at(200, 150); canvas.fire('pointermove', { clientX: 240, clientY: 190 }); canvas.fire('pointerup'); }
    else for (let i = 0; i < n; i++) { at(200 + 60 * i, 150 + 30 * i); canvas.fire('pointerup'); }
    expect.soft([E.dlist().length, E.state.tool, E.selected()?.type], tool).toEqual([before + 1, '', tool]);
  }
  const rect = () => { E.setTool('rect'); at(300, 100); canvas.fire('pointerup'); at(360, 160); canvas.fire('pointerup'); return E.selected()!.style; };
  expect(rect()).toMatchObject({ width: 2, dash: 'solid', fill: true });
  E.setStyle('dash', 'dotted'); E.setStyle('fill', false);
  expect(rect()).toMatchObject({ dash: 'dotted', fill: false });
});

test('a double click on a text asks for its words, on another drawing it does nothing, and beside them it resets the view', async () => {
  const { E, canvas } = await started(), twice = (clientX: number, clientY: number) => { canvas.fire('dblclick', { clientX, clientY }); paint(); };
  const keepsFocus = () => { const stay = vi.fn(); canvas.fire('mousedown', { preventDefault: stay }); return stay.mock.calls.length === 1; };      // or the press itself would take it out of the field
  E.setTool('text'); canvas.fire('pointerdown', { button: 0, pointerId: 1, clientX: 300, clientY: 200 });
  expect(keepsFocus()).toBe(true);
  canvas.fire('pointerup');
  expect(E.ui.focusText).toBe(1);
  canvas.fire('pointerdown', { button: 0, pointerId: 1, clientX: 500, clientY: 300 });
  expect(keepsFocus(), 'any other press does take it').toBe(false);
  canvas.fire('pointerup');
  paint();
  twice(306, 198); expect(E.ui.focusText).toBe(2);
  E.setTool('hline'); canvas.fire('pointerdown', { button: 0, pointerId: 1, clientX: 300, clientY: 100 }); canvas.fire('pointerup');
  E.zoom(1); const { barW } = E.state;
  twice(100, 100); expect([E.ui.focusText, E.state.barW]).toEqual([2, barW]);
  twice(500, 300); expect(E.state.barW).not.toBe(barW);
});

test('with a price range set by hand a drag of the chart moves it up and down as well', async () => {
  const { E, canvas } = await started();
  drag(canvas, 860, 200);
  const { a } = E.state.yr!;
  drag(canvas, 400, 200);
  expect(E.state.yr!.a).toBeGreaterThan(a);
});

/** Moves the pointer there, and tells whether the chart under it was painted for that. */
const moved = (canvas: Canvas, clientX: number, clientY: number) => { canvas.did = []; canvas.fire('pointermove', { clientX, clientY }); paint(); return canvas.did.length > 0; };
/** What the crosshair says: the price and the day. Nothing when it is not seen. */
const crossed = () => glass.style.display ? [] : glass.children.flatMap(c => c.texts.slice(-1).map(t => t.text));

test('a pointer that only moves over the chart does not paint the chart again, not even the first time, and the crosshair follows it', async () => {
  const { E, canvas } = await started();
  expect([glass.style.display, glass.children.length], 'no crosshair without a pointer').toEqual(['none', 4]);
  expect([moved(canvas, 600, 200), moved(canvas, 610, 210), moved(canvas, 640, 220)]).toEqual([false, false, false]);
  expect(crossed()).toEqual([expect.stringMatching(/^\d+\.\d\d$/), expect.stringMatching(/^\d+ \w+ 2026$/)]);
  const [price, day] = crossed(), bar = E.ui.hover;
  expect(moved(canvas, 600, 240)).toBe(false);
  expect([+crossed()[0] < +price, crossed()[1] === day, E.ui.hover < bar]).toEqual([true, false, true]);
  expect(moved(canvas, 860, 240), 'over the prices it is not seen').toBe(false);
  expect([crossed(), E.ui.hover]).toEqual([[], 39]);
  moved(canvas, 600, 240); canvas.fire('pointerleave'); paint();
  expect([crossed(), E.ui.hover], 'and it goes with the pointer').toEqual([[], 39]);
  const was = glass; E.stop();
  expect(was.gone, 'and with the chart').toBe(true);
});

test('the crosshair takes little memory, and its parts lie on whole pixels of the screen', async () => {
  const { canvas } = await started();
  for (const dpr of [1, 1.25, 1.5, 2, 3]) {
    Object.assign(win, { devicePixelRatio: dpr });
    moved(canvas, 600, 200);
    expect(glass.children.reduce((all, c) => all + c.width * c.height, 0) / (canvas.width * canvas.height), `${dpr}`).toBeLessThan(0.02);
    for (const { style } of glass.children) for (const at of Object.values(style).filter(v => /px$/.test(v))) expect(Math.abs(parseFloat(at) * dpr - Math.round(parseFloat(at) * dpr)), `${dpr}: ${at}`).toBeLessThan(1e-6);
  }
});

test('every paint covers every pixel of the canvas, also where the page ends within one', async () => {
  const { canvas } = await started();
  Object.assign(win, { devicePixelRatio: 1.5 }); canvas.clientWidth = 901; canvas.clientHeight = 601;
  expect(moved(canvas, 600, 200), 'the window is on another screen, which nothing tells the engine').toBe(true);
  expect([canvas.width, canvas.height]).toEqual([1352, 902]);
  expect(canvas.did.filter(([what]) => what !== 'fillStyle').slice(0, 2)).toEqual([['setTransform', 1, 0, 0, 1, 0, 0], ['fillRect', 0, 0, 1352, 902]]);
});

// What is painted under the pointer stays until something calls for a new paint. So whatever can be done to the engine is done here with the pointer on the chart,
// and then the chart must look as one that is painted anew. An export or an event that is not in the lists fails as well.
test('nothing that is done to the chart leaves an old picture under a pointer that moves on', async () => {
  put('drawings', LINE);
  const fonts = Object.assign(new Target(), { ready: Promise.resolve() }); Object.assign(page, { fonts });
  answers['/api/levels'] = { levels: [{ price: 105, gap: 0.2, reasons: ['Low'], model_return: 0.1 }] };
  const { E, canvas } = await started(), at = (clientX: number, clientY: number, more = {}) => ({ button: 0, pointerId: 1, clientX, clientY, deltaX: 0, deltaY: 0, ...more });
  const tick = (ms: number, path: string, answer: unknown) => async () => { answers[path] = answer; await vi.advanceTimersByTimeAsync(ms); };
  const own = (qty: number) => ({ positions: [{ ticker: 'AAPL', symbol: 'AAPL', qty, avg_cost: 104, currency: 'USD', brokers: [] }], warnings: [] });
  const bars = (c: number) => ({ bars: [{ ...daily(125)[39], c }], meta: {} });
  const actions: Record<string, (() => unknown)[]> = {
    expectSymbol: [() => E.expectSymbol('GE')],
    setHideAmounts: [() => E.setHideAmounts(true), () => E.setHideAmounts(false)], setCost: [() => E.setCost(90), () => E.setCost()], setCovered: [() => E.setCovered(true), () => E.setCovered(false)],
    setType: ['line', 'area', 'bars', 'ha', 'candles'].map(type => () => E.setType(type)),
    toggle: (['log', 'magnet', 'hideDraw', 'showTrades', 'showLevels', 'showExt'] as const).flatMap(key => [() => E.toggle(key), () => E.toggle(key)]),
    setTool: [() => E.setTool('trend'), () => canvas.fire('pointerdown', at(300, 150)), () => E.setTool('')],
    select: [() => E.select('line'), () => E.select(null)], setStyle: [() => { E.select('line'); E.setStyle('color', '#ff0000'); }], duplicateSelected: [() => E.duplicateSelected()], undo: [() => E.undo()],
    addInd: [...Object.keys(E.INDICATORS)].map(id => () => E.addInd(id)), updateInst: [() => E.updateInst(E.state.inds.at(-1)!, { len: 9 }, E.state.inds.at(-1)!.colors)], removeInd: [() => { for (const { uid } of [...E.state.inds].slice(3)) E.removeInd(uid); }],
    zoom: [() => E.zoom(1), () => E.zoom(-1)], resetView: [() => { press('ArrowLeft'); E.resetView(); }], setWatch: [() => E.setWatch(['KO'])], snapshot: [() => E.snapshot()], reload: [() => E.reload()],
    setIntervalId: [() => E.setIntervalId('1w'), () => E.setIntervalId('5m'), () => E.setIntervalId('1d')], setSymbol: [() => E.setSymbol('KO'), () => E.setSymbol('AAPL')],
    removeDrawing: [() => E.removeDrawing('line'), () => E.undo()], clearDrawings: [() => E.clearDrawings(), () => E.undo()],
    stop: [() => { E.stop(); E.start(on(canvas), AAPL); }], start: [() => E.start(on(canvas), { ...AAPL, readOnly: true }), () => E.start(on(canvas), AAPL)],
  };
  const events: Record<string, (() => unknown)[]> = {
    pointerdown: [() => canvas.fire('pointerdown', at(500, 200)), () => page.fire('pointerdown', { pointerType: 'touch', target: page })], pointerup: [() => canvas.fire('pointerup', at(500, 200))],
    pointermove: [() => [at(400, 200), at(600, 260, { pointerId: 2 })].forEach(e => canvas.fire('pointerdown', { ...e, pointerType: 'touch' })), () => canvas.fire('pointermove', at(660, 280, { pointerId: 2 })),
      () => [2, 1].forEach(pointerId => canvas.fire('pointerup', at(660, 280, { pointerId }))), () => drag(canvas, 500, 200), () => drag(canvas, 860, 200), () => drag(canvas, 500, 590)], pointerleave: [() => canvas.fire('pointerleave')],
    pointercancel: [() => { canvas.fire('pointerdown', at(500, 200)); canvas.fire('pointermove', at(560, 210)); canvas.fire('pointercancel', at(560, 210)); }],
    mousedown: [() => canvas.fire('mousedown')], dblclick: [() => canvas.fire('dblclick', at(860, 200)), () => canvas.fire('dblclick', at(500, 200))], contextmenu: [() => canvas.fire('contextmenu', at(500, 60))],
    wheel: [() => canvas.fire('wheel', at(500, 200, { deltaY: 60 })), () => canvas.fire('wheel', at(500, 200, { deltaX: 60 })), () => canvas.fire('wheel', at(860, 200, { deltaY: 60 }))],
    keydown: ['+', '-', 'ArrowLeft', 'ArrowRight', 'Escape'].map(key => () => press(key)), contextrestored: [() => canvas.fire('contextrestored')], loadingdone: [() => fonts.fire('loadingdone')],
    'vc-theme': [() => { theme['--color-up'] = '#00ff00'; win.fire('vc-theme'); }], visibilitychange: [() => page.fire('visibilitychange')], 'vc-sheet': [() => { answers['/api/holdings'] = own(3); win.fire('vc-sheet'); }],
    storage: [() => { put('drawings', { AAPL: [{ ...LINE.AAPL[0], id: 'new', pts: [{ t: 0, p: 108 }] }] }); win.fire('storage', { key: 'vc.drawings' }); }, () => { put('inds', []); win.fire('storage', { key: 'vc.inds' }); }],
  };
  const byItself: Record<string, (() => unknown)[]> = {
    'a new price': [tick(5000, '/api/chart', bars(124.5))], 'other holdings': [tick(15000, '/api/holdings', own(5))], 'a price after hours': [tick(30000, '/api/ext', { AAPL: { price: 126, pct: 0.01, session: 'post' } })],
    'a trade and a level': [async () => { answers['/api/trades'] = [{ date: dateOf(30), action: 'SELL', qty: 1, price: 120, currency: 'USD' }]; answers['/api/levels'] = { levels: [] }; await vi.advanceTimersByTimeAsync(300000); }],
    'the size and the pixels of the screen, before they are told': [() => { canvas.clientWidth = 880; }, () => { Object.assign(win, { devicePixelRatio: 2 }); }],
  };
  const reads = ['subscribe', 'subscribeFrame', 'getVersion', 'getFrame', 'legend', 'selected', 'fmtQty', 'dlist', 'lastBars'];
  expect(Object.keys(E).filter(name => typeof E[name as keyof Engine] === 'function' && !reads.includes(name)).sort(), 'every export that is no reading').toEqual(Object.keys(actions).sort());
  expect([...new Set([canvas, page, win, fonts].flatMap(t => t.listeners.map(([type]) => type)))].sort(), 'every event').toEqual(Object.keys(events).sort());

  /** The chart as it is under the pointer: all that was painted since it was last filled from edge to edge. */
  const picture = () => canvas.did.slice(canvas.did.findLastIndex(([what], k) => what === 'fillRect' && canvas.did[k - 2]?.[0] === 'setTransform' && canvas.did[k - 2][1] === 1));
  for (const [what, steps] of Object.entries({ ...actions, ...events, ...byItself })) for (const [k, step] of steps.entries()) {
    canvas.fire('pointermove', at(600, 200)); paint();
    await step(); await settle();
    canvas.fire('pointermove', at(603, 203)); paint();
    const under = picture();
    canvas.fire('contextrestored'); paint();      // which paints it anew and changes nothing
    expect.soft(under, `${what} ${k + 1}`).toEqual(picture());
  }
});

test('a drawing under the pointer is drawn as such, and as before when the pointer has left it', async () => {
  put('drawings', LINE);
  const { E, canvas } = await started(), line = canvas.texts.find(t => t.ground?.colour === LINE.AAPL[0].style.color)!;
  const at = line.y, far = at > 200 ? at - 100 : at + 100;
  moved(canvas, 600, far); expect(moved(canvas, 610, far)).toBe(false);
  expect([moved(canvas, 610, at), canvas.style.cursor], 'over it').toEqual([true, 'grab']);
  expect(moved(canvas, 620, at), 'along it').toBe(false);
  expect(moved(canvas, 620, far), 'away').toBe(true);
  E.setTool('trend'); canvas.fire('pointerdown', { button: 0, pointerId: 1, clientX: 300, clientY: 150 }); paint();
  expect([moved(canvas, 400, 180), moved(canvas, 420, 190)], 'a line that is being drawn follows the pointer').toEqual([true, true]);
});

test('back in the tab, the bars and the quotes are asked for at once', async () => {
  await started();
  asked = [];
  page.fire('visibilitychange'); await settle();
  expect([asked.some(url => url.startsWith('/api/chart?')), asked.some(url => url.startsWith('/api/quotes?'))]).toEqual([true, true]);
});

test('holdings that cannot be read are told apart from holdings that are not here yet', async () => {
  answers['/api/holdings'] = { error: 'no' };
  const { E } = await started();
  expect(E.state.unread).toBe(true);
  answers['/api/holdings'] = { positions: [], warnings: [], latest_trade: '', generated: '2026-02-09' };
  await vi.advanceTimersByTimeAsync(60_000);
  expect([E.state.unread, E.state.holdings.generated]).toEqual([false, '2026-02-09']);
});

test('the view is told in figures once it has been still for a moment, and not at each price', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(START * 1000), { E } = await started();
  expect(E.ui.view).toBeNull();
  await vi.advanceTimersByTimeAsync(400);
  expect(E.ui.view).toMatchObject({ symbol: 'AAPL', name: 'Demo', interval: '1d', currency: 'USD', to: '9 Feb 2026', last: { at: '9 Feb 2026', price: '125.00', by: '0.64' }, high: { price: '127.00', at: '9 Feb 2026' }, low: { price: '98.00', at: '1 Jan 2026' },
    cost: { price: '100.00', pct: 0.25 }, bought: 1, sold: 0, indicators: ['Vol 20', 'SMA 50', 'RSI 14'] });
  const first = E.ui.view, price = async (c: number) => { answers['/api/chart'] = { bars: [{ ...daily(125)[39], c }], meta: {} }; await vi.advanceTimersByTimeAsync(5000); paint(); await vi.advanceTimersByTimeAsync(400); };
  await price(124.5);
  expect(E.state.bars.at(-1)!.c).toBe(124.5);
  expect(E.ui.view, 'a new price by itself').toBe(first);
  now.mockReturnValue(START * 1000 + 60_000);
  await price(124);
  expect(E.ui.view!.last.price, 'a minute later').toBe('124.00');
  E.toggle('showTrades'); paint(); await vi.advanceTimersByTimeAsync(300);
  expect(E.ui.view!.bought, 'not before the view is still').toBe(1);
  await vi.advanceTimersByTimeAsync(100);
  expect(E.ui.view!.bought).toBe(0);
  now.mockRestore();
  answers['/api/chart'] = { error: 'no' };
  E.setSymbol('KO'); await settle();
  expect(E.ui.view).toBeNull();
});

test('the latest bars can be had as a table, the newest first', async () => {
  const { E } = await started(), rows = E.lastBars(3);
  expect(rows.map(r => r.at)).toEqual(['9 Feb 2026', '8 Feb 2026', '7 Feb 2026']);
  expect(rows[0]).toMatchObject({ prices: [{ value: 124, text: '124.00' }, { value: 127 }, { value: 123 }, { value: 125 }], volume: { value: 1039, text: '1.04K' } });
  expect(E.lastBars(60)).toHaveLength(40);
  holdBack(); E.setSymbol('KO');
  expect(E.lastBars(3), 'not those of the symbol before').toEqual([]);
});

test('while the table stands in place of the chart only a letter does something', async () => {
  put('drawings', LINE);
  const { E } = await started();
  E.select('line');
  const { barW, right } = E.state;
  page.layer = TABLE;
  for (const key of ['+', 'ArrowLeft', 'Delete']) press(key);
  press('z', { ctrlKey: true });
  expect([E.state.barW, E.state.right, E.dlist().length]).toEqual([barW, right, 1]);
  press('k');
  expect(E.ui.focusSearch).toBe(1);
});

test('engine.d.ts names exactly what engine.js exports', async () => {
  const types = readFileSync(new URL('../../src/candle/engine.d.ts', import.meta.url), 'utf8');
  expect([...types.matchAll(/^export (?:const|function) (\w+)/gm)].map(m => m[1]).sort()).toEqual(Object.keys(await engine()).sort());
});

test('a chart that was left is there at once when it is chosen again, under the time of its prices and with nothing of the owner on it, until all of it was read anew', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000), { E, canvas } = await started();
  now.mockReturnValue(1_005_000); answers['/api/chart'] = { bars: [{ ...daily(125)[39], c: 124 }], meta: {} };
  await vi.advanceTimersByTimeAsync(5000);                                  // a live price, which is kept with it
  answers['/api/chart'] = { bars: daily(60), meta: { symbol: 'KO', currency: 'USD', timezone: 'UTC', decimals: 2 } };
  E.setSymbol('KO'); await settle();
  now.mockReturnValue(1_065_000);
  const land = holdBack('/api/chart');
  answers['/api/chart'] = { bars: daily(125).map(b => ({ ...b, o: b.o / 2, h: b.h / 2, l: b.l / 2, c: b.c / 2 })), meta: { symbol: 'AAPL', currency: 'USD', timezone: 'UTC', decimals: 2 } };      // it was split meanwhile
  const asks = charts();
  E.setSymbol('AAPL'); await settle();
  expect([charts() - asks, E.legend()!.symbol, E.state.bars.at(-1)!.c, E.ui.at, E.ui.old]).toEqual([1, 'AAPL', 124, 1_005_000, true]);
  expect([page.title, costLabel(canvas), E.legend()!.trades]).toEqual(['KO 60.00 · Vaultchart', [], []]);      // the address's title is the router's
  await vi.advanceTimersByTimeAsync(5000);
  expect(E.ui.view).toBeNull();
  expect(asked.filter(url => url.includes('AAPL') && url.includes('recent=1')), 'no live price is mixed into them').toHaveLength(1);
  land(); await settle();
  expect([E.state.bars.map(b => b.c), page.title, E.ui.at, E.ui.old]).toEqual([daily(125).map(b => b.c / 2), 'AAPL 62.50 · Vaultchart', 1_065_000, false]);
  now.mockRestore();
});

test('a chart that was left and cannot be read again goes, and one that is too old is not shown', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000), { E } = await started(), good = answers['/api/chart'];
  E.setSymbol('KO'); await settle();
  now.mockReturnValue(1_100_000); answers['/api/chart'] = { error: 'no answer' };
  E.setSymbol('AAPL'); await settle();
  expect([E.state.bars.length, E.ui.msg]).toEqual([0, 'Could not load AAPL: no answer']);
  now.mockReturnValue(1_100_000 + 31 * 60_000); answers['/api/chart'] = good;
  const land = holdBack('/api/chart');
  E.setSymbol('KO'); await settle();
  expect([E.state.bars.length, E.ui.at]).toEqual([0, 0]);
  land(); await settle(); now.mockRestore();
});

/** What was asked of the charts since `from`: whole ones, and the newest bars alone. */
const askedOf = (from = 0) => { const all = asked.slice(from).filter(url => url.startsWith('/api/chart?')); return [all.filter(url => !url.includes('recent')).length, all.filter(url => url.includes('recent')).length]; };

test('a chart that was left a moment ago is live and not read again, only its newest bars at once', async () => {
  const { E } = await started();
  E.setSymbol('KO'); await settle();
  const from = asked.length;
  E.setSymbol('AAPL'); page.title = 'AAPL · Vaultchart'; E.setSymbol('AAPL');      // the page tells it, the router writes its title, and the page tells it again
  expect([page.title, E.ui.old, E.ui.status]).toEqual(['AAPL 125.00 · Vaultchart', false, expect.stringMatching(/^prices may be delayed/)]);
  await settle();
  expect(askedOf(from)).toEqual([0, 1]);
  await vi.advanceTimersByTimeAsync(5000);
  expect(askedOf(from)).toEqual([0, 2]);
  E.reload();
  expect(askedOf(from), 'asked for by hand, all of it is read').toEqual([1, 2]);
});

const OLD = /^Not the latest, from \d\d:\d\d$/;
/** AAPL is on the chart as it was a minute ago, and its answer, `next`, waits for `land`. */
async function old(options?: Parameters<Engine['start']>[1], next = answers['/api/chart']) {
  let ms = 1_000_000; vi.spyOn(Date, 'now').mockImplementation(() => ms);
  const { E, canvas } = await started(options);
  E.stop(); ms += 60_000;
  const land = holdBack('/api/chart'); answers['/api/chart'] = next;
  E.start(on(canvas), options ?? AAPL); await settle();
  return { E, canvas, land };
}
/** The colour of the tag with the last price on the axis. */
const lastTag = (canvas: Canvas) => { canvas.texts = []; win.fire('vc-theme'); paint(); return canvas.texts.filter(t => t.text === '125.00' && t.ground!.x > 800).map(t => t.ground!.colour); };

test('bars that are not the latest say so on the chart itself for as long as they are shown, and their last price is not green or red', async () => {
  const { E, canvas, land } = await old();
  expect([written(canvas, OLD).length, lastTag(canvas)]).toEqual([1, ['#3b424c']]);
  await vi.advanceTimersByTimeAsync(600_000);
  expect(written(canvas, OLD), 'an answer that does not come').toHaveLength(1);
  E.reload();
  expect([written(canvas, OLD).length, E.ui.old, E.ui.at], 'read again by hand').toEqual([1, true, 1_000_000]);
  E.setSymbol('KO');
  expect([written(canvas, OLD).length, E.legend()!.symbol, E.ui.old, E.ui.at], 'another one that was never read').toEqual([1, 'AAPL', true, 1_000_000]);
  land(); await settle();
  expect([written(canvas, OLD), E.ui.old, lastTag(canvas)]).toEqual([[], false, ['#3fb68b']]);
});

test('the read-only chart says it too, and has no cost or trades on old bars', async () => {
  const { E, canvas, land } = await old({ ...AAPL, readOnly: true, cost: 100 });
  expect([written(canvas, OLD).length, costLabel(canvas), E.legend()!.trades, E.lastBars(3)]).toEqual([1, [], [], []]);
  land(); await settle();
  expect([written(canvas, OLD), costLabel(canvas).length, E.legend()!.trades.length]).toEqual([[], 1, 1]);
});

test('an interval that was left comes back the same way: nothing of the owner stands on its old bars', async () => {
  let ms = 1_000_000; vi.spyOn(Date, 'now').mockImplementation(() => ms);
  const { E, canvas } = await started();
  E.setIntervalId('1w'); await settle(); ms += 60_000;
  const land = holdBack('/api/chart');
  E.setIntervalId('1d'); await settle();
  expect([written(canvas, OLD).length, E.legend()!.interval, costLabel(canvas), E.legend()!.trades, E.lastBars(3)]).toEqual([1, 'D', [], [], []]);
  land(); await settle();
  expect([written(canvas, OLD), costLabel(canvas).length, E.legend()!.trades.length]).toEqual([[], 1, 1]);
});

test('no drawing stands on old bars, and none can be made there', async () => {
  put('drawings', LINE);
  const { E, canvas, land } = await old(), line = () => { canvas.texts = []; win.fire('vc-theme'); paint(); return canvas.texts.filter(t => t.ground?.colour === LINE.AAPL[0].style.color).length; };
  E.setTool('hline'); canvas.fire('pointerdown', { button: 0, pointerId: 1, clientX: 400, clientY: 200 });
  expect([line(), E.dlist().length]).toEqual([0, 1]);
  land(); await settle();
  expect(line()).toBe(1);
});

/** The same days, the first ones gone and `more` new ones after them. */
const later = (more: number) => { const bars = daily(125); return { bars: [...bars.slice(2), ...Array.from({ length: more }, (_, i) => ({ ...bars[39], t: START + (40 + i) * DAY }))], meta: { symbol: 'AAPL', currency: 'USD', timezone: 'UTC', decimals: 2 } }; };
const dayAt = (E: Engine) => E.state.bars[Math.round(E.state.right)]?.t;

test('new bars go on to the latest in a view that nobody moved', async () => {
  const { E, land } = await old(AAPL, later(5));
  land(); await settle();
  expect([E.state.bars.length, E.state.right]).toEqual([43, 42 + 8]);
});

test('new bars do not move a view that was moved while the old ones were shown, also under the hand', async () => {
  const { E, canvas, land } = await old(AAPL, later(5)), at = { button: 0, pointerId: 1, clientY: 200 };
  canvas.fire('pointerdown', { ...at, clientX: 300 }); canvas.fire('pointermove', { clientX: 300 + 16 * E.state.barW, clientY: 200 }); paint();
  const right = E.state.right, day = dayAt(E);
  expect(right).toBe(39 + 8 - 16);
  land(); await settle();
  expect([E.state.right, dayAt(E)], 'two days fewer before it').toEqual([right - 2, day]);
  canvas.fire('pointermove', { clientX: 300 + 17 * E.state.barW, clientY: 200 }); paint();
  expect(E.state.right, 'and the drag goes on from there').toBe(right - 3);
  canvas.fire('pointerup');
});

test('two fingers that zoom old bars hold the same day when the new ones come', async () => {
  const { E, canvas, land } = await old(AAPL, later(5)), touch = (type: string, pointerId: number, clientX: number) => canvas.fire(type, { pointerType: 'touch', button: 0, pointerId, clientX, clientY: 200 });
  touch('pointerdown', 1, 300); touch('pointerdown', 2, 500); touch('pointermove', 2, 560); paint();
  const day = dayAt(E), right = E.state.right;
  land(); await settle();
  touch('pointermove', 2, 560); paint();
  expect(dayAt(E)).toBe(day);
  expect(E.state.right).toBeCloseTo(right - 2);
});

test('it keeps the last charts, as many as their bars allow', async () => {
  let ms = 1_000_000;
  const now = vi.spyOn(Date, 'now').mockImplementation(() => ms), { E } = await started(), of = (bars: number) => ({ ...answers['/api/chart'] as object, bars: Array.from({ length: bars }, (_, i) => ({ ...daily(125)[0], t: START + i * DAY })) });
  /** Opens them one after another, and says which are still there a minute later. */
  const kept = async (names: string[]) => {
    for (const name of names) { E.setSymbol(name); await settle(); }
    E.setSymbol('LAST'); await settle(); ms += 60_000;
    const land = holdBack('/api/chart'), there = names.filter(name => { E.setSymbol(name); return E.ui.old && E.legend()!.symbol; });
    land(); await settle(); held = null;
    return there;
  };
  const names = Array.from({ length: 14 }, (_, i) => 'S' + i);
  vi.stubGlobal('fetch', async (url: string) => { asked.push(url); const symbol = new URL(url, 'http://x').searchParams.get('symbol') ?? '', path = url.split('?')[0]; if (held && path === '/api/chart') await held; return { json: async () => path === '/api/chart' ? { ...of(symbol[0] === 'B' ? 30_000 : 10), meta: { symbol, currency: 'USD', timezone: 'UTC', decimals: 2 } } : structuredClone(answers[path]) }; });
  expect(await kept(names)).toEqual(names.slice(3));      // and LAST
  expect(await kept(['B1', 'B2', 'B3'])).toEqual(['B2', 'B3']);
  now.mockRestore();
}, 20_000);

const wholes = () => asked.filter(url => url.startsWith('/api/chart?') && !url.includes('recent')).map(url => new URL(url, 'http://x').searchParams.get('symbol'));

test('the chart that is likely to be next is read ahead, one at a time, and opened without asking again', async () => {
  const { E } = await started();
  E.setWatch(['AAPL', 'KO', 'GE', 'V']); await settle(); asked.length = 0;
  const land = holdBack('/api/chart');
  E.expectSymbol('KO'); E.expectSymbol('GE'); E.setSymbol('KO');
  expect(wholes(), 'what is on its way already is waited for').toEqual(['KO']);
  land(); await settle();
  expect([wholes(), page.title], 'from AAPL to KO: GE comes next').toEqual([['KO', 'GE'], 'KO 125.00 · Vaultchart']);
  E.setSymbol('GE');
  expect([page.title, E.ui.old]).toEqual(['GE 125.00 · Vaultchart', false]);
  await settle();
  expect(wholes()).toEqual(['KO', 'GE', 'V']);
  E.setSymbol('AAPL'); await settle();
  expect(wholes(), 'not a neighbour: nothing is read ahead').toEqual(['KO', 'GE', 'V']);
});

test('a chart that could not be read ahead, or that hangs, is asked for when it is opened', async () => {
  let ms = 1_000_000; vi.spyOn(Date, 'now').mockImplementation(() => ms);
  const { E } = await started(), good = answers['/api/chart'], land = holdBack('/api/chart');
  answers['/api/chart'] = { error: 'no answer' };
  E.expectSymbol('KO'); answers['/api/chart'] = good; E.setSymbol('KO');
  land(); await settle();
  expect(page.title).toBe('KO 125.00 · Vaultchart');
  const late = holdBack('/api/chart');
  E.expectSymbol('GE'); ms += 6000; held = null; E.setSymbol('GE'); await settle();
  expect(page.title).toBe('GE 125.00 · Vaultchart');
  E.expectSymbol('V'); expect(wholes().at(-1), 'and does not keep the next one from being read').toBe('GE');
  ms += 6000; E.expectSymbol('V'); await settle();
  expect(wholes().at(-1)).toBe('V');
  E.setSymbol('KO'); await settle();
  late(); await settle(); ms += 60_000;
  holdBack('/api/chart'); E.setSymbol('GE');
  expect(E.ui.at, 'the late answer does not take the place of the newer one').toBe(1_006_000);
});

test('what was read ahead has the time at which it was asked for, and is old after 15 seconds as any other', async () => {
  let ms = 1_000_000; vi.spyOn(Date, 'now').mockImplementation(() => ms);
  const { E } = await started(), land = holdBack('/api/chart');
  E.expectSymbol('KO'); ms += 20_000; land(); await settle(); held = null;
  const later = holdBack('/api/chart');
  E.setSymbol('KO'); await settle();
  expect([E.ui.old, E.ui.at, page.title]).toEqual([true, 1_000_000, 'AAPL 125.00 · Vaultchart']);
  later(); await settle();
  expect([E.ui.old, page.title]).toEqual([false, 'KO 125.00 · Vaultchart']);
});

test('no more than six charts a minute are read for nothing, and those that are opened do not count', async () => {
  let ms = 1_000_000; vi.spyOn(Date, 'now').mockImplementation(() => ms);
  const { E } = await started(), look = async (name: string) => { const before = wholes().length; E.expectSymbol(name); await settle(); return wholes().length - before; };
  let read = 0;
  for (let i = 0; i < 20; i++) read += await look('S' + i);
  expect(read).toBe(6);
  E.setSymbol('S1'); await settle();
  expect([await look('T1'), await look('T2')]).toEqual([1, 0]);
  ms += 61_000;
  expect(await look('T2')).toBe(1);
  answers['/api/chart'] = { error: 'busy' }; ms += 61_000; read = 0;
  for (let i = 0; i < 20; i++) read += await look('T3');
  expect(read, 'one that fails is not asked for on and on').toBe(6);
});

test('nothing is read ahead in the background, with a finger, on a line that is to be spared, or for the read-only chart', async () => {
  const { E } = await started(), line = (connection: unknown) => vi.stubGlobal('navigator', { connection }), look = async () => { const before = wholes().length; E.expectSymbol('KO'); E.setWatch(E.state.watch); await settle(); return wholes().length - before; };
  page.hidden = true; expect(await look(), 'hidden').toBe(0); page.hidden = false;
  Object.assign(win, { matchMedia: () => ({ matches: true }) }); expect(await look(), 'touch').toBe(0); Object.assign(win, { matchMedia: () => ({ matches: false }) });
  line({ saveData: true, effectiveType: '4g', downlink: 10 }); expect(await look(), 'Save-Data').toBe(0);
  line({ saveData: false, effectiveType: '2g', downlink: 2 }); expect(await look(), '2g').toBe(0);
  line({ saveData: false, effectiveType: '3g', downlink: 0.4 }); expect(await look(), 'slow').toBe(0);
  E.expectSymbol('AAPL'); E.expectSymbol(''); await settle(); expect(wholes(), 'the one that is shown, or none').toEqual(['AAPL']);
  line({ saveData: false, effectiveType: '3g', downlink: 5 }); expect(await look(), 'only far away').toBe(1);
  E.stop(); E.expectSymbol('GE'); expect(wholes().at(-1), 'not when no chart runs').toBe('KO');
  E.start(on(new Canvas()), { ...AAPL, readOnly: true }); await settle();
  E.expectSymbol('GE'); expect(wholes()).not.toContain('GE');
});
