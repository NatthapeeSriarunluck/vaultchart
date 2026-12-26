// @ts-nocheck
// Vaultchart's canvas chart engine: data loading, indicators, rendering, drawings and pointer handling.
// It runs from start() to stop(), and owns no page elements besides the canvas it is started on. The React UI reads `state` and `ui`,
// calls the exported actions, and re-renders when `subscribe` (structure) or `subscribeFrame` (legend) fires.
import { baseStyle, follow, followAll, readDrawings } from './drawings.js';
import { INDICATORS } from './indicators.js';
import { getJSON } from '../data/json';

const listeners = new Set(), frameListeners = new Set();
let version = 0, frame = 0;
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const subscribeFrame = fn => { frameListeners.add(fn); return () => frameListeners.delete(fn); };
const getVersion = () => version, getFrame = () => frame;
const emit = () => { version++; listeners.forEach(fn => fn()); };
// status: what is said under the chart; at: when the bars were last read, 0 while there are none; late: they could not be read since then; old: they are of the last time this chart was open, and newer ones are on their way.
// unsaved: how often it had to be said that the drawings could not be saved, 0 while there is nothing to say; view: what is in view, in words and figures.
const blank = () => ({ status: '', at: 0, late: false, old: false, msg: '', hover: 0, panes: [], focusText: 0, focusSearch: 0, unsaved: 0, view: null });
const ui = blank();

