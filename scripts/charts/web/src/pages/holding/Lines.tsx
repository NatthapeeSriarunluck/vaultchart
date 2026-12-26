// How the blocks about what the owner has set their figures: a few in a row, and lists with a name on the left and its figure on the right.
// They follow the width of the block and not that of the window: beside a page of 1440 px the panel has 590 px.
import { useId, type ReactNode } from 'react';
import type { Basis, Figure } from '../../data/api';
import { marks } from '../../figures/Fig';
import { amount } from '../../figures/format';
import { useFull } from './Block';

/** How the cost of the shares that were sold is counted. */
export const BASIS: Record<Basis, string> = { average: 'average cost', fifo: 'first in, first out' };
export const reason = (v: Figure) => v.withheld ?? v.missing;

/** Up to three of ds/Figure in a row. In a narrow block the third has a line of its own. */
export const Row3 = ({ children }: { children: ReactNode }) => <div className="@container">
  <div className="grid grid-cols-2 gap-x-5 @min-[480px]:grid-cols-3 @min-[480px]:gap-x-8 @max-[480px]:[&>:nth-child(3)]:col-span-2 @max-[480px]:[&>:nth-child(3)]:mt-5">{children}</div></div>;

/** Two lists beside each other, or under each other in a narrow block. */
export const Lists = ({ children }: { children: ReactNode }) => <div className="@container mt-7"><div className="grid gap-x-10 gap-y-7 @min-[520px]:grid-cols-2">{children}</div></div>;
export function List({ title, children }: { title: string; children: ReactNode }) {
  const id = useId(), H = useFull() ? 'h3' : 'h4';
  return <div className="min-w-0"><H id={id} className="m-0 pb-2 text-label text-dim uppercase">{title}</H><dl aria-labelledby={id} className="m-0">{children}</dl></div>;
}
/** `note`: what the name alone does not say of the figure. */
export const Line = ({ name, note, children }: { name: string; note?: string; children: ReactNode }) => <div className="flex items-baseline justify-between gap-5 border-t border-line py-2">
  <dt className="min-w-0 text-note text-text">{name}{note && <span className="block text-[12px]/4 text-dim">{note}</span>}</dt><dd className="m-0 whitespace-nowrap text-right text-table text-ink">{children}</dd></div>;

/** A number of shares with as many decimals as the list of trades gives it: those of a coin are small. */
export const Shares = ({ id, v, row, part }: { id: string; v: Figure; row: string; part?: string }) => <span {...marks(id, v, 'shares', { row, part })}>{v.value == null ? '—' : amount(v.value, 6)}</span>;
