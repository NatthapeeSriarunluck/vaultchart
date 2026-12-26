// The mark of a verdict (docs/vaultchart/spec.md, 7.2). Its shape tells it apart as well as its colour, and its word is there for a screen reader.
import type { ReactNode } from 'react';
import { cx } from './cx';

const DIAMOND = <path d="M6 .5 11.5 6 6 11.5.5 6z" />;
const MARKS: Record<'sell' | 'exit' | 'review' | 'buy' | 'due', [word: string, colour: string, shape: ReactNode]> = {
  sell: ['Sell', 'text-fired', DIAMOND],
  exit: ['Exit', 'text-fired', DIAMOND],
  review: ['Review', 'text-due', <path d="M6 1 11.6 11H.4z" />],
  buy: ['Buy', 'text-ink', <circle cx="6" cy="6" r="4.75" />],
  due: ['Due', 'text-due', <circle cx="6" cy="6" r="4" fill="none" stroke="currentColor" strokeWidth="1.75" />],
};
export type Marked = keyof typeof MARKS;
export function Mark({ of, className }: { of: Marked; className?: string }) {
  const [word, colour, shape] = MARKS[of];
  return <span className={cx('relative flex-none', colour, className)}><svg viewBox="0 0 12 12" aria-hidden="true" className="inline-block h-3 w-3 fill-current">{shape}</svg><span className="sr-only">{word}</span></span>;
}
