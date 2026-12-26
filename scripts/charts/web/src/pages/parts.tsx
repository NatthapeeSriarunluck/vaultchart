// Small pieces shared by the pages.
import type { ReactNode } from 'react';
import type { Figure, HoldingRow } from '../data/api';
import type { Portfolio } from '../data/scope';
import { downloadCsv } from '../data/csv';
import { Btn } from '../ds/Button';

/** What every page is given: the main answer, and on the page of one holding its ticker. */
export type PageProps = { D: Portfolio; symbol?: string };

/** One labelled line of a list of figures. */
export const Line = ({ name, children }: { name: ReactNode; children: ReactNode }) => <div className="flex items-baseline justify-between gap-4 border-b border-line/60 py-[7px] text-[13px] last:border-0">
  <span className="text-dim">{name}</span><b className="text-right font-semibold text-ink">{children}</b></div>;
/** For the details of a figure: in words, why one of these has no value. In the figure itself that is only a dash. A reason that several share is said once. */
export function Why({ of }: { of: [name: string, v: Figure | undefined][] }) {
  const reasons = new Map<string, string[]>();
  for (const [name, v] of of) if (v?.value === null) { const why = v.withheld ?? v.missing ?? ''; reasons.set(why, [...reasons.get(why) ?? [], name]); }
  return <>{[...reasons].map(([why, names]) => <p key={why} className="m-0 mb-2 text-note text-text">{names.join(' and ')}: {why}</p>)}</>;
}

type Cell = string | number | null | undefined;
export const Csv = ({ name, rows }: { name: string; rows: () => Cell[][] }) => <Btn data-export="Export this table" onClick={() => downloadCsv(name, rows())} title="Download as a spreadsheet file">Export CSV</Btn>;
/** The holdings, with the Total's cash as one more line. */
export type HeldRow = Pick<HoldingRow, 'ticker' | 'name' | 'currency' | 'value' | 'weight' | 'cost' | 'cost_share' | 'drift'> & Partial<HoldingRow>;
export const withCash = (D: Portfolio): HeldRow[] => D.cash && (D.cash.value.value ?? 0) > 0
  ? [{ ticker: 'Cash', name: `kept in ${D.cash.currencies}`, currency: D.base, value: D.cash.value, weight: D.cash.share, cost: D.cash.value, cost_share: D.cash.cost_share, drift: D.cash.drift }, ...D.holdings] : D.holdings;
