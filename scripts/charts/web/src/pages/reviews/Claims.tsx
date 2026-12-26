// The claims, to be read one after another: why each company is owned, in the owner's words, with what the rule says of it now.
import type { ReactNode } from 'react';
import { Link } from '../../app/place';
import { holdingPath } from '../../app/routes';
import { arrange } from '../../arrange';
import type { Memo } from '../../data/api';
import { Fig } from '../../figures/Fig';
import { called, company, rank, type Holding } from './lines';
import { Breakers, Questions, Verdict, unknown } from './parts';

export function Claims({ groups }: { groups: [string, Holding[]][] }) {
  const all = groups.flatMap(([, of]) => arrange(of, rank)), written = all.filter(h => h.memo?.written), without = all.filter(h => h.memo && !h.memo.written && !h.memo.unsure && h.tickers.length), lost = all.filter(h => h.memo && unknown(h.memo));
  return <>
    {written.length > 0 && <ul className="m-0 grid list-none grid-cols-2 gap-4 p-0 max-[899.98px]:grid-cols-1">{written.map(h => <Claim key={h.id} h={h} memo={h.memo!} />)}</ul>}
    <Names of={without}>No claim written yet:</Names>
    <Names of={lost}>Could not be checked:</Names>
    {!written.length && !without.length && !lost.length && <p className="m-0 text-body text-text">None of the holdings needs a memo.</p>}
  </>;
}

/** Two entries may be about one holding, which is named once. */
const Names = ({ of, children }: { of: Holding[]; children: ReactNode }) => of.length > 0 && <p className="m-0 mt-2 text-body text-text">{children} {of.filter((h, i) => of.findIndex(o => called(o) === called(h)) === i).map((h, i) => <span key={h.id}>
  {i > 0 && ', '}{h.tickers[0] ? <Link to={holdingPath(h.tickers[0])} data-holding={h.tickers[0]} className="inline-flex min-h-6 items-center text-acc no-underline hover:underline max-md:min-h-11 max-md:min-w-11">{called(h)}</Link> : called(h)}</span>)}</p>;

/** The link on its name covers the card. What opens on the card lies over it. */
function Claim({ h, memo }: { h: Holding; memo: Memo }) {
  const [first] = h.tickers, name = <>{called(h)}<span className="ml-2 font-normal text-dim">{company(h)}</span></>, look = 'font-semibold text-ink';
  return <li className="relative flex min-w-0 flex-col rounded-card border border-line bg-panel p-5 max-md:p-4 has-[a:hover]:bg-raised">
    <div className="flex items-baseline justify-between gap-4 text-table">{first ? <Link to={holdingPath(first)} data-holding={first} className={`${look} no-underline after:absolute after:inset-0 after:rounded-card max-md:inline-flex max-md:min-h-11 max-md:items-center`}>{name}</Link> : <span className={look}>{name}</span>}
      <span className="text-ink">{first ? <><span className="sr-only">Weight </span><Fig id="F330" v={h.weight} as="share1" row={memo.id} /></> : <span className="text-dim">no longer held</span>}</span></div>
    <p className="m-0 mt-3 mb-5 max-w-[56ch] text-pretty font-serif text-h2 font-normal text-ink wrap-anywhere">{memo.claim}</p>
    <div className="mt-auto flex flex-wrap items-center gap-x-5 gap-y-1 text-note">{first && <Verdict memo={memo} />}<span className="text-dim">Questions <Questions memo={memo} /></span><span className="text-dim">Breakers <Breakers memo={memo} /></span>
      <span className="ml-auto text-dim max-md:ml-0">{memo.draft && 'Draft, '}{memo.age == null ? 'no date' : <><Fig id="F329" v={{ value: memo.age }} as="days" row={memo.id} /> old</>}</span></div>
  </li>;
}
