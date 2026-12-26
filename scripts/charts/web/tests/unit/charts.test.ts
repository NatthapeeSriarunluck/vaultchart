// The parts of a chart that need no browser: where its points stand, what its axes say, which dates its table has, and what the library is told.
import { expect, test, vi } from 'vitest';
import type { Library } from '../../src/charts/library';
import { painter } from '../../src/charts/painter';
import { becomes, finer, nearest, outside, reached, tableRows, tradeMarks, view, xOf, yOf, type Plot } from '../../src/charts/scale';
import { milliseconds, options, strokes, type Look } from '../../src/charts/theme';

const SIZE = { width: 570, height: 334 };      // the plot itself is 500 by 300
const day = (n: number, from = '2026-01-01') => new Date(Date.parse(from) + n * 864e5).toISOString().slice(0, 10);
const days = (n: number, from?: string) => Array.from({ length: n }, (_, i) => day(i, from));
const text = (v: number) => String(v);
const seen = (values: (number | null)[], dates = days(values.length), size = SIZE) => view(dates, [values], text, size);
const plot = (over: Partial<Plot> & { values?: number[]; from?: string }): Plot => {
  const { values = [1, 2, 3], from, ...rest } = over, dates = days(values.length, from), lines = [{ id: 'me', role: 'me' as const, name: 'Total', values }];
  return { scope: 'THB average Total', about: 'value ALL', dates, lines, view: view(dates, [values], text, SIZE), ...rest };
};
const LOOK: Look = { ink: 'ink', text: 'text', dim: 'dim', line: 'line', font: 'Geist', time: 280, ease: 'cubic-bezier(.16, 1, .3, 1)' };

// ----- the values -----
test('the grid lines are round numbers, inside the range, with room above and below the line', () => {
  const v = seen([102, 148]);
  expect(v.lo).toBeLessThan(102);
  expect(v.hi).toBeGreaterThan(148);
  expect(v.values.map(t => t.at)).toEqual([100, 110, 120, 130, 140, 150]);
});
test('a line that never moves still has a range, and so has a chart with nothing to draw', () => {
  for (const values of [[5, 5, 5], [0, 0], [null, null], []]) {
    const { lo, hi, values: lines } = seen(values);
    expect([lo, hi].every(Number.isFinite) && hi > lo, String(values)).toBe(true);
    expect(lines.length).toBeGreaterThan(0);
  }
});
test('zero is exactly zero, not what is left of a sum of fractions, and is the line that stands out', () => {
  const zero = seen([-0.31, 0.42]).values.filter(t => t.strong);
  expect(zero).toEqual([{ at: 0, text: '0', strong: true }]);
  expect(Object.is(zero[0].at, 0)).toBe(true);
});
test('an amount on the axis gets as many decimals as tell one line from the next', () => {
  expect(finer('฿3.2M', 3_214_000, 2_000)).toBe('฿3.214M');
  expect(finer('฿502K', 502_400, 200)).toBe('฿502.4K');
  expect(finer('−฿1.5K', -1_520, 20)).toBe('−฿1.52K');
  expect(finer('฿550K', 550_000, 10_000)).toBe('฿550K');
  expect(finer('฿950', 950, 10)).toBe('฿950');
  expect(finer('•••••', 3_214_000, 2_000)).toBe('•••••');
});

