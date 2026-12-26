// A sentence of the server's with values in it (docs/vaultchart/spec.md, 7.9). The words come as they are; each value is a figure like any other, so amounts hide.
import { Fragment } from 'react';
import type { Sentence } from '../data/api';
import { Fig, type At } from '../figures/Fig';
import type { Style } from '../figures/format';

/** `as` says for each value, by its id in the sentence, which figure it is and how it is written. Set it in a paragraph of the finding's type: `font-serif text-title text-ink`. */
export const Say = ({ of, as }: { of: Sentence; as: Record<string, readonly [figure: string, style: Style, at?: At & { toned?: boolean }]> }) => <>{of.map((part, i) => {
  if ('text' in part) return <Fragment key={i}>{part.text}</Fragment>;
  if (!as[part.id]) throw new Error(`The sentence has a value "${part.id}", and nothing says how it is written`);
  const [figure, style, at] = as[part.id], v = part.figure, why = v.withheld ?? v.missing;
  return <Fragment key={i}><Fig id={figure} v={v} as={style} worded className="font-sans text-[.94em]" {...at} />{v.value == null ? why && ` (${why})` : v.estimate && ' est.'}</Fragment>;
})}</>;
