// What a model says the company is worth, beside its price, and where the price stands in the range of the last 52 weeks. The model's figures are estimates.
import type { HoldingAnswer, HoldingRow } from '../../data/api';
import { SOON } from '../../data/saved';
import { Figure } from '../../ds/Figure';
import { Skeleton } from '../../ds/Skeleton';
import { Fig } from '../../figures/Fig';
import { dated, day } from '../../figures/format';
import { Block } from './Block';
import type { PartProps } from './Holding';
import { Line, Row3, reason } from './Lines';

export function FairValue({ a }: PartProps) {
  const h = a.now;
  if (!h) return null;
  const model = h.fair_price.value != null;
  return <Block title="Fair value" scope={model && `An estimate${a.fair_as_of ? ` · model of ${dated(a.fair_as_of)}` : ''}`} fold>
    {model ? <Model a={a} h={h} /> : <p className="m-0 text-body text-text"><Fig id="F092" v={h.fair_price} as="price" row={a.ticker} worded /> {reason(h.fair_price)}</p>}
    <Range h={h} />
  </Block>;
}

function Model({ a, h }: { a: HoldingAnswer; h: HoldingRow }) {
  const row = a.ticker, gap = h.fair_gap.value;
  return <>
    <Row3>
      <Figure id="F091" label="Share price (USD)" v={h.share_price} as="price" row={row} />
      <Figure id="F092" label="Fair value a share" v={h.fair_price} as="price" row={row} scope="USD" />
      <Figure id="F093" label="To fair value" v={h.fair_gap} as="pct1" toned={false} row={row} scope={h.fair_gap.missing === SOON ? '\u00a0' : gap != null && (gap > 0 ? 'the price is lower' : gap < 0 ? 'the price is higher' : undefined)} />
    </Row3>
    <div className="@container mt-5"><dl className="m-0 grid gap-x-10 @min-[520px]:grid-cols-2">
      <Line name="Value"><Fig id="F094" v={h.value} as="money" row={row} /></Line>
      <Line name="Value at fair value"><Fig id="F095" v={h.fair_value} as="money" row={row} /> <span className="text-[12px] text-dim">est.</span></Line>
    </dl></div>
  </>;
}

/** The price is written over its place on the line, and stays inside at both ends. */
function Range({ h }: { h: HoldingRow }) {
  const { low_52w: low, high_52w: high, price } = h, row = h.ticker, name = `52-week range, in ${h.currency}`;
  if (price.missing === SOON) return <Skeleton className="mt-7 h-27" />;      // as high as what follows
  if (low.value == null || high.value == null || price.value == null) return <p className="m-0 mt-5 text-note text-text">{name}: <Fig id="F037" v={low} as="price" row={row} part="low" worded /> {reason(low) ?? reason(high) ?? reason(price)}</p>;
  const at = high.value > low.value ? Math.max(0, Math.min(1, (price.value - low.value) / (high.value - low.value))) * 100 : 50;
  return <div className="mt-7">
    <p className="m-0 text-label text-dim uppercase">{name}</p>
    <p className="relative m-0 mt-2 w-max max-w-full text-note text-text" style={{ left: `${at}%`, transform: `translateX(-${at}%)` }}><span>Price</span> <Fig id="F077" v={price} as="price" row={row} className="font-semibold text-ink" />
      {!price.as_of && h.session && <span className="text-dim"> · {h.session === 'pre' ? 'before the market opens' : 'after hours'}</span>}
      {price.as_of && <span className="text-dim"> · <i aria-hidden="true" className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-due align-[.12em]" />from {day(price.as_of)}</span>}</p>
    <div aria-hidden="true" className="relative mx-1 my-2 h-px bg-dim"><i className="absolute -top-1 -ml-1 h-2 w-2 rounded-full bg-ink" style={{ left: `${at}%` }} /></div>
    <p className="m-0 flex justify-between gap-4 text-note text-dim"><span><Fig id="F037" v={low} as="price" row={row} part="low" className="text-text" /> low</span>
      <span><Fig id="F038" v={h.from_high} as="pct1" toned={false} row={row} className="text-text" /> from the high</span>
      <span><Fig id="F037" v={high} as="price" row={row} part="high" className="text-text" /> high</span></p>
  </div>;
}
