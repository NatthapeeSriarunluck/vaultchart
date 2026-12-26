// The lists of the watchlist: what a change does to them, what is refused and in which words, and how their quotes are asked for.
import { expect, test } from 'vitest';
import { store } from '../../src/data/store';
import { AS_HELD, HOLDINGS, MAIN, added, changeList, holdingOf, namesOf, notAdded, notNamed, putBack, renamed, sharesOf, without } from '../../src/pages/markets/lists';
import { batches } from '../../src/pages/markets/quotes';

const HELD = ['AAPL', 'AAPL80.BK', 'DEMOEQ.BKFUND', 'KO', 'META80.BK', 'PTT.BK'], LISTS = { Chips: ['NVDA', 'AMD'], Banks: ['V'], Later: [] };

test('the shares behind what is held stand there once, and a fund has none', () => {
  expect(sharesOf(HELD)).toEqual(['AAPL', 'KO', 'META', 'PTT.BK']);
  expect(sharesOf([])).toEqual([]);
});

test('a row leads to the holding of its own ticker, and otherwise to the receipt of it that is held', () => {
  expect(holdingOf('AAPL', HELD)).toBe('AAPL');
  expect(holdingOf('AAPL80.BK', HELD)).toBe('AAPL80.BK');
  expect(holdingOf('META', HELD)).toBe('META80.BK');
  expect(holdingOf('NVDA', HELD)).toBeUndefined();
});

test('a symbol that cannot be added is refused in words', () => {
  expect(notAdded('NFLX', ['KO'])).toBeUndefined();
  for (const symbol of ['BRK-B', 'EURUSD=X', '^GSPC', 'PTT.BK']) expect(notAdded(symbol, []), symbol).toBeUndefined();
  expect(notAdded('', [])).toMatch(/^Type a symbol first/);
  for (const symbol of ['AA PL', 'A,B', '<B>', 'A'.repeat(25)]) expect(notAdded(symbol, []), symbol).toContain(`“${symbol}” is no symbol.`);
  expect(notAdded('AAPL80.BK', ['AAPL80.BK'])).toBe('AAPL80 is in this list already.');
});

test('a name that is empty or taken is refused in words, and a list may keep its own', () => {
  const names = namesOf(LISTS);
  expect(names).toEqual([HOLDINGS, AS_HELD, MAIN, 'Chips', 'Banks', 'Later']);
  expect(notNamed('Cars', names)).toBeUndefined();
  expect(notNamed('', names)).toBe('Give the list a name first.');
  for (const name of [HOLDINGS, MAIN, 'Chips']) expect(notNamed(name, names)).toBe(`There is a list “${name}” already.`);
  expect(notNamed('Chips', names, 'Chips')).toBeUndefined();
  expect(notNamed('Banks', names, 'Chips')).toContain('already');
});

test('another name leaves the symbols and the order of the lists, and never takes the place of another list', () => {
  expect(Object.entries(renamed(LISTS, 'Chips', 'Semis'))).toEqual([['Semis', ['NVDA', 'AMD']], ['Banks', ['V']], ['Later', []]]);
  expect(renamed(LISTS, 'Chips', 'Banks')).toEqual(LISTS);
  expect(renamed(LISTS, 'Gone', 'Semis')).toEqual(LISTS);
});

test('a new list is empty under any name, also one that every object has, and does not empty a list that is there', () => {
  for (const name of ['Cars', 'constructor', '__proto__']) expect(Object.entries(added(LISTS, name)).at(-1)).toEqual([name, []]);
  expect(added(LISTS, 'Chips')).toEqual(LISTS);
});

test('a list that is deleted leaves the others, and goes back to its place', () => {
  const left = without(LISTS, 'Banks');
  expect(Object.keys(left)).toEqual(['Chips', 'Later']);
  expect(putBack(Object.entries(left), ['Banks', ['V']], 1)).toEqual(Object.entries(LISTS));
  expect(Object.keys(LISTS), 'the one before is as it was').toEqual(['Chips', 'Banks', 'Later']);
});

test('a change to a list that is no longer there changes nothing, and says so', () => {
  store.set('lists', LISTS);
  expect(changeList('Banks', now => [...now, 'KO'])).toBe(true);
  expect(changeList('Gone', now => [...now, 'KO'])).toBe(false);
  expect(changeList('toString', now => [...now, 'KO']), 'no name of an object is a list').toBe(false);
  expect(store.get('lists', {})).toEqual({ ...LISTS, Banks: ['V', 'KO'] });
  expect(changeList(MAIN, () => ['KO']), 'the one that is always there').toBe(true);
  expect(store.get('watch', [])).toEqual(['KO']);
});

test('quotes are asked for in parts that the server answers whole, and none is left out', () => {
  const many = Array.from({ length: 145 }, (_, i) => 'S' + i);
  expect(batches(many).map(b => b.length)).toEqual([60, 60, 25]);
  expect(batches(many).flat()).toEqual(many);
  expect(batches(many.slice(0, 60))).toHaveLength(1);
  expect(batches([])).toEqual([]);
});
