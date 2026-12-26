// The keyboard (docs/vaultchart/spec.md, 6.4). Keys go by their place on the keyboard, so they work under a Thai layout as well.
import { useEffect, useRef } from 'react';
import { store } from '../data/store';
import { choose, visit } from './place';
import { SECTIONS, periodsAt, sectionOf, type Page } from './routes';
import { turnAmounts } from './settings';

/** Every key, for the list under "?". */
export const KEYS: [keys: string, does: string][] = [
  ['Ctrl K', 'Search holdings, symbols, pages and actions'], ...SECTIONS.map((s): [string, string] => [`G then ${s.key.slice(3)}`, s.name]), ['[  ]', 'Previous and next tab'], ['1 to 7', 'Period, in the order shown'],
  ['J  K', 'Next and previous row of the main table, or the next holding while one is open'], ['Enter', 'Open the holding in that row'], ['Shift Enter', 'Open it as a page'], ['/', 'Search in the page\'s table'], ['.', 'Hide or show amounts'], ['?', 'This list'], ['Esc', 'Close what is open'],
];
const SOON = 1000;            // the second key after G comes within a second
export const typing = (at: EventTarget | null) => at instanceof HTMLElement && (at.isContentEditable || at.matches('input, select, textarea'));
export const busy = () => !!document.querySelector('dialog[open], [data-layer]');

/** Move the focus to the next or the previous row of the page's main table: its first one, unless another says it is. */
function walk(by: 1 | -1) {
  const table = document.querySelector<HTMLTableElement>('main [data-main] table') ?? document.querySelector<HTMLTableElement>('main table'), rows = [...table?.tBodies[0]?.rows ?? []].filter(row => !row.ariaHidden && !row.querySelector('th[scope=colgroup]'));       // not a gap (ds/inView.ts), nor the heading over some of the rows
  const now = rows.findIndex(row => row.contains(document.activeElement)), row = rows[now < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, now + by))];
  if (!row) return;
  row.tabIndex = -1;
  row.focus();
}

const SEEN = (el: Element) => el.getClientRects().length > 0;
/** The holdings on the page, in its order, with those that a gap in a long table stands for: those of its main table when the open one is among them. `named`: the ticker behind the name on a row. */
export function around(ticker: string, named: (name: string) => string | undefined): { before?: string; after?: string } {
  const main = document.querySelector('main'), table = main?.querySelector('[data-main] table') ?? main?.querySelector('table');
  const all = (box?: Element | null) => [...new Set([...box?.querySelectorAll<HTMLElement>('[data-holding], [data-holdings]') ?? []].filter(SEEN).flatMap(el => el.dataset.holding ?? el.dataset.holdings!.split(' ').filter(Boolean)).flatMap(name => named(name) ?? []))];
  const inside = all(table), list = inside.includes(ticker) ? inside : all(main), at = list.indexOf(ticker);
  return at < 0 ? { after: list[0] } : { before: list[at - 1], after: list[at + 1] };
}

/** `choices`: what the address of the page says, also while a holding lies over it. `open`: a holding by the name on its row, as a page of its own with `full`. `step`: the next holding or the one before, in place of the one that is open; nothing while none is. */
export type Actions = { page?: Page; choices: string; search: () => void; list: () => void; open: (name: string, full: boolean, at?: Element) => void; step?: (by: 1 | -1) => void };
export function useShortcuts(actions: Actions) {
  const latest = useRef(actions);
  useEffect(() => { latest.current = actions; });
  useEffect(() => {
    let g = -SOON, acted = '';            // when G was pressed, and the key that did something and may still be held down
    const press = (e: KeyboardEvent) => {
      const { page, search, list, open, step } = latest.current, does = (what: () => void) => { e.preventDefault(); acted = e.code; what(); };
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyK') return does(search);
      // Held down, only J and K go on. The others would open and close a window in turn, run through the tabs, or be typed into the field they lead to.
      if (e.repeat && e.code === acted && (typing(e.target) || (e.code !== 'KeyJ' && e.code !== 'KeyK'))) return e.preventDefault();
      if (e.repeat && e.code === 'Enter' && !typing(e.target)) return e.preventDefault();      // on a button the browser itself presses it again
      acted = '';
      // On the chart page every other key belongs to the chart, unless a holding lies over it.
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || page?.id === 'chart' && !step || typing(e.target) || busy() || !store.get('shortcuts', true)) return;
      if (e.shiftKey && e.code !== 'Slash' && e.code !== 'Enter') return;
      const second = performance.now() - g < SOON ? SECTIONS.find(s => s.key === e.code) : undefined, digit = e.code.match(/^Digit([1-7])$/)?.[1];
      g = e.code === 'KeyG' ? performance.now() : -SOON;
      if (second) return does(() => visit(second.pages[0].path));
      if (e.code === 'Slash') return e.shiftKey ? does(list) : does(() => document.querySelector<HTMLInputElement>('main [data-filter]')?.focus());
      if (e.code === 'Period') return does(turnAmounts);
      if (e.code === 'KeyJ' || e.code === 'KeyK') return does(() => (step ?? walk)(e.code === 'KeyJ' ? 1 : -1));
      if (e.code === 'Enter' && e.target instanceof HTMLTableRowElement) {
        const name = e.target.querySelector<HTMLElement>('[data-holding]')?.dataset.holding;
        return name && does(() => open(name, e.shiftKey, e.target as Element));
      }
      if (!page) return;
      const period = digit && periodsAt(page, latest.current.choices)[+digit - 1], tabs = sectionOf(page).pages, tab = tabs[tabs.indexOf(page) + (e.code === 'BracketRight' ? 1 : e.code === 'BracketLeft' ? -1 : 0)];
      if (period) return does(() => choose('r', period));
      if (tab && tab !== page) does(() => visit(tab.path));
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);
}
