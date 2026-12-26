// The payments of the coming months, a line for each month: what was received in this one so far, and what is projected, on the days it was paid a year before.
import type { ReactNode } from 'react';
import { Section } from '../../../ds/Section';
import { Fig } from '../../../figures/Fig';
import { shortName } from '../../../data/names';
import { cx } from '../../../ds/cx';
import type { PageProps } from '../../parts';
import { coming, nameOf } from './months';

const Paid = ({ projected, children }: { projected?: boolean; children: ReactNode }) => <li className={cx('whitespace-nowrap rounded-control border px-2 py-1 text-note', projected ? 'border-dashed border-dim/60 text-text' : 'border-line bg-raised text-ink')}>{children}</li>;

export function Calendar({ D }: PageProps) {
  const { calendar, bars } = D.income, now = D.as_of.slice(0, 7), sums = new Map(bars.M.map(b => [b.id, b])), received = sums.get(now)?.received;
  return <Section title="Calendar" scope="the coming months · a dashed frame is a projected payment, an estimate" note="A payment is projected on the day that the same one came last year. Companies change both the day and the amount.">
    <ol className="m-0 list-none border-b border-line p-0">{coming(calendar, D.as_of).map(m => { const sum = sums.get(m.id)?.projected; return (
      <li key={m.id} data-month={m.id} className="grid grid-cols-[120px_minmax(0,1fr)_120px] items-baseline gap-x-6 gap-y-2 border-t border-line py-2 max-md:grid-cols-[minmax(0,1fr)_auto]">
        <h3 className={cx('m-0 text-table font-medium', m.payments.length ? 'text-ink' : 'text-dim')}>{nameOf(m.id)}</h3>
        <ul className="m-0 flex min-h-7 list-none flex-wrap items-center gap-1.5 p-0 max-md:order-last max-md:col-span-2">
          {m.id === now && (received ? <Paid>Received so far <Fig id="F139" v={received} as="money" row={m.id} className="ml-1" /></Paid> : <li className="text-note text-dim">Nothing recorded so far{!m.payments.length && ', and nothing more is projected'}</li>)}
          {m.id !== now && !m.payments.length && <li className="text-note text-dim">Nothing projected</li>}
          {m.payments.map((p, i) => <Paid key={p.ticker + p.date + i} projected><span className="text-dim">{+p.date.slice(8)}</span> <span className="ml-1 font-medium text-ink">{shortName(p.ticker)}</span> <Fig id="F138" v={p.amount} as="money" row={`${p.ticker}|${p.date}`} className="ml-1" /></Paid>)}</ul>
        <div className="text-right text-table">{sum && <><Fig id="F140" v={sum} as="money" row={m.id} /><span className="ml-1.5 text-[12px] text-dim">est.</span></>}</div>
      </li>); })}</ol>
  </Section>;
}
