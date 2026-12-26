// The one sentence the page leads with: the owner beside the S&P 500, over the chosen period and by the chosen method (docs/vaultchart/spec.md, 7.9).
import { PERIOD_NAME } from '../../../data/periods';
import { Say } from '../../../ds/Say';
import { dated } from '../../../figures/format';
import type { ReturnsPart } from './part';
import { methodName } from './words';

const YEAR = 365;
export function Finding({ main: D, period, method }: ReturnsPart) {
  const row = D.periods.find(p => p.id === period)!, of = { period, method, toned: false }, why = row.returns[method].withheld;
  const rate = method !== 'money' ? '' : row.days < YEAR ? ', not yet a full year' : ', a year';      // over a year or more the server gives the yearly rate
  return <section aria-label="The finding">
    <p className="m-0 max-w-[46ch] text-pretty font-serif text-title text-ink"><Say of={row.finding[method]} as={{ you: ['F154', 'pct1', of], index: ['F154', 'pct1', { ...of, bench: 'SPY' }] }} /></p>
    <p className="m-0 mt-2 text-note text-dim">{why ?? `${methodName(method)}${rate} · ${PERIOD_NAME[period].toLowerCase()} · ${dated(row.start)} to ${dated(D.as_of)}`}</p>
  </section>;
}
