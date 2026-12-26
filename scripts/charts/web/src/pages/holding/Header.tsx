// What the holding is, and what the owner's own rule says about it (docs/vaultchart/spec.md, 8.3 and 7.9). No price stands here: a price is no reason.
import { Link } from '../../app/place';
import { SYMBOL, chartPath } from '../../app/routes';
import type { ClosedRow } from '../../data/api';
import { Mark } from '../../ds/Mark';
import { Skeleton } from '../../ds/Skeleton';
import { Fig } from '../../figures/Fig';
import { dated } from '../../figures/format';
import { shortName } from '../../data/names';
import { BTN } from '../../ds/Button';
import { Logo } from '../../ds/Logo';
import { cx } from '../../ds/cx';
import { useFull } from './Block';
import type { PartProps } from './Holding';
import { finding, sentence } from './MemoWords';

export function Header({ a, on }: PartProps) {
  const H = useFull() ? 'h1' : 'h2', short = shortName(a.ticker), name = a.name || short;
  const about = [name !== short && short, a.of, a.kind, a.brokers.map(b => b === 'Not recorded' ? 'broker not recorded' : b).join(', ')].filter(Boolean).join(' · ');
  return <header className="grid gap-5 py-6 max-md:gap-4 max-md:py-5">
    <div className="flex items-center gap-3.5">
      <Logo symbol={a.ticker} size={40} />
      <div className="min-w-0 flex-1"><H className="m-0 text-h2 text-pretty break-words text-ink">{name}</H><p className="m-0 text-note text-dim">{about}</p></div>
      {SYMBOL.test(a.ticker) && <Link to={chartPath(a.ticker)} className={cx(BTN, 'max-md:py-[13px]')}>Open chart</Link>}
    </div>
    {a.sold ? <Sold ticker={a.ticker} sold={a.sold} /> : <Finding on={on} />}
  </header>;
}

/** The verdict in the serif, and what else has to be said of it under it. */
function Finding({ on }: Pick<PartProps, 'on'>) {
  const full = useFull(), type = cx('m-0 text-pretty font-serif', full ? 'text-title max-md:text-h2 max-md:font-normal' : 'text-h2 font-normal');
  if (on.is === 'waiting') return <div aria-busy="true" className={full ? 'h-9 max-md:h-14' : 'h-14'}><Skeleton className="h-6 w-[32ch] max-w-full" /></div>;
  if (on.is === 'unneeded') return <p className={cx(type, 'text-ink')}>No memo is needed for this holding.</p>;
  if (on.is === 'unread') return <Two type={type} under={sentence(on.reason)}><span className="text-ink">The memo could not be read, so there is no verdict.</span></Two>;
  if (on.is === 'sold') return null;
  const { verdict, unsure } = on.memo, { word, rest } = finding(on.memo);
  // Hold has no mark: there is nothing to do. The mark of the others stands before their word, or before the reason that has the word in it.
  return <Two type={type} under={verdict && unsure && 'Part of its memo could not be read, so there may be more to say.'}>
    {verdict && verdict !== 'hold' && <span aria-hidden="true" className="mr-[.45em] [&_svg]:h-[.62em] [&_svg]:w-[.62em]"><Mark of={verdict} /></span>}
    {word && <span className="text-ink">{word} </span>}<span className={word ? 'text-text' : 'text-ink'}>{rest}</span></Two>;
}
const Two = ({ type, under, children }: { type: string; under?: string | false | null; children: React.ReactNode }) => <div><p className={type}>{children}</p>{under && <p className="m-0 mt-1.5 text-body text-text">{under}</p>}</div>;

function Sold({ ticker, sold: { first, last, realized: { amount } } }: { ticker: string; sold: ClosedRow }) {
  const full = useFull();
  return <div><p className={cx('m-0 font-serif text-ink', full ? 'text-title max-md:text-h2 max-md:font-normal' : 'text-h2 font-normal')}>Fully sold</p>
    <p className="m-0 mt-1.5 text-body text-text">First bought <span data-fig="F255" data-row={ticker}>{dated(first)}</span>, last sold <span data-fig="F116" data-row={ticker}>{dated(last)}</span>. <span>Realized gain</span> <Fig id="F253" v={amount} as="gain" row={ticker} worded className="font-medium" />{amount.value == null && ` (${amount.withheld ?? amount.missing})`}</p></div>;
}
