// A holding at the head of its row: logo, ticker and name. The name takes what room there is and asks for none of its own.
import { Link } from '../../app/place';
import { holdingPath } from '../../app/routes';
import { useScope } from '../../data/scope';
import { dated } from '../../figures/format';
import { shortName } from '../../data/names';
import { Logo } from '../../ds/Logo';

const LINES = 'min-w-0 flex-1', NAME = 'block w-0 min-w-full truncate text-[12px]/4 text-dim';
type Priced = { ticker: string; price_date?: string | null; price_old?: boolean };
/** What to say of a price that is several days old, or that nobody has: then a holding counts at what was last paid for it. */
const from = (r: Priced) => r.price_date ? `price from ${dated(r.price_date)}` : 'at the price of your last trade';
const Due = () => <i aria-hidden="true" className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-due align-[.12em]" />;
/** The holdings with such a price, where a row has no room for it. */
export const OldPrices = ({ rows }: { rows: Priced[] }) => { const old = rows.filter(r => r.price_old); return old.length > 0 && <p className="m-0 mb-3 max-w-[84ch] text-note text-text"><Due />{old.map(r => `${shortName(r.ticker)}: ${from(r)}`).join('. ')}.</p>; };

/** `price_old`: its price is several days old, which its value depends on. */
export const Who = ({ r }: { r: Priced & { name?: string } }) => <span className="flex min-w-36 items-center gap-3">
  <Logo symbol={r.ticker} size={28} />
  <span className={LINES}><Link to={holdingPath(r.ticker)} data-holding={r.ticker} className="font-semibold text-ink no-underline hover:text-acc max-md:inline-flex max-md:min-h-6 max-md:items-center">{shortName(r.ticker)}</Link>
    {r.name && <small className={NAME}>{r.name}</small>}
    {r.price_old && <small className="block text-[12px]/4 text-text"><Due />{from(r)}</small>}</span>
</span>;
/** The Total's cash, as a row among the holdings. */
export function Money({ currencies }: { currencies: string }) {
  const { base } = useScope();
  return <span className="flex min-w-36 items-center gap-3"><span aria-hidden="true" className="grid h-7 w-7 flex-none place-items-center rounded-[7px] border border-line text-note text-dim">{base === 'THB' ? '฿' : '$'}</span>
    <span className={LINES}><b className="font-semibold text-ink">Cash</b><small className={NAME}>kept in {currencies}</small></span></span>;
}
