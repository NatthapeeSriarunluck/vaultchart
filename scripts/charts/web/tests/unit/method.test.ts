// The Method page says what the server does (docs/vaultchart/spec.md, 8.5): every Action, broker and type it knows is named, every name it points to is explained, and its examples add up.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { GLOSSARY } from '../../src/pages/ledger/glossary';
import { notes } from '../../src/pages/ledger/notes';
import { FORMATS } from '../../src/pages/ledger/sheetFormats';

const python = (file: string) => readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
/** The words between quotes in what a name of the server is set to, up to `end`. */
const words = (file: string, name: string, end: string) => { const from = python(file).split(`${name} = `)[1]; return [...from.slice(0, from.indexOf(end)).matchAll(/"([^"]+)"/g)].map(m => m[1]); };
const terms = GLOSSARY.flatMap(group => group.terms), all = [...terms.map(term => ({ name: term.name, text: [term.text] })), ...notes('THB'), ...FORMATS];
const said = (names: string[]) => FORMATS.filter(f => !names.length || names.includes(f.name)).flatMap(f => [f.name, ...f.text, ...f.list ?? []]).join(' ');

test('every Action has a part with an example of itself, and every other spelling of one is named there', () => {
  const actions = ['BUY', 'SELL', ...words('holdings.py', 'CASH_ACTIONS', ')')], others = words('holdings.py', 'ALIASES', '}');
  expect(actions).toHaveLength(8);
  expect(others.length).toBeGreaterThan(10);
  const parts = FORMATS.filter(f => f.needs);
  expect(parts.map(f => f.name.toUpperCase()).sort()).toEqual([...actions].sort());
  for (const { name, columns, rows } of parts) for (const cells of rows!) expect([cells.length, cells[columns!.indexOf('Action')]]).toEqual([columns!.length, name]);
  for (let i = 0; i < others.length; i += 2) {
    const [other, action] = [others[i], others[i + 1]], part = parts.find(f => f.name.toUpperCase() === action)!;
    expect(part.text.join(' ').toUpperCase(), `${other} is read as ${action}`).toMatch(new RegExp(`\\b${other}\\b`));
  }
});

test('it names every broker and every type of the server, and the columns that it reads', () => {
  for (const broker of words('holdings.py', 'BROKERS', ')')) expect(said(['The columns']).toLowerCase()).toContain(broker);
  for (const type of words('portfolios.py', 'BY_TYPE', '\n')) expect(said(['The portfolios tab'])).toContain(type);
  const columns = new Set([...python('holdings.py').matchAll(/row\.get\("([A-Z][a-z]+)"/g)].map(m => m[1]));
  expect(columns.size).toBeGreaterThan(8);
  for (const column of columns) expect(said(['The columns'])).toContain(column);
});

test('it names every reason for which the server leaves out a row, and says of no row that it is listed nowhere', () => {
  const reasons = [...python('holdings.py').matchAll(/leave_out\((.+)\)$/gm)].map(m => m[1]), named = [/without a Ticker/, /an Action that is none/, /an empty Action/, /a Date that is missing/, /Shares, Price or Commission with anything but a number/, /without a number of Shares/, /Shares below zero/];
  expect(reasons).toHaveLength(6);      // the first of them says two things
  for (const name of named) expect(said(['Rows it does not understand'])).toMatch(name);
  expect(said([])).not.toMatch(/listed nowhere|passed over/);
});

test('it says how often the Sheet is read, and that the cash shares what is left of the targets', () => {
  const note = (name: string) => notes('THB').find(n => n.name === name)!.text.join(' ');
  expect(python('__main__.py')).toContain('SYNC_EVERY = 300 ');
  expect(note('Prices')).toContain('The Sheet is read at most every five minutes, or at once when you press “Read the Sheet again” at the top.');
  expect(note('Rebalance')).toContain('The companies without one, and the cash when nothing is typed for it, divide what is left');
});

test('every name between asterisks is a definition, a note or a row, also in the plural', () => {
  const names = new Set(all.map(entry => entry.name)), used = all.flatMap(({ text }) => text.join(' ').split('**').filter((_, i) => i % 2));
  expect(used.length).toBeGreaterThan(50);
  expect(used.filter(name => !names.has(name) && !names.has(name.replace(/s$/, '')))).toEqual([]);
});

test('the sums in the examples are right, and made of the cells beside them', () => {
  const sums = FORMATS.flatMap(({ text, rows }) => [...text.join(' ').matchAll(/here ([\d.,]+)(?: × ([\d.]+))?(?: ([+−]) ([\d.]+))? = ([\d.]+) USD/g)].map(m => ({ m, cells: rows![0] })));
  expect(sums).toHaveLength(4);
  for (const { m: [, a, b, sign, fee, sum], cells } of sums) {
    expect(Number(a) * Number(b ?? 1) + (sign === '−' ? -1 : 1) * Number(fee)).toBeCloseTo(Number(sum), 9);
    for (const part of [a, b, fee]) if (part) expect(cells).toContain(part);
  }
});
