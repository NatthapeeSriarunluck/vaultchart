// Search (Ctrl K): the owner's holdings, any symbol, every page, and the things that can be done from anywhere.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAnswer } from '../data/client';
import { useFound, type Found } from '../data/search';
import { PERIOD_NAME, lookBack } from '../data/periods';
import type { Scope } from '../data/scope';
import type { HoldingPeriod } from '../data/api';
import { shortName } from '../data/names';
import { cx } from '../ds/cx';
import { currentTheme, setTheme } from '../ds/theme';
import { choose, pickPortfolio, visit } from './place';
import { PAGES, SECTIONS, SYMBOL, TOTAL, chartPath, holdingPath, periodsAt, sectionOf, yearPath, type Page } from './routes';
import { turnAmounts, useHidden } from './settings';

type Item = { id: string; group: string; name: string; note?: string; also?: string; run: () => void };
const MOST = 8;            // holdings shown at once

export function Palette({ page, choices, asked, sync, close }: { page?: Page; choices: string; asked: Scope; sync: () => void; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null), list = useRef<HTMLUListElement>(null), pressed = useRef<EventTarget>(null), [text, setText] = useState(''), [at, setAt] = useState<string>(), [hidden] = useHidden();
  const all = useMemo(() => ({ ...asked, p: TOTAL }), [asked]), { data: D, error: unread } = useAnswer('/api/portfolio', all);
  const q = text.trim(), answer = useFound(q), words = q.toLowerCase().split(/\s+/).filter(Boolean);
  useLayoutEffect(() => { const dialog = box.current!; dialog.showModal(); return () => dialog.close(); }, []);      // closed, not only taken away, so that the focus goes back
  useLayoutEffect(() => { if (at) list.current!.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [answer]);      // eslint-disable-line react-hooks/exhaustive-deps
  const found = answer?.q === q ? answer.found : [];          // what an earlier text found is not on offer for this one

  const fits = (i: Item) => words.every(w => `${i.group} ${i.name} ${i.note ?? ''} ${i.also ?? ''}`.toLowerCase().includes(w));
  const holdings = [...D?.holdings ?? [], ...D?.closed ?? []].map((r, i): Item => ({ id: 'h' + r.ticker, group: 'Holdings', name: shortName(r.ticker), note: [r.name, i >= (D?.holdings.length ?? 0) && 'sold'].filter(Boolean).join(' · '), run: () => visit(holdingPath(r.ticker)) }));
  const pages = PAGES.map((t): Item => ({ id: t.id, group: 'Pages', name: t.title, also: t.tab, note: sectionOf(t).name === t.title ? undefined : sectionOf(t).name, run: () => visit(t.path) }));
  // Without words only the latest year is offered; one that was named is found among them all.
  const last = D && +lookBack(D).year, reviews = D && last ? Array.from({ length: last - +D.first_trade.slice(0, 4) + 1 }, (_, i): Item => ({ id: `year${last - i}`, group: 'Pages', name: `Year in review ${last - i}`, run: () => visit(yearPath(String(last - i))) })) : [];
  const save = document.querySelectorAll<HTMLButtonElement>('main [data-export]'), act = (id: string, name: string, run: () => void, note?: string): Item => ({ id, group: 'Actions', name, note, run });
  const actions = [act('amounts', hidden ? 'Show amounts' : 'Hide amounts', turnAmounts), act('sheet', 'Read the Sheet again', sync), act('theme', 'Switch theme', () => setTheme(currentTheme() === 'light' ? 'dark' : 'light')),
    ...[...save].map((button, i) => act('csv' + i, button.dataset.export!, () => button.click(), 'spreadsheet file')),
    ...(D?.portfolios ?? []).map(line => act('p' + line.id, `Portfolio: ${line.id}`, () => pickPortfolio(line.id))),
    ...periodsAt(page, choices).map(r => act('r' + r, `Period: ${PERIOD_NAME[r as HoldingPeriod]}`, () => choose('r', r)))];
  const chart = (s: Found): Item => ({ id: 's' + s.symbol, group: 'Charts', name: s.symbol, note: [s.name, s.exchange].filter(Boolean).join(' · '), run: () => visit(chartPath(s.symbol)) });
  const typed = q.toUpperCase(), charts = q ? [...found, ...(SYMBOL.test(typed) && !found.some(s => s.symbol === typed) ? [{ symbol: typed, name: 'Open the chart of what you typed' }] : [])].map(chart) : [];
  // Without words: the pages and the actions. With words: what fits them, the holdings first.
  const named = (i: Item) => !!q && [i.name, i.also].some(name => name?.toLowerCase() === q.toLowerCase());      // its name in full: that page, whatever else is found
  const items = [...pages.filter(named), ...(q ? holdings.filter(fits).slice(0, MOST) : []), ...charts.slice(0, found.length), ...pages.filter(i => fits(i) && !named(i)), ...(q ? reviews : reviews.slice(0, 1)).filter(fits), ...actions.filter(fits), ...charts.slice(found.length)];
  const now = items.find(i => i.id === at) ?? items[0];       // the one reached with the arrows stays, whatever comes in above it
  // The browser tells of a closed window a moment later. A key pressed in that moment must already find it closed.
  const shut = () => { box.current!.close(); close(); };
  const go = (item: Item | undefined) => { if (item) { shut(); item.run(); } };
  const move = (by: number) => { const next = (items.indexOf(now) + by + items.length) % items.length; setAt(items[next].id); list.current?.querySelector(`[data-at="${next}"]`)?.scrollIntoView({ block: 'nearest' }); };

  return (
    <dialog ref={box} aria-label="Search" onClose={e => { if (!e.currentTarget.open) close(); }} onCancel={e => { e.preventDefault(); shut(); }} onMouseDown={e => { pressed.current = e.target; }} onClick={e => { if (e.target === box.current && pressed.current === box.current) shut(); }}
      className="mt-[12vh] w-[min(600px,calc(100vw-32px))] overflow-hidden max-md:m-0 max-md:mt-0 max-md:h-dvh max-md:max-h-none max-md:w-screen max-md:max-w-none max-md:rounded-none max-md:border-0">
      <div className="flex max-h-[70vh] flex-col max-md:h-full max-md:max-h-none">
        <div className="flex items-center gap-2 border-b border-line pl-1.5 pr-4">
          <input autoFocus role="combobox" aria-expanded aria-controls="found" aria-activedescendant={now && 'found-' + items.indexOf(now)} aria-label="Search holdings, symbols, pages and actions" placeholder="Holdings, symbols, pages, actions"
            value={text} onChange={e => { setText(e.target.value); setAt(undefined); list.current!.scrollTop = 0; }} autoComplete="off" spellCheck={false} className="h-13 min-w-0 flex-1 bg-transparent px-2.5 text-[15px] text-ink -outline-offset-2! outline-none placeholder:text-dim"
            onKeyDown={e => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (items.length) move(e.key === 'ArrowDown' ? 1 : -1); }
              else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (!e.repeat) go(now); }      // held on the button that opened it, Enter goes on in here
            }} />
          <button onClick={shut} className="rounded px-2 py-1 text-[12px] text-dim hover:text-text max-md:min-h-11">Close</button>
        </div>
        <ul ref={list} id="found" role="listbox" aria-label="Results" className="m-0 min-h-0 flex-1 list-none overflow-y-auto p-2">
          {items.map((item, i) => <li key={item.group + item.id} role="presentation">
            {item.group !== items[i - 1]?.group && <div role="presentation" className="px-2.5 pb-1 pt-2.5 text-[12px] font-medium text-dim">{item.group}</div>}
            <div id={'found-' + i} data-at={i} role="option" aria-selected={item === now} onClick={() => go(item)} onMouseMove={() => { if (item !== now) setAt(item.id); }}
              className={cx('flex min-h-9 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-[13.5px] max-md:min-h-11', item === now ? 'bg-raised text-ink' : 'text-text')}>
              <span className="flex-none font-medium">{item.name}</span>{item.note && <span className={cx('truncate text-[12.5px]', item === now ? 'text-text' : 'text-dim')}>{item.note}</span>}</div></li>)}
        </ul>
        {!items.length && <p className="m-0 px-5 pb-6 text-[13px] text-dim">{answer?.q !== q || (!D && !unread) ? 'Searching…' : answer.failed ? `The search did not answer. ${D ? 'Holdings, pages' : 'Pages'} and actions are still found.` : `Nothing fits "${q}".`}</p>}
        {!D && unread && q && <p className="m-0 px-5 pb-6 text-[13px] text-dim">Your holdings could not be read, so they are not searched.</p>}
      </div>
    </dialog>
  );
}

