// Holdings: what is held now, as a table in six sets of columns, as bars, as a map and as a ring (docs/vaultchart/spec.md, 8.5).
import type { ReactNode } from 'react';
import { Link, useChoice } from '../../app/place';
import type { FairValue, HoldingPeriod } from '../../data/api';
import { PERIODS } from '../../data/periods';
import { EmptyState } from '../../ds/EmptyState';
import { PAGE } from '../../ds/Section';
import { Table as Rows } from '../../ds/Table';
import { Fig } from '../../figures/Fig';
import { dated } from '../../figures/format';
import { BTN, Seg } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { Csv } from '../Csv';
import type { PageProps } from '../parts';
import { CASH, SETS, columns, holdingRows, type SetName } from './columns';
import { HoldingBars } from './HoldingBars';
import { HoldingMap } from './HoldingMap';
import { HoldingPie } from './HoldingPie';
import { SavePie } from './SavePie';

const VIEWS = [['table', 'Table'], ['bars', 'Bars'], ['map', 'Map'], ['pie', 'Pie']] as const;
export const HOLDING_PERIODS = (['1D', ...PERIODS] as const).map(p => [p, p === 'ALL' ? 'All' : p] as const);
const NOTES: Partial<Record<SetName, string>> = {
  overview: 'Unrealized gain is over what the shares held now cost: the simple return, all time. Against the index is the total gain less that of the same money in the S&P 500, and that gap over everything ever spent on the holding.',
  cost: 'Cost weight is a holding\'s share of what everything cost. Change in weight is how far its share of the value has moved from that, in percentage points.',
  gain: 'All time. Unrealized gain is the simple return on what the shares held now cost. Total gain is unrealized plus realized gain plus the income received, and its percentage is the simple return on everything ever spent on the holding. Income expected is worked out from the dividends paid a share, before tax, and is no part of any gain.',
  detail: 'Today is the last session of each market. The percentages of the gains are simple returns, all time.',
};

const FOOT: Partial<Record<SetName, string>> = { gain: 'Total held now', detail: 'Total held now', valuation: 'With a model' };
/** Why the total gain here is another than the one on Home and Performance. */
const left = (D: PageProps['D']) => `The totals are of what is held now. What was sold completely is in the total gain on Performance${D.cash ? ', and so are the currency gain on cash and the fees of the account' : ''}.`;

export function Table({ D }: PageProps) {
  const [view, setView] = useChoice<typeof VIEWS[number][0]>('view'), [set, setSet] = useChoice<SetName>('cols'), [period, setPeriod] = useChoice<HoldingPeriod>('r'), order = useChoice('sort');
  const views = <Seg label="View" items={VIEWS} value={view} onChange={setView} />;
  if (!D.holdings.length) return <div className={PAGE}><EmptyState action={<Link to="/holdings/closed" className={BTN}>Open what was sold</Link>}>Nothing is held now.</EmptyState></div>;
  return <section aria-label="Holdings" className={cx(PAGE, 'gap-4')}>
    <Row>{views}{view === 'table' ? <Seg label="Columns" items={SETS} value={set} onChange={setSet} /> : view !== 'pie' && <Seg label="Period" items={HOLDING_PERIODS} value={period} onChange={setPeriod} />}
      <span className="ml-auto flex flex-wrap justify-end gap-2">{view === 'pie' && <SavePie D={D} />}<Link to="/plan" className={BTN}>Rebalance</Link><Csv name={`positions-${D.as_of}.csv`} rows={() => file(D)} /></span></Row>
    {view === 'bars' ? <HoldingBars D={D} period={period} /> : view === 'map' ? <HoldingMap D={D} period={period} /> : view === 'pie' ? <HoldingPie D={D} /> : <div>
      {set === 'valuation' && <Covered F={D.fair} />}
      <Rows main name="Holdings" cols={columns(D)[set]} rows={holdingRows(D)} rowKey={r => r.ticker} order={order} usual={set === 'gain' || set === 'price' ? '-weight' : '-value'} foot={FOOT[set] ?? 'Total'} opens={r => r.ticker !== CASH} />
      {NOTES[set] && <p className="m-0 mt-4 max-w-[84ch] text-note text-dim">{NOTES[set]}{(set === 'gain' || set === 'detail') && ` ${left(D)}`}</p>}</div>}
  </section>;
}
const Row = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap items-center gap-x-5 gap-y-2">{children}</div>;

/** How much of the value the models speak for, and how old they are. */
const Covered = ({ F }: { F: FairValue }) => <p className="m-0 mb-3 text-body text-text">{F.coverage.value ? <>The valuation models cover <Fig id="F341" v={F.coverage} as="share1" className="text-ink" /> of the value{F.as_of && <>, and are of {dated(F.as_of)}</>}.</>
  : F.coverage.withheld ?? F.coverage.missing ?? 'No holding here has a valuation model.'} A fair value is an estimate of ours, not a price.</p>;

const file = (D: PageProps['D']) => [['Ticker', 'Name', 'Type', 'Quantity', 'Currency', 'Avg cost', 'Price', `Value (${D.base})`, 'Weight', `Cost (${D.base})`, `Unrealized gain (${D.base})`, 'Unrealized gain %', `Realized gain (${D.base})`, 'First buy', 'Brokers'],
  ...D.holdings.map(r => [r.ticker, r.name, r.kind, r.shares.value, r.currency, r.avg_cost.value, r.price.value, r.value.value, r.weight.value, r.cost.value, r.unrealized.amount.value, r.unrealized.pct.value, r.realized.value, r.first, r.brokers.join(' ')])];