const LS = {
  get(k, d) { try { const v = localStorage.getItem('vc.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  /** Whether it is kept. The storage may be full or blocked. */
  set(k, v) { try { localStorage.setItem('vc.' + k, JSON.stringify(v)); return true; } catch { unkept = true; return false; } },
};
// The app does not load itself again while something would be lost by it (app/newer.ts).
let unkept = false;
globalThis.addEventListener?.('vc-leave', e => { if (unkept) e.preventDefault(); });

// Canvas colours follow the page theme: they are read from the CSS tokens in index.css.
let UP, DOWN, BG, GRID, TEXT, DIM, ACC, EDGE, TAG, TAG_TEXT, CROSS, LEVEL;
function applyTheme() {
  const css = getComputedStyle(document.documentElement), v = name => css.getPropertyValue('--color-' + name).trim();
  const light = document.documentElement.dataset.theme === 'light', ink = light ? '0,0,0' : '255,255,255';
  UP = v('up') || '#3fb68b'; DOWN = v('down') || '#e5566d'; BG = v('bg') || '#101214'; TEXT = v('text') || '#c4c9d1'; DIM = v('dim') || '#7a818c';
  ACC = v('acc') || '#e8a33d'; EDGE = v('line') || '#262b32';
  GRID = `rgba(${ink},${light ? 0.07 : 0.045})`; CROSS = `rgba(${ink},${light ? 0.45 : 0.28})`; LEVEL = `rgba(${ink},${light ? 0.25 : 0.16})`;
  TAG = light ? '#4b5563' : '#3b424c'; TAG_TEXT = '#ffffff';
}
/** The colour of the words on a tag of this colour. A tag can have any colour, that of a drawing for one. */
function inkOn(colour) {
  const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(colour);
  if (!hex) return '#111';
  const [r, g, b] = hex.slice(1).map(x => { const c = parseInt(x, 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#111' : TAG_TEXT;
}
const AXW = 74, AXH = 26, FONT = '12px "Geist Variable", ui-sans-serif, system-ui, sans-serif';
const INTERVALS = [['1m', '1m'], ['5m', '5m'], ['15m', '15m'], ['30m', '30m'], ['1h', '1h'], ['4h', '4h'], ['1d', 'D'], ['1w', 'W'], ['1M', 'M']];
const STEP = { '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800, '1M': 2629800 };
const INTRADAY = new Set(['1m', '5m', '15m', '30m', '1h', '4h']);
const MA_COLORS = ['#e8a33d', '#5aa9e6', '#c77dff', '#f2777a', '#7bd88f', '#f5d76e'];
const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const uid = () => Math.random().toString(36).slice(2, 9);
// n = clicks needed to place; fill/text = which style controls apply
const TOOLS = {
  trend: { n: 2, name: 'Trend line' }, ray: { n: 2, name: 'Ray' }, ext: { n: 2, name: 'Extended line' }, arrow: { n: 2, name: 'Arrow' },
  hline: { n: 1, name: 'Horizontal line' }, vline: { n: 1, name: 'Vertical line' },
  rect: { n: 2, name: 'Rectangle', fill: true }, ellipse: { n: 2, name: 'Ellipse', fill: true }, channel: { n: 3, name: 'Parallel channel', fill: true },
  fib: { n: 2, name: 'Fib retracement', fill: true }, measure: { n: 2, name: 'Measure' },
  text: { n: 1, name: 'Text', text: true }, brush: { n: Infinity, name: 'Brush' },
};
const HANDLED = new Set(['trend', 'ray', 'ext', 'arrow', 'rect', 'ellipse', 'channel', 'fib', 'measure']);
const DASH = { solid: [], dashed: [7, 5], dotted: [1, 5] };

const newInst = (id, over = {}) => {
  const def = INDICATORS[id];
  return {
    uid: Math.random().toString(36).slice(2, 9), id,
    params: Object.fromEntries(def.params.map(p => [p[0], p[2]])),
    colors: def.colors.map(c => c[1]), ...over,
  };
};

// What this browser remembers, besides the drawings. Read again at every start, because other pages change it too (the watchlist).
const saved = () => ({
  symbol: LS.get('symbol', 'AAPL'), interval: LS.get('interval', '1d'), type: LS.get('type', 'candles'), log: LS.get('log', false),
  inds: (LS.get('inds', null) || ['vol', 'sma', 'rsi'].map(id => newInst(id, { uid: id }))).filter(i => INDICATORS[i.id]),
  watch: LS.get('watch', ['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA', 'BTC-USD', 'EURUSD=X', 'GC=F']),
  showTrades: LS.get('showTrades', true), showLevels: LS.get('showLevels', true),
  showExt: LS.get('showExt', true),      // extended hours: pre-market and after-hours bars and the latest such price
  barW: LS.get('barW', 8), toolStyle: LS.get('toolStyle', {}), magnet: LS.get('magnet', false),
});
// A read-only chart is a small one on the page of a holding: candles, the owner's trades and their average cost. What the chart page was set to is not for it.
const plain = { type: 'candles', log: false, inds: [], showTrades: true, showLevels: false, showExt: false, barW: 8 };
// What belongs to one run, from start to stop.
const fresh = () => ({
  bars: [], disp: [], meta: {}, trades: [], levels: [], ext: null, right: 0, yr: null,
  mouse: null, drag: null, axis: null, tool: '', draft: null, brushing: false, dd: null, sel: null, hoverId: null, hideDraw: false, undo: [],
});
// unread: the holdings were asked for, and there is no answer yet that could be read.
const state = { ...saved(), ...fresh(), drawings: {}, quotes: {}, holdings: { positions: [], warnings: [] }, unread: false };

let cv = null, ctx = null, readOnlyRun = false, masked = false, covered = false;      // masked: the owner's amounts are hidden; covered: a holding lies over the chart, and the tab has its title
let ownCost;             // the average cost of a share as the page around the chart has it; without it, that of /api/holdings
const computed = new Map();
let panes = [], parts = [], paintId = 0, loadToken = 0, landed = 0, statusBase = '';      // landed: the load that brought the bars
let barsOf = '';         // the interval of the bars that are shown: while another one loads, state.interval is already that one
let pinch = null;        // two fingers that zoom: what they hold, and where
let barsExt = '';        // and whether they have those outside regular hours
let ends = [];           // what stop() undoes: every listener, timer and observer
let pending = {};        // what is being asked for in this run. stop() puts a new one in its place, which tells a late answer that it is late
const on = (target, type, fn, how) => { target.addEventListener(type, fn, how); ends.push(() => target.removeEventListener(type, fn, how)); };
const every = (ms, fn) => { const id = setInterval(fn, ms); ends.push(() => clearInterval(id)); };

// Still data, as at night, is asked for less often: after ten minutes without a change once a minute. Counted in ticks, for each kind of answer by itself.
let quiet = {};          // the ticks of each timer since its answer last changed or failed
const due = (key, ms) => { const n = quiet[key] = (quiet[key] || 0) + 1; return n <= 600000 / ms || n % (60000 / ms) === 0; };
const heard = (key, had, got) => { if (JSON.stringify(had) !== JSON.stringify(got)) quiet[key] = 0; };
const wake = () => { quiet = {}; };      // someone is looking, or something else is asked for: the usual pace again

// ---------- formatting ----------
const decimals = v => Math.abs(v) < 0.01 ? 6 : Math.abs(v) < 1 ? Math.max(4, state.meta.decimals || 2) : (state.meta.decimals || 2);
/** A real minus before a negative number, as in figures/format.ts, and no sign before one that rounds to nothing. */
const minus = text => text.replace(/^-/, /[1-9]/.test(text) ? '−' : '');
const fmtPrice = v => Number.isFinite(v) ? minus(v.toLocaleString('en-US', { minimumFractionDigits: decimals(v), maximumFractionDigits: decimals(v) })) : '–';
/** A difference between two prices, with as many places as the price it belongs to. */
const fmtGap = (v, price) => minus(v.toLocaleString('en-US', { minimumFractionDigits: decimals(price), maximumFractionDigits: decimals(price) }));
/** A move in percent, with its sign. */
const fmtPct = (v, places = 2) => `${v >= 0 ? '+' : ''}${minus(v.toFixed(places))}%`;
function fmtCompact(v) {
  if (!Number.isFinite(v)) return '–';
  const a = Math.abs(v);
  for (const [n, u] of [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) if (a >= n) return minus((v / n).toFixed(2)) + u;
  return minus(v.toFixed(a < 10 && a % 1 ? 2 : 0));
}
const fmtNum = v => !Number.isFinite(v) ? '–' : Math.abs(v) >= 1e5 ? fmtCompact(v) : minus(v.toFixed(Math.abs(v) < 1 ? 4 : 2));
const fmtFor = (def, main) => def.fmt === 'vol' ? fmtCompact : (def.overlay || main) ? fmtPrice : fmtNum;

// Exchange-local date parts for bar i (cached; Intl is slow).
function part(i) {
  if (parts[i]) return parts[i];
  const p = {};
  for (const x of state.dtf.formatToParts(state.bars[i].t * 1000)) p[x.type] = x.value;
  return parts[i] = { y: p.year, mo: p.month, d: p.day, hm: `${p.hour === '24' ? '00' : p.hour}:${p.minute}`, min: +p.minute };
}

// ---------- geometry ----------
let wide = 0;            // the width of the canvas, read once for each frame and each pointer event: read for every point, it cost more than the drawing
const plotW = () => wide - AXW;
const narrow = () => cv.clientWidth - AXW < 560;      // the first line of the legend takes two
const barWidth = w => Math.min(60, Math.max(1.5, w));
const X = i => plotW() - (state.right - i) * state.barW - state.barW / 2;
const idxAt = x => state.right - (plotW() - x - state.barW / 2) / state.barW;
const WEEK = 604800;
let week = [];           // when the bars of a usual week come, in seconds after the last bar: how the days to come are laid out. Empty: one bar a step
/** The fullest of the last five weeks, so that a holiday does not count. A market that is shut at night or at the weekend has no bars then. */
function usualWeek() {
  const b = state.bars, end = b.at(-1)?.t;
  week = [];
  if (STEP[barsOf] >= WEEK) return;
  for (let k = 1; k <= 5 && b.length && b[0].t <= end - k * WEEK; k++) {
    const from = end - k * WEEK, found = b.filter(x => x.t > from && x.t <= from + WEEK).map(x => x.t - from);
    if (found.length > week.length) week = found;
  }
}
/** Seconds from the last bar to the k-th that is still to come. */
const ahead = k => !week.length ? k * STEP[barsOf] : k < 1 ? 0 : Math.floor((k - 1) / week.length) * WEEK + week[(k - 1) % week.length];
function timeAt(i) {
  const b = state.bars, n = b.length, s = STEP[barsOf];
  if (i < 0) return b[0].t + i * s;
  if (i >= n - 1) {
    const k = i - (n - 1), lo = Math.floor(k);
    return b[n - 1].t + ahead(lo) + (k - lo) * (ahead(lo + 1) - ahead(lo));
  }
  const lo = Math.floor(i);
  return b[lo].t + (i - lo) * (b[lo + 1].t - b[lo].t);
}
function idxOf(t) {
  const b = state.bars, n = b.length, s = STEP[barsOf];
  if (t >= b[n - 1].t) {
    const past = t - b[n - 1].t;
    if (!week.length) return n - 1 + past / s;
    let lo = Math.floor(past / WEEK) * week.length, hi = lo + week.length + 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ahead(m) <= past) lo = m; else hi = m; }
    return n - 1 + lo + (past - ahead(lo)) / (ahead(hi) - ahead(lo));
  }
  if (t <= b[0].t) return (t - b[0].t) / s;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (b[m].t <= t) lo = m; else hi = m; }
  return lo + (t - b[lo].t) / (b[hi].t - b[lo].t);
}
function clampView() {
  const n = state.bars.length;
  state.barW = barWidth(state.barW);
  state.right = Math.min(n - 1 + plotW() / state.barW - 3, Math.max(Math.min(n - 1, 3), state.right));
}

function layout() {
  const W = cv.clientWidth, avail = cv.clientHeight - AXH;
  const subs = state.inds.filter(i => !INDICATORS[i.id].overlay);
  const subH = subs.length ? Math.max(48, Math.floor(Math.min(140, avail * 0.2, avail * 0.5 / subs.length))) : 0;
  const out = [{ main: true, y: 0, h: avail - subH * subs.length, inds: state.inds.filter(i => INDICATORS[i.id].overlay) }];
  subs.forEach((inst, k) => out.push({ y: out[0].h + k * subH, h: subH, inds: [inst] }));
  for (const p of out) p.w = W - AXW;
  return out;
}

function makeScale(pane, from, to) {
  let lo = Infinity, hi = -Infinity;
  const see = v => { if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } };
  if (pane.main) {
    const closeOnly = state.type === 'line' || state.type === 'area';
    for (let i = from; i <= to; i++) { const b = state.disp[i]; if (closeOnly) see(b.c); else { see(b.l); see(b.h); } }
  }
  for (const inst of pane.inds) {
    const comp = computed.get(inst.uid);
    if (!comp || INDICATORS[inst.id].ownScale) continue;
    for (const p of comp.plots) {
      const off = p.offset || 0;
      for (let i = Math.max(0, from - off), e = Math.min(p.data.length - 1, to - off); i <= e; i++) see(p.data[i]);
    }
    for (const l of comp.levels || []) see(l.v);
  }
  if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
  if (lo === hi) { lo -= Math.abs(lo) * 0.01 || 1; hi += Math.abs(hi) * 0.01 || 1; }
  const log = pane.main && state.log && lo > 0;
  const f = log ? (v => v > 0 ? Math.log(v) : NaN) : (v => v), g = log ? Math.exp : (v => v);
  const padT = pane.main ? (narrow() ? 58 : 32) + 24 * pane.inds.length : 30, padB = pane.main ? 14 : 8;
  const top = pane.y + Math.min(padT, pane.h * 0.4), hgt = Math.max(10, pane.y + pane.h - padB - top);
  let a = f(lo), b = f(hi);
  // A price range set by hand (dragging the price axis) replaces the automatic fit until it is reset.
  const yr = pane.main && state.yr;
  if (yr && yr.log === log && yr.b > yr.a) { a = yr.a; b = yr.b; lo = g(a); hi = g(b); }
  return { lo, hi, log, a, b, hgt, toY: v => top + (b - f(v)) / (b - a) * hgt, toV: y => g(b - (y - top) / hgt * (b - a)) };
}

function ticks(sc, pane) {
  const out = [], minGap = 34;
  if (sc.log) {
    let last = Infinity;
    for (let e = Math.floor(Math.log10(sc.lo)) - 1; e <= Math.ceil(Math.log10(sc.hi)); e++)
      for (const m of [1, 1.5, 2, 3, 5, 7]) out.push(m * 10 ** e);
    return out.filter(v => { const y = sc.toY(v); if (y < pane.y + 12 || y > pane.y + pane.h - 6 || last - y < minGap) return false; last = y; return true; });
  }
  const span = sc.toV(pane.y) - sc.toV(pane.y + pane.h), raw = span / Math.max(2, pane.h / (pane.main ? 56 : 36));
  const mag = 10 ** Math.floor(Math.log10(raw)), nrm = raw / mag;
  const step = (nrm < 1.5 ? 1 : nrm < 3 ? 2 : nrm < 7 ? 5 : 10) * mag;
  for (let v = Math.ceil(sc.toV(pane.y + pane.h) / step) * step; v <= sc.toV(pane.y + 10); v += step) out.push(Math.abs(v) < step / 1e6 ? 0 : v);
  return out;
}

// ---------- data ----------
function heikin(b) {
  const out = [];
  for (let i = 0; i < b.length; i++) {
    const c = (b[i].o + b[i].h + b[i].l + b[i].c) / 4;
    const o = i ? (out[i - 1].o + out[i - 1].c) / 2 : (b[i].o + b[i].c) / 2;
    out.push({ t: b[i].t, o, c, h: Math.max(b[i].h, o, c), l: Math.min(b[i].l, o, c), v: b[i].v });
  }
  return out;
}

function recalc() {
  usualWeek();
  const b = state.bars, col = k => b.map(x => x[k]);
  const s = { n: b.length, t: col('t'), o: col('o'), h: col('h'), l: col('l'), c: col('c'), v: col('v') };
  s.hl2 = s.h.map((h, i) => (h + s.l[i]) / 2);
  s.hlc3 = s.h.map((h, i) => (h + s.l[i] + s.c[i]) / 3);
  // VWAP restarts each day on intraday charts, each year otherwise.
  s.session = INTRADAY.has(barsOf) ? i => { const p = part(i); return p.y + p.mo + p.d; } : i => part(i).y;
  state.disp = state.type === 'ha' ? heikin(b) : b;
  computed.clear();
  for (const inst of state.inds) {
    try { computed.set(inst.uid, INDICATORS[inst.id].calc(s, inst.params, inst.colors)); }
    catch (e) { console.error('Indicator failed:', inst.id, e); }
  }
}

// The charts that were left last, by their address: chosen again, one is shown from here at once, marked with the time of its prices, while all of it is read again.
// Until that answer is in, here() is false: no price in the title, no gain, no trades, levels or drawings stand on bars that may be old, and no live price is mixed into them.
// They are in memory only, and hold nothing of the owner: bars, and what the market says of them.
const MOST_KEPT = 12, MOST_BARS = 80_000, KEPT_FOR = 30 * 60_000, SAME = 15_000;      // charts, bars of all of them, ms, and for how long the server itself would give the same answer again
const left = new Map();      // { data, at }, the one left last at the end
let shownAs = '';            // the address of the bars that are shown, once they are the latest
let oldAt = 0;               // the time of the prices that are shown when they are those of a chart that was left
const chartOf = (symbol, interval) => `/api/chart?symbol=${encodeURIComponent(symbol)}&interval=${interval}${extFlag()}`;
const ageOf = ({ at }) => Math.abs(Date.now() - at);      // a clock that was set back counts too
function keep(url, data, at) {
  left.delete(url); left.set(url, { data, at });
  let charts = 0, bars = 0;
  for (const [each, one] of [...left].reverse()) if (++charts > MOST_KEPT || (bars += one.data.bars.length) > MOST_BARS && charts > 1 || ageOf(one) > KEPT_FOR) left.delete(each);
}
/** Keeps the chart that is about to go, with the live prices that came since it was read. */
function keepShown() { if (shownAs && state.bars.length && ui.at) keep(shownAs, { bars: state.bars, meta: state.meta }, ui.at); shownAs = ''; }

// The chart that is likely to be opened next is read before it is asked for: one at a time, and only so many a minute that were not opened after all.
const AHEAD = 6, WAIT = 5000;      // charts, and ms after which a chart that is opened no longer waits for the reading ahead of it
let coming;                   // { url, at, answer }: the one that is on its way
let guesses = [];            // { url, at }: those that were read ahead and not opened yet
let onward = '';             // who went from one row of a list to the one beside it is likely to go on to this one
/** Not for a page that nobody looks at, not where a finger does the choosing, and not on a line that has to be spared. How late the first byte comes says nothing against it: then it helps most. */
function spared() {
  const line = globalThis.navigator?.connection;
  return document.hidden || !!window.matchMedia?.('(hover: none)').matches || !!line && (line.saveData || /2g/.test(line.effectiveType) || line.downlink < 1);
}
function expectSymbol(sym) {
  const symbol = symbolOf(sym), url = chartOf(symbol, state.interval), found = left.get(url);
  guesses = guesses.filter(guess => ageOf(guess) < 60_000);
  if (!cv || readOnlyRun || !symbol || symbol === state.symbol || found && ageOf(found) < SAME || coming && ageOf(coming) < 2 * WAIT || guesses.length >= AHEAD || spared()) return;
  const mine = coming = { url, at: Date.now(), answer: getJSON(url) };
  guesses.push({ url, at: mine.at });
  mine.answer.then(data => { if (data.bars.length && !(left.get(url)?.at > mine.at)) keep(url, data, mine.at); }, () => {}).finally(() => { if (coming === mine) coming = undefined; });      // its time is when it was asked for, and one that was left since then is newer
}
function follows(from, to) {
  for (const list of [state.watch, held()]) {
    const a = list.indexOf(from), b = list.indexOf(to);
    if (a >= 0 && b >= 0 && Math.abs(a - b) === 1) return list[b + (b - a)] ?? '';
  }
  return '';
}

async function load(reset, anew) {
  if (!cv) return;
  wake();
  const token = ++loadToken, url = chartOf(state.symbol, state.interval);
  if (reset) keepShown();
  if (anew) left.delete(url);
  guesses = guesses.filter(guess => guess.url !== url);
  if (reset) { loadTrades(); if (!readOnlyRun) { loadLevels(); loadExt(); } }
  const found = reset && left.get(url), known = found && ageOf(found) < KEPT_FOR ? found : undefined;
  if (known && ageOf(known) < SAME) { land(token, url, known.data, true); stamp(known.at); return liveTick(); }
  if (known) { shown = ''; oldAt = known.at; showBars(known.data, true); }
  if (reset) status(`Loading ${state.symbol}…`, oldAt);
  let data;
  try { data = await (!anew && coming?.url === url && ageOf(coming) < WAIT ? coming.answer.catch(() => getJSON(url)) : getJSON(url)); }
  catch (e) {
    if (token !== loadToken) return;
    if (state.bars.length && shown === state.symbol && barsOf === state.interval && barsExt === extFlag()) {      // the same chart read again: what is there stays, and is said to be late
      landed = token;
      return status(statusBase, ui.at, true);
    }
    if (reset) noBars(`Could not load ${state.symbol}: ${e.message}`);
    return status(`Update failed: ${e.message}`);
  }
  if (token !== loadToken) return;
  if (!data.bars.length) return noBars(`No ${state.interval} price data for ${state.symbol}.`);
  land(token, url, data, reset && !known);
  stamp();
}
/** The latest bars of the chart that was chosen. */
function land(token, url, data, reset) {
  landed = token; shownAs = url; shown = state.symbol; oldAt = 0;
  showBars(data, reset);
  statusBase = `prices may be delayed · ${data.meta.exchange || 'Yahoo Finance'} · ${data.meta.currency} · ${data.bars.length.toLocaleString()} bars · exchange time (${data.meta.timezone}) · data from Yahoo Finance`;
  retitle();
  const next = onward;
  onward = '';
  if (next) expectSymbol(next);
}
/** `reset`: with the latest bars in view. If not, they take the place of older ones of the same chart. */
function showBars(data, reset) {
  const place = reset ? 0 : placeIn(data.bars);
  state.bars = data.bars; state.meta = data.meta; parts = []; barsOf = state.interval; barsExt = extFlag();
  try { state.dtf = new Intl.DateTimeFormat('en-GB', { timeZone: data.meta.timezone, year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }); }
  catch { state.dtf = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }); }
  if (reset) state.right = data.bars.length - 1 + 8; else shiftView(place);
  showMsg('');
  recalc(); buildLegends(); draw();
}
/** How many bars the view has to go on when these take the place of those that are shown: a view that was moved stays on the same days, and one that was not stays at the latest bar. */
function placeIn(bars) {
  clampView();
  const old = state.bars, n = old.length, moved = state.drag || state.axis || pinch || Math.abs(state.right - (n - 1) - Math.min(8, plotW() / state.barW - 3)) > 0.01;
  if (!moved) return bars.length - n;
  const i = Math.max(0, Math.min(n - 1, Math.round(state.right))), at = bars.findIndex(b => b.t >= old[i].t);
  return (at < 0 ? bars.length - 1 : at) - i;
}
/** Also under a hand that is moving it. */
function shiftView(by) { state.right += by; if (state.drag) state.drag.right += by; if (pinch) pinch.at += by; }

function noBars(why) {
  state.bars = []; state.disp = []; shown = state.symbol; shownAs = ''; oldAt = 0; retitle();
  clearTimeout(viewTimer); viewKey = ''; ui.view = null;
  status('No prices'); showMsg(why); buildLegends(); draw();
}

// The tab's title: the symbol and its last price, or only its short name (as shortName in data/names.ts) when there is no price or amounts are hidden.
let shown = '';          // the symbol the bars belong to: while another symbol loads the title is the address's
function retitle() {
  const last = state.bars.at(-1);
  if (!readOnlyRun && shown === state.symbol && !covered) document.title = `${last && !masked ? `${shown} ${fmtPrice(last.c)}` : shown.replace('.BKFUND', '').replace(/\.BK$/, '')} · Vaultchart`;
}
const status = (t, at = 0, late = false) => { Object.assign(ui, { status: t, at, late, old: oldAt > 0 }); emit(); };
const stamp = (at = Date.now()) => status(statusBase, at);
const showMsg = t => { ui.msg = t; emit(); };

// ---------- rendering ----------
// The crosshair lies over the chart, on small canvases of its own, so that a pointer that only moves leaves what is painted under it alone. Everything else calls draw().
let glass = null, whole = true, madeOf = '';      // glass: what holds them; whole: the next frame paints the chart as well; madeOf: what it was last painted for
function draw() { whole = true; point(); }
function point() { if (cv && !paintId) paintId = requestAnimationFrame(render); }      // nothing to paint on before start or after stop

function line(data, sc, from, to, off = 0) {
  ctx.beginPath();
  let pen = false;
  for (let i = Math.max(0, from - off), e = Math.min(data.length - 1, to - off); i <= e; i++) {
    const y = sc.toY(data[i]);
    if (!Number.isFinite(y)) { pen = false; continue; }
    if (pen) ctx.lineTo(X(i + off), y); else { ctx.moveTo(X(i + off), y); pen = true; }
  }
}

function drawPlot(p, sc, from, to) {
  const off = p.offset || 0, d = p.data, a = Math.max(0, from - off), e = Math.min(d.length - 1, to - off);
  if (p.type === 'hist') {
    const y0 = sc.toY(0), w = Math.max(1, Math.floor(state.barW * 0.72));
    for (let i = a; i <= e; i++) {
      const y = sc.toY(d[i]);
      if (!Number.isFinite(y)) continue;
      ctx.fillStyle = p.barColors ? p.barColors[i] : p.color;
      ctx.fillRect(Math.round(X(i + off)) - Math.floor(w / 2), Math.min(y, y0), w, Math.max(1, Math.abs(y - y0)));
    }
  } else if (p.type === 'dots') {
    ctx.fillStyle = p.color;
    const r = Math.max(1, Math.min(2.2, state.barW * 0.22));
    for (let i = a; i <= e; i++) {
      const y = sc.toY(d[i]);
      if (Number.isFinite(y)) { ctx.beginPath(); ctx.arc(X(i + off), y, r, 0, 7); ctx.fill(); }
    }
  } else {
    ctx.strokeStyle = p.color; ctx.lineWidth = p.width || 1.5; ctx.lineJoin = 'round';
    line(d, sc, from, to, off); ctx.stroke();
  }
}

// Shapes an indicator can return besides plots: zones (boxes that run to the right edge unless they have an end bar),
// segs (a level between two bars, with a label) and marks (a short label above or below a bar).
function drawShapes(comp, sc, from, to, pw) {
  ctx.textAlign = 'center'; ctx.lineWidth = 1;
  for (const z of comp.zones || []) {
    const x0 = Math.max(0, X(z.from)), x1 = z.to == null ? pw : Math.min(pw, X(z.to)), y0 = sc.toY(z.top), y1 = sc.toY(z.bottom);
    if (x1 <= x0 || !Number.isFinite(y0 + y1)) continue;
    const h = Math.max(1, y1 - y0), ym = Math.round((y0 + y1) / 2) + 0.5;
    ctx.fillStyle = z.fill; ctx.fillRect(x0, y0, x1 - x0, h);
    ctx.strokeStyle = z.edge; ctx.strokeRect(Math.round(x0) + 0.5, Math.round(y0) + 0.5, x1 - x0, h);
    ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x0, ym); ctx.lineTo(x1, ym); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = TEXT; ctx.fillText(z.text, (x0 + x1) / 2, ym);
  }
  for (const g of comp.segs || []) {
    if (g.to < from || g.from > to) continue;
    const y = Math.round(sc.toY(g.p)) + 0.5;
    if (!Number.isFinite(y)) continue;
    ctx.strokeStyle = ctx.fillStyle = g.color;
    ctx.beginPath(); ctx.moveTo(X(g.from), y); ctx.lineTo(X(g.to), y); ctx.stroke();
    ctx.fillText(g.text, (X(g.from) + X(g.to)) / 2, y - 8);
  }
  ctx.fillStyle = DIM;
  for (const m of comp.marks || []) if (m.i >= from && m.i <= to) ctx.fillText(m.text, X(m.i), sc.toY(m.p) + (m.above ? -10 : 10));
  ctx.textAlign = 'left';
}

function drawFill(f, plots, sc, from, to) {
  const A = plots[f.a], B = plots[f.b], off = A.offset || 0;
  for (let i = Math.max(0, from - off), e = Math.min(A.data.length - 2, to - off); i <= e; i++) {
    const a0 = sc.toY(A.data[i]), a1 = sc.toY(A.data[i + 1]), b0 = sc.toY(B.data[i]), b1 = sc.toY(B.data[i + 1]);
    if (!Number.isFinite(a0 + a1 + b0 + b1)) continue;
    ctx.fillStyle = A.data[i + 1] >= B.data[i + 1] ? f.up : f.down;
    ctx.beginPath(); ctx.moveTo(X(i + off), a0); ctx.lineTo(X(i + 1 + off) + 0.5, a1); ctx.lineTo(X(i + 1 + off) + 0.5, b1); ctx.lineTo(X(i + off), b0); ctx.fill();
  }
}

function drawPrice(sc, from, to, pane) {
  const d = state.disp, bw = state.barW;
  if (state.type === 'line' || state.type === 'area') {
    const closes = d.map(b => b.c);
    if (state.type === 'area') {
      line(closes, sc, from, to);
      ctx.lineTo(X(to), pane.y + pane.h); ctx.lineTo(X(from), pane.y + pane.h); ctx.closePath();
      const g = ctx.createLinearGradient(0, pane.y, 0, pane.y + pane.h);
      g.addColorStop(0, ACC + '55'); g.addColorStop(1, ACC + '00');
      ctx.fillStyle = g; ctx.fill();
    }
    ctx.strokeStyle = ACC; ctx.lineWidth = 1.6; ctx.lineJoin = 'round';
    line(closes, sc, from, to); ctx.stroke();
    return;
  }
  const w = Math.max(1, Math.floor(bw * 0.72)), half = Math.floor(w / 2), tick = Math.max(2, Math.floor(bw * 0.4));
  for (let i = from; i <= to; i++) {
    const b = d[i], x = Math.round(X(i)), yo = sc.toY(b.o), yc = sc.toY(b.c), yh = sc.toY(b.h), yl = sc.toY(b.l);
    ctx.fillStyle = b.c >= b.o ? UP : DOWN;
    ctx.fillRect(x, yh, 1, Math.max(1, yl - yh));
    if (state.type === 'bars') {
      if (bw >= 3) { ctx.fillRect(x - tick, yo, tick, 1); ctx.fillRect(x + 1, yc, tick, 1); }
    } else if (w > 1) ctx.fillRect(x - half, Math.min(yo, yc), w, Math.max(1, Math.abs(yc - yo)));
  }
}

/** On the chart itself, and so on a picture of it too: an answer can take long, and on a phone the line under the chart is small. */
function sayOld() {
  const text = `Not the latest, from ${new Date(oldAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`, y = panes[0].h - 40;
  ctx.font = '600 ' + FONT.replace('12px', '13px');
  ctx.fillStyle = TAG; ctx.fillRect(10, y, ctx.measureText(text).width + 20, 28);
  ctx.fillStyle = TAG_TEXT; ctx.fillText(text, 20, y + 14);
  ctx.font = FONT;
}

/** Words on the chart, on a ground of their own, so that they can be read over bars as well. */
function onGround(text, x, y, colour) {
  ctx.globalAlpha = 0.85; ctx.fillStyle = BG; ctx.fillRect(x - 4, y - 8, ctx.measureText(text).width + 8, 16); ctx.globalAlpha = 1;
  ctx.fillStyle = colour; ctx.fillText(text, x, y);
}

function axisTag(y, text, bg, fg = inkOn(bg), g = ctx) {
  g.fillStyle = bg; g.fillRect(plotW(), y - 9, AXW, 18);
  g.fillStyle = fg; g.fillText(text, plotW() + 8, y);
}

function timeAxis(from, to, H) {
  const intra = INTRADAY.has(barsOf), monthly = barsOf === '1M', cands = [];
  for (let i = Math.max(1, from); i <= to; i++) {
    const p = part(i), q = part(i - 1);
    if (p.y !== q.y) cands.push([3, i, p.y]);
    else if (p.mo !== q.mo) cands.push([2, i, p.mo]);
    else if (p.d !== q.d && !monthly) cands.push([1, i, p.d]);
    else if (intra && p.min % 30 === 0) cands.push([p.min === 0 ? 0 : -1, i, p.hm]);
  }
  cands.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const placed = [];
  ctx.textAlign = 'center';
  for (const [rank, i, text] of cands) {
    const x = X(i);
    if (x < 20 || x > plotW() - 20 || placed.some(px => Math.abs(px - x) < 74)) continue;
    placed.push(x);
    ctx.fillStyle = rank >= 2 ? TEXT : DIM;
    ctx.fillText(text, x, H - AXH / 2);
    ctx.fillStyle = GRID; ctx.fillRect(Math.round(x), 0, 1, H - AXH);
  }
  ctx.textAlign = 'left';
}

function dateLabel(i) {
  const n = state.bars.length;
  if (i < 0 || i > n - 1) return '';
  const p = part(i);
  return `${p.d} ${p.mo} ${p.y}` + (INTRADAY.has(barsOf) ? `  ${p.hm}` : '');
}

const boxes = new Map();   // text drawings' on-screen boxes, for hit testing

function paint(d, P, pane, isSel, isHover) {
  const s = d.style, pw = plotW(), sc = pane.sc, [a, b, c] = P, top = pane.y, bot = pane.y + pane.h, soft = s.color + '24';
  const seg = (p, q) => { ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); };
  ctx.strokeStyle = ctx.fillStyle = s.color;
  ctx.lineWidth = s.width + (isHover && !isSel ? 1 : 0);
  ctx.setLineDash(DASH[s.dash] || []); ctx.lineJoin = ctx.lineCap = 'round';
  if (P.length < Math.min(2, TOOLS[d.type].n)) { ctx.beginPath(); ctx.arc(a.x, a.y, 3, 0, 7); ctx.fill(); return; }
  switch (d.type) {
    case 'hline': seg({ x: 0, y: a.y }, { x: pw, y: a.y }); break;
    case 'vline': seg({ x: a.x, y: top }, { x: a.x, y: bot }); break;
    case 'trend': seg(a, b); break;
    case 'ray': seg(a, far(a, b)); break;
    case 'ext': seg(far(b, a), far(a, b)); break;
    case 'arrow': {
      seg(a, b);
      const ang = Math.atan2(b.y - a.y, b.x - a.x), L = 8 + s.width * 2;
      ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - L * Math.cos(ang - 0.45), b.y - L * Math.sin(ang - 0.45));
      ctx.lineTo(b.x - L * Math.cos(ang + 0.45), b.y - L * Math.sin(ang + 0.45));
      ctx.closePath(); ctx.fill(); ctx.stroke();
      break;
    }
    case 'rect':
      if (s.fill) { ctx.fillStyle = soft; ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y); }
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      break;
    case 'ellipse':
      ctx.beginPath(); ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, 7);
      if (s.fill) { ctx.fillStyle = soft; ctx.fill(); }
      ctx.stroke();
      break;
    case 'channel': {
      seg(a, b);
      if (!c) break;
      const dy = c.y - lineY(a, b, c.x);
      if (s.fill) {
        ctx.fillStyle = soft; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        ctx.lineTo(b.x, b.y + dy); ctx.lineTo(a.x, a.y + dy); ctx.fill();
      }
      seg({ x: a.x, y: a.y + dy }, { x: b.x, y: b.y + dy });
      ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
      seg({ x: a.x, y: a.y + dy / 2 }, { x: b.x, y: b.y + dy / 2 });
      break;
    }
    case 'fib': {
      const left = Math.min(a.x, b.x), [p0, p1] = d.pts;
      ctx.save(); ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.globalAlpha = 0.5; seg(a, b); ctx.restore();
      let prev = null;
      FIB.forEach((lv, k) => {
        const price = p1.p + (p0.p - p1.p) * lv, y = sc.toY(price);
        if (s.fill && prev != null) { ctx.fillStyle = s.color + (k % 2 ? '1c' : '0d'); ctx.fillRect(left, Math.min(y, prev), pw - left, Math.abs(y - prev)); }
        ctx.fillStyle = s.color;
        seg({ x: left, y }, { x: pw, y });
        ctx.fillText(`${lv}  ${fmtPrice(price)}`, left + 4, y - 8);
        prev = y;
      });
      break;
    }
    case 'measure': {
      const [p0, p1] = d.pts, dp = p1.p - p0.p, bars = Math.round(idxOf(p1.t) - idxOf(p0.t));
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      ctx.fillStyle = soft; ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      seg({ x: mx, y: a.y }, { x: mx, y: b.y }); seg({ x: a.x, y: my }, { x: b.x, y: my });
      const label = `${dp >= 0 ? '+' : ''}${fmtPrice(dp)} (${minus((dp / p0.p * 100).toFixed(2))}%) · ${minus(String(bars))} bars`;
      const tw = ctx.measureText(label).width + 14, ly = b.y + (b.y <= a.y ? -16 : 16);
      ctx.fillStyle = s.color; ctx.fillRect(mx - tw / 2, ly - 10, tw, 20);
      ctx.fillStyle = inkOn(s.color); ctx.textAlign = 'center'; ctx.fillText(label, mx, ly); ctx.textAlign = 'left';
      break;
    }
    case 'text': {
      const text = s.text || 'Text';
      ctx.font = FONT.replace('12px', s.size + 'px');
      const w = ctx.measureText(text).width;
      ctx.fillText(text, a.x, a.y);
      ctx.font = FONT;
      boxes.set(d.id, { x: a.x - 5, y: a.y - s.size / 2 - 5, w: w + 10, h: s.size + 10 });
      break;
    }
    case 'brush':
      ctx.beginPath(); P.forEach((p, k) => k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke();
      break;
  }
  ctx.setLineDash([]);
  if (!isSel) return;
  ctx.lineWidth = 1.5; ctx.strokeStyle = s.color;
  if (d.type === 'text') {
    const bx = boxes.get(d.id);
    ctx.setLineDash([3, 3]); ctx.strokeRect(bx.x, bx.y, bx.w, bx.h); ctx.setLineDash([]);
    return;
  }
  const grips = d.type === 'hline' ? [{ x: pw / 2, y: a.y }] : d.type === 'vline' ? [{ x: a.x, y: (top + bot) / 2 }]
    : d.type === 'brush' ? [P[0], P[P.length - 1]] : P;
  for (const g of grips) { ctx.fillStyle = BG; ctx.beginPath(); ctx.arc(g.x, g.y, 4.5, 0, 7); ctx.fill(); ctx.stroke(); }
}