// ----- the dates -----
const dates = (n: number, from: string, width = 1000) => seen(Array(n).fill(1).map((_, i) => i), days(n, from), { width: width + 70, height: 334 }).dates;
test('a short chart names days, up to and with the last one', () => {
  const week = dates(8, '2026-05-13');
  expect(week.map(t => t.text)).toEqual(['13 May', '14 May', '15 May', '16 May', '17 May', '18 May', '19 May', '20 May'].slice(1));      // the first would be cut off at the edge
  expect(dates(31, '2026-04-20', 290).map(t => t.text)).toEqual(['26 Apr', '2 May', '8 May', '14 May', '20 May']);
});
test('a long chart names months at their first day, and a year in place of January', () => {
  const year = dates(366, '2025-05-20');
  expect(year.map(t => t.text)).toEqual(['Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', '2026', 'Feb', 'Mar', 'Apr', 'May']);
  expect(year.filter(t => t.strong).map(t => t.text)).toEqual(['2026']);
});
test('the name of a day just after the left edge moves in, so that all of it is there', () => {
  for (const [n, width] of [[141, 290], [359, 1000]]) {            // a year to date starts at the close of 31 December
    const all = dates(n, '2025-12-31', width), at = (all[0].at - Date.parse('2025-12-31') / 864e5) / (n - 1) * width;
    expect(all[0].text).toBe('2026');
    expect(at, `${n} days on ${width} px`).toBeCloseTo(8, 6);      // and 8 px of room before the first day
  }
});
test('a single day stands in the middle with its name, and is drawn as a dot', () => {
  const p = plot({ values: [5] }), { from, to, dates } = p.view, [line] = (options(p, LOOK) as { series: { showSymbol: boolean }[] }).series;
  expect([p.view.dates.length, dates[0].at - from, to - dates[0].at]).toEqual([1, 1, 1]);
  expect(nearest(p.view, p.dates, 400)).toBe(0);
  expect(line.showSymbol).toBe(true);
  expect((options(plot({ values: [5, 6] }), LOOK) as { series: { showSymbol: boolean }[] }).series[0].showSymbol).toBe(false);
});
test('however long the history, the years are named and no two names touch', () => {
  for (const [n, width] of [[491, 290], [1300, 1000], [1900, 290], [3700, 1000], [11000, 290]]) {
    const all = dates(n, '2021-03-03', width), at = all.map(t => (t.at - Date.parse('2021-03-03') / 864e5) / (n - 1) * width);
    expect(all.some(t => /^\d{4}$/.test(t.text)), `${n} days on ${width} px`).toBe(true);
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1], `${n} days on ${width} px`).toBeGreaterThanOrEqual(40);
  }
});
test('a chart with a point for each month names its months and years as one with every day does', () => {
  const ends = Array.from({ length: 137 }, (_, i) => new Date(Date.UTC(2025, i + 1, 0)).toISOString().slice(0, 10)), all = seen(ends.map((_, i) => i), ends, { width: 1070, height: 334 }).dates;
  const span = Date.parse(ends.at(-1)!) / 864e5 - Date.parse(ends[0]) / 864e5 + 1;
  expect(all).toEqual(dates(span, ends[0]));
  expect(all.slice(0, 4).map(t => t.text)).toEqual(['2026', '2027', '2028', '2029']);
});

// ----- the crosshair -----
test('a place on the chart is the nearest day, and beyond an end that end', () => {
  const v = seen([1, 2, 3, 4, 5]), all = days(5);
  expect([-50, 8, 70, 71, 133, 508, 900].map(x => nearest(v, all, x))).toEqual([0, 0, 0, 1, 1, 4, 4]);
  expect(all.map((_, i) => nearest(v, all, xOf(v, v.from + i)))).toEqual([0, 1, 2, 3, 4]);
  expect(nearest(seen([7]), days(1), 300)).toBe(0);
  const months = ['2026-01-31', '2026-02-28', '2026-03-31'], far = seen([1, 2, 3], months), at = (iso: string) => nearest(far, months, xOf(far, Date.parse(iso) / 864e5));
  expect(['2026-01-31', '2026-02-13', '2026-02-16', '2026-03-10', '2026-03-20'].map(at), 'also where a month lies between two points').toEqual([0, 0, 1, 1, 2]);
});
test('higher values stand higher', () => {
  const v = seen([0, 10]);
  expect(yOf(v, 10)).toBeLessThan(yOf(v, 0));
  expect([yOf(v, v.hi), yOf(v, v.lo)]).toEqual([10, 310]);
});
test('the arrow keys go day by day, Page Up and Page Down a tenth of the chart, Home and End to its ends', () => {
  const from = (key: string, i = 50) => reached(key, i, 100);
  expect(['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End'].map(k => from(k))).toEqual([49, 49, 51, 51, 40, 60, 0, 100]);
  expect([from('ArrowLeft', 0), from('PageDown', 3), from('End', 100), from('PageUp', 96)]).toEqual([0, 0, 100, 100]);
  expect(reached('PageUp', 0, 7)).toBe(1);
  expect(['a', 'Enter', 'Tab', '[', '1'].map(k => from(k))).toEqual(Array(5).fill(undefined));
});

