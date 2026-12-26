// The search of the chart page: another symbol, by its name or as it is typed. A letter typed anywhere on the page begins it.
import { useEffect, useId, useRef, useState } from 'react';
import * as E from '../../../candle/engine.js';
import { SYMBOL } from '../../../app/routes';
import { getJSON } from '../../../data/json';
import type { Found } from '../../../data/search';
import { Logo } from '../../../ds/Logo';
import { cx } from '../../../ds/cx';
import { FIELD, chart, useEngine } from './engine';

const REST = 180;      // ms without typing before the server is asked
const FLOAT = 'absolute left-0 top-full z-30 mt-1.5 rounded-card border border-line bg-panel shadow-float max-md:fixed max-md:inset-x-3 max-md:top-auto max-md:w-auto';
/** A symbol for sure, as the name of a company has only letters. Anything else may be a name typed in one word. */
const known = (symbol: string) => /[^A-Z]/.test(symbol) || E.state.watch.includes(symbol) || E.state.holdings.positions.some(p => p.symbol === symbol);

export function Search() {
  useEngine();
  const [text, setText] = useState(''), [answer, setAnswer] = useState<{ q: string; found: Found[]; failed?: boolean }>({ q: '', found: [] }), [sel, setSel] = useState(0), [open, setOpen] = useState(false);
  const id = useId(), input = useRef<HTMLInputElement>(null), entered = useRef(''), [again, setAgain] = useState(0), q = text.trim();
  // What the text before this one found stays on show until the new answer is there, but the keys do not choose from it.
  const rows = q ? answer.found : [], found = answer.q === q ? rows : [], name = !SYMBOL.test(q.toUpperCase()), listed = open && rows.length > 0;
  useEffect(() => { if (E.ui.focusSearch) { setText(''); input.current?.focus(); } }, [E.ui.focusSearch]);
  useEffect(() => {
    if (!q) return setAnswer({ q, found: [] });
    let live = true;
    const land = (found: Found[], failed?: boolean) => {
      if (!live) return;
      setAnswer({ q, found, failed }); setSel(0);
      if (entered.current === q && (found.length || !name)) pick((found.find(r => r.symbol === q.toUpperCase()) ?? found[0])?.symbol ?? q.toUpperCase());
    };
    const timer = setTimeout(() => getJSON('/api/search?q=' + encodeURIComponent(q)).then(found => land(found), () => land([], true)), REST);
    return () => { live = false; clearTimeout(timer); };
  }, [q, again]);      // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (symbol: string) => { if (SYMBOL.test(symbol)) chart(symbol); setText(''); setOpen(false); input.current?.blur(); };
  const enter = () => {
    if (open && found[sel]) pick(found[sel].symbol);
    else if (!q || (!name && (answer.q === q || entered.current === q || known(q.toUpperCase())))) pick(q.toUpperCase());
    else { entered.current = q; if (answer.q === q && answer.failed) setAgain(again + 1); }      // a name, or a word that may be one, waits for its answer
  };
  return (
    <div className="relative max-md:min-w-16 max-md:flex-1">
      <input ref={input} value={text} role="combobox" aria-label="Search symbol" aria-autocomplete="list" aria-expanded={listed} aria-controls={id} aria-activedescendant={listed && found[sel] ? `${id}${sel}` : undefined}
        placeholder="Search symbol or company" autoComplete="off" spellCheck={false} className={cx(FIELD, 'w-60 px-2.5 placeholder-shown:text-ellipsis placeholder:text-dim max-md:w-full')}
        onChange={e => { entered.current = ''; setText(e.target.value); }} onBlur={() => { entered.current = ''; setOpen(false); }} onFocus={() => setOpen(true)}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') enter();
          else if (e.key === 'Escape') { setText(''); input.current?.blur(); }
          else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && found.length) { e.preventDefault(); setSel((sel + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length); }
        }} />
      {listed && (
        <ul id={id} role="listbox" aria-label="Symbols found" className={cx(FLOAT, 'w-[400px] list-none p-1')}>
          {rows.map((r, k) => (
            <li key={r.symbol} id={`${id}${k}`} role="option" aria-selected={r === found[sel]} onMouseDown={e => { e.preventDefault(); pick(r.symbol); }}
              className={cx('grid min-h-8 cursor-pointer grid-cols-[22px_84px_1fr_auto] items-center gap-2.5 rounded-control px-2 py-1.5 text-[13px] max-md:min-h-11', r === found[sel] && 'bg-raised')}>
              <span aria-hidden="true"><Logo symbol={r.symbol} /></span><b className="truncate font-semibold text-ink">{r.symbol}</b><span className="truncate text-text">{r.name}</span><span className="text-[12px] text-dim">{r.exchange}</span>
            </li>))}
        </ul>)}
      {open && q && name && answer.q === q && !rows.length && (
        <p role="status" className={cx(FLOAT, 'm-0 whitespace-nowrap px-3 py-2 text-[13px] text-dim')}>{answer.failed ? 'The search did not answer.' : `Nothing fits "${q}".`}</p>)}
    </div>
  );
}
