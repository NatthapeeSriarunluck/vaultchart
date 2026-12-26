// The last slide: the seven findings on one page, to keep as a picture (docs/vaultchart/spec.md, 8.6).
import { useLayoutEffect, useRef, useState } from 'react';
import type { YearAnswer } from '../../data/api';
import { YEAR } from '../../app/routes';
import { save } from '../../data/csv';
import { useScope } from '../../data/scope';
import { Btn } from '../../ds/Button';
import { DRAW, still } from '../../ds/Motion';
import { Say } from '../../ds/Say';
import { dated } from '../../figures/format';
import { picture } from './picture';
import { as, nameOf, plain, type Finding } from './words';

const HOW = 'Covers every portfolio. The return is the simple one, deposits excluded. The fall is time-weighted.';

export function Keep({ A }: { A: YearAnswer }) {
  const { base } = useScope(), [doing, setDoing] = useState(false), [failed, setFailed] = useState(false), rows = useRef<HTMLDListElement>(null);
  // The rows come to rest once, one a little after the other.
  useLayoutEffect(() => { if (!still()) [...rows.current!.children].forEach((el, i) => el.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { ...DRAW, delay: i * 30, fill: 'backwards' })); }, []);
  const text = (x: Finding) => x.missing || plain(x.say, A.year, base);
  const keep = async () => {
    if (doing) return;
    setDoing(true); setFailed(false);
    try { save(`year-in-review-${A.year}.png`, await picture({ title: `${YEAR.title} ${A.year}`, until: `${dated(A.start)} to ${dated(A.over ? A.end : A.as_of)}`, how: HOW, rows: A.slides.map(x => ({ name: nameOf(x.id), text: text(x) })) })); } catch { setFailed(true); }
    setDoing(false);
  };
  return <div>
    <dl ref={rows} className="m-0">{A.slides.map(x => <div key={x.id} className="grid grid-cols-[13rem_minmax(0,1fr)] gap-x-6 gap-y-1 border-t border-line py-3 last:border-b max-md:grid-cols-1">
      <dt className="text-note text-dim md:pt-0.5">{nameOf(x.id)}</dt><dd className="m-0 max-w-[76ch] text-pretty font-serif text-[17px] leading-6 text-ink">{x.missing || <Say of={x.say} as={as(A.year)} />}</dd></div>)}</dl>
    <p className="m-0 flex flex-wrap items-center gap-x-4 gap-y-2 pt-5"><Btn onClick={keep} aria-disabled={doing} className="max-md:min-h-11">Save as image</Btn>
      <span role="status" className="text-note text-dim">{failed ? 'This browser could not make the picture.' : HOW}</span></p>
  </div>;
}
