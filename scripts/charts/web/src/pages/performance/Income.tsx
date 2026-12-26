// Income: what the holdings are projected to pay over the next twelve months, when and by whom, beside what they have paid (docs/vaultchart/spec.md, 8.5).
// Everything projected is an estimate and says so. It is never added to what was received.
import { Link, pickPortfolio } from '../../app/place';
import { TOTAL } from '../../app/routes';
import { EmptyState } from '../../ds/EmptyState';
import { Figure } from '../../ds/Figure';
import { PAGE, SPACED } from '../../ds/Section';
import { BTN, Btn } from '../../ds/Button';
import { cx } from '../../ds/cx';
import type { PageProps } from '../parts';
import { Calendar } from './income/Calendar';
import { PaidBars } from './income/PaidBars';
import { Payers } from './income/Payers';
import { ByMonth, EachHolding } from './income/Tables';

export function Income({ D }: PageProps) {
  const I = D.income, whole = D.portfolio === TOTAL;
  if (!I.rows.length && !I.bars.M.length) return <div className={PAGE}><EmptyState action={whole ? <Link to="/holdings" className={cx(BTN, 'max-md:min-h-11 max-md:content-center')}>See the holdings</Link> : <Btn onClick={() => pickPortfolio(TOTAL)}>Show the Total</Btn>}>
    No income in {D.portfolio}: none of its holdings paid a dividend in the last twelve months, and none is recorded in the Sheet.</EmptyState></div>;
  return <div className={cx(PAGE, SPACED)}>
    {I.rows.length ? <header>
      <Figure id="F132" label="Projected income, next 12 months" v={I.annual} as="money" size="display" scope="if each holding pays again what it paid over the last twelve months, on the same days, before tax" />
      <div className="mt-9 grid grid-cols-4 gap-x-8 border-y border-line py-7 max-md:grid-cols-2 max-md:gap-x-5 max-md:[&>:nth-child(n+3)]:mt-7">
        <Figure id="F051" label="Yield on value" v={I.yield_on_value} as="share" size="l" scope={whole ? 'of the value now, cash included' : 'of the value now'} />
        <Figure id="F134" label="Yield on cost" v={I.yield_on_cost} as="share" size="l" scope="of what the holdings cost" />
        <Figure id="F135" label="A month, on average" v={I.monthly} as="money" size="l" scope="a twelfth of the year" />
        <Figure id="F136" label="A day, on average" v={I.daily} as="money2" size="l" scope="the year divided by its days" />
      </div></header>
      : <EmptyState action={<Link to="/holdings" className={cx(BTN, 'max-md:min-h-11 max-md:content-center')}>See the holdings</Link>}>Nothing is projected: none of the holdings of now paid a dividend in the last twelve months. What was received before is below.</EmptyState>}
    {I.rows.length > 0 && <Calendar D={D} />}
    <PaidBars D={D} />
    {I.rows.length > 0 && <><Payers rows={I.rows} /><ByMonth income={I} today={D.as_of} /><EachHolding rows={I.rows} /></>}
  </div>;
}