// Returns a point index when a grip is under (x, y), -1 for the body, -2 for a miss.
function hitTest(d, P, x, y) {
  const [a, b, c] = P, N = 6, s = d.style;
  if (HANDLED.has(d.type)) { const k = P.findIndex(p => Math.hypot(p.x - x, p.y - y) < 8); if (k >= 0) return k; }
  const near = (p, q) => segDist(x, y, p.x, p.y, q.x, q.y) < N + s.width / 2;
  const inBox = (p, q, pad) => x >= Math.min(p.x, q.x) - pad && x <= Math.max(p.x, q.x) + pad && y >= Math.min(p.y, q.y) - pad && y <= Math.max(p.y, q.y) + pad;
  let hit = false;
  switch (d.type) {
    case 'hline': hit = Math.abs(y - a.y) < N; break;
    case 'vline': hit = Math.abs(x - a.x) < N; break;
    case 'trend': case 'arrow': hit = near(a, b); break;
    case 'ray': hit = near(a, far(a, b)); break;
    case 'ext': hit = near(far(b, a), far(a, b)); break;
    case 'measure': hit = inBox(a, b, N); break;
    case 'rect': hit = inBox(a, b, N) && (s.fill || !inBox(a, b, -N)); break;
    case 'ellipse': {
      const r = pad => Math.hypot((x - (a.x + b.x) / 2) / Math.max(1, Math.abs(b.x - a.x) / 2 + pad), (y - (a.y + b.y) / 2) / Math.max(1, Math.abs(b.y - a.y) / 2 + pad));
      hit = r(N) <= 1 && (s.fill || r(-N) >= 1);
      break;
    }
    case 'channel': {
      const dy = c.y - lineY(a, b, c.x), ly = lineY(a, b, x);
      hit = near(a, b) || near({ x: a.x, y: a.y + dy }, { x: b.x, y: b.y + dy })
        || (s.fill && x >= Math.min(a.x, b.x) && x <= Math.max(a.x, b.x) && y >= Math.min(ly, ly + dy) && y <= Math.max(ly, ly + dy));
      break;
    }
    case 'fib': hit = x >= Math.min(a.x, b.x) - N && y >= Math.min(a.y, b.y) - N && y <= Math.max(a.y, b.y) + N; break;
    case 'text': { const bx = boxes.get(d.id); hit = !!bx && x >= bx.x && x <= bx.x + bx.w && y >= bx.y && y <= bx.y + bx.h; break; }
    case 'brush': for (let k = 1; k < P.length && !hit; k++) hit = near(P[k - 1], P[k]); break;
  }
  return hit ? -1 : -2;
}

