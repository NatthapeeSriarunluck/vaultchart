// Two parts that are closed until they are asked for, and stay as they were left. "Period by period", the third in the plan, is the table at the top of the page.
import type { RecentRow } from '../../../data/api';
import { Section } from '../../../ds/Section';
import { day } from '../../../figures/format';
import { useSaved } from '../../../data/store';
import { Seg } from '../../../ds/Button';
import { periodName } from './calendar';
import type { ReturnsPart } from './part';
import { Swings } from './Swings';

const STEPS = [['day', 'Day'], ['week', 'Week'], ['month', 'Month']] as const;
type Step = typeof STEPS[number][0];
/** "Wed 20 May", "Week to 20 May", "May 2026". */
const called = (step: Step, { id, label }: RecentRow) => step === 'day' ? `${label} ${day(id)}` : step === 'week' ? `Week to ${day(id)}` : periodName(id);

export function More({ main }: ReturnsPart) {
  const [step, setStep] = useSaved<Step>('last.home.step', 'month', STEPS.map(([id]) => id)), recent = main.recent[step];
  return <div>
    <Section fold="returns.companies" title="What made and lost money" scope="Total gain, all time" note="The total gain is after fees: gains that are realized, gains that are not, and recorded dividends. A Thai receipt counts with the company behind it.">
      <Swings name="What made and lost money" heads={['Company', 'Total gain']} fig="F169" as="gain" rows={main.companies.map(({ id, name, gain }) => ({ id, name, v: gain }))} /></Section>
    <Section fold="returns.recent" title="Recent days, weeks and months" scope="Time-weighted return, the latest first" control={<Seg label="Each bar is one" items={STEPS} value={step} onChange={setStep} />}
      note={`${step === 'month' ? `${periodName(recent.at(-1)?.id ?? main.as_of.slice(0, 7))} is up to ${day(main.as_of)}. ` : ''}These are time-weighted, whichever way is chosen at the top of the page.`}>
      <Swings name="Recent days, weeks and months" heads={[STEPS.find(([id]) => id === step)![1], 'Return']} fig="F073" as="pct" at={{ view: step, method: 'time' }} rows={recent.toReversed().map(r => ({ id: r.id, name: called(step, r), v: r.pct }))} /></Section>
  </div>;
}
