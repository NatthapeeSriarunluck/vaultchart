// The lanes of the decisions: their names, the word for one entry, and its mark. The mark is the one the app has for that thing elsewhere, and in ink where it is no warning.
import type { ReactNode } from 'react';
import { TradeMark } from '../../charts/Crosshair';
import { BreakerMark } from '../holding/marks';
import type { Lane } from './decisions.logic';

const drawn = (shape: ReactNode) => <svg viewBox="0 0 12 12" className="inline-block h-3 w-3 fill-none stroke-ink align-middle" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{shape}</svg>;
const LANES: Record<Lane, { many: string; one: string; mark: ReactNode }> = {
  buy: { many: 'Purchases', one: 'Purchase', mark: <TradeMark action="BUY" /> },
  sale: { many: 'Sales', one: 'Sale', mark: <TradeMark action="SELL" /> },
  memo_written: { many: 'Memo written', one: 'Memo written', mark: drawn(<path d="M2.5 1h7v10h-7zM4.75 4h2.5M4.75 6.5h2.5" />) },
  memo_reviewed: { many: 'Memo reviewed', one: 'Memo reviewed', mark: drawn(<path d="M2.5 1h7v10h-7zM4.4 6.2 5.6 7.4 7.8 4.6" />) },
  breaker_fired: { many: 'Breaker fired', one: 'Breaker fired', mark: <BreakerMark state="fired" /> },
  acted: { many: 'Acted', one: 'Acted', mark: drawn(<path d="m2 6.5 2.75 2.75L10 3.5" />) },
  review: { many: 'Review of everything', one: 'Review', mark: drawn(<circle cx="6" cy="6" r="4.25" />) },
};
/** From the ledger, and from the journal. */
export const TRADED: Lane[] = ['buy', 'sale'], WRITTEN: Lane[] = ['memo_written', 'memo_reviewed', 'breaker_fired', 'acted', 'review'];
export const laneName = (lane: Lane, n = 2) => LANES[lane][n === 1 ? 'one' : 'many'];
/** Its word stands beside it. */
export const LaneMark = ({ lane }: { lane: Lane }) => <span aria-hidden="true" className="inline-flex w-3.5 flex-none items-center justify-center self-center">{LANES[lane].mark}</span>;
/** Beside a purchase of a company that no memo was written or reviewed for in the 90 days before it. */
export const NoMemo = () => <svg viewBox="0 0 12 12" aria-hidden="true" className="inline-block h-2.5 w-2.5 flex-none text-due"><circle cx="6" cy="6" r="4" fill="none" stroke="currentColor" strokeWidth="1.75" /></svg>;