// The drawing under (x, y): the selected one wins, then the most recently added.
function findDrawing(x, y) {
  if (readOnlyRun || state.hideDraw || !here() || !panes.length || x >= plotW() || y >= panes[0].h) return null;      // no panes before the first paint
  const list = dlist(), order = list.slice().reverse(), cur = selected();
  if (cur) order.unshift(cur);
  for (const d of order) { const handle = hitTest(d, d.pts.map(toPx), x, y); if (handle > -2) return { d, handle }; }
  return null;
}

function drawDrawings(sc, pane) {
  if (state.hideDraw || !here()) return;
  const list = dlist().slice(), m = state.mouse;
  if (state.draft) {
    const d = { ...state.draft, pts: state.draft.pts.slice() };
    if (m && d.type !== 'brush' && m.x < plotW() && m.y < pane.h) d.pts.push(pointAt(m.x, m.y));
    list.push(d);
  }
  ctx.save(); ctx.beginPath(); ctx.rect(0, pane.y, plotW(), pane.h); ctx.clip();
  ctx.font = FONT;
  for (const d of list) paint(d, d.pts.map(toPx), pane, d.id === state.sel, d.id === state.hoverId);
  ctx.restore();
  for (const d of list) if (d.type === 'hline') axisTag(sc.toY(d.pts[0].p), fmtPrice(d.pts[0].p), d.style.color);
}

