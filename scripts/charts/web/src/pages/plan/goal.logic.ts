// The server's plan as a chart and as a grid: the days its months stand for, its lines, and its years. No sums.
import type { GoalAnswer, GoalPoint, SeriesAnswer } from '../../data/api';

export const lastDay = (month: string) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).toISOString().slice(0, 10);

/** A month stands at its last day, and the one that is running at today. There the plan begins, from the value now. */
export function asSeries(g: GoalAnswer): SeriesAnswer {
  const { base, basis, portfolio, as_of, first_trade, past, future } = g, value = (p: GoalPoint) => p.value.value, line = (id: string, values: (number | null)[]) => ({ id, name: id, values });
  return { base, basis, portfolio, as_of, first_trade, kind: 'value', period: 'ALL', method: null, marks: [], dates: [...past.map((p, i) => i === past.length - 1 ? as_of : lastDay(p.month)), ...future.map(p => lastDay(p.month))],
    lines: [line('me', [...past.map(value), ...future.map(() => null)]), line('plan', [...past.slice(1).map(() => null), g.value.value, ...future.map(value)]), line('invested', [...past, ...future].map(p => p.paid.value))] };
}

export function yearsOf({ past, future }: GoalAnswer) {
  const first = +past[0].month.slice(0, 4), last = +future[future.length - 1].month.slice(0, 4);
  return Array.from({ length: last - first + 1 }, (_, i) => String(first + i));
}
