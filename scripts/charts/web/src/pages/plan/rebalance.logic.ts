// What the page says of a plan the server has worked out: which trades there are, and the words when there are none. No sums.
import type { Currency, PlanRow, RebalanceAnswer } from '../../data/api';
import { shortName } from '../../data/names';

/** The name under which the server knows the share of the Total to keep in cash. */
export const CASH = 'Cash';
/** Percentages by the name of the company, as they were typed. */
export type Targets = Record<string, number>;

/** Under this an amount is written as nought. */
const LEAST: Record<Currency, number> = { THB: 0.5, USD: 0.005 }, LEVEL = 0.0005;
export const counts = (v: number | null, base: Currency) => v !== null && Math.abs(v) >= LEAST[base];
export const trades = ({ rows, base }: RebalanceAnswer) => rows.filter(r => counts(r.trade.value, base));
/** Why no trade is needed, or possible. */
export const idle = ({ rows, cash }: RebalanceAnswer) => rows.every(r => Math.abs(r.gap.value ?? 0) < LEVEL) ? 'Nothing to do. Every holding is at its target.'
  : `Nothing to buy. ${cash ? 'There is no more cash than what is to be kept.' : 'There is no new money to buy with.'}`;

/** What every share is taken of. */
export function takenOf({ cash, new_money }: RebalanceAnswer) {
  const parts = ['the holdings', ...(cash ? ['the cash'] : []), ...(new_money.value ? ['the new money'] : [])];
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
}
/** The same share for every company. What was typed for the cash stays, as the server has left room for it. */
export const equalled = (equal: Targets, targets: Targets): Targets => CASH in targets ? { ...equal, [CASH]: targets[CASH] } : equal;
/** The holding that the row of a company opens. */
export const listingOf = ({ id, listings }: PlanRow) => (listings.find(l => l.ticker === id) ?? listings[0]).ticker;
/** Whether it is held in one way only, and under its own name: then its shares need no line of their own that says of what they are. A Thai receipt is counted in units of its own. */
export const heldAsNamed = ({ id, listings }: PlanRow) => listings.length === 1 && shortName(listings[0].ticker) === shortName(id);
