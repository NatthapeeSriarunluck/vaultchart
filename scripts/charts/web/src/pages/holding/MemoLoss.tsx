// What a holding below its cost has to be told beside the rule, where one looks for a reason to sell (docs/vaultchart/spec.md, 8.3).
import { cx } from '../../ds/cx';
import type { PartProps } from './Holding';

/** Nothing when it is not below its cost, when a breaker has fired, or when that is not known: without a price its value stands at the owner's last trade. */
export function MemoLoss({ a: { now }, on, className }: PartProps & { className?: string }) {
  if (!now || now.price_date == null || (now.unrealized.amount.value ?? 0) >= 0 || (on.is !== 'unneeded' && on.is !== 'memo')) return null;
  const memo = on.is === 'memo' ? on.memo : undefined, breakers = memo?.breakers ?? [];
  // Of an entry with a mistake in it the breakers that can be read may not be all. When only a close is missing they are all there.
  if (memo?.unsure && !(memo.verdict === null && breakers.length) || breakers.some(b => b.state === 'fired')) return null;
  const { price, avg_cost } = now, lower = price.value == null || avg_cost.value == null || price.value < avg_cost.value;      // otherwise the loss is all from the currency
  return <p className={cx('m-0 text-body text-pretty text-ink', className)}>{lower ? 'The price is below your cost.' : 'It is worth less than it cost, because of the currency.'} {breakers.length > 0 && 'No breaker has fired. '}A lower price alone is not a reason to sell.</p>;
}
