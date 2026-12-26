// One holding (docs/vaultchart/spec.md, 8.3), in the order in which a review asks: what does my rule say, what do I own, did it beat the index, what happened.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from '../../app/place';
import { SYMBOL, TOTAL, chartPath } from '../../app/routes';
import type { HoldingAnswer } from '../../data/api';
import { prepare, retry, useAnswer } from '../../data/client';
import { saveCopy } from '../../data/keep';
import { readCopy } from '../../data/saved';
import { ScopeContext, useScope } from '../../data/scope';
import { Old } from '../../ds/Old';
import { Skeleton, StillReading } from '../../ds/Skeleton';
import { told } from '../../figures/format';
import { BTN } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { Late } from '../late';
import type { PageProps } from '../parts';
import { Against } from './Against';
import { FullPage, Opened, useFull } from './Block';
import { Breakers } from './Breakers';
import { useCase, type Case } from './case';
import { Company } from './Company';
import { FairValue } from './FairValue';
import { Header } from './Header';
import { Lots } from './Lots';
import { Memo } from './Memo';
import { Position } from './Position';
import { Price } from './Price';
import { Trades } from './Trades';

/** What every part is given. `on`: what the rule says about it. */
export type PartProps = { a: HoldingAnswer; on: Case };

/** `full`: as a page of its own, in two columns; otherwise in the panel. */
export function Holding({ ticker, full = false }: { ticker: string; full?: boolean }) {
  const { base, basis } = useScope(), { data, error, at, gone, saved } = useAnswer('/api/holding', { base, basis, ticker }), a = data?.ticker === ticker ? data : undefined;
  // The figures keep the currency they came in until the next ones are here, and they are always those of the Total.
  const scope = useMemo(() => ({ base: a?.base ?? base, basis: a?.basis ?? basis, p: TOTAL }), [a?.base, a?.basis, base, basis]);
  const [titles, setTitles] = useState<readonly string[]>([]), opened = useMemo(() => ({ titles, turn: (title: string) => setTitles(titles.includes(title) ? titles.filter(t => t !== title) : [...titles, title]) }), [titles]);
  useEffect(() => { prepare('/api/memos', {}); }, []);      // with the holding, and not after it: the verdict is at the top
  if (gone) return <NeverHeld ticker={ticker} full={full} />;
  return <ScopeContext value={scope}><FullPage value={full}><Opened value={opened}>
    {a ? <Parts a={a} late={error ? { error, at } : undefined} from={saved ? at : 0} /> : error ? <div role="alert" className="grid justify-items-start gap-4 px-6 py-10 text-body text-text">{told(error)}<button className={BTN} onClick={retry}>Retry</button></div> : <Waiting full={full} />}
  </Opened></FullPage></ScopeContext>;
}

/** `late`: since when its figures could not be read again. What the rule says is asked for on its own; one bar speaks for both. `from`: when its figures came, if that was in an earlier visit. */
function Parts({ a, late, from }: { a: HoldingAnswer; late?: { error: string; at: number }; from: number }) {
  const { on, late: rules } = useCase(a), old = late ?? rules, parts = { a, on }, rule = <><Memo {...parts} /><Breakers {...parts} /></>;
  const own = <><Against {...parts} /><Position {...parts} /></>, rest = <><FairValue {...parts} /><Price {...parts} /><Lots {...parts} /><Trades {...parts} /><Company {...parts} /></>;
  return <Columns ticker={a.ticker} from={from} late={!!late} head={<>{old && <div className="pt-4"><Late error={old.error} at={Math.min(old.at, rules?.at ?? old.at)} /></div>}<Header {...parts} /></>} left={rule} right={<>{own}{rest}</>} held={on.is === 'waiting'} />;
}

type Room = { wide: number; head: number; rule: number };
/** On the page, the rule stays in view beside the rest. One that is taller than the window goes up with the page until its end shows, and stays there.
 *  `held`: what the rule says is not here yet. It then has the room it took the last time, of which only the height is kept, so what stands under it can be read already and does not move.
 *  Without that, or in a window of another width, what would stand under it is kept back, or it would jump. */