function render() {
  paintId = 0;
  const dpr = window.devicePixelRatio || 1, W = wide = cv.clientWidth, H = cv.clientHeight, pw = W - AXW, n = state.bars.length, of = [W, H, dpr, version].join('|');      // version: whatever the page is told of may change the picture too
  const seen = n && pw >= 50 && H >= 80;
  if (whole || of !== madeOf) { whole = false; madeOf = of; chart(dpr, W, H, pw, n, seen); }
  crosshair(dpr, H, pw, n, seen);
}
function chart(dpr, W, H, pw, n, seen) {
  const cols = Math.round(W * dpr), rows = Math.round(H * dpr);
  if (cv.width !== cols || cv.height !== rows) { cv.width = cols; cv.height = rows; }      // also when the window went to a screen with other pixels, of which no ResizeObserver tells
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = BG; ctx.fillRect(0, 0, cols, rows);      // every pixel of the screen: W times 1.25 or 1.5 can end within one, which would keep a trace of what was there
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!seen) return;
  clampView();
  ctx.font = FONT; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  const from = Math.max(0, Math.floor(idxAt(0)) - 1), to = Math.min(n - 1, Math.ceil(idxAt(pw)) + 1);
  panes = layout();

  timeAxis(from, to, H);
  for (const pane of panes) {
    const sc = pane.sc = makeScale(pane, from, to), tk = ticks(sc, pane);
    ctx.fillStyle = GRID;
    for (const v of tk) ctx.fillRect(0, Math.round(sc.toY(v)), pw, 1);

    ctx.save(); ctx.beginPath(); ctx.rect(0, pane.y, pw, pane.h); ctx.clip();
    for (const inst of pane.inds) {
      const comp = computed.get(inst.uid), def = INDICATORS[inst.id];
      if (!comp) continue;
      let s = sc;
      if (def.ownScale) {   // volume: its own scale along the bottom fifth of the pane
        let max = 0;
        for (let i = from; i <= to; i++) max = Math.max(max, comp.plots[0].data[i] || 0);
        const base = pane.y + pane.h, hgt = pane.h * 0.2;
        s = { toY: v => base - (v / (max || 1)) * hgt };
      }
      for (const l of comp.levels || []) {
        ctx.strokeStyle = LEVEL; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
        const y = Math.round(s.toY(l.v)) + 0.5;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(pw, y); ctx.stroke(); ctx.setLineDash([]);
      }
      for (const f of comp.fills || []) drawFill(f, comp.plots, s, from, to);
      for (const p of comp.plots) drawPlot(p, s, from, to);
      drawShapes(comp, s, from, to, pw);
    }
    if (pane.main) {
      if (state.showExt) {   // a faint band behind the bars that traded outside the regular session
        ctx.fillStyle = GRID;
        for (let i = from; i <= to; i++) if (state.bars[i].x) ctx.fillRect(X(i) - state.barW / 2, pane.y, state.barW + 0.5, pane.h);
      }
      drawPrice(sc, from, to, pane);
      const beside = [];      // the words of the lines are written last, so that nothing runs over them
      if (state.showTrades && here()) drawTrades(sc, from, to);
      if (state.showLevels && here()) drawLevels(sc, pw, beside);
      if (state.showExt && state.ext && here()) {   // the latest pre-market or after-hours price, as a dotted line
        const ex = state.ext, ey = Math.round(sc.toY(ex.price)) + 0.5;
        ctx.strokeStyle = TEXT; ctx.lineWidth = 1; ctx.setLineDash([1, 3]);
        ctx.beginPath(); ctx.moveTo(0, ey); ctx.lineTo(pw, ey); ctx.stroke(); ctx.setLineDash([]);
        const text = `${ex.session === 'pre' ? 'Pre-market' : 'After hours'} ${fmtPrice(ex.price)} (${fmtPct(ex.pct * 100)})`;
        beside.push([text, pw - 8 - ctx.measureText(text).width, ey - 9, TEXT]);
      }
      const own = holding();
      if (own) {   // dashed line at the average cost of the position held in this symbol
        const cy = Math.round(sc.toY(own.avg_cost)) + 0.5, pl = (state.bars[n - 1].c / own.avg_cost - 1) * 100;
        ctx.strokeStyle = DIM; ctx.lineWidth = 1; ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(pw, cy); ctx.stroke(); ctx.setLineDash([]);
        const text = `Avg cost · ${fmtQty(own.qty)} held · ${fmtPct(pl, 1)}`, head = (narrow() ? 44 : 24) + 24 * pane.inds.length;      // px at the top that the reading of the bar takes, which lies over the canvas
        beside.push([text, pw - 8 - ctx.measureText(text).width, cy > 0 && cy - 17 < head ? Math.max(cy + 9, head + 8) : cy - 9, DIM]);
      }
      const last = state.disp[n - 1], y = Math.round(sc.toY(last.c)) + 0.5;
      ctx.strokeStyle = oldAt ? DIM : last.c >= last.o ? UP : DOWN; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(pw, y); ctx.stroke(); ctx.setLineDash([]);
      for (const words of beside) onGround(...words);
    }
    ctx.restore();

    // price axis
    ctx.fillStyle = BG; ctx.fillRect(pw, pane.y, AXW, pane.h);
    const f = pane.main ? fmtPrice : fmtFor(INDICATORS[pane.inds[0].id], false), tags = [];
    const tag = (v, ...look) => { const y = sc.toY(v); if (y > pane.y + 9 && y < pane.y + pane.h - 9) tags.push([y, fmtPrice(v), ...look]); };
    if (pane.main) {
      const own = holding(), last = state.disp[n - 1];
      if (own) tag(own.avg_cost, DIM, TAG_TEXT);
      if (state.showExt && state.ext && here()) tag(state.ext.price, TAG, TAG_TEXT);
      if (state.showLevels && here()) for (const lv of state.levels) tag(lv.price, ACC);
      if (oldAt) tag(last.c, TAG, TAG_TEXT); else tag(last.c, last.c >= last.o ? UP : DOWN);      // green or red is a live price
    }
    ctx.fillStyle = DIM;
    for (const v of tk) { const y = sc.toY(v); if (!tags.some(([at]) => Math.abs(at - y) < 14)) ctx.fillText(f(v), pw + 8, y); }      // none looks out from under a tag
    ctx.fillStyle = EDGE;
    if (!pane.main) ctx.fillRect(0, pane.y, W, 1);
    for (const one of tags) axisTag(...one);
  }
  if (oldAt) sayOld();
  ctx.fillStyle = EDGE; ctx.fillRect(pw, 0, 1, H); ctx.fillRect(0, H - AXH, W, 1);
  drawDrawings(panes[0].sc, panes[0]);
}
function crosshair(dpr, H, pw, n, seen) {
  const m = state.mouse, on = seen && m && m.x < pw && m.y < H - AXH, r = on && cv.getBoundingClientRect();
  glass.style.display = on ? '' : 'none';
  if (!seen) return;
  let hover = n - 1;
  if (on) {
    const px = (from, by) => (Math.round(from * dpr) + by) / dpr - from + 'px';      // on whole pixels of the screen, where the browser puts the chart as well, or the letters would be blurred
    /** The pen of one part, on a canvas as large as that part. It writes where the pen of the chart would. */
    const over = (part, x, y, w, h) => {
      const c = glass.children[part], g = c.getContext('2d'), left = Math.floor(x * dpr), top = Math.floor(y * dpr), cols = Math.ceil(w * dpr) + 1, rows = Math.ceil(h * dpr) + 1;
      if (c.width !== cols || c.height !== rows) { c.width = cols; c.height = rows; } else { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cols, rows); }
      Object.assign(c.style, { left: px(r.left, left), top: px(r.top, top), width: cols / dpr + 'px', height: rows / dpr + 'px' });
      g.setTransform(dpr, 0, 0, dpr, -left, -top); g.font = FONT; g.textBaseline = 'middle';
      return g;
    };
    const i = Math.round(idxAt(m.x)), x = Math.round(X(i)) + 0.5, y = Math.round(m.y) + 0.5;
    if (i >= 0 && i <= n - 1) hover = i;
    const down = over(0, x - 0.5, 0, 1, H - AXH), across = over(1, 0, y - 0.5, pw, 1);
    for (const g of [down, across]) {      // both draw the whole cross, of which each shows its part
      g.strokeStyle = CROSS; g.lineWidth = 1; g.setLineDash([4, 4]);
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H - AXH); g.moveTo(0, y); g.lineTo(pw, y); g.stroke();
    }
    across.setTransform(1, 0, 0, 1, 0, 0); across.clearRect(Math.floor((x - 0.5) * dpr), 0, down.canvas.width, across.canvas.height);      // where they meet it is seen once
    const pane = panes.find(p => m.y >= p.y && m.y < p.y + p.h), price = over(2, pw, m.y - 9, AXW, 18);
    if (pane) axisTag(m.y, (pane.main ? fmtPrice : fmtFor(INDICATORS[pane.inds[0].id], false))(pane.sc.toV(m.y)), TAG, TAG_TEXT, price);
    const label = dateLabel(i), tw = label ? price.measureText(label).width + 16 : 0, lx = Math.min(pw - tw, Math.max(0, x - tw / 2)), day = over(3, lx, H - AXH + 1, tw, AXH - 1);
    if (label) {
      day.fillStyle = TAG; day.fillRect(lx, H - AXH + 1, tw, AXH - 1);
      day.fillStyle = TAG_TEXT; day.fillText(label, lx + 8, H - AXH / 2);
    }
  }
  updateLegends(hover);
  tellView();
}

// ---------- the view in words and as a table (drawn by the React UI) ----------
const inFull = i => dateLabel(i).replace('  ', ' ');
/** The bars whose middle is in the plot. */
const seenBars = () => [Math.max(0, Math.ceil(idxAt(0))), Math.min(state.bars.length - 1, Math.floor(idxAt(plotW())))];
/** What is in view. Of the real bars, also while the averages of Heikin Ashi are drawn; nothing until the bars of the chosen symbol are here. */
function describe() {
  const b = state.bars, n = b.length;
  if (!n || !here()) return null;
  const [from, to] = seenBars();
  if (from > to) return null;
  let hi = from, lo = from;
  for (let i = from; i <= to; i++) { if (b[i].h > b[hi].h) hi = i; if (b[i].l < b[lo].l) lo = i; }
  const last = b[n - 1], before = b[n - 2]?.c, own = holding(), made = state.showTrades ? state.trades.filter(t => { const i = tradeBar(t); return i >= from && i <= to; }) : [];
  return {
    symbol: state.meta.symbol || state.symbol, name: state.meta.name || '', interval: barsOf, currency: state.meta.currency || '', from: inFull(from), to: inFull(to),
    last: { at: inFull(n - 1), price: fmtPrice(last.c), by: before ? fmtGap(Math.abs(last.c - before), last.c) : '', pct: before ? last.c / before - 1 : null },
    high: { at: inFull(hi), price: fmtPrice(b[hi].h) }, low: { at: inFull(lo), price: fmtPrice(b[lo].l) },
    cost: own ? { price: fmtPrice(own.avg_cost), pct: last.c / own.avg_cost - 1 } : null,
    bought: made.filter(t => t.action === 'BUY').length, sold: made.filter(t => t.action === 'SELL').length, indicators: state.inds.map(instLabel),
  };
}
let viewKey = '', viewTimer = 0;
/** The words follow when the view has been still for a moment, and a new price at most once a minute. */
function tellView() {
  const key = [shown, state.symbol, barsOf, ...seenBars(), state.bars.length, state.trades.length, state.showTrades, holding()?.avg_cost, ...state.inds.map(instLabel), Math.floor(Date.now() / 60_000)].join('|');
  if (key === viewKey) return;
  viewKey = key; clearTimeout(viewTimer);
  viewTimer = setTimeout(() => { ui.view = describe(); emit(); }, 400);
}
/** The latest bars, the newest first. */
function lastBars(most) {
  if (!here()) return [];
  const n = state.bars.length;
  return state.bars.slice(-most).map((b, k) => ({ t: b.t, at: inFull(Math.max(0, n - most) + k), prices: [b.o, b.h, b.l, b.c].map(v => ({ value: v, text: fmtPrice(v) })), volume: { value: b.v, text: fmtCompact(b.v) } })).reverse();
}

// ---------- legends and indicators (drawn by the React UI) ----------
const instLabel = inst => [INDICATORS[inst.id].short, Object.values(inst.params).join(', ')].filter(Boolean).join(' ');
function buildLegends() { emit(); }
let frameKey = '';
function updateLegends(i) {
  const last = state.bars.at(-1), key = `${i}|${state.bars.length}|${last ? last.c : ''}|${panes.map(p => p.y + ':' + p.h).join(',')}`;
  if (key === frameKey) return;
  frameKey = key; ui.hover = i; ui.panes = panes.map(p => ({ y: p.y, h: p.h }));
  frame++; frameListeners.forEach(fn => fn());
}
function saveInds() { LS.set('inds', state.inds); recalc(); emit(); draw(); }
function removeInd(uid) { state.inds = state.inds.filter(i => i.uid !== uid); saveInds(); }
function addInd(id) {
  const def = INDICATORS[id], inst = newInst(id);
  if (def.rotate) inst.colors = [MA_COLORS[state.inds.filter(i => INDICATORS[i.id].rotate).length % MA_COLORS.length]];
  state.inds.push(inst); saveInds();
}

