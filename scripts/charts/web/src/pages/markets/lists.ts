// The lists of the watchlist: which there are, what stands in each, and how one is changed (docs/vaultchart/spec.md, 8.5). The owner's own are kept in this browser
// and nowhere else, under `vc.watch` and `vc.lists`. A change is made to what is there at that moment, as another window or the chart may have changed it since.
import { SYMBOL } from '../../app/routes';
import { behind, shortName } from '../../data/names';
import { store, useKept, useSaved } from '../../data/store';

export type Lists = Readonly<Record<string, readonly string[]>>;
/** The first two are filled from the Sheet and cannot be changed here. The chart page shows the third as well. */
export const HOLDINGS = 'Holdings', AS_HELD = 'Holdings (as held)', MAIN = 'Watchlist';
const AT_FIRST: readonly string[] = ['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA', 'BTC-USD', 'EURUSD=X', 'GC=F'], NONE: Lists = {};

export const namesOf = (lists: Lists) => [HOLDINGS, AS_HELD, MAIN, ...Object.keys(lists)];
/** The share behind each holding, once: a Thai receipt gives the share it is a receipt of. A fund has none. */
export const sharesOf = (held: readonly string[]) => [...new Set(held.filter(ticker => !ticker.endsWith('.BKFUND')).map(behind))];
/** The holding that a row of those lists is about. */
export const holdingOf = (symbol: string, held: readonly string[]) => held.find(ticker => ticker === symbol) ?? held.find(ticker => behind(ticker) === symbol);

/** Why a symbol that was typed cannot be added, in words. Whether anyone knows it, the server says. */
export const notAdded = (symbol: string, list: readonly string[]) => !symbol ? 'Type a symbol first, such as NFLX.'
  : !SYMBOL.test(symbol) ? `“${symbol}” is no symbol. One has only letters, digits and . - = ^, such as BRK-B.`
  : list.includes(symbol) ? `${shortName(symbol)} is in this list already.` : undefined;
/** Why a list cannot have this name. `own`: the one it has now. */
export const notNamed = (name: string, names: readonly string[], own?: string) => !name ? 'Give the list a name first.' : name !== own && names.includes(name) ? `There is a list “${name}” already.` : undefined;

/** With an empty list of this name, unless there is one. */
export const added = (lists: Lists, name: string): Lists => Object.hasOwn(lists, name) ? lists : { ...lists, [name]: [] };
/** A name that is taken meanwhile changes nothing, or the list that has it would be gone. */
export const renamed = (lists: Lists, from: string, to: string): Lists => Object.hasOwn(lists, to) ? lists : Object.fromEntries(Object.entries(lists).map(([name, symbols]) => [name === from ? to : name, symbols]));
export const without = (lists: Lists, name: string): Lists => Object.fromEntries(Object.entries(lists).filter(([other]) => other !== name));
/** Puts back what was taken away, in the place it had. */
export const putBack = <T,>(all: readonly T[], one: T, at: number) => all.toSpliced(at, 0, one);

export function useLists() {
  const [watch] = useSaved('watch', AT_FIRST), [lists] = useSaved('lists', NONE);
  return { watch, lists };
}
/** What there is to say when the lists as they are now are not in the browser's storage. */
export const useUnsaved = () => useKept('watch', 'lists') ? undefined : 'Your lists could not be saved: this browser’s storage is full or blocked. The changes stay until you close or reload this window.';
export const changeLists = (edit: (now: Lists) => Lists) => store.set('lists', edit(store.get('lists', NONE)));
/** Whether there still is such a list: it may have been deleted or given another name meanwhile. Then nothing changes, or it would come back. */
export function changeList(name: string, edit: (now: readonly string[]) => readonly string[]) {
  const there = name === MAIN || Object.hasOwn(store.get('lists', NONE), name);
  if (name === MAIN) store.set('watch', edit(store.get('watch', AT_FIRST)));
  else if (there) changeLists(now => ({ ...now, [name]: edit(now[name]) }));
  return there;
}
