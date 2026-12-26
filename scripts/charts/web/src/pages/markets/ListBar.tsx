// Over the watchlist: which list is open, a new one, another name, an end to it, and a symbol for it. What was typed and cannot be taken is said in words, and stays to be put right.
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { getJSON } from '../../data/json';
import { shortName } from '../../data/names';
import { Btn } from '../../ds/Button';
import { AS_HELD, HOLDINGS, MAIN, changeList, changeLists, namesOf, notAdded, notNamed, putBack, renamed, useUnsaved, without, type Lists } from './lists';

/** What has just been done or could not be done, and how to undo it. */
export type Said = { text: string; undo?: () => void } | undefined;
const LONGEST = 24, FIELD = 'h-8 min-w-0 rounded-control border border-line bg-bg px-2 text-[13px] text-ink max-md:h-11 max-md:flex-1 max-md:text-[16px]', FORM = 'flex min-w-0 gap-2 max-md:w-full';
/** Whether the server has a quote of it; nothing when it could not be asked. */
const known = async (symbol: string) => { try { return !!(await getJSON('/api/watch?symbols=' + encodeURIComponent(symbol)) as Record<string, unknown>)[symbol]; } catch { return undefined; } };

export function ListBar({ list, lists, symbols, open, say }: { list: string; lists: Lists; symbols: readonly string[]; open: (list: string) => void; say: (said: Said) => void }) {
  const [form, setForm] = useState<'new' | 'name'>(), select = useRef<HTMLSelectElement>(null), names = namesOf(lists), filled = list === HOLDINGS || list === AS_HELD, own = !filled && list !== MAIN, unsaved = useUnsaved();
  const done = () => { setForm(undefined); say(undefined); select.current?.focus(); };
  const name = (to: string) => {
    const why = notNamed(to, names, form === 'name' ? list : undefined);
    if (why) return say({ text: why });
    if (form === 'new') changeLists(now => ({ ...now, [to]: now[to] ?? [] })); else changeLists(now => renamed(now, list, to));
    open(to); done();
  };
  const remove = () => {
    const at = Object.keys(lists).indexOf(list);
    changeLists(now => without(now, list)); open(HOLDINGS); select.current?.focus();
    say({ text: `The list “${list}” was deleted.`, undo: () => { changeLists(now => list in now ? now : Object.fromEntries(putBack(Object.entries(now), [list, symbols], at))); open(list); } });
  };
  return <div className="flex flex-wrap items-center gap-2">
    <select ref={select} aria-label="List" value={list} onChange={e => { setForm(undefined); say(undefined); open(e.target.value); }} className={`${FIELD} max-w-60 font-medium max-md:max-w-none`}>{names.map(n => <option key={n}>{n}</option>)}</select>
    {form ? <Typed key={form} label="List name" start={form === 'name' ? list : ''} act={form === 'new' ? 'Create' : 'Save'} onDone={text => name(text.trim())} autoFocus className="w-44"><Btn type="button" onClick={done}>Cancel</Btn></Typed> : <>
      <Btn onClick={() => { say(undefined); setForm('new'); }} title="Make a new list">+ New list</Btn>
      {own && <><Btn onClick={() => { say(undefined); setForm('name'); }} title="Give this list another name">Rename</Btn><Btn onClick={remove} title="Delete this list">Delete list</Btn></>}</>}
    {!filled && <Add key={list} list={list} symbols={symbols} say={say} />}
    {unsaved && <p role="alert" className="m-0 w-full text-note text-ink"><i aria-hidden="true" className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-due align-[.12em]" />{unsaved}</p>}
  </div>;
}

/** A field with its button. It is emptied by who takes what was typed. */
function Typed({ label, hint = label, start = '', act, onDone, autoFocus, className, children }: { label: string; hint?: string; start?: string; act: string; onDone: (text: string) => void | Promise<boolean>; autoFocus?: boolean; className: string; children?: ReactNode }) {
  const [text, setText] = useState(start), [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => { e.preventDefault(); if (busy) return; setBusy(true); if (await onDone(text)) setText(''); setBusy(false); };
  return <form className={FORM} onSubmit={submit}><input value={text} onChange={e => setText(e.target.value)} aria-label={label} placeholder={hint} maxLength={LONGEST} autoFocus={autoFocus} autoComplete="off" className={`${FIELD} ${className}`} /><Btn type="submit" aria-disabled={busy}>{act}</Btn>{children}</form>;
}

function Add({ list, symbols, say }: { list: string; symbols: readonly string[]; say: (said: Said) => void }) {
  const add = async (text: string) => {
    const symbol = text.trim().toUpperCase(), why = notAdded(symbol, symbols), is = why ? false : await known(symbol);
    if (is === false) { say({ text: why ?? `No price was found for “${symbol}”, so it was not added. Is it written as Yahoo Finance writes it?` }); return false; }
    if (!changeList(list, now => now.includes(symbol) ? now : [...now, symbol])) { say({ text: `The list “${list}” is no longer there, so ${shortName(symbol)} was not added.` }); return false; }
    say({ text: is ? `${shortName(symbol)} was added.` : `${shortName(symbol)} was added. Whether there is a price of it could not be checked just now.` });
    return true;
  };
  return <div className="ml-auto max-md:w-full"><Typed label="Add symbol" hint="Add symbol, e.g. NFLX" act="Add stock" onDone={add} className="w-48 uppercase placeholder:normal-case" /></div>;
}