// ----- the table -----
test('up to 200 days the table has every day, newest first', () => {
  expect(tableRows(days(200))).toEqual({ rows: Array.from({ length: 200 }, (_, i) => 199 - i), thinned: false });
});
test('over 200 days it has the last day of each month, the first day and today', () => {
  const all = days(491, '2025-01-15'), { rows, thinned } = tableRows(all), shown = rows.map(i => all[i]);
  expect(thinned).toBe(true);
  expect(shown).toHaveLength(18);
  expect([shown[0], shown[1], shown.at(-2), shown.at(-1)]).toEqual(['2026-05-20', '2026-04-30', '2025-01-31', '2025-01-15']);
});
test('a long chart with a point for each month has all of them in its table, and does not say that some are left out', () => {
  const ends = Array.from({ length: 300 }, (_, i) => new Date(Date.UTC(2025, i + 1, 0)).toISOString().slice(0, 10)), { rows, thinned } = tableRows(ends);
  expect([rows.length, thinned]).toEqual([300, false]);
});
test('a first day or a today that ends a month is in the table once', () => {
  const all = days(304, '2025-01-31');      // to 30 Nov 2025
  expect(tableRows(all).rows.map(i => all[i])).toEqual(['2025-11-30', '2025-10-31', '2025-09-30', '2025-08-31', '2025-07-31', '2025-06-30', '2025-05-31', '2025-04-30', '2025-03-31', '2025-02-28', '2025-01-31']);
});

// ----- from one chart to the next -----
test('another period, kind or method moves; new prices, another portfolio and another currency do not', () => {
  const now = plot({});
  expect(becomes(now, plot({ about: 'value 1Y' }))).toBe(true);
  expect(becomes(now, plot({ about: 'return ALL simple' }))).toBe(true);
  expect(becomes(now, plot({ values: [1, 2, 4] }))).toBe(false);
  expect(becomes(now, plot({ scope: 'USD average Total', about: 'value 1Y' }))).toBe(false);
});
test('the days of the other chart wait outside the plot, close enough for the library to move them', () => {
  const all = plot({ values: Array.from({ length: 1900 }, (_, i) => 1000 + i * 100), from: '2021-01-01' }), week = plot({ values: [190_900, 190_850, 190_990], from: day(1897, '2021-01-01') });
  for (const [mine, other] of [[all, week], [week, all]]) {
    const rows = outside(mine, 0, other), ids = rows.map(r => r[0]);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(ids).toEqual(Array.from({ length: 1900 }, (_, i) => Date.parse('2021-01-01') / 864e5 + i));
    for (const [id, x, y] of rows) {
      if (id >= mine.view.from && id <= mine.view.to) { expect(x).toBe(id); continue; }
      expect(Math.abs(xOf(mine.view, x))).toBeLessThanOrEqual(1100);
      expect(Math.abs(yOf(mine.view, y))).toBeLessThanOrEqual(1000);
    }
  }
});
test('a line the other chart does not have, and a day without a value, need no other points', () => {
  const mine = plot({}), other = plot({ values: [1, 2, 3, 4, 5], from: '2025-12-30', lines: [{ id: 'SPY', role: 'index', name: 'S&P 500', values: [1, 2, 3, 4, 5] }] });
  expect(outside(mine, 0, other)).toHaveLength(3);
  expect(outside(mine, 0)).toEqual([[20454, 20454, 1], [20455, 20455, 2], [20456, 20456, 3]]);
  const gap = plot({ lines: [{ id: 'me', role: 'me', name: 'Total', values: [1, null, 3] }] });
  expect(outside(gap, 0)[1]).toEqual([20455, 20455, NaN]);
});

