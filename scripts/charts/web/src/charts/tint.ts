// Five strengths of the colours for up and down, for a map or a grid (docs/vaultchart/spec.md, 7.2). `scripts/charts/palette.py` checks that text can be read on each.
import type { CSSProperties } from 'react';

/** How much of the colour each strength has, in hundredths. */
export const STRENGTHS = [12, 22, 32, 42, 52];
const LEAST = 0.01, STEPS = [1, 2, 5, 10], NOTHING = 0.0005;      // a percentage below NOTHING is written as 0.0%
/** Where the scale ends: at 1, 2 or 5 with noughts, and past every value, so that no two that differ much look the same. */
export function reach(values: (number | null | undefined)[]): number {
  const most = Math.max(LEAST, ...values.map(v => Math.abs(v ?? 0))), size = 10 ** Math.floor(Math.log10(most) + 1e-9);
  return STEPS.find(n => n * size >= most * (1 - 1e-9))! * size;
}
/** From -5 to 5. The steps grow with the square, as most values are small beside the largest. */
export function strength(v: number | null | undefined, top: number): number {
  if (v == null || Math.abs(v) < NOTHING) return 0;
  return Math.sign(v) * Math.min(STRENGTHS.length, Math.max(1, Math.ceil(STRENGTHS.length * Math.sqrt(Math.abs(v) / top) - 1e-9)));
}
/** What a tile or a cell wears. `data-tint` says it to the tests. */
export const tint = (step: number): { style: CSSProperties; 'data-tint'?: 'up' | 'down' } => step ? {
  'data-tint': step > 0 ? 'up' : 'down', style: { background: `color-mix(in srgb, var(--color-${step > 0 ? 'up' : 'down'}) ${STRENGTHS[Math.abs(step) - 1]}%, var(--color-panel))` } } : { style: { background: 'var(--color-raised)' } };
