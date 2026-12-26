// The breakers of a memo: signs, written down in advance, that the reason to own the company no longer holds (docs/vaultchart/spec.md, 8.3).
import type { ReactNode } from 'react';
import type { Breaker, Reading } from '../../data/api';
import { Mark } from '../../ds/Mark';
import { dated } from '../../figures/format';
import { Block, useFull } from './Block';
import { BreakerPlot } from './BreakerPlot';
import type { PartProps } from './Holding';
import { MemoLoss } from './MemoLoss';
import { isWeb, month } from './MemoWords';
import { BreakerMark } from './marks';

export function Breakers({ a, on }: PartProps) {
  const sold = on.is === 'sold', all = on.is === 'memo' ? on.memo.breakers : sold ? on.kept?.breakers ?? [] : [], kept = sold && on.on;
  if (!all.length) return null;
  return <Block title="Breakers" scope={kept ? `as of ${dated(kept)}` : all.some(drawn) && 'fails on the hatched side'}>
    <MemoLoss a={a} on={on} className="mb-5" />
    <ul className="m-0 grid list-none gap-7 p-0">{all.map((b, i) => <li key={i} className="@container min-w-0"><One b={b} today={sold ? undefined : a.as_of} /></li>)}</ul>
  </Block>;
}
const drawn = (b: Breaker) => b.op !== 'event' && b.readings.length > 0;

/** What a breaker of each kind asks for when it fires, as scripts/thesis has it. */
const ASKS = { hard: 'Hard: sell when it fires.', soft: 'Soft: review when it fires, sell when two do.' };
/** `today`: nothing for one that was kept, as nothing falls due any more. */
function One({ b, today }: { b: Breaker; today?: string }) {
  const H = useFull() ? 'h3' : 'h4';
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-y-2 @min-[520px]:grid-cols-[minmax(0,1fr)_280px] @min-[520px]:grid-rows-[auto_1fr] @min-[520px]:gap-x-8">
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-4"><H className="m-0 min-w-0 text-table font-medium text-pretty break-words text-ink">{b.name}</H><BreakerMark state={b.state} worded className="text-note" /></div>
      <p className="m-0 mt-0.5 text-note text-dim">{b.rule}. {ASKS[b.kind]}</p>
    </div>
    {drawn(b) && <div className="my-1 min-w-0 @min-[520px]:col-start-2 @min-[520px]:row-span-2 @min-[520px]:row-start-1 @min-[520px]:my-0"><BreakerPlot b={b} /></div>}
    <After b={b} today={today} />
  </div>;
}

function After({ b, today }: { b: Breaker; today?: string }) {
  return <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-0.5 text-note text-text">
    <p className="m-0 break-words"><Latest b={b} /></p>
    {today && b.next_check && (b.due
      ? <p className="m-0 flex items-center gap-1.5 text-ink"><span aria-hidden="true" className="flex"><Mark of="due" /></span>Due for a reading since {month(b.next_check)}</p>
      : <p className="m-0 text-dim">{b.next_check.slice(0, 7) < today.slice(0, 7) ? 'Its check was planned for' : 'Next check in'} {month(b.next_check)}</p>)}
    {b.note && <p className="m-0 break-words text-dim">{b.note}</p>}
  </div>;
}

/** The last reading in words, and where it is from. Something that happened stays so, whatever was read after it. */
function Latest({ b }: { b: Breaker }): ReactNode {
  const last = b.readings.at(-1);
  if (!last) return b.state === 'draft' ? 'No reading yet.' : 'No reading yet, so it does not count as passed.';
  if (b.op !== 'event') return <><b className="font-medium text-ink">{last.text}</b><From r={last} /></>;
  const happened = b.readings.find(r => r.value);
  return <><b className="font-medium text-ink">{happened ? 'Happened' : 'Has not happened'}</b><From r={happened ?? last} /></>;
}
const From = ({ r: { period, source } }: { r: Reading }) => <>{period && <> · {period}</>}{source && <> · {isWeb(source)
  ? <a href={source} target="_blank" rel="noreferrer" className="inline-block text-acc underline underline-offset-2 max-md:-my-3 max-md:py-3">{new URL(source).hostname.replace(/^www\./, '')}</a> : source}</>}</>;
