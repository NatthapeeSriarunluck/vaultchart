// The road to the goal as a chart, a point for each month: the value until now, how the plan goes on from there, and the money put in under both.
import { useMemo } from 'react';
import { SeriesChart, type Drawn } from '../../charts/SeriesChart';
import { finer } from '../../charts/scale';
import type { GoalAnswer } from '../../data/api';
import { Section } from '../../ds/Section';
import { dated, formats, write } from '../../figures/format';
import { nameOf } from '../performance/income/months';
import { asSeries } from './goal.logic';

const SHOW: Drawn['show'] = { me: { role: 'me', name: 'Value until now' }, plan: { role: 'index', name: 'The plan, an estimate' }, invested: { role: 'invested', name: 'Net invested' } };
const ASKED = { fig: 'F221', show: SHOW };

export function Road({ g }: { g?: GoalAnswer }) {
  const drawn = useMemo(() => g && chart(g), [g]);
  return <Section title="The road there" note="After today net invested grows by the deposit of each month."><SeriesChart drawn={drawn} asked={ASKED} waiting={!g} /></Section>;
}

function chart(g: GoalAnswer): Drawn {
  const { base, past, future } = g, end = future[future.length - 1], money = (v: number | null) => v == null ? '—' : write(v, 'money', base);
  return { a: asSeries(g), ...ASKED, name: 'The road to the goal', as: 'money', bare: true, zero: true, every: 'month', axis: (v, step) => finer(formats(base).compact(v), v, step),
    summary: () => `From ${nameOf(past[0].month)} to ${dated(g.as_of)} the value went from ${money(past[0].value.value)} to ${money(g.value.value)}. With the plan it comes to ${money(end.value.value)} in ${nameOf(end.month)}, of which ${money(end.paid.value)} is put in.` };
}
