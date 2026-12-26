// What is known of the company behind a holding (docs/vaultchart/spec.md, 8.3): what it is worth and earns, its price, its multiples against its own past, its
// next report and the headlines. It is asked for when the block is open, and what is not known of this kind of holding is left out.
import { Skeleton } from '../../ds/Skeleton';
import { shortName } from '../../data/names';
import { Block } from './Block';
import { useAbout, useQuote, type Asked, type Quote } from './CompanyData';
import { Earnings, Failed, Figures, FiguresWaiting, Headlines, Multiples, Price, PriceWaiting, hasFigures } from './CompanyParts';
import type { PartProps } from './Holding';

const COMPANIES = ['US stocks', 'Thai DRs on US stocks'];      // the kinds of holding that are a share in one company
export const Company = ({ a }: PartProps) => <Block title="Company" fold><Held key={a.ticker} ticker={a.ticker} company={COMPANIES.includes(a.kind)} /></Block>;
const Held = (of: { ticker: string; company: boolean }) => <Known {...of} quote={useQuote(of.ticker)} />;

/** The watchlist shows it too, beside its list, with the quote that the list has. `company`: it is a share in one. `priceFirst`: its price stands over what it is worth and earns. */
export function Known({ ticker, company, quote, priceFirst = !company }: { ticker: string; company: boolean; quote: Asked<Quote>; priceFirst?: boolean }) {
  const about = useAbout(ticker, true), q = quote.data, i = about.data, name = shortName(ticker);
  const figures = !!i && hasFigures(i), known = figures || !!i?.valuation.length || !!i?.earnings || !!i?.news.length, other = known && i?.symbol !== ticker;
  const waiting = !i && !about.failed, priceless = !q && !quote.failed;
  if (!q && !known && !waiting && !priceless) return <Failed of={[quote, about]}>No price, figures or headlines were found for {name} just now.</Failed>;
  const facts = <>{waiting ? company && <FiguresWaiting /> : figures && <Figures i={i} row={ticker} />}
    {about.failed && <Failed of={[about]}>
      {about.old ? 'The company’s figures could not be read again.' : company ? 'The company’s figures could not be read just now.' : 'Nothing more could be read about it just now.'}</Failed>}</>;
  const price = <>{q ? <Price q={q} row={ticker} of={other ? name : undefined} /> : priceless && <PriceWaiting row={ticker} />}
    {quote.failed && <Failed of={[quote]}>{quote.old ? 'The price could not be read again.' : 'The price could not be read just now.'}</Failed>}</>;
  return <div aria-busy={waiting || priceless} className="grid grid-cols-[minmax(0,1fr)] gap-7">{(waiting || priceless) && <p role="status" className="sr-only">Loading what is known of {name}…</p>}
    {waiting ? <Skeleton className="-mb-2 h-5 w-48" />
      : <p data-fig="F279" data-row={ticker} className="m-0 -mb-2 text-note text-dim">{i?.name || q?.name || name}{other ? ` · Figures for ${i?.symbol}` : i?.exchange && ` · ${i.exchange}`}</p>}
    {priceFirst ? <>{price}{facts}</> : <>{facts}{price}</>}{/* what may turn out to be shorter than its place comes last, so that nothing moves */}
    {!!i?.valuation.length && <Multiples of={i.valuation} row={ticker} />}
    {i?.earnings && <Earnings of={i.earnings} ccy={i.reports_in} row={ticker} />}
    {!!i?.news.length && <Headlines of={i.news} row={ticker} />}
    {!waiting && !priceless && <p className="m-0 text-note text-dim">
      {ticker.endsWith('.BKFUND') ? 'Prices from Finnomena.' : `Figures from Yahoo Finance, which may be delayed.${i?.valuation.length ? ' Past multiples from stockanalysis.com.' : ''}`}</p>}
  </div>;
}
