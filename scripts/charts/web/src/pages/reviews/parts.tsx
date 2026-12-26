// What the three pages under Reviews share: their column, the heading of a part, an answer that is not here or is old, and the words for one memo.
import { useId, useMemo, type ReactNode } from 'react';
import { TOTAL } from '../../app/routes';
import type { Figure, Memo, ReviewsAnswer } from '../../data/api';
import { useAnswer } from '../../data/client';
import { ScopeContext, useScope } from '../../data/scope';
import { Mark } from '../../ds/Mark';
import { Popover } from '../../ds/Popover';
import { cx } from '../../ds/cx';
import { BreakerMark, QUESTIONS, QuestionMark, VERDICTS } from '../holding/marks';
import { Failed, Late } from '../late';

export { PAGE, SPACED } from '../../ds/Section';
export { Failed, Late };

export function Part({ title, scope, children }: { title: string; scope?: ReactNode; children: ReactNode }) {
  const id = useId();
  return <section aria-labelledby={id}>
    <header className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><h2 id={id} className="m-0 font-serif text-h2 text-ink">{title}</h2>{scope && <span className="text-note text-dim">{scope}</span>}</header>
    {children}
  </section>;
}

/** What /api/reviews says. Its amounts keep the currency they came in until the next ones are here, and they are always those of the Total. */
export function Reviewed({ waiting, children }: { waiting: ReactNode; children: (R: ReviewsAnswer) => ReactNode }) {
  const { base, basis } = useScope(), { data: R, error, at } = useAnswer('/api/reviews', { base, basis }), shown = R?.base ?? base;
  const scope = useMemo(() => ({ base: shown, basis, p: TOTAL }), [shown, basis]);
  if (!R) return error ? <Failed error={error} /> : <div aria-busy="true" className="contents">{waiting}</div>;
  return <ScopeContext value={scope}>{error && <Late error={error} at={at} />}{children(R)}</ScopeContext>;
}

/** Names as a sentence has them. `last`: the word before the last one. */
export const together = (names: string[], last: 'and' | 'or') => [names.slice(0, -1).join(', '), ...names.slice(-1)].filter(Boolean).join(` ${last} `);

// ----- tables -----
/** The heading of some of the rows. J and K pass over it (app/shortcuts.ts). */
export const Heading = ({ across, children }: { across: number; children: ReactNode }) => <tr className="max-md:block"><th scope="colgroup" colSpan={across} className="px-3 pb-1.5 pt-5 text-left text-label text-dim uppercase max-md:block max-md:px-0">{children}</th></tr>;
/** A figure, or a dash that says why there is none. */
export const OrWhy = ({ v, children }: { v: Figure; children: ReactNode }) => v.value == null ? <Popover label="Why there is no figure" content={v.withheld ?? v.missing} className="relative z-1 max-md:-my-3">{children}</Popover> : children;

// ----- what a memo says -----
const POINT = 'relative z-1';      // over the link that covers a card
/** Nothing of its entry could be read, so that there is no memo is not known either. */
export const unknown = (memo: Memo) => memo.unsure && !memo.written;
export const NotKnown = () => <span className="text-dim">not known</span>;
export function Verdict({ memo }: { memo: Memo }) {
  const v = memo.verdict;
  return <Popover label="Why" content={<>{memo.reason}{v && memo.unsure && <span className="mt-1.5 block">Part of its memo could not be read, so there may be more to say.</span>}</>} className={cx(POINT, 'whitespace-nowrap')}><span className="inline-flex items-baseline gap-2 text-ink">{v && v !== 'hold' && <span aria-hidden="true"><Mark of={v} /></span>}{v ? VERDICTS[v] : 'Not known'}</span></Popover>;
}
export const Questions = ({ memo }: { memo: Memo }) => unknown(memo) ? <NotKnown /> : <Popover label="The five questions" className={POINT} content={<ul className="m-0 grid list-none gap-2 p-0">
  {memo.questions.map(q => <li key={q.id} className="flex items-baseline gap-2.5"><QuestionMark answered={q.answered} /><span className={cx(q.answered && 'text-ink')}>{QUESTIONS[q.id]}</span></li>)}</ul>}>
  <span className="inline-flex items-center gap-1">{memo.questions.map(q => <QuestionMark key={q.id} answered={q.answered} />)}</span></Popover>;
const PART = 'Not all of its breakers could be read.';
export const Breakers = ({ memo }: { memo: Memo }) => unknown(memo) ? <NotKnown /> : !memo.breakers.length ? memo.unsure && memo.verdict ? <NotKnown /> : <span className="text-dim">none</span> : <Popover label="Its breakers" className={POINT} content={<ul className="m-0 grid list-none gap-2.5 p-0">
  {memo.breakers.map((b, i) => <li key={i} className="grid grid-cols-[72px_1fr] gap-x-2"><BreakerMark state={b.state} worded /><span className="text-ink">{b.name}<small className="block text-[12px]/4 text-dim">{b.rule}</small></span></li>)}{memo.unsure && memo.verdict && <li className="text-text">{PART}</li>}</ul>}>
  <span className="inline-flex flex-wrap items-center gap-1.5">{memo.breakers.map((b, i) => <BreakerMark key={i} state={b.state} />)}</span></Popover>;
