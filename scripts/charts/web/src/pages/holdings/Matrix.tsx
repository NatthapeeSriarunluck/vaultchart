// How the holdings move together: the correlation of their daily moves, each pair with its value (docs/vaultchart/spec.md, 8.5).
import type { CSSProperties } from 'react';
import type { Correlation } from '../../data/api';
import { useScope } from '../../data/scope';
import { Figure } from '../../ds/Figure';
import { Section } from '../../ds/Section';
import { PINNED, Strip } from '../../ds/Strip';
import { mark } from '../../figures/Fig';
import { dated, write } from '../../figures/format';
import { cx } from '../../ds/cx';

const TITLE = 'How your holdings move together', MOST = 52;      // the strongest tint, in hundredths of its colour, as the strongest of charts/tint.ts
/** One colour for the same way and one for the opposite way, neither of them that of a gain or a loss, and as strong for 0.40 as for −0.40. */
const tint = (v: number): CSSProperties => ({ background: `color-mix(in srgb, var(--color-${v < 0 ? 'c2' : 'c1'}) ${Math.round(Math.min(1, Math.abs(v)) * MOST)}%, var(--color-panel))` });

export function Matrix({ c }: { c: Correlation | null }) {
  const { base } = useScope();
  if (!c) return <Section title={TITLE}><p className="m-0 text-body text-text">This needs at least two holdings with most of a year of prices.</p></Section>;
  return <Section title={TITLE} scope={`daily moves on ${c.days} shared days, ${dated(c.from)} to ${dated(c.to)}`}>
    <div className="@container"><div className="grid gap-x-12 gap-y-6 @min-[900px]:grid-cols-[minmax(0,1fr)_260px]">
      <Strip name={TITLE}><table aria-label={TITLE} className="w-full border-separate border-spacing-0.5 text-table">
        <thead><tr><td className={PINNED} />{c.labels.map(l => <th key={l} scope="col" className="min-w-16 px-1 pb-1 text-center text-[12px] font-medium text-dim">{l}</th>)}</tr></thead>
        <tbody>{c.matrix.map((line, a) => <tr key={c.labels[a]}><th scope="row" className={cx('w-24 pr-3 text-left text-[12px] font-medium whitespace-nowrap text-text', PINNED)}>{c.labels[a]}</th>
          {line.map((v, b) => a === b ? <td key={b} className="h-10"><span className="sr-only">itself</span></td>
            : <td key={b} {...mark('F247', 'ratio', v, { row: c.labels[a], view: c.labels[b] })} style={tint(v)} className="h-10 rounded-[3px] text-center text-ink">{write(v, 'ratio', base)}</td>)}</tr>)}</tbody>
      </table></Strip>
      <div className="grid content-start gap-y-4"><div className="grid"><Figure id="F248" label="The average pair" v={{ value: c.average }} as="ratio" size="l" /></div>
        <p className="m-0 max-w-[60ch] text-note text-dim">1.00 is two holdings that rise and fall together, 0 two that have nothing to do with each other, and below 0 two that tend to go opposite ways. The lower the average, the more they offset each other. It covers the ten largest holdings that have most of a year of prices. A Thai DR is measured on its own price, which trades at other hours than the US share, and a company held both ways on the larger of the two.</p></div>
    </div></div>
  </Section>;
}
