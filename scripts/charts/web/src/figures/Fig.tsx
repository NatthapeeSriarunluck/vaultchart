// One figure on the screen, with the marks the browser tests read (docs/vaultchart/spec.md, 11.3): which figure it is, the server's
// value as it came, and what it is a figure of. The value is never worked out here.
import { useScope } from '../data/scope';
import type { Currency, Figure } from '../data/api';
import { SOON } from '../data/saved';
import { cx, tone } from '../ds/cx';
import { DOTS, TONED, write, type Style } from './format';

/** What sets this copy of a figure apart. Period and method are needed only where the figure itself does not carry them. */
export type At = { row?: string; view?: string; period?: string; method?: string; bench?: string; part?: string };
export type Measure = 'money' | 'shares' | 'price' | 'return' | 'ratio';
type Value = Figure | null | undefined;

export const mark = (id: string, kind: Measure, raw: number | null | undefined, at: At = {}) => ({
  'data-fig': id, 'data-kind': kind, 'data-raw': raw == null ? '' : String(raw),
  'data-row': at.row, 'data-view': at.view, 'data-period': at.period, 'data-method': at.method, 'data-bench': at.bench, 'data-part': at.part,
});
const MONEY: ReadonlySet<Style> = new Set<Style>(['money', 'money2', 'compact', 'gain', 'gains', 'size', 'charge']);
const measure = (as: Style, method?: string): Measure => as === 'shares' || as === 'price' ? as : MONEY.has(as) ? 'money' : method ? 'return' : 'ratio';
/** The marks of a Figure, for an element that draws it. */
export const marks = (id: string, v: NonNullable<Value>, as: Style, at: At = {}) => {
  const all = { ...at, period: at.period ?? v.period, method: at.method ?? v.method };
  return mark(id, measure(as, all.method), v.value, all);
};
/** A figure as plain text, for a tooltip or a file. */
export const say = (v: Value, as: Style, base: Currency) => v?.value == null ? '—' : write(v.value, as, base);
/** The sign of the currency at 0.6 of the size of the number. The text stays the same. */
const smaller = (text: string) => { const i = text.search(/[฿$]/); return i < 0 ? text : <>{text.slice(0, i)}<span className="text-[.6em] leading-none">{text[i]}</span>{text.slice(i + 1)}</>; };

/** `worded`: the reason of a dash stands beside it in words, so there is no tooltip. `small`: the sign of the currency is smaller. */
export function Fig({ id, v, as, toned = TONED.has(as), small, worded, className, ...at }: { id: string; v: Value; as: Style; toned?: boolean; small?: boolean; worded?: boolean; className?: string } & At) {
  const { base } = useScope();
  if (!v) return null;
  const why = v.withheld ?? v.missing, text = say(v, as, base);
  if (why === SOON) return <span data-soon={id} title={SOON} className={cx('vc-soon', className)}>—</span>;      // a place and no figure, so without the marks of one
  return <span {...marks(id, v, as, at)} title={worded ? undefined : why} className={cx(v.value == null ? cx(!worded && 'cursor-help', 'text-dim') : v.estimate ? 'vc-est' : toned && text !== DOTS && tone(v.value), className)}>{small ? smaller(text) : text}</span>;
}
/** A price, or a charge in that currency, with the currency it is in. */
export const Price = ({ id, v, ccy, as = 'price', ...at }: { id: string; v: Value; ccy: string; as?: 'price' | 'charge' } & At) => v ? <span><Fig id={id} v={v} as={as} {...at} />{v.value != null && <span className="ml-1 text-[12px] text-dim">{ccy}</span>}</span> : null;
