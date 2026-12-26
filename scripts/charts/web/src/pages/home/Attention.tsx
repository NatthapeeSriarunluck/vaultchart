// The one card on Home: which holdings need something done, by the owner's own written rules (docs/vaultchart/spec.md, 8.2).
// The server decides what is shown and in which state; nothing here works that out.
import { useContext } from 'react';
import { Link } from '../../app/place';
import { holdingPath } from '../../app/routes';
import { moment } from '../../app/Controls';
import type { AttentionRow } from '../../data/api';
import { retry, useSavedAnswer } from '../../data/client';
import { Card } from '../../ds/Card';
import { Mark } from '../../ds/Mark';
import { Fig } from '../../figures/Fig';
import { told } from '../../figures/format';
import { shortName } from '../../data/names';
import { BTN } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { LateAbove } from '../late';

// Under one name there may be two tickers: a share and the Thai receipt on it. A row that stands for several memos has no name.
const REVIEWS = '/reviews';

/** `all`: every row, as Reviews has it. Home has the first ones and says how many more there are. */
export function Attention({ all }: { all?: boolean }) {
  const { data: A, error, saved, at } = useSavedAnswer('/api/attention', {}), why = told(error).replace(/\.$/, ''), above = useContext(LateAbove);      // that bar has a button of its own
  // On a phone what it covers has a line of its own, long or short, or the rows would move when the newest answer takes the place of a kept one. Where all
  // rows stand there may then be more of them, so what is under them waits.
  return <Card label="Needs attention" className="max-md:[&>header>span]:w-full" scope={saved ? `as of ${moment(at)}` : 'every holding, by your own memos'}>
    {A && error && <p role="status" className="m-0 mb-3 rounded-control border border-due/40 bg-due/10 px-3 py-2 text-[13px] leading-snug text-ink">Memos could not be checked again ({why}). This is from {moment(at)}, so it is not an all-clear.</p>}
    {!A ? <p className="m-0 min-h-[72px] text-body text-text">{error ? `Memos could not be checked (${why}), so this is not an all-clear.` : <span className="text-dim">Reading the memos</span>}</p> : <>
      {A.warning && <p className="m-0 mb-3 text-[13px] text-dim">{A.warning}</p>}
      {A.rows.length > 0      // a copy from before there was a page for all of them has no `first`
        ? <ul className="m-0 grid list-none p-0">{A.rows.slice(0, all ? undefined : A.first ?? A.rows.length).map(row => <Row key={row.tickers.join()} row={row} all={all} />)}</ul>
        : <p className="m-0 max-w-[70ch] text-body text-ink">{A.text}</p>}
      {!all && A.more > 0 && <Link to={REVIEWS} className="mt-2 inline-flex min-h-6 items-center text-[13px] text-acc max-md:mt-0 max-md:min-h-11 max-md:min-w-11">{A.more} more</Link>}
      {A.lines.length > 0 && !(all && saved && !error) && <ul className="m-0 mt-4 grid list-none gap-1.5 border-t border-line p-0 pt-4 text-[13px] leading-relaxed text-dim">{A.lines.map(line => <li key={line.text}>{line.text}{line.kind === 'data' && <> <Link to="/ledger/health" className="text-acc underline underline-offset-2">Open Data health</Link></>}</li>)}</ul>}
    </>}
    {all && error && !above && <button className={cx(BTN, 'mt-4 max-md:min-h-11')} onClick={retry}>Retry</button>}
  </Card>;
}

const LINE = 'flex items-baseline gap-3 py-3 text-body text-text max-md:min-h-11', ROW = cx(LINE, '-mx-2 w-[calc(100%+16px)] rounded-control px-2 text-left no-underline hover:bg-raised');
/** One of several memos leads to Reviews. There (`all`) it names the holdings, and each opens its own; and both tickers of one company stand there, as each is counted. */
export function Row({ row, all }: { row: AttentionRow; all?: boolean }) {
  const one = row.name !== '', key = row.tickers.join(' '), name = one && all ? row.tickers.map(shortName).join(' and ') : row.name, body = <>
    <Mark of={row.verdict} />
    <span>{name && <><b className="font-semibold text-ink">{name}</b>{row.weight && <> · <Fig id="F320" v={row.weight} as="share1" row={key} /></>} · </>}{row.reason}{row.days != null && <> <span className="whitespace-nowrap">· <Fig id="F321" v={{ value: row.days }} as="days" row={key} />.</span></>}</span></>;
  if (all && !one) return <li className="border-b border-line last:border-0"><div className={LINE}>{body}
    <span className="flex flex-wrap gap-x-3">{row.tickers.map(t => <Link key={t} to={holdingPath(t)} data-holding={t} className="inline-flex min-h-6 items-center text-acc no-underline hover:underline max-md:min-h-11 max-md:min-w-11">{shortName(t)}</Link>)}</span></div></li>;
  return <li className="border-b border-line last:border-0"><Link to={one ? holdingPath(row.tickers[0]) : REVIEWS} data-holding={one ? row.tickers[0] : undefined} className={ROW}>{body}</Link></li>;
}