// ---------- drawings ----------
const dlist = () => state.drawings[state.symbol] ||= [];
const selected = () => dlist().find(d => d.id === state.sel);
const toPx = pt => ({ x: X(idxOf(pt.t)), y: panes[0].sc.toY(pt.p) });
const lineY = (a, b, x) => b.x === a.x ? a.y : a.y + (x - a.x) * (b.y - a.y) / (b.x - a.x);
const freePoint = (x, y) => ({ t: timeAt(idxAt(x)), p: panes[0].sc.toV(y) });
function far(a, b) {   // a point far beyond b on the line from a
  const dx = b.x - a.x, dy = b.y - a.y, k = 6000 / (Math.hypot(dx, dy) || 1);
  return { x: b.x + dx * k, y: b.y + dy * k };
}
function pointAt(x, y) {   // snaps to a bar; with the magnet on, also to its open/high/low/close
  const i = Math.round(idxAt(x)), sc = panes[0].sc;
  let p = sc.toV(y);
  if (state.magnet && i >= 0 && i < state.bars.length) {
    const b = state.bars[i];
    let best = 14;
    for (const v of [b.o, b.h, b.l, b.c]) { const gap = Math.abs(sc.toY(v) - y); if (gap < best) { best = gap; p = v; } }
  }
  return { t: timeAt(i), p };
}
function segDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len)) : 0;
  return Math.hypot(px - x1 - t * dx, py - y1 - t * dy);
}

let there = {};          // the drawings as this window last read or wrote them. What is different now was done here and is not kept yet
let warned = 0;
/** Brings what another window did meanwhile, also into what can be taken back here, so that taking back a line of this window leaves the lines of that one. */
function mergeDrawings() {
  let text = null;
  try { text = localStorage.getItem('vc.drawings'); } catch { /* blocked: what is here is all there is */ }
  const now = readDrawings(text);
  if (!now) { if (text) LS.set('drawings.unread', text); return; }      // nothing there says nothing about what is here, and what cannot be read is put aside, not written over
  state.undo = state.undo.map(([symbol, list]) => [symbol, follow(list, there[symbol], now[symbol])]);
  state.drawings = followAll(structuredClone(now), there, state.drawings);      // the drawings in `state` are changed in place, those in `there` and in `undo` never
  there = now;
  if (state.sel && !selected()) state.sel = null;
}
/** What cannot be kept stays on the chart until the app is left, is tried again with the next change, and that is said once. */
function saveDrawings() {
  mergeDrawings();
  if (LS.set('drawings', state.drawings)) { there = structuredClone(state.drawings); ui.unsaved = 0; } else ui.unsaved ||= ++warned;
  emit(); draw();
}
let styling = '';        // the drawing and the setting of it that is being typed or picked: all of that is taken back at once
function pushUndo() { styling = ''; state.undo.push([state.symbol, structuredClone(dlist())]); if (state.undo.length > 60) state.undo.shift(); }
/** Takes back the last change to the drawings of the symbol that is shown; those of another one are left as they are. */
function undo() {
  const at = here() ? state.undo.findLastIndex(([symbol]) => symbol === state.symbol) : -1;
  if (at < 0) return;
  const [[symbol, before]] = state.undo.splice(at, 1);
  state.drawings[symbol] = structuredClone(before);
  select(null); saveDrawings();
}
function select(id) { styling = ''; state.sel = id; syncBar(); draw(); }
function setTool(t) {
  state.tool = readOnlyRun ? '' : t; state.draft = null; state.brushing = false;
  if (state.tool) state.hideDraw = false;      // or what it draws would not be seen
  emit();
  cv.style.cursor = state.tool ? 'crosshair' : '';
  draw();
}
function removeDrawing(id) {
  if (!id) return;
  pushUndo();
  state.drawings[state.symbol] = dlist().filter(d => d.id !== id);
  if (state.sel === id) select(null);
  saveDrawings();
}
function commitDraft() {
  const d = state.draft;
  pushUndo(); dlist().push(d); setTool(''); select(d.id); saveDrawings();
  if (d.type === 'text') { ui.focusText++; emit(); }
}

// Style bar shown while a drawing is selected. Changes also become that tool's default.
function syncBar() { emit(); }
function setStyle(key, value) {
  const d = selected();
  if (!d) return;
  const step = `${d.id} ${key}`;
  if (d.style[key] !== value && step !== styling) { pushUndo(); if (key === 'text' || key === 'color') styling = step; }      // these two change with every letter, and with every move over the colours
  d.style[key] = value;
  const { text, ...keep } = d.style;
  state.toolStyle[d.type] = keep; LS.set('toolStyle', state.toolStyle);
  saveDrawings();
}

// ---------- zoom and scale ----------
const onPriceAxis = m => !!panes[0] && m.x >= plotW() && m.y < panes[0].h;
const onTimeAxis = m => m.x < plotW() && m.y >= cv.clientHeight - AXH;
const keepZoom = () => { if (!readOnlyRun) LS.set('barW', state.barW); };
function zoom(dir) {   // wider or narrower bars, keeping the right-hand edge where it is
  state.barW = barWidth(state.barW * (dir > 0 ? 1.25 : 0.8));
  keepZoom(); draw();
}
function resetView() {   // default bar width, latest bars in view, automatic price fit
  state.barW = 8; state.right = state.bars.length - 1 + 8; state.yr = null; keepZoom(); draw();
}

