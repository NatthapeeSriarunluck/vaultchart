// Home: what everything is worth, how it did against the same money in the S&P 500, and what needs doing (docs/vaultchart/spec.md, 8.1).
import { Place, later } from '../../app/pages';
import { Link } from '../../app/place';
import { yearPath } from '../../app/routes';
import { lookBack } from '../../data/periods';
import { Skeleton } from '../../ds/Skeleton';
import { dated } from '../../figures/format';
import type { PageProps } from '../parts';
import { Attention } from './Attention';
import { FourFigures } from './FourFigures';
import { Headline } from './Headline';
import { Portfolios } from './Portfolios';

/** The code of the chart is asked for once the figures show, so that they need not wait for it. The block is as high as the chart will be. */
const HomeChart = later<PageProps>(() => import('./HomeChart').then(m => m.HomeChart), () => <div aria-busy="true"><Skeleton className="h-[422px] max-md:h-[484px]" /></div>);

export function Home({ D }: PageProps) {
  const review = lookBack(D);
  return <div className="mx-auto grid max-w-[1120px] gap-12 pb-4 pt-8 max-md:gap-9 max-md:pt-4">
    <Headline D={D} />
    <FourFigures D={D} />
    <Attention />
    <Place name="The chart" what={[D.portfolio, D.base, D.basis].join()}><HomeChart D={D} /></Place>
    <Portfolios D={D} />
    <p className="m-0 border-t border-line pt-4 text-[13px] leading-relaxed text-dim">Latest trade {dated(D.sheet.latest_trade)}. {review.due && <><Link to={yearPath(review.year)} className="text-acc underline underline-offset-2">Your year in review, {review.year}</Link>. </>}Prices from Yahoo Finance, Thai funds from Finnomena. 1 USD = {D.usdthb.toFixed(2)} THB. <Link to="/ledger/method" className="text-acc underline underline-offset-2">How the figures are worked out</Link></p>
  </div>;
}
