// What holds all the time and has no date: how much is in the index fund, and what kind of case the Total rests on.
import type { CSSProperties } from 'react';
import { Link } from '../../app/place';
import { holdingPath } from '../../app/routes';
import type { IndexFund, Resting, ReviewsAnswer } from '../../data/api';
import { Figure } from '../../ds/Figure';
import { Fig } from '../../figures/Fig';
import { shortName } from '../../data/names';
import { cx } from '../../ds/cx';
import { OrWhy, Part } from './parts';

// Full, half and empty for a case that is shown, unproven or not written. Each kind has a tone and a pattern, so no two differ only in colour.
const stripes = (way: string, colour: string, line: number, gap: number) => ({ backgroundImage: `repeating-linear-gradient(${way}, var(--color-${colour}) 0 ${line}px, transparent ${line}px ${gap}px)` });
const KINDS: Record<Resting['id'], [name: string, look: string, pattern?: CSSProperties]> = {
  shown: ['Shown', 'bg-ink'],
  unproven: ['Unproven', 'border border-ink', stripes('0deg', 'ink', 1, 4)],
  contradicted: ['Contradicted', 'border border-fired', stripes('90deg', 'fired', 2, 5)],
  no_memo: ['No memo', 'border border-ink'],
  unread: ['Not readable', 'border border-dashed border-ink'],
  unneeded: ['Needs no memo', 'bg-dim'],
  cash: ['In cash', 'border border-dim', stripes('135deg', 'dim', 1.5, 5)],
};

export const Standing = ({ R }: { R: ReviewsAnswer }) => <Part title="Standing conditions" scope="shares of the Total">
  {R.fund && <Fund fund={R.fund} />}
  <Rests on={R.resting} available={R.available} />
</Part>;

function Fund({ fund: { ticker, share, target } }: { fund: IndexFund }) {
  const name = shortName(ticker);
  return <div className="grid grid-cols-[240px_minmax(0,1fr)] gap-x-8 border-t border-line py-6 max-md:grid-cols-1 max-md:gap-y-4">
    <div className="grid content-start"><Figure id="F327" label={`Index fund, ${name}`} v={share} as="share1" size="l" scope={share.value ? <Link to={holdingPath(ticker)} data-holding={ticker} className="inline-flex min-h-6 items-center text-acc no-underline hover:underline max-md:min-h-11">Open {name}</Link> : 'none held now'} /></div>
    <div><h3 className="m-0 text-label text-dim uppercase max-md:tracking-normal max-md:normal-case">Its target</h3><p className="m-0 mt-2 max-w-[68ch] text-body text-text wrap-anywhere">{target || 'The memo file names none.'}</p></div>
  </div>;
}

function Rests({ on, available }: { on: Resting[]; available: boolean }) {
  const drawn = on.filter(r => (r.share.value ?? 0) > 0), why = on.find(r => r.share.value == null)?.share;
  return <div className="border-t border-line pt-6">
    <h3 className="m-0 text-label text-dim uppercase">What the Total rests on</h3>
    {!on.length ? <p className="m-0 mt-2 text-body text-text">{available ? 'Nothing is held now.' : 'The memos could not be read, so this is not known.'}</p> : <>
      {why && <p className="m-0 mt-2 text-body text-text">{why.withheld ?? why.missing}</p>}
      {drawn.length > 0 && <div aria-hidden="true" className="mt-4 flex h-5 gap-0.5 overflow-hidden rounded-control">{drawn.map(r => <span key={r.id} style={{ flex: `${r.share.value} 1 0`, ...KINDS[r.id][2] }} className={cx('min-w-1', KINDS[r.id][1])} />)}</div>}
      <ul className="m-0 mt-3 grid list-none p-0 text-table">{on.map(r => { const [name, look, pattern] = KINDS[r.id]; return <li key={r.id} className="grid grid-cols-[20px_140px_64px_minmax(0,1fr)] items-baseline gap-x-3 border-b border-line py-2.5 last:border-0 max-md:grid-cols-[20px_minmax(0,1fr)_auto]">
        <i aria-hidden="true" style={pattern} className={cx('h-3.5 w-5 translate-y-0.5', look)} /><span className="text-ink">{name}</span>
        <span className="text-right text-ink"><OrWhy v={r.share}><Fig id="F328" v={r.share} as="share1" row={r.id} worded /></OrWhy></span>
        <span className="pl-3 text-dim wrap-anywhere max-md:col-span-2 max-md:col-start-2 max-md:pl-0">{r.names.map(shortName).join(', ')}</span></li>; })}</ul></>}
  </div>;
}
