// Returns: how the portfolio has done, beside indexes, over each period and by each way of measuring (docs/vaultchart/spec.md, 8.5).
// The three choices at the top hold for the parts under them. Those that can only be told of the whole history say so: the same money in a benchmark, all methods side by side, and where the gain came from.
import { useState } from 'react';
import { Link, useChoice } from '../../app/place';
import { yearPath } from '../../app/routes';
import type { Method, Period } from '../../data/api';
import { METHOD_ITEMS, PERIOD_ITEMS, lookBack } from '../../data/periods';
import { PAGE, SPACED } from '../../ds/Section';
import { Seg } from '../../ds/Button';
import { cx } from '../../ds/cx';
import type { PageProps } from '../parts';
import { Benchmarks, useIndexes } from './Benchmarks';
import { Chart } from './returns/Chart';
import { Finding } from './returns/Finding';
import { Grid } from './returns/Grid';
import { Methods } from './returns/Methods';
import { More } from './returns/More';
import { Periods } from './returns/Periods';
import { SameMoney } from './returns/SameMoney';
import { Sources } from './returns/Sources';

export function Returns({ D: main }: PageProps) {
  const [period, setPeriod] = useChoice<Period>('r'), [method, setMethod] = useChoice<Method>('m'), [shade, setShade] = useState<string>(), I = useIndexes(main);
  const review = lookBack(main).year, part = { main, D: I.D, I, period, method };
  return <div className={cx(PAGE, SPACED)}>
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2"><Seg label="Period" items={PERIOD_ITEMS} value={period} onChange={setPeriod} /><Seg label="How the return is measured" items={METHOD_ITEMS} value={method} onChange={setMethod} /><Benchmarks main={main} I={I} /><Link to={yearPath(review)} className="text-[13px] font-medium text-acc no-underline hover:underline md:ml-auto max-md:inline-flex max-md:min-h-11 max-md:items-center">Year in review {review}</Link></div>
      {I.notice && <p role="status" className="m-0 text-note text-text">{I.notice}</p>}
    </div>
    <Finding {...part} />
    <Periods {...part} point={setShade} />
    <SameMoney {...part} />
    <Methods {...part} />
    <Sources {...part} />
    <Chart {...part} shade={shade} />
    <Grid {...part} />
    <More {...part} />
  </div>;
}
