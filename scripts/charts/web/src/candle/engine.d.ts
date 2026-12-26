// The engine is plain JavaScript (engine.js). These are the types of what the page and the tests use of it.
export type Bar = { t: number; o: number; h: number; l: number; c: number; v: number };
export type Position = { ticker: string; symbol: string; qty: number; avg_cost: number; currency: string; brokers: string[]; gain?: number | null };
export type Quote = { price: number | null; pct: number | null; decimals: number };
export type Style = { color: string; width: number; dash: string; fill: boolean; text: string; size: number };
export type Drawing = { id: string; type: string; style: Style; pts: { t: number; p: number }[] };
/** An indicator on the chart. The same one may be there several times. */
export type Inst = { uid: string; id: string; params: Record<string, number>; colors: string[] };
/** One setting: its key, its name, what it is at first, the step of its field, and whether it is on or off (1 or 0) in place of a number. */
export type Param = [key: string, label: string, usual: number, step: number, onOff?: boolean];
export type Indicator = { name: string; short: string; overlay?: boolean; params: Param[]; colors: [label: string, colour: string][]; calc(bars: Record<string, number[]>, params: Inst['params'], colors: string[]): { levels?: { v: number }[] } };
export type LegendItem = { inst: Inst; label: string; overlay: boolean; values: { text: string; color: string }[] };
/** `narrow`: the first line of the legend has the room of two. */
export type Legend = { symbol: string; name: string; interval: string; ohlc: [string, string][]; change: string; narrow: boolean; panes: { y: number; h: number }[]; trades: string[]; items: LegendItem[] };
type At = { at: string; price: string };
/** What is in view. `by` is how far the last price is from that of the bar before, without a sign; `pct` has the sign. */
export type View = {
  symbol: string; name: string; interval: string; currency: string; from: string; to: string; last: At & { by: string; pct: number | null }; high: At; low: At;
  cost: { price: string; pct: number } | null; bought: number; sold: number; indicators: string[];
};
export type State = {
  symbol: string; interval: string; type: string; log: boolean; magnet: boolean; hideDraw: boolean; showTrades: boolean; showLevels: boolean; showExt: boolean;
  bars: Bar[]; barW: number; right: number; yr: { a: number; b: number; log: boolean } | null; trades: { date: string; action: string; qty: number; price: number; currency: string }[];
  mouse: { x: number; y: number } | null; tool: string; draft: Drawing | null; sel: string | null; drawings: Record<string, Drawing[]>;
  /** A quote is null when the server has none. */
  inds: Inst[]; watch: readonly string[]; quotes: Record<string, Quote | null | undefined>;
  /** Without `generated` they are not here yet; `unread` then says that they could not be read. */
  holdings: { positions: Position[]; warnings: string[]; latest_trade?: string; generated?: string }; unread: boolean;
};
export const state: State;
/** `status`: what is said under the chart, `at`: when its bars were last read (0: there are none), `late`: they could not be read since then, `old`: they are those of the last time it was open, and newer ones are on their way. `unsaved`: how often it had to be said that the drawings could not be saved, 0 while there is nothing to say. `view` follows when the view has been still for a moment. */
export const ui: { status: string; at: number; late: boolean; old: boolean; msg: string; hover: number; panes: { y: number; h: number }[]; focusText: number; focusSearch: number; unsaved: number; view: View | null };
export const INDICATORS: Record<string, Indicator>;
export const INTERVALS: [string, string][];
export const TOOLS: Record<string, { n: number; name: string; fill?: boolean; text?: boolean }>;
/** Runs the chart on this canvas until `stop`; while it runs, it stops first. A read-only chart can be panned and zoomed, and nothing else.
 *  `cost`: the average cost of a share, where the page has it. Without it the chart takes the one of /api/holdings, which counts by the average whatever cost basis was chosen. */
export function start(canvas: HTMLCanvasElement, options: { symbol: string; interval: string; readOnly?: boolean; hideAmounts?: boolean; cost?: number }): void;
export function stop(): void;
export function setHideAmounts(on: boolean): void;
export function setCost(cost?: number): void;
/** Something with a title of its own lies over the chart, or no more. */
export function setCovered(is: boolean): void;
export function subscribe(fn: () => void): () => void;
export function subscribeFrame(fn: () => void): () => void;
export function getVersion(): number;
export function getFrame(): number;
export function legend(): Legend | null;
/** These two do nothing when it is already shown, or when no chart runs. A symbol can bring its interval, so that one chart is read and not two. */
export function setSymbol(symbol: string, interval?: string): void;
/** Reads the chart of a symbol that is likely to be opened next, so that it is there at once. */
export function expectSymbol(symbol: string): void;
export function setIntervalId(id: string): void;
export function reload(): void;
export function setType(type: string): void;
export function toggle(key: 'log' | 'magnet' | 'hideDraw' | 'showTrades' | 'showLevels' | 'showExt'): void;
export function setTool(tool: string): void;
export function select(id: string | null): void;
export function selected(): Drawing | undefined;
export function setStyle(key: keyof Style, value: string | number | boolean): void;
export function removeDrawing(id: string): void;
export function duplicateSelected(): void;
export function clearDrawings(): void;
export function undo(): void;
export function addInd(id: string): void;
export function removeInd(uid: string): void;
export function updateInst(inst: Inst, params: Record<string, number>, colors: string[]): void;
/** The watchlist as it is now, so that its quotes are read. It is kept and changed in pages/markets/lists.ts, not here. */
export function setWatch(list: readonly string[]): void;
export function snapshot(): void;
export function zoom(dir: 1 | -1): void;
export function resetView(): void;
/** A share count as text; dots while amounts are hidden. */
export function fmtQty(v: number): string;
export function dlist(): Drawing[];
/** The latest bars, the newest first: when, the open, high, low and close, and the volume, each as it came and as it is written. */
export function lastBars(most: number): { t: number; at: string; prices: { value: number; text: string }[]; volume: { value: number; text: string } }[];
