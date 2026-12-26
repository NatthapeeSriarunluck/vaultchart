// A figure with its label over it and what it covers under it, and the two lines of a figure in a table (docs/vaultchart/spec.md, 7.5 and 7.6).
import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { Link } from '../app/place';
import type { Figure as Value } from '../data/api';
import { SOON } from '../data/saved';
import { useScope } from '../data/scope';
import { Fig, say, type At } from '../figures/Fig';
import { day, type Style } from '../figures/format';
import { cx } from './cx';
import { Swap } from './Motion';
import { Popover } from './Popover';
import { Skeleton } from './Skeleton';

type Shown = { id: string; v: Value | undefined; as: Style; toned?: boolean } & At;
const reason = (v?: Value) => v?.value == null && v?.missing !== SOON ? v?.withheld ?? v?.missing : undefined;
/** What has to be said of a value beside what it covers: that it is old, and that it is an estimate. */
const notes = (v?: Value): ReactNode[] => v?.value == null ? [] : [
  v.as_of && <span className="whitespace-nowrap"><i aria-hidden="true" className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-due align-[.12em]" />from {day(v.as_of)}</span>, v.estimate && 'est.'].filter(Boolean);
const joined = (parts: ReactNode[]) => parts.map((part, i) => <Fragment key={i}>{i > 0 && ' · '}{part}</Fragment>);

/** How wide a number is at most, in em of its own size: Geist's figures are 0.6 wide, and the sign of the currency is set at 0.6 of them. */
export const wide = (text: string) => [...text].reduce((sum, c) => sum + (/[,.]/.test(c) ? 0.22 : /[฿$•]/.test(c) ? 0.42 : /[%A-Z—]/.test(c) ? 0.92 : 0.62), 0);
/** The height of the line stays what it is. The figure is `--most`, or as large as fits (.vc-fit in index.css). */
const SIZE = {
  display: 'h-19 text-display [--most:var(--text-display)] max-md:h-14 max-md:leading-14 max-md:[--most:52px]',
  l: 'h-9.5 text-figure [--most:var(--text-figure)]',
  m: 'h-7 text-h2 font-normal [--most:var(--text-h2)]',
};

/** Give it a column of a grid or a line of its own: it takes the width there is. In a grid it takes three rows, for its label, its value and the
 *  words under it, so that the values of a row stand on one line also when a label takes two; the grid then has no gap between its rows. Without `v` it keeps its place until the answer is there.
 *  `detail` opens from the value, `to` is the page that explains it and is reached from the label. */
export function Figure({ id, label, v, as, scope, size = 'm', toned, detail, to, ...at }: Shown & { label: string; scope?: ReactNode; size?: keyof typeof SIZE; detail?: ReactNode | (() => ReactNode); to?: string }) {
  const { base, basis, p } = useScope(), why = reason(v), under = [...notes(v), scope].filter(Boolean);
  // It fades from one to the other when something else is chosen, and not when a new price comes in.
  const value = v && <Swap k={[base, basis, p, v.period, v.method, ...Object.values(at)].join()}><Fig id={id} v={v} as={as} toned={toned} small worded {...at} /></Swap>;
  return <div className="row-span-3 grid min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-subgrid">
    <div className="self-end text-label text-dim uppercase max-md:tracking-normal max-md:normal-case">{to ? <Link to={to} className="py-[5px] text-dim no-underline hover:text-acc max-md:pt-6.5 max-md:pb-1">{label}
      <svg viewBox="0 0 6 10" aria-hidden="true" className="mb-px ml-1.5 inline-block h-2 w-1.5 fill-none stroke-acc" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="m1 1 4 4-4 4" /></svg></Link> : label}</div>
    <div className={cx('vc-fit mt-1 whitespace-nowrap text-ink', SIZE[size])} style={{ '--n': wide(say(v, as, base)) } as CSSProperties}><div>
      {!v ? <Skeleton className="h-3/5 w-[4em] max-w-full" /> : detail ? <Popover label={label} content={detail}>{value}</Popover> : value}</div></div>
    <div>{why && <p className="m-0 mt-1 text-note text-text">{why}</p>}{under.length > 0 && <p className="m-0 mt-1 text-note text-dim">{joined(under)}</p>}</div>
  </div>;
}

/** In a cell there is no room for the reason of a dash, so the dash opens it. On a phone it is as high as a finger, but only the dash itself is lit, and not the name over it. */
function Cell({ v, unit, ...rest }: Shown & { unit?: string }) {
  const why = reason(v), drawn = <><Fig v={v} worded {...rest} />{unit && v?.value != null && <span className="ml-1 text-[12px] text-dim">{unit}</span>}</>;
  return why ? <Popover label="Why there is no figure" content={why} className="-my-0.5 max-md:-my-3 max-md:py-2.5 max-md:bg-clip-content">{drawn}</Popover> : drawn;
}
/** Two lines in a cell of a table: the amount, and under it its percentage or its value per share. The heading of the column names both. `unit`: the currency of a price. */
export function FigureCell({ top, under }: { top: Shown & { unit?: string }; under?: Shown & { unit?: string } }) {
  const more = [...notes(top.v), under?.v && <Cell toned={false} {...under} />].filter(Boolean);
  return <span className="inline-block text-right text-table text-ink"><Cell {...top} />{more.length > 0 && <span className="block text-[12px]/4 text-dim">{joined(more)}</span>}</span>;
}
