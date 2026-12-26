// What the candle chart had to keep (docs/vaultchart/kept.md): all 26 indicators work out and draw, and all 13 drawing tools can be drawn, saved, loaded and undone.
// The page is made by hand, as in engine.test.ts, and here it notes every colour that something is drawn in.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

type Bar = { t: number; o: number; h: number; l: number; c: number; v: number };
type Listener = (event: Record<string, unknown>) => void;
class Canvas {
  clientWidth = 900; clientHeight = 600; width = 0; height = 0; style = { cursor: '' };
  listeners: [string, Listener][] = []; marks: string[] = []; texts: string[] = [];
  addEventListener(type: string, fn: Listener) { this.listeners.push([type, fn]); }
  removeEventListener(type: string, fn: Listener) { this.listeners = this.listeners.filter(([t, f]) => t !== type || f !== fn); }
  fire(type: string, x = 0, y = 0) { for (const [t, fn] of this.listeners) if (t === type) fn({ button: 0, pointerId: 1, clientX: x, clientY: y, preventDefault() {} }); }
  getBoundingClientRect() { return { left: 0, top: 0 }; }
  setPointerCapture() {}
  after() {}
  toBlob(done: (blob: Blob) => void) { done(new Blob()); }
  getContext() {
    const line = () => { this.marks.push(String(pen.strokeStyle)); }, area = () => { this.marks.push(String(pen.fillStyle)); };
    const pen: Record<string, unknown> = { stroke: line, strokeRect: line, fill: area, fillRect: area, fillText: (text: string) => { this.texts.push(text); area(); }, measureText: () => ({ width: 50 }), createLinearGradient: () => ({ addColorStop() {} }) };
    return new Proxy(pen, { get: (of, key) => of[String(key)] ?? (() => {}) });
  }
}

const DAY = 86400, START = Date.UTC(2025, 0, 1) / 1000;
/** 300 days of one year, each a dollar higher than the last: then every figure can be worked out by hand. */
const straight: Bar[] = Array.from({ length: 300 }, (_, i) => ({ t: START + i * DAY, o: 99 + i, h: 101 + i, l: 99 + i, c: 100 + i, v: 1000 }));
/** Waves that go up and then down as a whole, so that everything that can turn does. */
const wavy: Bar[] = Array.from({ length: 300 }, (_, i) => {
  const at = (i: number) => 200 + 12 * Math.sin(i / 7) + 40 * Math.sin(i / 45), c = at(i), o = at(i - 1);
  return { t: START + i * DAY, o, h: Math.max(o, c) + 1, l: Math.min(o, c) - 1, c, v: 1000 + 300 * (i % 5) };
});

