// Which indexes, or any other symbols, stand beside the owner's return (docs/vaultchart/spec.md, 8.5). The first two are always on offer; others are added by search.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useChoice } from '../../app/place';
import { SYMBOL } from '../../app/routes';
import { useFound } from '../../data/search';
import { useScoped, type Portfolio } from '../../data/scope';
import { told } from '../../figures/format';
import { shortName } from '../../data/names';
import { ON, Btn, Seg } from '../../ds/Button';
import { Menu } from '../../ds/Menu';
import { cx } from '../../ds/cx';

const USUAL = ['SPY', 'QQQ'], MOST = 4, FULL = 'Four is the most that fit in one chart. Take one away first.';
/** `D`: the main answer, or once symbols were added the one that has them. `named`: what is shown and has figures in `D`, in the order chosen, with its name. 
 *  `bm`: how the series of the same symbols are asked for; nothing for the usual ones. `notice`: what has to be said about the choice. */
export function useIndexes(main: Portfolio) {
  const [asked, choose] = useChoice('bm'), [full, setFull] = useState(false), chosen = useMemo(() => asked === 'none' ? [] : asked.split(','), [asked]), more = chosen.filter(id => !USUAL.includes(id));
  const answer = useScoped('/api/portfolio', more.length ? { bm: chosen.slice(0, MOST).join() } : null), D = more.length && answer.data ? answer.data : main;
  const named = useMemo(() => chosen.flatMap(id => D.indexes.filter(i => i.id === id && known(D, id))), [chosen, D]);
  const waiting = more.length > 0 && answer.waiting, error = more.length && !answer.data ? answer.error : '', lost = waiting || error ? [] : chosen.filter(id => !known(D, id));
  const notice = error ? `The benchmarks you added could not be read (${told(error).replace(/\.$/, '')}), so they are left out.` : [lost.length > 0 && `There is no price history for ${lost.map(shortName).join(' and ')}.`, full && FULL].filter(Boolean).join(' ');
  const set = (ids: string[]) => { setFull(ids.length > MOST); if (ids.length <= MOST) choose(ids.join() || 'none'); };
  return { D, chosen, named, bm: more.length ? chosen.slice(0, MOST).join() : undefined, waiting, notice, set };
}
/** The server names what it was asked for also when it has no price for it: then it has no last session either. */
const known = (D: Portfolio, id: string) => D.same_money[id]?.session.value != null;
export type Indexes = ReturnType<typeof useIndexes>;

/** Under this width these controls have a line of their own, and the menu of the last button would reach past the left edge. It opens from the first button then. */
const FITS = 'md:max-[970px]:[&>div]:static md:max-[970px]:[&_[data-layer]]:left-0 md:max-[970px]:[&_[data-layer]]:right-auto';
export function Benchmarks({ main, I: { chosen, waiting, set } }: { main: Portfolio; I: Indexes }) {
  const box = useRef<HTMLDivElement>(null), more = chosen.filter(id => !USUAL.includes(id)), usual = main.indexes.filter(i => USUAL.includes(i.id)).map(i => [i.id, i.name] as const);
  // What is taken away had the focus, which goes to the button beside it.
  const drop = (id: string) => { set(chosen.filter(other => other !== id)); box.current!.querySelector<HTMLElement>('[aria-expanded]')!.focus(); };
  return <div ref={box} className={cx('relative flex flex-wrap items-center gap-1', FITS)}>
    <Seg label="Benchmarks" items={usual} value={chosen} onChange={id => set(chosen.includes(id) ? chosen.filter(other => other !== id) : [...USUAL.filter(other => other === id || chosen.includes(other)), ...more])} />
    {more.map(id => <button key={id} type="button" onClick={() => drop(id)} aria-label={`Take away ${shortName(id)}`} className={cx('min-h-7.5 whitespace-nowrap rounded-control px-2.5 text-[13px] font-medium max-md:min-h-11', ON)}>{shortName(id)}<span aria-hidden="true" className="ml-1.5">×</span></button>)}
    <Menu label="Add" name="Add a benchmark">{close => <Add full={chosen.length >= MOST} add={id => { set([...chosen.filter(other => other !== id), id]); close(); }} />}</Menu>
    <span role="status" className="ml-1 text-note text-dim">{waiting && 'Reading its prices'}</span>
  </div>;
}

function Add({ full, add }: { full: boolean; add: (id: string) => void }) {
  const [text, setText] = useState(''), [entered, setEntered] = useState(''), q = text.trim(), answer = useFound(q), typed = q.toUpperCase(), exact = (f: { symbol: string }) => Number(f.symbol === typed);
  const found = answer?.q === q ? [...answer.found].sort((a, b) => exact(b) - exact(a)) : [];      // Enter takes the first
  const all = [...found, ...(SYMBOL.test(typed) && !found.some(f => f.symbol === typed) && answer?.q === q ? [{ symbol: typed, name: 'as typed' }] : [])].filter(f => SYMBOL.test(f.symbol)).slice(0, 8);
  // Enter may come before the search has answered: then the first that it finds for the same text is added.
  useEffect(() => { if (entered && entered === q && all[0]) add(all[0].symbol); });
  if (full) return <p className="m-0 text-note text-text">{FULL}</p>;
  return <form className="grid gap-2" onSubmit={e => { e.preventDefault(); setEntered(q); }}>
    <label className="grid gap-1.5 text-note text-dim">Any share, fund, index or currency<input autoFocus value={text} onChange={e => setText(e.target.value)} autoComplete="off" spellCheck={false} placeholder="For example VT" className="h-9 rounded-control border border-line bg-bg px-2.5 text-[14px] text-ink max-md:h-11 max-md:text-[16px]" /></label>
    <div aria-live="polite" className="grid gap-0.5">{all.map(f => <button key={f.symbol} type="button" onClick={() => add(f.symbol)} className="flex min-h-9 items-center gap-3 rounded-control px-2 text-left text-note text-text hover:bg-raised max-md:min-h-11"><b className="flex-none font-medium text-ink">{f.symbol}</b><span className="truncate text-dim">{f.name}</span></button>)}
      {q && !all.length && <p className="m-0 px-2 text-note text-dim">{answer?.q !== q ? 'Searching…' : answer.failed ? 'The search did not answer.' : `Nothing fits "${q}".`}</p>}</div>
    <Btn type="submit" disabled={!q} className="justify-self-start disabled:opacity-40">Add</Btn></form>;
}
