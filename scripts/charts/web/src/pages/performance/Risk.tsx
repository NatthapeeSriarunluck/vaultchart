// Risk: how far the portfolio fell, what its ups and downs paid for, and how closely it follows the S&P 500 (docs/vaultchart/spec.md, 8.5).
// The one choice of a period holds for every part but the table at the end, which has all periods.
import { useChoice } from '../../app/place';
import type { Period } from '../../data/api';
import { PERIOD_ITEMS } from '../../data/periods';
import { EmptyState } from '../../ds/EmptyState';
import { PAGE, SPACED } from '../../ds/Section';
import { Btn, Seg } from '../../ds/Button';
import { cx } from '../../ds/cx';
import type { PageProps } from '../parts';
import { EveryPeriod } from './risk/EveryPeriod';
import { Groups, Left, Whole } from './risk/Groups';
import { Rolling } from './risk/Rolling';
import { reason } from './risk/reasons';

export function Risk({ D }: PageProps) {
  const [period, setPeriod] = useChoice<Period>('r'), of = (id: Period) => D.periods.find(p => p.id === id)!.risk, risk = of(period), none = reason(risk.fall);
  return <div className={cx(PAGE, SPACED)}>
    <div className="grid justify-items-start gap-3"><Seg label="Period" items={PERIOD_ITEMS} value={period} onChange={setPeriod} />{!none && <Left risk={risk} />}</div>
    {none ? <div><EmptyState action={period !== 'ALL' && <Btn onClick={() => setPeriod('ALL')}>Show all time</Btn>}>There are no figures of risk for this period. {none}</EmptyState><Whole D={D} period={period} /></div>
      : <><Groups D={D} period={period} risk={risk} /><Rolling period={period} bare={of('ALL').volatility.value === null} /></>}
    <EveryPeriod rows={D.periods} period={period} />
  </div>;
}
