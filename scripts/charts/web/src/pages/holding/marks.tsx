// The words and the marks for what a memo says: its five questions and its breakers. Each mark has a shape of its own, so that no two differ only in colour.
import type { ReactNode } from 'react';
import type { BreakerState, Question, Verdict } from '../../data/api';
import { cx } from '../../ds/cx';

export const VERDICTS: Record<Verdict, string> = { sell: 'Sell', exit: 'Exit', review: 'Review', buy: 'Buy', hold: 'Hold' };
/** As wiki/playbook.md asks them, Part 1. */
export const QUESTIONS: Record<Question['id'], string> = {
  why: 'Why can’t rivals take the profits?', 'how long': 'How long will that stay true?', proof: 'What proves it today?', 'price misses': 'What do I see that the price does not?', 'wrong if': 'What would show me I am wrong?',
};
const STATES: Record<BreakerState, [word: string, colour: string, shape: ReactNode]> = {
  fired: ['Fired', 'text-fired', <path d="M6 .5 11.5 6 6 11.5.5 6z" fill="currentColor" />],
  watch: ['Watch', 'text-due', <path d="M6 1 11.6 11H.4z" fill="currentColor" />],
  ok: ['Clear', 'text-text', <circle cx="6" cy="6" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.5" />],
  no_reading: ['Not read', 'text-due', <circle cx="6" cy="6" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 2" />],
  draft: ['Draft', 'text-dim', <path d="M2 2h8v8H2z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 2" />],
};
/** `worded`: its word stands beside it, and is not only for a screen reader. */
export function BreakerMark({ state, worded, className }: { state: BreakerState; worded?: boolean; className?: string }) {
  const [word, colour, shape] = STATES[state];
  return <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap', className)}><svg viewBox="0 0 12 12" aria-hidden="true" className={cx('h-3 w-3 flex-none', colour)}>{shape}</svg><span className={worded ? 'text-ink' : 'sr-only'}>{word}</span></span>;
}
export const answer = (answered: boolean | null) => answered == null ? 'Not known' : answered ? 'Answered' : 'Not answered';
/** Answered: a tick. Not answered: a short line. Not known: a question mark. `worded`: its words stand beside it, so the mark is not read out as well. */
export const QuestionMark = ({ answered, worded }: { answered: boolean | null; worded?: boolean }) => <span className="inline-flex flex-none"><svg viewBox="0 0 12 12" aria-hidden="true" className={cx('h-3 w-3', answered ? 'text-ink' : answered == null ? 'text-due' : 'text-dim')}>
  {answered == null ? <path d="M3.75 4.25a2.25 2.25 0 1 1 3.4 1.93C6.35 6.65 6 7 6 7.75M6 10.5v.01" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    : answered ? <path d="m2 6.5 2.75 2.75L10 3.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" /> : <path d="M3 6h6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />}</svg>{!worded && <span className="sr-only">{answer(answered)}</span>}</span>;
