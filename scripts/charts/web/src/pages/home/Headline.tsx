// Home's first lines: the value, today's move in small grey type, and the one sentence that says how it is going.
import { TOTAL } from '../../app/routes';
import { Figure } from '../../ds/Figure';
import { Popover } from '../../ds/Popover';
import { Say } from '../../ds/Say';
import { Fig } from '../../figures/Fig';
import { dated } from '../../figures/format';
import { Line, Why, type PageProps } from '../parts';

type Props = Pick<PageProps, 'D'>;

export function Headline({ D }: Props) {
  const spy = D.same_money.SPY, { today } = D.summary, move = today.amount.value ?? 0;
  return <header className="grid gap-7">
    <div>
      <Figure id="F005" label={`${D.portfolio}${D.portfolio === TOTAL ? '' : ', no cash'} · ${dated(D.as_of)}`} v={D.summary.value} as="money" size="display" detail={<MadeOf D={D} />} />
      <div className="mt-3 text-note text-dim">
        <Popover label="Today" content={<Sessions D={D} />}>Today {move !== 0 && <span aria-hidden="true">{move > 0 ? '▲' : '▼'} </span>}
          <Fig id="F006" v={today.amount} as="gain" part="amount" toned={false} /> (<Fig id="F006" v={today.pct} as="pct" part="pct" toned={false} />)</Popover>
        {spy && <> · S&P 500 <Fig id="F007" v={spy.session} as="pct" toned={false} /></>}
      </div>
    </div>
    <p className="m-0 max-w-[46ch] text-pretty font-serif text-title text-ink"><Say of={D.finding} as={{ ahead: ['F010', 'size'] }} /></p>
  </header>;
}

function MadeOf({ D }: Props) {
  const { current, old, none } = D.prices, count = (n: number, part: string, words: string) => n > 0 && <Line name={words}><Fig id="F322" v={{ value: n }} as="count" part={part} /></Line>;
  return <>
    <Line name="Value of the holdings"><Fig id="F078" v={D.totals.value} as="money" /></Line>
    {D.cash && <Line name="Cash on hand"><Fig id="F125" v={D.cash.value} as="money" /></Line>}
    {count(current, 'current', 'Prices of the last days')}{count(old, 'old', 'Prices more than four days old')}{count(none, 'none', 'No price, so the last trade\'s')}
    {!D.cash && D.portfolio !== TOTAL && <p className="mb-0 mt-3">Cash belongs only to the Total.</p>}
  </>;
}

const Sessions = ({ D }: Props) => <>
  <Why of={[['Today', D.summary.today.pct], ['The session before', D.summary.yesterday.pct], ['S&P 500', D.same_money.SPY?.session]]} />
  <Line name="The session before"><Fig id="F008" v={D.summary.yesterday.amount} as="gain" part="amount" toned={false} /> (<Fig id="F008" v={D.summary.yesterday.pct} as="pct" part="pct" toned={false} />)</Line>
  <p className="mb-0 mt-3">Each holding counts with its own latest session, trading before and after hours included. So does the S&P 500, in {D.base}.</p>
</>;
