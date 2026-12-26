// What the owner has in a holding and what it has brought so far; of one that is fully sold, what it brought.
import type { ClosedRow, HoldingAnswer, HoldingRow } from '../../data/api';
import { Figure } from '../../ds/Figure';
import { Fig, Price } from '../../figures/Fig';
import { dated } from '../../figures/format';
import { Block } from './Block';
import type { PartProps } from './Holding';
import { BASIS, Line, List, Lists, Row3, Shares, reason } from './Lines';

export function Position({ a }: PartProps) {
  return <Block title="Position" scope={`Simple return, all time · ${BASIS[a.basis]}`}>{a.now ? <Held a={a} h={a.now} /> : a.sold && <Sold a={a} c={a.sold} />}</Block>;
}

function Held({ a, h }: { a: HoldingAnswer; h: HoldingRow }) {
  const row = a.ticker;
  return <>
    <Row3>
      <Figure id="F250" label="Value" v={h.value} as="money" row={row} scope={h.price_old && (h.price_date ? `at the price of ${dated(h.price_date)}` : 'at the price of your last trade')} />
      <Figure id="F079" label="Weight" v={h.weight} as="share1" row={row} scope="of the Total" />
      <Figure id="F251" label="Unrealized gain" v={h.unrealized.amount} as="gain" row={row} part="amount" scope={<><Fig id="F251" v={h.unrealized.pct} as="pct1" row={row} part="pct" /> on what the shares cost</>} />
    </Row3>
    <Lists>
      <List title="Its gains">
        <Line name="Unrealized, from prices"><Fig id="F252" v={h.from_prices} as="gain" toned={false} row={row} part="price" /></Line>
        <Line name="Unrealized, from currency"><Fig id="F252" v={h.from_currency} as="gain" toned={false} row={row} part="currency" /></Line>
        <Line name="Realized gain"><Fig id="F253" v={h.realized} as="gain" row={row} /></Line>
        <Paid a={a} of={h} />
      </List>
      <List title="Its shares">
        <Line name="Shares held"><Shares id="F249" v={h.shares} row={row} part="shares" /></Line>
        <Line name="Average cost a share"><Price id="F249" v={h.avg_cost} ccy={h.currency} row={row} /></Line>
        <Line name="First buy"><span data-fig="F255" data-row={row}>{dated(h.first)}</span></Line>
        <Count a={a} />
        <Fees a={a} />
      </List>
    </Lists>
  </>;
}

function Sold({ a, c }: { a: HoldingAnswer; c: ClosedRow }) {
  const row = a.ticker;
  return <>
    <Row3>
      <Figure id="F253" label="Realized gain" v={c.realized.amount} as="gain" row={row} />
      <Figure id="F113" label="Return on cost" v={c.realized.pct} as="pct1" row={row} />
      <Figure id="F114" label="Cost of shares sold" v={c.cost} as="money" row={row} />
    </Row3>
    <Lists>
      <List title="Income and fees"><Paid a={a} of={c} /><Fees a={a} /></List>
      <List title="When">
        <Line name="First buy"><span data-fig="F255" data-row={row}>{dated(c.first)}</span></Line>
        <Line name="Last sale"><span data-fig="F116" data-row={row}>{dated(c.last)}</span></Line>
        <Line name="Days held"><Fig id="F117" v={c.days} as="count" row={row} /></Line>
        <Count a={a} />
      </List>
    </Lists>
  </>;
}

const Paid = ({ a, of }: { a: HoldingAnswer; of: HoldingRow | ClosedRow }) => <>
  <Line name="Income received"><Fig id="F034" v={of.income} as="money" row={a.ticker} part="recorded" /></Line>
  <Line name="Dividends (estimate)" note={reason(of.dividends) ?? 'from public records, before tax; not in the gains'}><Fig id="F254" v={of.dividends} as="money" row={a.ticker} worded /></Line>
</>;
const Fees = ({ a }: { a: HoldingAnswer }) => <Line name="Fees" note="inside the gains already"><Fig id="F323" v={a.fees} as="money" row={a.ticker} /></Line>;
/** Purchases and sales. The dividends among the rows of the ledger are counted where they are listed. */
const Count = ({ a }: { a: HoldingAnswer }) => <Line name="Trades"><span data-fig="F256" data-row={a.ticker}>{a.trades.filter(t => t.action === 'BUY' || t.action === 'SELL').length}</span></Line>;