// ----- the list under "?" -----
const KEYS: [keys: string, does: string][] = [
  ['Ctrl K', 'Search holdings, symbols, pages and actions'], ...SECTIONS.map((s): [string, string] => [`G then ${s.key.slice(3)}`, s.name]), ['[  ]', 'Previous and next tab'], ['1 to 7', 'Period, in the order shown'],
  ['J  K', 'Next and previous row of the main table, or the next holding while one is open'], ['Enter', 'Open the holding in that row'], ['Shift Enter', 'Open it as a page'], ['/', 'Search in the page\'s table'], ['.', 'Hide or show amounts'], ['?', 'This list'], ['Esc', 'Close what is open'],
];
export const Keys = () => <>
  <dl className="m-0 grid grid-cols-[auto_1fr] items-baseline gap-x-5 gap-y-2 text-[13px]">{KEYS.map(([keys, does]) => <div key={keys} className="contents"><dt><kbd className="whitespace-nowrap rounded bg-raised px-1.5 py-0.5 font-sans text-[12px] font-semibold text-ink">{keys}</kbd></dt><dd className="m-0 text-dim">{does}</dd></div>)}</dl>
  <p className="mb-0 mt-4 text-[12px] leading-normal text-dim">Single keys do nothing while you type, on the chart page, or when they are turned off.</p>
</>;