// ---------- pointer / keyboard (from start to stop) ----------
function bindEvents() {
  const pos = e => { const r = cv.getBoundingClientRect(); wide = cv.clientWidth; return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const inMain = m => m.x < plotW() && m.y < panes[0].h;
  /** A price range moved by so many pixels. */
  const moved = (yr, by, hgt) => { const dv = by / hgt * (yr.b - yr.a); return { ...yr, a: yr.a + dv, b: yr.b + dv }; };
  const styleOf = tool => ({ ...baseStyle, ...state.toolStyle[tool] });
  let asked = false;      // the press that is going on placed a text, whose field has the focus now
  function place(m) {      // the next point of the drawing that is being made
    const pt = pointAt(m.x, m.y);
    if (state.draft) state.draft.pts.push(pt); else state.draft = { id: uid(), type: state.tool, style: styleOf(state.tool), pts: [pt] };
    if (state.draft.pts.length < TOOLS[state.tool].n) return;
    asked = state.tool === 'text';
    commitDraft();
  }
  const pan = m => { state.drag = { x: m.x, right: state.right, y: m.y, yr: state.yr && { ...state.yr } }; };

  // Fingers. One does what the mouse does, but places a point where it is lifted, as until then a second one may come. Two zoom around the point
  // between them and move with it, and what the first had begun is taken back. When one of them is lifted, the other goes on panning.
  const fingers = new Map();      // where each finger on the canvas is
  pinch = null;
  let tapping = false, chosen = null, rests = null;      // tapping: a finger is down to place a point; chosen: the drawing that was selected before the first finger came; rests: where a finger came down on the bars
  function takeBack() {
    const { dd, axis } = state;
    if (dd && dd.moved) { state.undo.pop(); const d = dlist().find(x => x.id === dd.id); if (d) d.pts = dd.orig; }
    if (axis) { state.barW = axis.barW; state.yr = axis.yr; }
    if (state.brushing) { state.brushing = false; state.draft = null; }
    state.dd = state.axis = state.drag = null; tapping = false;
    if (state.sel !== chosen) select(chosen);
  }
  const hold = () => { const [a, b] = [...fingers.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)) }; };
  function startPinch() {
    const m = hold();
    pinch = { gap: m.gap, barW: state.barW, at: idxAt(m.x), y: m.y, yr: state.yr && { ...state.yr } };
    state.mouse = null; state.hoverId = null; rests = null;
  }
  function movePinch() {
    const m = hold();
    state.barW = barWidth(pinch.barW * m.gap / pinch.gap);
    state.right = pinch.at + (plotW() - m.x - state.barW / 2) / state.barW;
    if (pinch.yr) state.yr = moved(pinch.yr, m.y - pinch.y, panes[0].sc.hgt);
    draw();
  }

  // It comes after the pointer event, of a finger after it was lifted, and would take the focus out of the field.
  on(cv, 'mousedown', e => { if (asked) e.preventDefault(); });
  on(cv, 'pointerdown', e => {
    asked = false;
    if (e.button !== 0 || !state.bars.length || !panes.length) return;
    const m = pos(e), sc0 = panes[0].sc;
    if (e.pointerType === 'touch') {
      if (!fingers.size) chosen = state.sel;
      fingers.set(e.pointerId, m);
      if (fingers.size > 1) { cv.setPointerCapture(e.pointerId); takeBack(); startPinch(); return draw(); }
    }
    // Dragging an axis rescales it: the price axis stretches or squeezes prices, the time axis widens or narrows the bars.
    const was = { barW: state.barW, yr: state.yr };
    if (onPriceAxis(m) && sc0) { state.axis = { ...was, price: true, y: m.y, a: sc0.a, b: sc0.b, log: sc0.log }; cv.setPointerCapture(e.pointerId); return; }
    if (onTimeAxis(m)) { state.axis = { ...was, x: m.x }; cv.setPointerCapture(e.pointerId); return; }
    if (state.tool && inMain(m)) {
      if (!here()) return;      // the bars are still those of the symbol before
      if (state.tool === 'brush') {
        state.draft = { id: uid(), type: 'brush', style: styleOf('brush'), pts: [freePoint(m.x, m.y)] };
        state.brushing = true; cv.setPointerCapture(e.pointerId);
      } else if (e.pointerType === 'touch') { tapping = true; state.mouse = m; cv.setPointerCapture(e.pointerId); }
      else place(m);
      return draw();
    }
    const hit = findDrawing(m.x, m.y);
    cv.setPointerCapture(e.pointerId);
    if (hit) {
      select(hit.d.id);
      state.dd = { id: hit.d.id, handle: hit.handle, x: m.x, y: m.y, orig: structuredClone(hit.d.pts), moved: false };
      cv.style.cursor = 'grabbing';
      return;
    }
    if (state.sel) select(null);
    if (e.pointerType === 'touch') rests = m;
    pan(m);
    cv.style.cursor = 'grabbing';
  });

  on(cv, 'pointermove', e => {
    const m = pos(e), sc = panes[0] && panes[0].sc;
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, m);
    if (pinch) { if (fingers.has(e.pointerId)) movePinch(); return; }
    state.mouse = state.tool && state.drag ? null : m;      // with a tool in hand a finger that pans would seem to draw
    if (state.axis) {
      const ax = state.axis;
      if (ax.price) {   // down squeezes the prices together, up stretches them, around the middle of the pane
        const half = (ax.b - ax.a) / 2 * Math.exp((m.y - ax.y) * 0.006), mid = (ax.a + ax.b) / 2;
        state.yr = { a: mid - half, b: mid + half, log: ax.log };
      } else { state.barW = barWidth(ax.barW * Math.exp((ax.x - m.x) * 0.006)); keepZoom(); }
    } else if (state.brushing) {
      const last = toPx(state.draft.pts.at(-1));
      if (Math.hypot(last.x - m.x, last.y - m.y) > 2.5) state.draft.pts.push(freePoint(Math.min(m.x, plotW()), Math.min(m.y, panes[0].h)));
    } else if (state.dd) {
      const dd = state.dd, d = dlist().find(x => x.id === dd.id), dx = m.x - dd.x, dy = m.y - dd.y;
      if (!dd.moved && Math.hypot(dx, dy) >= 3) { dd.moved = true; pushUndo(); }
      if (dd.moved && d) {
        if (dd.handle >= 0) d.pts[dd.handle] = pointAt(m.x, Math.min(m.y, panes[0].h));
        else {   // move the whole drawing: whole bars sideways, pixels up and down
          const shift = Math.round(dx / state.barW);
          d.pts = dd.orig.map(o => ({ t: timeAt(idxOf(o.t) + shift), p: sc.toV(sc.toY(o.p) + dy) }));
        }
      }
    } else if (state.drag) {
      const g = state.drag;
      state.right = g.right - (m.x - g.x) / state.barW;
      // with a hand-set price range the chart also moves up and down; on the automatic fit it only moves sideways
      if (g.yr && sc) state.yr = moved(g.yr, m.y - g.y, sc.hgt);
    } else if (state.bars.length && !state.tool) {
      const hit = findDrawing(m.x, m.y), was = state.hoverId;
      state.hoverId = hit ? hit.d.id : null;
      cv.style.cursor = hit ? (hit.handle >= 0 ? 'move' : 'grab') : onPriceAxis(m) ? 'ns-resize' : onTimeAxis(m) ? 'ew-resize' : '';
      if (state.hoverId === was) return point();      // else the drawing under it is painted as such
    }
    draw();
  });

  function endDrag() {
    if (state.brushing) {
      state.brushing = false;
      if (state.draft.pts.length > 1) commitDraft(); else setTool('brush');
    }
    if (state.dd && state.dd.moved) saveDrawings();
    state.dd = state.drag = state.axis = null;
    cv.style.cursor = state.tool ? 'crosshair' : '';
  }
  function lift(e, lost) {      // lost: the system took the touch for itself, so that nothing it began is meant
    if (fingers.delete(e.pointerId)) {
      const m = pos(e);
      state.mouse = !lost && rests && Math.hypot(m.x - rests.x, m.y - rests.y) < 3 ? m : null;      // after a tap the bar under it is read, as one is under the pointer
      rests = null; draw();
      if (pinch) {
        if (fingers.size > 1) startPinch();
        else { pinch = null; keepZoom(); if (fingers.size) pan([...fingers.values()][0]); }
        return draw();
      }
      if (lost) { if (state.drag) state.right = state.drag.right; takeBack(); }
      if (tapping) { tapping = false; if (state.tool && here() && inMain(m)) place(m); return draw(); }
    }
    endDrag();
  }
  on(cv, 'pointerup', e => lift(e, false));
  on(cv, 'pointercancel', e => lift(e, true));
  on(cv, 'pointerleave', e => { if (e.pointerType !== 'touch' && !state.drag && !state.dd && !state.brushing) { state.mouse = null; state.hoverId = null; draw(); } });
  on(document, 'pointerdown', e => { if (e.pointerType === 'touch' && e.target !== cv && state.mouse) { state.mouse = null; draw(); } });
  on(cv, 'dblclick', e => {
    const m = pos(e), hit = state.bars.length && findDrawing(m.x, m.y);
    if (hit) { if (hit.d.type === 'text') { ui.focusText++; emit(); } return; }
    if (onPriceAxis(m)) { state.yr = null; return draw(); }      // double-click the price axis: back to the automatic fit
    resetView();
  });
  on(cv, 'contextmenu', e => {
    e.preventDefault();
    if (!state.bars.length || fingers.size || e.pointerType === 'touch') return;      // a finger that rests on a drawing does not remove it
    if (state.tool) return setTool('');
    const m = pos(e), hit = findDrawing(m.x, m.y);
    if (hit) removeDrawing(hit.d.id);
  });
  on(cv, 'wheel', e => {
    const sideways = !e.ctrlKey && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY));
    if (readOnlyRun && !e.ctrlKey && !sideways) return;      // the page it stands on scrolls
    e.preventDefault();
    if (!state.bars.length) return;
    // Two fingers that pinch a trackpad come as a wheel with Ctrl, in steps much smaller than those of a wheel; a real wheel with Ctrl must not leap.
    const sc = panes[0] && panes[0].sc, by = e.ctrlKey ? Math.max(-25, Math.min(25, e.deltaY)) * 0.01 : e.deltaY * 0.0015;
    if (onPriceAxis(pos(e)) && sc) {   // wheel over the price axis: scale prices around the middle of the pane
      const half = (sc.b - sc.a) / 2 * Math.exp(by), mid = (sc.a + sc.b) / 2;
      state.yr = { a: mid - half, b: mid + half, log: sc.log };
    } else if (sideways) state.right += (e.deltaX || e.deltaY) / state.barW;
    else {
      const m = pos(e), anchor = idxAt(m.x);
      state.barW = barWidth(state.barW * Math.exp(-by));
      state.right = anchor + (plotW() - m.x - state.barW / 2) / state.barW;
      keepZoom();
    }
    draw();
  }, { passive: false });

  if (!readOnlyRun) on(document, 'keydown', e => {
    if (document.querySelector('dialog[open], [data-layer], [data-panel]')) return;      // only the top layer has the keys; an open menu carries data-layer, the panel with a holding data-panel
    const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
    if (e.key === 'Escape') {
      if (typing) document.activeElement.blur();
      else if (state.tool) setTool('');
      else select(null);
      return;
    }
    if (typing) return;
    const app = e.ctrlKey || e.metaKey || e.altKey;
    if (!app && (/^[a-zA-Z^]$/.test(e.key) || /^Key[A-Z]$/.test(e.code))) { ui.focusSearch++; return emit(); }
    if (document.querySelector('[data-bars]')) return;      // the table stands in place of the chart, and no key changes what is not in sight
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key.toLowerCase() === 'z' || e.code === 'KeyZ')) { e.preventDefault(); return undo(); }
    if (app) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && state.sel) return removeDrawing(state.sel);
    // The number pad goes by its place: with Num Lock on, and always on a Mac, its 4 and 6 are digits and not arrows.
    if (e.key === '+' || e.key === '=' || e.code === 'Equal' || e.code === 'NumpadAdd') zoom(1);
    else if (e.key === '-' || e.key === '_' || e.code === 'Minus' || e.code === 'NumpadSubtract') zoom(-1);
    else if (e.key === 'ArrowLeft' || e.code === 'Numpad4') { state.right -= 3; draw(); }
    else if (e.key === 'ArrowRight' || e.code === 'Numpad6') { state.right += 3; draw(); }
  });
}

// ---------- watchlist and holdings ----------
/** Whether the bars are those of the symbol that was chosen. Until they are, nothing of the new symbol stands over the bars of the old one, and nothing is drawn on them. */
const here = () => shown === state.symbol;
// The position in the charted symbol, once its own bars are here: its cost must not be set against the price of the symbol before.
const holding = () => {
  const own = here() ? state.holdings.positions.find(p => p.symbol === state.symbol && p.currency === state.meta.currency) : undefined;
  return own && ownCost != null ? { ...own, avg_cost: ownCost } : own;
};
const fmtQty = v => masked ? '•••••' : v.toLocaleString('en-US', { maximumFractionDigits: v < 100 ? 4 : 0 });

function renderWatch() { emit(); }

// Your own buys and sells of the charted symbol, shown as markers on the price.
const tradeBar = t => Math.min(state.bars.length - 1, Math.floor(idxOf(Date.parse(t.date + 'T23:59:00Z') / 1000)));
let tradesFor = '';
async function loadTrades() {
  const symbol = state.symbol, token = loadToken;
  if (tradesFor !== symbol) { state.trades = []; tradesFor = symbol; }
  try {
    const rows = await getJSON('/api/trades?symbol=' + encodeURIComponent(symbol));
    if (token === loadToken) { state.trades = rows; emit(); draw(); }
  } catch { /* keep the last ones */ }
}
// Extended hours. Intraday charts ask for pre-market and after-hours bars; every chart shows the latest such price.
const EXT_INTERVALS = new Set(['1m', '5m', '15m', '30m', '1h']);
const extFlag = () => state.showExt && EXT_INTERVALS.has(state.interval) ? '&ext=1' : '';
async function loadExt() {
  const symbol = state.symbol, token = loadToken;
  try {
    const got = await getJSON('/api/ext?symbols=' + encodeURIComponent(symbol));
    if (token === loadToken) { heard('ext', state.ext, got[symbol] || null); state.ext = got[symbol] || null; draw(); }
  } catch { quiet.ext = 0; /* keep the last one */ }
}

// Planned entry levels for the charted symbol, worked out by the server (scripts/charts/levels.py):
// a dashed line at each, labelled with how far below today it is and what sits there.
let levelsFor = '';
async function loadLevels() {
  const symbol = state.symbol, token = loadToken;
  if (levelsFor !== symbol) { state.levels = []; levelsFor = symbol; }
  try {
    const got = await getJSON('/api/levels?symbol=' + encodeURIComponent(symbol));
    if (token === loadToken) { state.levels = got.levels || []; draw(); }
  } catch { /* no levels */ }
}
function drawLevels(sc, pw, beside) {
  state.levels.forEach((lv, k) => {
    const y = Math.round(sc.toY(lv.price)) + 0.5;
    if (!Number.isFinite(y)) return;
    ctx.strokeStyle = ACC; ctx.lineWidth = 1; ctx.setLineDash([8, 4]);
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(pw, y); ctx.stroke(); ctx.setLineDash([]);
    const model = lv.model_return == null ? [] : [`model ${minus((lv.model_return * 100).toFixed(0))}% a year`];
    const words = [`Entry ${k + 1} · ${fmtPrice(lv.price)} · ${Math.abs(lv.gap * 100).toFixed(0)}% below`, lv.reasons.join(' + '), ...model];
    while (words.length > 1 && ctx.measureText(words.join(' · ')).width > pw - 16) words.pop();      // on a phone as much as there is room for
    beside.push([words.join(' · '), 8, y - 9, ACC]);
  });
}
function drawTrades(sc, from, to) {
  if (!state.trades.length) return;
  const bars = new Map();
  for (const t of state.trades) {
    const i = tradeBar(t);
    if (i < from || i > to) continue;
    if (!bars.has(i)) bars.set(i, {});
    bars.get(i)[t.action] = true;
  }
  const size = Math.max(4, Math.min(7, state.barW * 0.8));
  const mark = (x, y, dir, color) => {   // dir 1 = pointing up (a buy), -1 = pointing down (a sale)
    ctx.beginPath(); ctx.moveTo(x, y - dir * size); ctx.lineTo(x + size, y + dir * size * 0.7); ctx.lineTo(x - size, y + dir * size * 0.7); ctx.closePath();
    ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = BG; ctx.lineWidth = 1.2; ctx.stroke();
  };
  for (const [i, side] of bars) {
    const b = state.disp[i], x = Math.round(X(i)) + 0.5;
    if (side.BUY) mark(x, sc.toY(b.l) + size + 7, 1, UP);
    if (side.SELL) mark(x, sc.toY(b.h) - size - 7, -1, DOWN);
  }
}
async function loadQuotes(symbols) {
  if (!symbols.length) return;
  const run = pending;
  try {
    const got = await getJSON('/api/quotes?symbols=' + encodeURIComponent(symbols.join(',')));
    if (run === pending) { Object.keys(got).forEach(s => heard('quotes', state.quotes[s], got[s])); Object.assign(state.quotes, got); renderWatch(); }
  } catch { quiet.quotes = 0; /* keep the last quotes */ }
}
const held = () => state.holdings.positions.map(p => p.symbol).filter(Boolean);
/** The holdings, each with its gain at the latest quote. Until these are here for the first time, their shares and average costs, which wait for no price and so come long before. */
async function loadHoldings() {
  const run = pending;
  if (!state.holdings.generated) getJSON('/api/holdings?gain=0').then(got => { if (run === pending && !state.holdings.generated) showHoldings(got); }).catch(() => { /* the whole answer is on its way */ });
  let got;
  try { got = await getJSON('/api/holdings'); } catch { quiet.holdings = 0; if (run === pending && !state.holdings.generated) { state.unread = true; renderWatch(); } return; }          // keep the last holdings
  if (run !== pending) return;
  heard('holdings', state.holdings, got);
  await showHoldings(got);
}
/** Puts them on screen, and reads the quotes of those that were not known before. */
async function showHoldings(got) {
  const known = held();
  state.holdings = got; state.unread = false; renderWatch(); draw();
  if (!readOnlyRun) await loadQuotes(held().filter(s => !known.includes(s) && !state.watch.includes(s)));
}
/** Everything the side panel shows. The holdings need the whole portfolio, which can take a while, so the quotes do not wait for them;
 *  and neither is asked for again while its last answer is still on its way. */
