// Where the total gain came from: a bar for each part, one going on from the other, that together end at the total (docs/vaultchart/spec.md, 8.5).
import { TOTAL } from '../../../app/routes';
import type { Figure } from '../../../data/api';
import { FigureCell } from '../../../ds/Figure';
import { Section } from '../../../ds/Section';
import { Fig } from '../../../figures/Fig';
import { dated, type Style } from '../../../figures/format';
import { cx } from '../../../ds/cx';
import type { ReturnsPart } from './part';
import { steps } from './steps';

type Row = { id: string; name: string; v: Figure; as: Style; part?: string };
const NAME = 'h-10 w-72 py-1.5 pr-3 text-left font-normal max-md:h-13 max-md:w-36', SUM = 'w-32 py-1.5 text-right max-md:w-24';

export function Sources({ main: D }: ReturnsPart) {
  const s = D.summary, whole = D.portfolio === TOTAL;
  const parts: Row[] = [
    { id: 'F062', name: 'Realized gain', v: s.realized, as: 'gain' },
    { id: 'F060', name: 'Unrealized gain from prices', v: s.from_prices, as: 'gain' },
    { id: 'F061', name: 'Unrealized gain from currency', v: s.from_currency, as: 'gain' },
    { id: 'F063', name: 'Income', v: s.income, as: 'gain' },
    ...(s.cash_currency_gain ? [{ id: 'F066', name: 'Currency gain on cash', v: s.cash_currency_gain, as: 'gain' } as const] : []),
    ...(whole ? [{ id: 'F065', name: 'Account fees, taken off', v: s.account_fees, as: 'money', part: 'account' } as const] : [])];
  const beside: Row[] = [
    { id: 'F059', name: 'Unrealized gain, prices and currency together', v: s.unrealized.amount, as: 'gain' },
    { id: 'F065', name: 'Fees on trades, already in the gains', v: s.trade_fees, as: 'money', part: 'trade' },
    { id: 'F064', name: 'Dividends not recorded, not counted', v: s.unrecorded_dividends, as: 'money' }];
  const fee = (r: Row) => r.part === 'account', { zero, bars, all } = steps(parts.map(r => (r.v.value ?? 0) * (fee(r) ? -1 : 1)), s.total.amount.value ?? 0);
  const sum = ({ id, v, as, part }: Row) => <td className={SUM}>{v.estimate ? <><Fig id={id} v={v} as={as} /> est.</> : <FigureCell top={{ id, v, as, part }} />}</td>;
  return <Section title="Where the total gain came from" scope={`all time, since ${dated(D.first_trade)}`}>
    <table aria-label="Where the total gain came from" className="w-full table-fixed border-collapse text-table">
      <tbody>{parts.map((r, i) => <tr key={r.name} className="border-b border-line text-text first:border-t"><th scope="row" className={NAME}>{r.name}</th>
        <Bar zero={zero} {...bars[i]} tone={fee(r) ? undefined : r.v.value} next />{sum(r)}</tr>)}
        <tr className="border-b border-line font-medium text-ink"><th scope="row" className={cx(NAME, 'font-medium')}>Total gain</th><Bar zero={zero} {...all} tone={s.total.amount.value} />{sum({ id: 'F067', name: '', v: s.total.amount, as: 'gain' })}</tr></tbody>
      <tbody className="text-dim">{beside.map(r => <tr key={r.name}><th scope="row" colSpan={2} className="h-9 py-1.5 pr-3 text-left font-normal">{r.name}</th>{sum(r)}</tr>)}</tbody>
    </table>
  </Section>;
}

/** `tone`: the gain it stands for; a fee is no gain and no loss, so it has none. `next`: a line leads from its end to the bar under it. */
const Bar = ({ zero, left, width, end, tone, next }: { zero: number; left: number; width: number; end: number; tone?: number | null; next?: boolean }) => <td aria-hidden="true" className="relative p-0">
  <i className="absolute inset-y-0 w-px bg-line" style={{ left: `${zero}%` }} />
  {width > 0 && <i data-step {...(tone != null && { 'data-tint': tone > 0 ? 'up' : 'down' })} className={cx('absolute top-3 h-4 min-w-0.5 rounded-[2px] max-md:top-4.5', tone == null ? 'bg-dim' : tone > 0 ? 'bg-up' : 'bg-down')} style={{ left: `${left}%`, width: `${width}%` }} />}
  {next && <i className={cx('absolute -bottom-3 w-px bg-dim/60 max-md:-bottom-4.5', width > 0 ? 'top-7 max-md:top-8.5' : 'top-3 max-md:top-4.5')} style={{ left: `${end}%` }} />}</td>;
