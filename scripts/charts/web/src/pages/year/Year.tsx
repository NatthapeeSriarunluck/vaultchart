// The Year in review: one calendar year of the Total, told in seven findings that each have the screen to themselves, and an eighth page that keeps them
// (docs/vaultchart/spec.md, 8.6). It fills the window. The reader turns the pages; nothing goes on by itself.
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { HideAmounts, Icon } from '../../app/Controls';
import { Covers } from '../../app/Navbar';
import { Link, back, instead, useChoice } from '../../app/place';
import { TOTAL, YEAR, yearPath } from '../../app/routes';
import { turnAmounts } from '../../app/settings';
import { typing } from '../../app/shortcuts';
import type { YearAnswer } from '../../data/api';
import { SLOW, retry, useAnswer } from '../../data/client';
import { ScopeContext, useScope } from '../../data/scope';
import { store } from '../../data/store';
import { BTN, Btn, ICON } from '../../ds/Button';
import { Old } from '../../ds/Old';
import { Say } from '../../ds/Say';
import { Skeleton } from '../../ds/Skeleton';
import { cx } from '../../ds/cx';
import { Late } from '../late';
import { Keep } from './Keep';
import { Made, Rules, Weights } from './Rows';
import { Stage } from './Stage';
import type { Staged } from './scenes';
import { SLIDES, as, nameOf, type Slide } from './words';

const close = () => back('/');
const STAGED: ReadonlySet<Slide> = new Set<Slide>(['ended', 'index', 'sources', 'fall']);
const LISTS: Partial<Record<Slide, (props: { A: YearAnswer }) => ReactNode>> = { holdings: Made, activity: Weights, discipline: Rules, keep: Keep };

export function Year({ year }: { year: string }) {
  const { base, basis } = useScope(), { data, error, gone, saved, at: read } = useAnswer('/api/year', { y: year, base, basis }), A = data?.year === year ? data : undefined;
  // The amounts keep the currency they came in until the next ones are here.
  const shown = A?.base ?? base, scope = useMemo(() => ({ base: shown, basis, p: TOTAL }), [shown, basis]);
  const [asked, choose] = useChoice('slide'), at = Number(asked) - 1, page = useRef<HTMLDivElement>(null);
  const go = (to: number) => { if (A && to >= 0 && to < SLIDES.length && to !== at) { choose(String(to + 1)); window.scrollTo(0, 0); } };
  useKeys({ next: () => go(at + 1), before: () => go(at - 1), first: () => go(0), last: () => go(SLIDES.length - 1) });
  useEffect(() => page.current!.closest('main')!.focus({ preventScroll: true }), [year]);
  return <div ref={page} data-layer className="mx-auto flex min-h-dvh w-full max-w-[1216px] flex-col px-12 pb-5 pt-4 max-md:px-4 max-md:pb-3 max-md:pt-3">
    <Progress at={A ? at : -1} go={go} />
    <header className="flex min-h-12 items-center gap-2">
      <div><h1 className="m-0 text-body font-medium text-ink">{YEAR.title} {year}</h1><Covers className="block leading-4" /></div>
      {A && A.years.length > 1 && <nav aria-label="Years" className="flex gap-1">{A.years.filter(y => y !== year).map(y => <button key={y} onClick={() => instead(yearPath(y))} className={cx(ICON, 'text-note tabular-nums')}>{y}</button>)}</nav>}
      <span className="flex-1" /><HideAmounts />
      <button onClick={close} aria-label="Close" title="Close (Esc)" className={ICON}><Icon><path d="M5 5l10 10M15 5 5 15" /></Icon></button>
    </header>
    {A && error && <div className="pt-3"><Late error={error} at={read} /></div>}
    {A ? <ScopeContext value={scope}><Old at={saved ? read : 0} late={!!error} inside="wide" className="flex flex-1 flex-col"><Page A={A} id={SLIDES[at][0]} /></Old></ScopeContext>
      : gone ? <Told title="Nothing here" action={<Link to="/" className={cx(BTN, 'max-md:min-h-11')}>Go to Home</Link>}>{error}</Told>
      : error ? <Told title={error === SLOW ? 'This year is not here yet' : 'This year could not be read'} action={<Btn onClick={retry} className="max-md:min-h-11">Retry</Btn>}>{error}</Told>
      : <div aria-busy="true" className="flex flex-1 flex-col gap-6 pt-6"><p role="status" className="sr-only">Loading the year…</p><Skeleton className="h-9 w-[46ch] max-w-full" /><Skeleton className="min-h-[240px] flex-1" /></div>}
    {A && <footer className="flex items-center justify-between gap-4 pt-4">
      <Btn aria-disabled={at === 0} onClick={() => go(at - 1)} className={cx('max-md:min-w-24', at === 0 && 'cursor-default! opacity-40')}>Previous</Btn>
      <span className="text-note tabular-nums text-dim">{at + 1} of {SLIDES.length}</span>
      <Btn aria-disabled={at === SLIDES.length - 1} onClick={() => go(at + 1)} className={cx('max-md:min-w-24', at === SLIDES.length - 1 && 'cursor-default! opacity-40')}>Next</Btn>
    </footer>}
  </div>;
}