function refreshQuotes(want = () => true) {
  const run = pending;
  if (document.hidden) return;
  if (!run.quotes && !readOnlyRun && want('quotes')) { run.quotes = true; loadQuotes([...new Set([...held(), ...state.watch])]).finally(() => { run.quotes = false; }); }
  if (!run.holdings && want('holdings')) { run.holdings = true; loadHoldings().finally(() => { run.holdings = false; }); }
}

// Live prices: every few seconds fetch only the newest bars and merge them in. Not while a load is on its way: the bars shown are then of another symbol or interval.
async function liveTick() {
  const run = pending;
  if (document.hidden || !state.bars.length || landed !== loadToken || run.live) return;
  run.live = true;
  const token = loadToken;
  try {
    const data = await getJSON(`/api/chart?symbol=${encodeURIComponent(state.symbol)}&interval=${state.interval}&recent=1${extFlag()}`);
    if (token !== loadToken || !data.bars.length) return;
    // Closed bars never change, so keep all but our last bar and take everything newer from the fresh data.
    const keep = state.bars.slice(0, -1), after = keep.length ? keep.at(-1).t : -Infinity;
    const add = data.bars.filter(b => b.t > after), old = state.bars.at(-1), last = add.at(-1), oldN = state.bars.length;
    if (!add.length) return;
    if (add.length > 1 || ['t', 'o', 'h', 'l', 'c', 'v'].some(k => last[k] !== old[k])) {
      state.bars = keep.concat(add); parts.length = keep.length;
      state.right += state.bars.length - oldN;
      quiet.chart = 0; recalc(); draw();
      retitle();
    }
    stamp();
  } catch { quiet.chart = 0; if (token === loadToken) status(statusBase, ui.at, true); } finally { run.live = false; }      // tried again on the next tick
}

// ---------- actions for the React UI ----------
const symbolOf = text => String(text || '').trim().toUpperCase();
/** The symbol or interval charted, remembered as the last one used unless the chart is read-only. */
function show(key, value) { state[key] = value; if (!readOnlyRun) LS.set(key, value); }
function setSymbol(sym, id = state.interval) {
  sym = symbolOf(sym);
  const failed = shown === sym && !state.bars.length;          // its answer is in and brought no bars: choosing it again asks again
  if (!cv || !sym) return;
  if (sym === state.symbol && !failed) return retitle();      // told a second time, once the page is drawn anew: a chart that was there at once had its price in the title before the router wrote it
  onward = follows(state.symbol, sym);
  show('interval', id); show('symbol', sym); state.yr = state.ext = null;
  setTool(''); select(null); emit(); load(true);
}
function setIntervalId(id) {
  if (!cv || id === state.interval) return;
  show('interval', id); state.yr = null;
  emit(); load(true);
}
/** Reads the whole chart that is shown again. The live prices bring only the newest bars, so what was missed while the computer slept comes with this. */
function reload() { if (cv) { state.yr = null; load(true, true); } }
/** Hides the owner's share counts, and the price in the tab's title. */
function setCovered(is) {
  if (is === covered) return;
  covered = is;
  if (cv) retitle();
}
function setHideAmounts(hide) {
  if (hide === masked) return;
  masked = hide; retitle(); emit(); draw();
}
/** The average cost of a share as the page around the chart shows it: by the way of counting that was chosen there. */
function setCost(cost) { ownCost = cost; draw(); }
function setType(t) { state.type = t; LS.set('type', t); recalc(); emit(); draw(); }
function toggle(key) {
  state[key] = !state[key];
  if (key !== 'hideDraw') LS.set(key, state[key]); else { select(null); if (state.hideDraw) setTool(''); }
  if (key === 'showExt' && EXT_INTERVALS.has(state.interval)) load(true);      // the bars themselves change
  emit(); draw();
}
function clearDrawings() {
  if (!dlist().length) return;
  pushUndo(); state.drawings[state.symbol] = []; select(null); saveDrawings();
}
function duplicateSelected() {
  const d = selected(), sc = panes[0] && panes[0].sc;
  if (!d || !sc) return;
  pushUndo();
  const copy = { ...structuredClone(d), id: uid() };
  copy.pts = d.pts.map(o => ({ t: timeAt(idxOf(o.t) + 3), p: sc.toV(sc.toY(o.p) + 18) }));
  dlist().push(copy); select(copy.id); saveDrawings();
}
/** By its uid: another window may have written the indicators since these settings were opened, and then this one is a copy, or gone. */
function updateInst({ uid }, params, colors) {
  state.inds = state.inds.map(inst => inst.uid === uid ? { ...inst, params: { ...inst.params, ...params }, colors } : inst);
  saveInds();
}
function setWatch(list) { wake(); const come = list.filter(s => !state.watch.includes(s)); state.watch = list; emit(); loadQuotes(come); }
function snapshot() {
  const canvas = cv;
  cv.toBlob(blob => {
    if (cv !== canvas) return;
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${state.symbol}-${state.interval}.png` });
    a.click();
    const free = () => URL.revokeObjectURL(a.href), id = setTimeout(free, 1000);
    ends.push(() => { clearTimeout(id); free(); });
  });
}

// What the legend overlay shows for the bar under the crosshair (or the latest bar).
function legend() {
  const n = state.bars.length;
  if (!n || !state.disp.length) return null;
  const i = Math.min(n - 1, Math.max(0, ui.hover)), b = state.disp[i], prev = i ? state.disp[i - 1].c : b.o, chg = b.c - prev;
  return {
    symbol: state.meta.symbol || state.symbol, name: state.meta.name || '', interval: INTERVALS.find(x => x[0] === barsOf)[1],
    ohlc: [['O', fmtPrice(b.o)], ['H', fmtPrice(b.h)], ['L', fmtPrice(b.l)], ['C', fmtPrice(b.c)]],
    change: `${chg >= 0 ? '+' : ''}${fmtGap(chg, b.c)} (${fmtPct(chg / prev * 100)})`,
    panes: ui.panes, narrow: narrow(),
    trades: state.showTrades && here() ? state.trades.filter(t => tradeBar(t) === i).map(t => `${t.action === 'BUY' ? 'Bought' : 'Sold'} ${fmtQty(t.qty)} at ${t.price.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${t.currency}`) : [],
    items: state.inds.map(inst => {
      const comp = computed.get(inst.uid), def = INDICATORS[inst.id], f = fmtFor(def, false);
      return { inst, label: instLabel(inst), overlay: !!def.overlay, values: comp ? comp.plots.map(p => ({ text: f(p.data[i - (p.offset || 0)]), color: p.color })) : [] };
    }),
  };
}

/** Runs the chart on a canvas until stop(). A read-only chart can be panned and zoomed; it has no keys, its drawings cannot be changed, and it keeps nothing. */
function start(canvas, { symbol, interval, readOnly = false, hideAmounts = false, cost }) {
  stop();
  cv = canvas; ctx = cv.getContext('2d'); wide = cv.clientWidth;
  glass = Object.assign(document.createElement('div'), { ariaHidden: 'true' });
  glass.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;display:none';
  for (let k = 0; k < 4; k++) { const c = document.createElement('canvas'); c.style.position = 'absolute'; glass.append(c); }
  cv.after(glass);
  readOnlyRun = readOnly; masked = hideAmounts; ownCost = cost;
  Object.assign(state, saved(), readOnly && plain); mergeDrawings();
  show('symbol', symbolOf(symbol)); show('interval', interval);
  applyTheme();
  on(window, 'vc-theme', () => { applyTheme(); draw(); });
  on(window, 'storage', e => {      // another window drew something, or changed the indicators
    if (e.key === 'vc.drawings') { mergeDrawings(); emit(); draw(); }
    if (e.key === 'vc.inds' && !readOnlyRun) { state.inds = saved().inds; recalc(); emit(); draw(); }
  });
  bindEvents();
  for (const type of ['pointerdown', 'pointermove', 'wheel']) on(cv, type, wake);
  on(cv, 'contextrestored', draw);      // the browser had dropped the picture
  const size = new ResizeObserver(draw);
  size.observe(cv); ends.push(() => size.disconnect());
  setTool(''); load(true); refreshQuotes();
  every(5000, () => { if (due('chart', 5000)) liveTick(); });
  if (readOnly) every(300000, () => { if (!document.hidden) { loadTrades(); refreshQuotes(); } });   // pick up new trades from the Sheet
  else {
    every(15000, () => refreshQuotes(key => due(key, 15000)));
    every(30000, () => { if (!document.hidden && due('ext', 30000)) loadExt(); });
    every(300000, () => { if (!document.hidden) { loadTrades(); loadLevels(); } });
  }
  on(document, 'visibilitychange', () => { if (!document.hidden) { wake(); liveTick(); refreshQuotes(); } });
  on(window, 'vc-sheet', () => { wake(); pending = {}; loadTrades(); refreshQuotes(); });      // what was asked before the Sheet was read is too old
  if (document.fonts && document.fonts.ready) { document.fonts.ready.then(draw); on(document.fonts, 'loadingdone', draw); }      // a font can also come later, with the first letter that needs it
}
/** Ends the run: nothing listens, ticks or paints any more, and an answer still on its way changes nothing. The title is the router's again. */
function stop() {
  if (!cv) return;
  keepShown(); oldAt = 0; onward = '';
  ends.forEach(end => end()); ends = [];
  cancelAnimationFrame(paintId); paintId = 0;
  clearTimeout(viewTimer); viewKey = '';
  loadToken++; pending = {}; shown = '';
  glass.remove(); cv = ctx = glass = null; whole = true; madeOf = ''; panes = []; frameKey = '';
  Object.assign(state, fresh()); Object.assign(ui, blank());
}

export {
  state, ui, INDICATORS, INTERVALS, TOOLS, start, stop, setHideAmounts, setCost, setCovered, subscribe, subscribeFrame, getVersion, getFrame, legend,
  setSymbol, expectSymbol, setIntervalId, reload, setType, toggle, setTool, select, selected, setStyle, removeDrawing, duplicateSelected, clearDrawings, undo,
  addInd, removeInd, updateInst, setWatch, snapshot, fmtQty, dlist, zoom, resetView, lastBars,
};