function Columns({ ticker, from, late, head, left, right, held }: { ticker: string; from: number; late: boolean; head: ReactNode; left: ReactNode; right: ReactNode; held: boolean }) {
  const full = useFull(), name = `/own/room.${ticker}.${full}`, all = useRef<HTMLDivElement>(null), top = useRef<HTMLDivElement>(null), rule = useRef<HTMLDivElement>(null), [room, setRoom] = useState<Room>();
  useLayoutEffect(() => {
    const box = rule.current;
    if (!box) return;
    const watch = new ResizeObserver(() => box.style.setProperty('--tall', `${box.offsetHeight}px`));
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {      // before it is painted
    const last = held ? readCopy(name)?.data as Room | undefined : undefined;
    setRoom(last?.wide === all.current!.offsetWidth ? last : undefined);
  }, [held, name]);
  useEffect(() => {
    if (held || late) return;
    const timer = setTimeout(() => { if (all.current) saveCopy(name, JSON.stringify({ wide: all.current.offsetWidth, head: top.current!.offsetHeight, rule: rule.current!.offsetHeight } satisfies Room), Date.now()); }, 500);      // by then its plots stand
    return () => clearTimeout(timer);
  }, [held, late, name, from]);
  const kept = held ? room : undefined, back = held && !room, as = (height?: number) => height === undefined ? undefined : { height, overflow: 'hidden' };
  return <Old at={from} late={late} inside className={full ? 'mx-auto max-w-[1200px]' : 'mx-6 pb-10 max-md:mx-4'}><div ref={all}>
    <div ref={top} style={as(kept?.head)}>{head}</div>
    <div className={cx(full && 'mt-2 grid gap-x-12 min-[1000px]:grid-cols-[400px_minmax(0,1fr)]')}>
      <div ref={rule} style={as(kept?.rule)} className={cx('min-w-0', full && 'min-[1000px]:sticky min-[1000px]:top-[min(80px,100dvh-16px-var(--tall,0px))] min-[1000px]:self-start')}>{left}</div>
      {back && <Skeleton className={cx('h-80', full && 'min-[1000px]:hidden')} />}
      <div className={cx('min-w-0', full && 'max-[999.98px]:border-t max-[999.98px]:border-line', back && (full ? 'max-[999.98px]:hidden' : 'hidden'))}>{right}</div></div></div></Old>;
}

/** The page of a holding is opened only from outside, or on request. */
export const HoldingPage = ({ symbol }: PageProps) => <>
  <div className="mx-auto max-w-[1200px]"><Link to="/holdings" className="inline-flex min-h-6 items-center text-note text-acc no-underline hover:underline max-md:min-h-11">Back to Holdings</Link></div>
  <Holding key={symbol} ticker={symbol!} full />
</>;

/** Blocks where the heading, the memo, the chart and the figures will stand. */
function Waiting({ full }: { full: boolean }) {
  return <div aria-busy="true" className={cx('relative', full ? 'mx-auto max-w-[1200px] pt-4' : 'px-6 pt-6 max-md:px-4')}><p role="status" className="sr-only">Loading the holding…</p><div className="absolute inset-x-0 top-0 text-center"><StillReading /></div>
    <div className="grid gap-3"><Skeleton className="h-8 w-64 max-w-full" /><Skeleton className="h-4 w-48" /><Skeleton className="h-7 w-[36ch] max-w-full" /></div>
    <div className={cx('mt-8 grid gap-x-12 gap-y-8', full && 'min-[1000px]:grid-cols-[400px_minmax(0,1fr)]')}><Skeleton className="h-72" /><div className="grid gap-8"><Skeleton className="h-80" /><Skeleton className="h-56" /></div></div></div>;
}

const NeverHeld = ({ ticker, full }: { ticker: string; full: boolean }) => <div className="grid min-h-[60vh] place-content-center justify-items-center gap-3 p-10 text-center">
  {full ? <h1 className="m-0 text-h2 text-ink">Nothing here</h1> : <h2 className="m-0 text-h2 text-ink">Nothing here</h2>}
  <p className="m-0 max-w-[60ch] break-words text-body text-dim">You have never held <b className="font-semibold text-text">{ticker}</b>.</p>
  <span className="flex flex-wrap justify-center gap-2">{SYMBOL.test(ticker) && <Link to={chartPath(ticker)} className={BTN}>Open its chart</Link>}<Link to="/" className={BTN}>Go to Home</Link></span></div>;
