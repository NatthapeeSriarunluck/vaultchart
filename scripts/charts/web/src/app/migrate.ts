// Moves what the app kept in this browser before it was one app to where it is kept now, once (docs/vaultchart/spec.md, 5.4).
// The old values stay for one release. Drawings, watchlists, indicators and the chart's own settings keep their names and are not touched.
import type { Currency } from '../data/api';
import { store } from '../data/store';

const MOVED = 'moved';
const GROUPS: Record<string, string> = { all: 'Total', stocks: 'Stocks', etfs: 'ETFs & funds', bitcoin: 'Bitcoin' };
type Old = Record<string, unknown>;
const text = (v: unknown) => typeof v === 'string' ? v : undefined, number = (v: unknown) => typeof v === 'number' ? v : undefined;
const record = (v: unknown) => v && typeof v === 'object' && !Array.isArray(v) ? v : undefined;

/** The new names and their values. A value that is not there, or not of its kind, is left out. */
function moves(old: Old): Record<string, unknown> {
  const currency: Currency = old.pfBase === 'USD' ? 'USD' : 'THB';      // the amounts typed in belong to it
  return {
    currency: text(old.pfBase), costBasis: text(old.pfBasis),
    'last.portfolio': GROUPS[text(old.pfGroup) ?? ''],
    'last.period': text(old.pfRange),
    'last.benchmarks': Array.isArray(old.pfBench) ? old.pfBench.join(',') || 'none' : undefined,
    'last.allocation.by': text(old.pfAllocGroup),
    'last.home.bars': text(old.pfPeriod)?.toUpperCase(),                // it used to be kept in small letters
    'last.home.step': text(old.stSpan),
    'last.rebalance.buyOnly': typeof old.pfBuyOnly === 'boolean' ? old.pfBuyOnly : undefined,
    'targets.Total': record(old.pfTargets),
    [`goal.${currency}`]: record(old.pfGoal), [`newMoney.${currency}`]: number(old.pfNewMoney),
  };      // pfMethod stays behind: its default was money-weighted, and simple is the usual one now
}

export function migrate() {
  if (store.get(MOVED, 0)) return;
  let used = false;
  try { used = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).some(k => k?.startsWith('vc.')); } catch { /* this browser keeps nothing */ }
  const old: Old = Object.fromEntries(['pfBase', 'pfBasis', 'pfGroup', 'pfRange', 'pfBench', 'pfAllocGroup', 'pfPeriod', 'stSpan', 'pfBuyOnly', 'pfTargets', 'pfGoal', 'pfNewMoney'].map(k => [k, store.get<unknown>(k, undefined)]));
  const next = { ...moves(old), look: used ? 'light' : undefined };     // the theme of a new visitor is dark; it was light before
  for (const [key, value] of Object.entries(next)) if (value !== undefined && !store.has(key)) store.set(key, value);
  store.set(MOVED, 1);
}
