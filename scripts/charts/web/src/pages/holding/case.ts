// What scripts/thesis says about one holding: its memo, that it needs none, or why neither is known; for one that was sold, what the journal kept.
import type { HoldingAnswer, JournalAnswer, KeptMemo, Memo, MemosAnswer } from '../../data/api';
import { useAnswer } from '../../data/client';
import { behind } from '../../data/names';

/** One of these. `kept` is the memo as the journal has it, and `on` the day it was put there. */
export type Case =
  | { is: 'waiting' }
  | { is: 'unread'; reason: string }
  | { is: 'unneeded' }
  | { is: 'memo'; memo: Memo; exitBy: string | null }
  | { is: 'sold'; kept?: KeptMemo; on?: string };

/** What the rule says, and since when that could not be read again. */
export function useCase(a: HoldingAnswer): { on: Case; late?: { error: string; at: number } } {
  const sold = !a.now, memos = useAnswer('/api/memos', sold ? null : {}), journal = useAnswer('/api/journal', sold ? {} : null), asked = sold ? journal : memos;
  return { on: caseOf(a, memos, journal), late: asked.data && asked.error ? { error: asked.error, at: asked.at } : undefined };
}

type Asked<T> = { data?: T; error: string };
function caseOf(a: HoldingAnswer, memos: Asked<MemosAnswer>, journal: Asked<JournalAnswer>): Case {
  if (!a.now) {
    if (journal.error && !journal.data) return { is: 'unread', reason: journal.error };
    if (!journal.data) return { is: 'waiting' };
    if (!journal.data.available) return { is: 'unread', reason: journal.data.reason };
    const entry = journal.data.entries.find(e => e.memo && [a.ticker, behind(a.ticker)].includes(e.ticker));      // newest first
    return { is: 'sold', kept: entry?.memo ?? undefined, on: entry?.date };
  }
  const all = memos.data;
  if (memos.error && !all) return { is: 'unread', reason: memos.error };
  if (!all) return { is: 'waiting' };
  if (!all.available) return { is: 'unread', reason: all.reason };
  const memo = all.memos.find(m => m.tickers.includes(a.ticker));
  return memo ? { is: 'memo', memo, exitBy: all.exit_by } : { is: 'unneeded' };
}