/** How far one has come. Each piece opens its slide; on a phone they are too narrow for a finger and only show it. */
const Progress = ({ at, go }: { at: number; go: (to: number) => void }) => <>
  <nav aria-label="Slides" className="flex gap-1.5 max-md:hidden">{SLIDES.map(([id, name], i) => <button key={id} onClick={() => go(i)} aria-label={`${i + 1} of ${SLIDES.length}: ${name}`} title={name} aria-current={i === at ? 'step' : undefined} className="group flex h-6 min-w-0 flex-1 items-center">
    <i className={cx('h-[3px] w-full rounded-full', i <= at ? 'bg-ink' : 'bg-line group-hover:bg-dim')} /></button>)}</nav>
  <div aria-hidden="true" className="flex gap-1 py-2 md:hidden">{SLIDES.map(([id], i) => <i key={id} className={cx('h-[3px] flex-1 rounded-full', i <= at ? 'bg-ink' : 'bg-line')} />)}</div></>;

/** One finding: the sentence, the picture of it, and how it was worked out. The first two keep their room, so that the picture stays where it is from one slide to the next. */
function Page({ A, id }: { A: YearAnswer; id: Slide }) {
  const slide = A.slides.find(s => s.id === id), List = LISTS[id];
  return <section aria-label={nameOf(id)} className="flex flex-1 flex-col pt-5 max-md:pt-2">
    <div aria-live="polite" className={cx(slide && 'min-h-[84px] max-md:min-h-[132px]')}>{slide
      ? <h2 className={cx('m-0 max-w-[58ch] text-pretty font-serif text-title max-md:text-[22px] max-md:leading-[30px]', slide.missing ? 'text-text' : 'text-ink')}>{slide.missing || <Say of={slide.say} as={as(A.year)} />}</h2>
      : <h2 className="sr-only">{nameOf(id)}</h2>}</div>
    <div className={cx('flex flex-col', slide && 'pt-5', STAGED.has(id) && 'flex-1')}>{STAGED.has(id) ? !(slide?.missing && id !== 'index') && <Stage id={id as Staged} A={A} /> : List && !slide?.missing && <List key={A.year} A={A} />}</div>
    {slide && <p className="m-0 min-h-10 max-w-[92ch] pt-4 text-note text-dim max-md:min-h-20">{slide.note}</p>}
  </section>;
}
const Told = ({ title, action, children }: { title: string; action: ReactNode; children: ReactNode }) => <section role="alert" className="grid flex-1 place-content-center justify-items-center gap-3 text-center">
  <h2 className="m-0 text-h2 text-ink">{title}</h2><p className="m-0 max-w-[60ch] text-body text-text">{children}</p>{action}</section>;

type Turns = { next: () => void; before: () => void; first: () => void; last: () => void };
/** Arrows and space turn the pages, Esc closes, and the full stop hides the amounts as it does everywhere. What is typed, a window that is open and a button that has the focus keep their keys; the piece of the slide that is open has no use for space, so there it goes on. */
function useKeys(turns: Turns) {
  const latest = useRef(turns);
  useEffect(() => { latest.current = turns; });
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented || typing(e.target) || document.querySelector('dialog[open]')) return;
      const { next, before, first, last } = latest.current, button = (e.target as Element).closest?.('button, a[href]');
      if (e.key === ' ' && button && !button.matches('[aria-current]')) return;
      const does = e.key === ' ' ? e.shiftKey ? before : next : e.shiftKey ? undefined : { ArrowRight: next, ArrowLeft: before, Home: first, End: last, Escape: close }[e.key] ?? (e.code === 'Period' && store.get('shortcuts', true) ? turnAmounts : undefined);
      if (does) { e.preventDefault(); does(); }
    };
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, []);
}