let kept: Map<string, string>, frames: (() => void)[], bars: Bar[], asked: string[], over: Canvas[];      // over: the canvases of the crosshair
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  kept = new Map(); frames = []; bars = wavy; asked = []; over = [];
  const deaf = { addEventListener() {}, removeEventListener() {} }, answers: Record<string, unknown> = { '/api/ext': {}, '/api/quotes': {}, '/api/levels': { levels: [] }, '/api/trades': [], '/api/holdings': { positions: [], warnings: [] } };
  vi.stubGlobal('window', { ...deaf, devicePixelRatio: 1 });
  vi.stubGlobal('document', { ...deaf, hidden: false, title: '', documentElement: { dataset: {} }, querySelector: () => null, createElement: (tag: string) => tag === 'canvas' ? new Canvas() : { style: {}, children: over, append: (c: Canvas) => over.push(c), remove: () => { over = []; } } });
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => frames.push(fn));
  vi.stubGlobal('cancelAnimationFrame', () => { frames = []; });      // there is never more than one
  vi.stubGlobal('ResizeObserver', class { constructor(private seen: () => void) {} observe() { this.seen(); } disconnect() {} });
  vi.stubGlobal('fetch', async (url: string) => (asked.push(url), { json: async () => structuredClone(url.startsWith('/api/chart') ? { bars, meta: { symbol: 'AAPL', currency: 'USD', timezone: 'UTC', decimals: 2 } } : answers[url.split('?')[0]]) }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const put = (key: string, value: unknown) => kept.set('vc.' + key, JSON.stringify(value));
const got = (key: string) => JSON.parse(kept.get('vc.' + key) ?? 'null');
/** The app as it is after loading the page: only what the browser kept is still known. */
async function started() {
  vi.resetModules();
  const E = await import('../../src/candle/engine.js'), canvas = new Canvas();
  E.start(canvas as unknown as HTMLCanvasElement, { symbol: 'AAPL', interval: '1d' });
  await vi.advanceTimersByTimeAsync(0);
  /** What a fresh painting is drawn in. */
  const painted = () => { canvas.marks = []; canvas.texts = []; E.setHideAmounts(true); E.setHideAmounts(false); const now = frames; frames = []; now.forEach(paint => paint()); return canvas.marks; };
  painted();
  return { E, canvas, painted };
}

// ----- indicators -----
/** Each indicator, and what it says at the last of the straight bars, which closes at 399. A trend of one a day leaves an average of n days (n - 1) / 2 behind, a weighted one (n - 1) / 3;
 *  a day covers 2 from its low to its high. A dash: there is no value on that day. */
const INDICATORS: Record<string, string[]> = {
  vol: ['1.00K', '1.00K'], sma: ['374.50'], ema: ['389.50'], wma: ['392.67'], hma: ['398.33'], vwma: ['389.50'],
  bb: ['389.50', '401.03', '377.97'], kc: ['389.50', '393.50', '385.50'], dc: ['400.00', '379.00', '389.50'], vwap: ['249.50'],
  ichi: ['395.00', '386.50', '–', '364.75', '347.50'], psar: ['395.00'], st: ['393.00', '–'], smc: [],
  rsi: ['100.00'], macd: ['0.0000', '7.00', '7.00'], stoch: ['93.33', '93.33'], stochrsi: ['50.00', '50.00'], atr: ['2.00'], adx: ['100.00', '50.00', '0.0000'],
  cci: ['126.67'], obv: ['299.00K'], mfi: ['100.00'], willr: ['−6.67'], roc: ['2.31'], mom: ['10.00'],
};
const OVER_THE_PRICE = 'vol sma ema wma hma vwma bb kc dc vwap ichi psar st smc'.split(' ');

test('there are 26 indicators, 14 over the price and 12 in a pane of their own', async () => {
  const { E } = await started();
  expect(Object.keys(E.INDICATORS).sort()).toEqual(Object.keys(INDICATORS).sort());
  expect(Object.keys(E.INDICATORS).filter(id => E.INDICATORS[id].overlay).sort()).toEqual([...OVER_THE_PRICE].sort());
});

test.each(Object.entries(INDICATORS))('the indicator %s can be added, says what it should, and is drawn in each of its colours', async (id, expected) => {
  put('inds', []);
  bars = straight;
  const flat = await started();
  flat.E.addInd(id);
  expect(flat.E.legend()!.items.map((item: { values: { text: string }[] }) => item.values.map(v => v.text))).toEqual([expected]);
  expect(got('inds').map((inst: { id: string }) => inst.id)).toEqual([id]);

  bars = wavy;
  const { E, painted } = await started(), [inst] = E.state.inds, colours: string[] = inst.colors.map((_: string, i: number) => `#00000${i + 1}`);
  E.updateInst(inst, {}, colours);
  E.zoom(-1); E.zoom(-1); E.zoom(-1); E.zoom(-1); E.zoom(-1); E.zoom(-1);      // all of the bars are in the window
  const marks = painted();
  expect(E.ui.panes).toHaveLength(OVER_THE_PRICE.includes(id) ? 1 : 2);
  for (const colour of colours) expect(marks.filter(mark => mark.startsWith(colour)).length, colour).toBeGreaterThan(0);
  E.removeInd(inst.uid);
  expect(painted().filter(mark => colours.some(colour => mark.startsWith(colour)))).toEqual([]);
  expect(got('inds')).toEqual([]);
});

/** The lines that the oscillators are read against. */
const LEVELS: Record<string, number[]> = { rsi: [30, 70], macd: [0], stoch: [20, 80], stochrsi: [20, 80], atr: [], adx: [25], cci: [-100, 100], obv: [], mfi: [20, 80], willr: [-80, -20], roc: [0], mom: [0] };
const FAINT = 'rgba(255,255,255,0.16)';      // LEVEL of the engine, in the dark theme

test.each(Object.entries(LEVELS))('%s is read against the lines %j, and they are drawn', async (id, levels) => {
  put('inds', []);
  const { E, painted } = await started(), of = (pick: (b: Bar) => number) => wavy.map(pick);
  const series = { o: of(b => b.o), h: of(b => b.h), l: of(b => b.l), c: of(b => b.c), v: of(b => b.v), hlc3: of(b => (b.h + b.l + b.c) / 3) };
  E.addInd(id);
  const [inst] = E.state.inds;
  expect((E.INDICATORS[id].calc(series, inst.params, inst.colors).levels ?? []).map((level: { v: number }) => level.v).sort((a: number, b: number) => a - b)).toEqual(levels);
  expect(painted().filter(mark => mark === FAINT)).toHaveLength(levels.length);
});

test('one indicator can be there several times, each new average in the next of six colours, and what the app does not know is left out', async () => {
  put('inds', [{ uid: 'a', id: 'nothing', params: {}, colors: [] }]);
  const { E } = await started();
  expect(E.state.inds).toEqual([]);
  for (const id of ['sma', 'sma', 'ema', 'rsi', 'wma', 'hma', 'vwma', 'sma']) E.addInd(id);
  E.updateInst(E.state.inds[1], { len: 200 }, E.state.inds[1].colors);
  expect(E.legend()!.items.map((item: { label: string }) => item.label)).toEqual(['SMA 50', 'SMA 200', 'EMA 20', 'RSI 14', 'WMA 20', 'HMA 20', 'VWMA 20', 'SMA 50']);
  const averages = E.state.inds.filter((inst: { id: string }) => inst.id !== 'rsi').map((inst: { colors: string[] }) => inst.colors[0]);
  expect(new Set(averages.slice(0, 6)).size).toBe(6);
  expect(averages[6]).toBe(averages[0]);
  E.removeInd(E.state.inds[1].uid);
  expect(got('inds').map((inst: { id: string }) => inst.id), 'only that one goes').toEqual(['sma', 'ema', 'rsi', 'wma', 'hma', 'vwma', 'sma']);
});

test('the zones are named, and their swings when that is asked for', async () => {
  put('inds', []);
  const { E, canvas, painted } = await started();
  E.addInd('smc');
  painted();
  expect(canvas.texts).toEqual(expect.arrayContaining(['SUPPLY', 'DEMAND', 'BOS']));
  expect(canvas.texts.filter(text => /^(HH|HL|LH|LL)$/.test(text))).toEqual([]);
  E.updateInst(E.state.inds[0], { labels: 1 }, E.state.inds[0].colors);
  painted();
  expect(canvas.texts.filter(text => /^(HH|HL|LH|LL)$/.test(text)).length).toBeGreaterThan(0);
});

// ----- drawings -----
/** Each tool, and how often one clicks to place it; the brush is drawn in one stroke. */
const TOOLS: Record<string, number> = { trend: 2, ray: 2, ext: 2, arrow: 2, hline: 1, vline: 1, rect: 2, ellipse: 2, channel: 3, fib: 2, measure: 2, text: 1, brush: 0 };
const COLOUR = '#012345', AT = [[300, 220], [420, 160], [360, 300]];
function draw({ E, canvas }: Awaited<ReturnType<typeof started>>, tool: string) {
  E.setTool(tool);
  if (tool !== 'brush') return AT.slice(0, TOOLS[tool]).forEach(([x, y]) => canvas.fire('pointerdown', x, y));
  canvas.fire('pointerdown', 300, 220);
  for (const [x, y] of [[320, 210], [350, 240], [380, 200]]) canvas.fire('pointermove', x, y);
  canvas.fire('pointerup');
}

test('there are 13 drawing tools', async () => {
  const { E } = await started();
  expect(Object.keys(E.TOOLS).sort()).toEqual(Object.keys(TOOLS).sort());
});

test.each(Object.keys(TOOLS))('the tool %s draws, and what it drew is saved, loaded again and undone', async tool => {
  put('toolStyle', { [tool]: { color: COLOUR } });
  const first = await started(), ours = (marks: string[]) => marks.filter(mark => mark.startsWith(COLOUR)).length;
  expect(ours(first.painted())).toBe(0);
  draw(first, tool);
  const [made] = first.E.dlist();
  expect([first.E.dlist().length, made.type, made.pts.length, first.E.state.tool, first.E.selected()]).toEqual([1, tool, TOOLS[tool] || 4, '', made]);
  expect(ours(first.painted())).toBeGreaterThan(0);
  expect(got('drawings')).toEqual({ AAPL: [made] });
  first.E.undo();
  expect([first.E.dlist(), ours(first.painted()), got('drawings')]).toEqual([[], 0, { AAPL: [] }]);

  draw(first, tool);
  const [saved] = structuredClone(first.E.dlist());
  first.E.stop();
  const later = await started();
  expect(later.E.dlist()).toEqual([saved]);
  expect(ours(later.painted())).toBeGreaterThan(0);
  later.E.removeDrawing(saved.id);
  expect(got('drawings')).toEqual({ AAPL: [] });
  later.E.undo();
  expect(later.E.dlist()).toEqual([saved]);
});

test('a new drawing looks like the last one of its tool, and like the usual one before that', async () => {
  const first = await started();
  draw(first, 'trend');
  expect(first.E.selected()!.style).toEqual({ color: '#e8a33d', width: 2, dash: 'solid', fill: true, text: 'Text', size: 14 });
  first.E.setStyle('color', COLOUR);
  first.E.setStyle('width', 4);
  first.E.setStyle('dash', 'dotted');
  const later = await started();
  draw(later, 'trend');
  expect(later.E.selected()!.style).toMatchObject({ color: COLOUR, width: 4, dash: 'dotted' });
  draw(later, 'ray');
  expect(later.E.selected()!.style).toMatchObject({ color: '#e8a33d', width: 2, dash: 'solid' });
});

test('a text asks for its words when it is placed and at a double click, and a double click on a line changes nothing', async () => {
  const run = await started(), { E, canvas, painted } = run;
  draw(run, 'text');
  expect(E.ui.focusText).toBe(1);
  painted();
  const [x, y] = AT[0];
  canvas.fire('dblclick', x + 5, y);
  expect(E.ui.focusText).toBe(2);
  E.clearDrawings();
  E.zoom(1);
  painted();
  draw(run, 'trend');
  painted();
  const wide = E.state.barW;
  expect(wide).toBeGreaterThan(8);
  canvas.fire('dblclick', x, y);
  expect([E.state.barW, E.ui.focusText]).toEqual([wide, 2]);
  E.clearDrawings();
  painted();
  canvas.fire('dblclick', x, y);
  expect(E.state.barW).toBe(8);
});

test('the prices follow the bars until their axis is drawn by hand; then the chart moves up and down as well, and a double click on the axis ends that', async () => {
  const { E, canvas, painted } = await started(), drag = (x: number, y: number, toX: number, toY: number) => { canvas.fire('pointerdown', x, y); canvas.fire('pointermove', toX, toY); canvas.fire('pointerup'); painted(); };
  painted();
  const right = E.state.right;
  drag(300, 200, 340, 260);
  expect([E.state.yr, E.state.right]).toEqual([null, right - 40 / E.state.barW]);
  drag(880, 200, 880, 260);
  const { a, b } = E.state.yr!;
  drag(300, 200, 300, 260);
  expect(E.state.yr!.a).toBeGreaterThan(a);
  expect(E.state.yr!.b - E.state.yr!.a).toBeCloseTo(b - a, 9);
  canvas.fire('dblclick', 880, 200);
  expect(E.state.yr).toBe(null);
});

test('with the magnet a point lands on a price of its bar, and the magnet is remembered', async () => {
  const run = await started(), { E, canvas } = run;
  E.toggle('magnet');
  expect(got('magnet')).toBe(true);
  const bar = E.state.bars.at(-1), pane = E.ui.panes[0];
  // The place of the last high, found by going down the chart until a line snaps to it.
  let hit = false;
  for (let y = pane.y; y < pane.y + pane.h && !hit; y += 5) { E.setTool('hline'); canvas.fire('pointerdown', 900 - 74 - 8 * 8 - 4, y); hit = E.dlist().at(-1)!.pts[0].p === bar!.h; E.clearDrawings(); }
  expect(hit).toBe(true);
});

test('drawings can be hidden, copied, removed with the right button and all at once, and each of these but the hiding undone', async () => {
  put('toolStyle', { hline: { color: COLOUR } });
  const run = await started(), { E, canvas, painted } = run, ours = () => painted().filter(mark => mark.startsWith(COLOUR)).length;
  draw(run, 'hline');
  expect(ours()).toBeGreaterThan(0);
  E.toggle('hideDraw');
  expect([ours(), E.dlist().length]).toEqual([0, 1]);
  E.toggle('hideDraw');
  E.select(E.dlist()[0].id);
  E.duplicateSelected();
  expect(E.dlist()).toHaveLength(2);
  E.undo();
  expect(E.dlist()).toHaveLength(1);
  painted();
  canvas.fire('contextmenu', 500, AT[0][1]);
  expect(E.dlist()).toEqual([]);
  E.undo();
  draw(run, 'vline');
  E.clearDrawings();
  expect(E.dlist()).toEqual([]);
  E.undo();
  expect(E.dlist().map((d: { type: string }) => d.type)).toEqual(['hline', 'vline']);
  E.setTool('trend');
  canvas.fire('contextmenu', 300, 300);
  expect([E.state.tool, E.dlist().length]).toEqual(['', 2]);
});

// ----- the chart itself -----
test('each of the five kinds of chart is drawn in its own way, and the last one is remembered', async () => {
  put('inds', []);
  const { E, painted } = await started(), drawn = new Set<string>();
  for (const type of ['candles', 'ha', 'bars', 'line', 'area']) {
    E.setType(type);
    drawn.add(painted().join() + JSON.stringify(E.legend()!.ohlc));
    expect(got('type')).toBe(type);
  }
  expect(drawn.size).toBe(5);
});

test('the snapshot is a picture named after the symbol and the interval', async () => {
  const { E } = await started(), link = { href: '', download: '', click: vi.fn() };
  Object.assign(document, { createElement: () => link });
  E.snapshot();
  expect([link.download, link.click.mock.calls.length]).toEqual(['AAPL-1d.png', 1]);
});

test('the wheel zooms, with Shift or sideways it moves the chart, and both ways the bars stay within bounds', async () => {
  const { E, canvas, painted } = await started(), wheel = (deltaX: number, deltaY: number, shiftKey = false) => { for (const [type, fn] of canvas.listeners) if (type === 'wheel') fn({ clientX: 400, clientY: 200, deltaX, deltaY, shiftKey, preventDefault() {} }); painted(); };
  painted();
  const { barW, right } = E.state;
  wheel(0, -200);
  expect(E.state.barW).toBeGreaterThan(barW);
  expect(got('barW')).toBe(E.state.barW);
  E.resetView();
  wheel(80, 0);
  expect([E.state.barW, E.state.right]).toEqual([barW, right + 80 / barW]);
  E.resetView();
  wheel(0, 80, true);
  expect(E.state.right).toBe(right + 80 / barW);
  for (let i = 0; i < 99; i++) wheel(0, -500);
  expect(E.state.barW).toBe(60);
  for (let i = 0; i < 99; i++) wheel(0, 500);
  expect(E.state.barW).toBe(1.5);
});

test('a measure says how far it is in price, in percent and in bars, and a retracement has its seven levels with their prices', async () => {
  const run = await started(), { E, canvas, painted } = run;
  draw(run, 'measure');
  painted();
  const [from, to] = E.dlist()[0].pts as { t: number; p: number }[], up = to.p - from.p, bars = (to.t - from.t) / DAY;
  expect(canvas.texts).toContain(`+${up.toFixed(2)} (${(up / from.p * 100).toFixed(2)}%) · ${bars} bars`);
  E.clearDrawings();
  E.setTool('measure');
  for (const [x, y] of [AT[1], AT[0]]) canvas.fire('pointerdown', x, y);      // the same the other way
  painted();
  expect(canvas.texts).toContain(`−${up.toFixed(2)} (−${(up / to.p * 100).toFixed(2)}%) · −${bars} bars`);
  E.clearDrawings();
  draw(run, 'fib');
  painted();
  const [start, end] = E.dlist()[0].pts as { p: number }[];
  for (const level of [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]) expect(canvas.texts).toContain(`${level}  ${(end.p + (start.p - end.p) * level).toFixed(2)}`);
});

test('the legend has the prices of its bar and the change since the bar before', async () => {
  bars = straight;
  const { E } = await started();
  expect([E.legend()!.ohlc, E.legend()!.change]).toEqual([[['O', '398.00'], ['H', '400.00'], ['L', '398.00'], ['C', '399.00']], '+1.00 (+0.25%)']);
});

test('the last price has its line and its place on the axis, and the crosshair says the price and the day where it stands', async () => {
  bars = straight;
  put('inds', []);
  const { E, canvas, painted } = await started();
  painted();
  expect(canvas.texts).toContain('399.00');
  const x = 900 - 74 - (E.state.right - 280) * E.state.barW - E.state.barW / 2;
  canvas.fire('pointermove', x, 300);
  painted();
  expect(over.flatMap(c => c.texts)).toEqual([expect.stringMatching(/^\d{3}\.\d\d$/), '8 Oct 2025']);      // day 281 of the year
  expect(E.legend()!.ohlc[3]).toEqual(['C', '380.00']);
});

test('bars from outside the regular hours are asked for up to one hour a bar, and not where a bar is longer', async () => {
  const { E } = await started(), hours: string[] = [];
  for (const [interval] of E.INTERVALS) {
    E.setIntervalId('1M' === interval ? '1w' : '1M');
    asked = [];
    E.setIntervalId(interval);
    if (asked.some(url => url.startsWith('/api/chart') && url.includes('ext=1'))) hours.push(interval);
  }
  expect(hours).toEqual(['1m', '5m', '15m', '30m', '1h']);
});
