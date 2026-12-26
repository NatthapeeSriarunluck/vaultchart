// Closed: what was fully sold, with the record of its gains and losses (docs/vaultchart/spec.md, 8.4).
import { Link, useChoice } from '../../app/place';
import type { ClosedRow, Figure as Value, NamedFigure } from '../../data/api';
import { EmptyState } from '../../ds/EmptyState';
import { Figure } from '../../ds/Figure';
import { PAGE, SPACED, Section } from '../../ds/Section';
import { Table, type Col } from '../../ds/Table';
import { dated } from '../../figures/format';
import { shortName } from '../../data/names';
import { BTN } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { Csv } from '../Csv';
import type { PageProps } from '../parts';
import { Who } from './Who';

const count = (n: number) => `${n} ${n === 1 ? 'holding' : 'holdings'}`;
/** Without a win there is no biggest one: the average says why in the server's words. */
const biggest = (n: NamedFigure | null, average: Value): Value => n?.value ?? { ...average, value: null };

export function Closed({ D }: PageProps) {
  const order = useChoice('sort'), C = D.closed, x = D.closed_stats;
  if (!C.length) return <div className={PAGE}><EmptyState action={<Link to="/holdings" className={cx(BTN, 'max-md:min-h-11 max-md:content-center')}>Open what is held</Link>}>Nothing has been fully sold yet.</EmptyState></div>;
  const cols: Col<ClosedRow>[] = [
    { top: { k: 'ticker', label: 'Holding', id: 'F111', by: r => r.ticker }, text: true, marked: true, draw: r => <Who r={r} /> },
    { top: { k: 'realized', label: 'Realized gain', id: 'F112', v: r => r.realized.amount, as: 'gain' }, foot: [x.realized.amount] },
    { top: { k: 'pct', label: 'Return on cost', id: 'F113', v: r => r.realized.pct, as: 'pct' }, foot: [x.realized.pct] },
    { top: { k: 'cost', label: 'Cost of shares sold', id: 'F114', v: r => r.cost, as: 'money' }, foot: [x.cost] },
    { top: { k: 'first', label: 'First buy', id: 'F115', by: r => r.first }, marked: true, draw: r => dated(r.first) },
    { top: { k: 'last', label: 'Last sale', id: 'F116', by: r => r.last }, marked: true, draw: r => dated(r.last) },
    { top: { k: 'days', label: 'Days held', id: 'F117', v: r => r.days, as: 'count' } }];
  return <div className={cx(PAGE, SPACED)}>
    <section aria-label="Record" className="@container border-y border-line py-7"><div className="grid grid-cols-2 gap-x-5 @min-[560px]:grid-cols-3 @min-[560px]:gap-x-8 @min-[1000px]:grid-cols-6 @max-[559px]:[&>:nth-child(n+3)]:mt-7 @min-[560px]:@max-[999px]:[&>:nth-child(n+4)]:mt-7">
      <Figure id="F105" label="Win rate" v={x.win_rate} as="share0" size="l" scope={`${x.winners} of ${x.count} made a gain`} />
      <Figure id="F108" label="Won for every 1 lost" v={x.won_per_lost} as="ratio" size="l" scope="all gains over all losses" />
      <Figure id="F106" label="Average win" v={x.average_win} as="gain" size="l" scope={`over ${count(x.winners)}`} />
      <Figure id="F107" label="Average loss" v={x.average_loss} as="gain" size="l" scope={`over ${count(x.losers)}`} />
      <Figure id="F109" label="Biggest win" v={biggest(x.biggest_win, x.average_win)} as="gain" size="l" scope={x.biggest_win && shortName(x.biggest_win.name)} />
      <Figure id="F110" label="Biggest loss" v={biggest(x.biggest_loss, x.average_loss)} as="gain" size="l" scope={x.biggest_loss && shortName(x.biggest_loss.name)} /></div></section>
    <Section title="Fully sold" scope={`${count(C.length)}, all time`} control={<Csv name={`closed-positions-${D.as_of}.csv`} rows={() => file(D)} />} note="Return on cost is the simple return, all time: the realized gain over the cost of the shares sold.">
      <Table main name="Closed holdings" cols={cols} rows={C} rowKey={r => r.ticker} order={order} usual="-realized" foot="Total" opens={() => true} /></Section>
  </div>;
}

const file = ({ base, closed }: PageProps['D']) => [['Ticker', `Realized gain (${base})`, 'Return on cost', `Cost of shares sold (${base})`, 'First buy', 'Last sale'],
  ...closed.map(r => [r.ticker, r.realized.amount.value, r.realized.pct.value, r.cost.value, r.first, r.last])];
