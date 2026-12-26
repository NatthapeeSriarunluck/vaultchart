// How the charts look: the tokens of ds/tokens.css as plain values, and what the library is told with them (docs/vaultchart/spec.md, 7.2 and 7.7).
import type { LineSeriesOption } from 'echarts/charts';
import type { GridComponentOption } from 'echarts/components';
import type { ComposeOption } from 'echarts/core';
import { outside, ROOM, type Line, type Plot, type Role, type Tick } from './scale';

export type Option = ComposeOption<LineSeriesOption | GridComponentOption>;
/** The tokens that a chart needs, as the browser has them for the theme that is on. */
export type Look = { ink: string; text: string; dim: string; line: string; font: string; time: number; ease: string };
export const milliseconds = (time: string) => parseFloat(time) * (/\dms\s*$/.test(time) ? 1 : 1000);      // the build may write 280ms as .28s
export function look(): Look {
  const css = getComputedStyle(document.documentElement), v = (name: string) => css.getPropertyValue(name).trim();
  return { ink: v('--color-ink'), text: v('--color-text'), dim: v('--color-dim'), line: v('--color-line'), font: v('--font-sans'), time: milliseconds(v('--time-draw')) || 0, ease: v('--ease-draw') };
}

export type Stroke = { ink: 'ink' | 'dim'; width: number; dash?: number[]; round?: boolean; fill?: number };
const ME: Stroke = { ink: 'ink', width: 2 }, INVESTED: Stroke = { ink: 'dim', width: 0, fill: 0.12 };
const INDEXES: Stroke[] = [{ ink: 'dim', width: 1.5, dash: [6, 4] }, { ink: 'dim', width: 1.5, dash: [0.1, 4], round: true }, { ink: 'dim', width: 1.5, dash: [14, 4] }, { ink: 'dim', width: 1.5, dash: [8, 4, 0.1, 4], round: true }];
/** How each line is drawn, in the chart and beside its name: the owner's solid, the first index dashed, a second one dotted, a third in long dashes, a fourth in dashes and dots, the money put in as an area. */
export function strokes(lines: { role: Role }[]): Stroke[] {
  const indexes = lines.filter(l => l.role === 'index');
  return lines.map(l => l.role === 'me' ? ME : l.role === 'invested' ? INVESTED : INDEXES[Math.min(indexes.indexOf(l), INDEXES.length - 1)]);
}
const DEPTH: Record<Role, number> = { invested: 2, index: 3, me: 4 };      // the owner's line lies on top

/** What the library draws. `beside`: the chart this one comes from or goes to; `moving`: go there now, over the time of `draw`. */
export function options(plot: Plot, L: Look, beside?: Plot, moving = false): Option {
  const { view: v, lines } = plot;
  const label = (ticks: Tick[]) => ({ customValues: ticks.map(t => t.at), formatter: (at: number) => ticks.find(t => t.at === at)?.text ?? '', color: (_?: string | number, i = 0) => ticks[i]?.strong ? L.text : L.dim, fontSize: 12 });
  const series = (line: Line, s: Stroke, i: number): LineSeriesOption => ({
    type: 'line', id: line.id, name: line.name, z: DEPTH[line.role], silent: true, ...(line.values.filter(v => v != null).length === 1 ? { showSymbol: true, symbol: 'circle', symbolSize: 7, itemStyle: { color: L[s.ink] } } : { showSymbol: false }), emphasis: { disabled: true }, animationThreshold: 1e5,
    data: outside(plot, i, beside), dimensions: ['id', 'day', 'value'], encode: { itemId: 0, x: 1, y: 2 },
    lineStyle: { color: L[s.ink], width: s.width, type: s.dash ?? 'solid', cap: s.round ? 'round' : 'butt', join: 'round' },
    ...(s.fill ? { areaStyle: { color: L[s.ink], opacity: s.fill, origin: 'auto' } } : {}),
  });
  const how = strokes(lines), off = { axisLine: { show: false }, axisTick: { show: false } };
  return {
    animation: moving, animationDuration: L.time, animationDurationUpdate: L.time, animationEasing: L.ease as 'linear', animationEasingUpdate: L.ease as 'linear',      // it takes a curve as CSS writes it; its types name only its own
    textStyle: { fontFamily: L.font }, grid: { ...ROOM, outerBoundsMode: 'none' },
    xAxis: { type: 'value', min: v.from, max: v.to, ...off, splitLine: { show: false }, axisLabel: label(v.dates) },
    yAxis: { type: 'value', min: v.lo, max: v.hi, position: 'right', axisLine: { show: false }, axisTick: { show: false, customValues: v.values.map(t => t.at) }, splitLine: { lineStyle: { color: v.values.map(t => t.strong ? L.dim : L.line) } }, axisLabel: label(v.values) },
    series: lines.map((line, i) => series(line, how[i], i)),
  };
}