// ----- what the library is told -----
const LINES = [{ id: 'me', role: 'me' as const }, { id: 'SPY', role: 'index' as const }, { id: 'QQQ', role: 'index' as const }, { id: 'invested', role: 'invested' as const }];
test('each line is told from the others by its stroke, not by its colour alone', () => {
  const four = strokes(['SPY', 'QQQ', 'KO', 'VT'].map(() => ({ role: 'index' as const })));
  expect(new Set(four.map(s => s.dash!.join())).size, 'four indexes, each with dashes of its own').toBe(4);
  const all = strokes(LINES);
  expect(all).toEqual([{ ink: 'ink', width: 2 }, { ink: 'dim', width: 1.5, dash: [6, 4] }, { ink: 'dim', width: 1.5, dash: [0.1, 4], round: true }, { ink: 'dim', width: 0, fill: 0.12 }]);
});
test('the options carry the colours of the tokens, the texts of the axes and the minus sign of the app', () => {
  const values = [-2, 4], p = plot({ values, lines: LINES.map(l => ({ ...l, name: l.id, values })), view: view(days(2), [values], v => v < 0 ? `−${-v}` : text(v), SIZE) });
  type Axis = { min: number; max: number; position?: string; axisLabel: { customValues: number[]; formatter: (v: number) => string; fontSize: number } };
  const { series, xAxis, yAxis, animation } = options(p, LOOK) as { series: { id: string; z: number; lineStyle: { color: string }; areaStyle?: object }[]; xAxis: Axis; yAxis: Axis; animation: boolean };
  expect(animation).toBe(false);
  expect(series.map(s => s.id)).toEqual(['me', 'SPY', 'QQQ', 'invested']);
  expect(series.map(s => s.lineStyle.color)).toEqual(['ink', 'dim', 'dim', 'dim']);
  expect(series[3].areaStyle).toMatchObject({ color: 'dim', opacity: 0.12 });
  expect(series[0].z).toBeGreaterThan(series[1].z);
  expect(series[1].z).toBeGreaterThan(series[3].z);
  expect([xAxis.min, xAxis.max, yAxis.min, yAxis.max]).toEqual([p.view.from, p.view.to, p.view.lo, p.view.hi]);
  expect(yAxis.position).toBe('right');
  expect(yAxis.axisLabel.customValues.map(yAxis.axisLabel.formatter)).toEqual(['−2', '−1', '0', '1', '2', '3', '4']);
  expect(yAxis.axisLabel.fontSize).toBe(12);
});
test('an amount that happens to be the number of a day is not named by that day', () => {
  const values = [20_400, 20_600], made = days(40, '2025-12-13'), v = view(made, [values], text, SIZE), april = view(days(400, '2025-01-15'), [values], text, SIZE).dates.find(t => t.at === 20_454)!;
  const both = { ...v, dates: [april], values: [{ at: 20_454, text: '20,454' }] }, { xAxis, yAxis } = options(plot({ view: both }), LOOK) as Record<string, { axisLabel: { formatter: (v: number) => string } }>;
  expect([xAxis.axisLabel.formatter(20_454), yAxis.axisLabel.formatter(20_454)]).toEqual(['2026', '20,454']);
});
test('a chart that moves does so in the time and on the curve of the tokens', () => {
  const o = options(plot({ about: 'value 1Y' }), LOOK, plot({}), true) as Record<string, unknown>;
  expect(o).toMatchObject({ animation: true, animationDurationUpdate: 280, animationEasingUpdate: LOOK.ease, animationDuration: 280 });
});
test('a width that changes between the axes and the first lines is taken over', () => {
  vi.stubGlobal('devicePixelRatio', 1);
  const canvas = { style: {} } as HTMLCanvasElement, resize = vi.fn(), chart = { getZr: () => ({ refreshImmediately() {} }), setOption() {}, resize }, first = plot({}), at = (width: number) => ({ ...first, view: { ...first.view, size: { width, height: 334 } } });
  const { draw } = painter({ init: () => chart } as unknown as Library, canvas, first, LOOK);
  draw(at(570), LOOK, true);
  expect(resize).not.toHaveBeenCalled();
  draw(at(400), LOOK, true); draw(at(400), LOOK, true);
  expect(resize.mock.calls).toEqual([[{ width: 400, height: 334, silent: true }]]);
  const other = painter({ init: () => chart } as unknown as Library, canvas, first, LOOK);
  other.draw(at(300), LOOK, true);
  expect(resize).toHaveBeenLastCalledWith({ width: 300, height: 334, silent: true });
  vi.unstubAllGlobals();
});
test('a time is read however the build writes it', () => {
  expect(['280ms', '.28s', '0.28s', ' 280ms '].map(milliseconds)).toEqual([280, 280, 280, 280]);
});

test('trades stand on their days, and by month when there would be more than thirty', () => {
  const buy = (date: string) => ({ date, action: 'BUY' as const }), all = days(120, '2025-01-01');
  expect(tradeMarks([buy(all[3]), buy(all[3]), { date: all[3], action: 'SELL' }, buy('2024-12-31')], all)).toEqual({ grouped: false, marks: [{ ...buy(all[3]), n: 2 }, { date: all[3], action: 'SELL', n: 1 }] });
  expect(tradeMarks(all.slice(0, 30).map(buy), all).marks).toHaveLength(30);
  const { marks, grouped } = tradeMarks(all.slice(0, 40).map(buy), all);
  expect([grouped, marks.map(m => [m.date, m.n])]).toEqual([true, [['2025-01-16', 31], ['2025-02-05', 9]]]);
  expect(tradeMarks([], all)).toEqual({ grouped: false, marks: [] });
});
