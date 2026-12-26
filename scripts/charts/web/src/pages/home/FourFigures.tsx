// The four figures of the whole history. Each says what it covers, opens its parts, and leads to the page that explains it.
import type { ReactNode } from 'react';
import { TOTAL } from '../../app/routes';
import { Figure } from '../../ds/Figure';
import { Fig } from '../../figures/Fig';
import { dated } from '../../figures/format';
import { Line, Why, type PageProps } from '../parts';

type Props = Pick<PageProps, 'D'>;
const Small = ({ children }: { children: ReactNode }) => <p className="mb-0 mt-3">{children}</p>;

export function FourFigures({ D }: Props) {
  const s = D.summary, spy = D.same_money.SPY;
  return <section aria-label="Since the start" className="grid grid-cols-4 gap-x-8 border-y border-line py-7 max-md:grid-cols-2 max-md:gap-x-5 max-md:[&>:nth-child(n+3)]:mt-7">
    <Figure id="F009" label="Your return" v={s.total.pct} as="pct1" part="pct" size="l" scope={`simple · since ${dated(D.first_trade)}`} to="/performance" detail={<OtherWays D={D} />} />
    <Figure id="F041" label="Same money in the S&P 500" v={spy.total.pct} as="pct1" part="pct" toned={false} size="l" to="/performance"
      scope={<>simple · same dates · <Fig id="F162" v={spy.value} as="money" bench="SPY" /> today</>} detail={<>
        <Line name="Its gain"><Fig id="F041" v={spy.total.amount} as="gain" part="amount" toned={false} /></Line>
        <Small>{D.portfolio === TOTAL ? 'The same deposits and withdrawals, on the same days,' : 'What was spent on its holdings, and what sales and dividends brought back, on the same days,'} put into a fund that follows the S&P 500 (SPY).</Small></>} />
    <Figure id="F067" label="Total gain" v={s.total.amount} as="gain" size="l" scope="value minus net invested" to="/performance" detail={<Parts D={D} />} />
    <Figure id="F042" label="Net invested" v={s.net_invested} as="money" size="l" scope={D.portfolio === TOTAL ? 'deposits minus withdrawals' : 'bought, less sold and paid out'} to="/ledger"
      detail={<Small>{D.portfolio === TOTAL ? 'The money put in, less the money taken out. A purchase the recorded cash could not cover counts as a deposit.' : 'What was spent on its holdings, less what sales and dividends brought back.'}</Small>} />
  </section>;
}

function OtherWays({ D }: Props) {
  const m = D.methods;
  return <>
    <Line name="Time-weighted, all time"><Fig id="F054" v={m.time} as="pct" /></Line>
    <Line name="Money-weighted, all time"><Fig id="F056" v={m.money_whole} as="pct" part="whole" /></Line>
    <Line name="Money-weighted, a year"><Fig id="F056" v={m.money_year} as="pct" part="year" /></Line>
    <Small>Time-weighted leaves out when money came and went. Money-weighted counts it.</Small>
    <Why of={[['Time-weighted', m.time], ['Money-weighted', m.money_whole], ['The yearly rate', m.money_year]]} />
  </>;
}

function Parts({ D }: Props) {
  const s = D.summary;
  return <>
    <Line name="Unrealized gain"><Fig id="F059" v={s.unrealized.amount} as="gain" /></Line>
    <Line name="· from prices"><Fig id="F060" v={s.from_prices} as="gain" /></Line>
    <Line name="· from currency"><Fig id="F061" v={s.from_currency} as="gain" /></Line>
    <Line name="Realized gain"><Fig id="F062" v={s.realized} as="gain" /></Line>
    <Line name="Income"><Fig id="F063" v={s.income} as="gain" /></Line>
    {s.cash_currency_gain && <Line name="Currency gain on cash"><Fig id="F066" v={s.cash_currency_gain} as="gain" /></Line>}
    {D.portfolio === TOTAL && <Line name="Account fees, taken off as well"><Fig id="F065" v={s.account_fees} as="money" part="account" /></Line>}
    <Line name="Fees on trades, already in the gains"><Fig id="F065" v={s.trade_fees} as="money" part="trade" /></Line>
    <Line name="Dividends not recorded (estimate, not counted)"><Fig id="F064" v={s.unrecorded_dividends} as="money" /></Line>
  </>;
}
