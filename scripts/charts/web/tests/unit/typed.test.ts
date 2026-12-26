// The Sheet's own rows on the page of the transactions: what of them may be read while amounts are hidden, and what a search finds.
import { expect, test } from 'vitest';
import type { TradeRow } from '../../src/data/api';
import { finds, other, typed, wordsOf } from '../../src/pages/ledger/typed';

const DOTS = '•••••', SHEET = { Date: '2026-05-18', Ticker: 'AAPL', Action: 'Buy', Shares: '1.3', Price: '283.51', Commission: '1.28', Currency: 'USD', Broker: 'Webull', Time: '14:05:33', Note: 'for 12,121 baht' };
const row = (is: Partial<TradeRow>): TradeRow => ({ id: 'x', date: '2026-05-18', ticker: 'AAPL', action: 'BUY', currency: 'USD', broker: 'Webull', shares: null, price: null, fee: null, amount: { value: 1 }, realized: null, inferred: false, sheet: { row: 42, cells: SHEET }, ...is });
const said = (cells: Record<string, string>, hidden: boolean, traded = true) => Object.fromEntries(Object.entries(cells).map(([column, text]) => [column, typed(column, text, hidden, traded)]));

test('every cell stands there as it was typed', () => expect(said(SHEET, false)).toEqual(SHEET));

test('while amounts are hidden, shares, commission and the note are dots, and the price of a purchase stays', () => {
  expect(said(SHEET, true)).toEqual({ ...SHEET, Shares: DOTS, Commission: DOTS, Note: DOTS });
});

test('the price of a row of cash is an amount', () => {
  expect(said({ Action: 'Deposit', Price: '1325.6', Currency: 'USD' }, true, false)).toEqual({ Action: 'Deposit', Price: DOTS, Currency: 'USD' });
});

test('an amount that was typed in the wrong column is hidden there as well, and so is a column that the app does not know', () => {
  for (const [column, text] of [['Date', '81250.75'], ['Date', '12.75'], ['Ticker', '12.75'], ['Ticker', '310'], ['Ticker', '81,250 THB'], ['Ticker', '1500 THB'], ['Action', '310.5'], ['Currency', '1200'], ['Broker', 'Dime 500'], ['Time', '1405'], ['Total', '9.99'], ['Paid', 'yes']])
    expect.soft(typed(column, text, true, true), `${column}: ${text}`).toBe(DOTS);
});

test('what can only be a day, a time, a ticker or a word stays', () => {
  for (const [column, text] of [['Date', '2026-05-18'], ['Date', '18/05/2026'], ['Date', '18 May 2026'], ['Ticker', 'AAPL80.BK'], ['Ticker', 'BTC-USD'], ['Ticker', '0700.HK'], ['Ticker', 'demoeq.bkfund'], ['Action', 'Transfer'], ['Currency', 'THB'], ['Broker', 'Dime'], ['Time', '9:05']])
    expect.soft(typed(column, text, true, false), `${column}: ${text}`).toBe(text);
});

test('the cells that have no column of their own stand together, in the order of the Sheet', () => {
  expect(other(SHEET)).toEqual([['Time', '14:05:33'], ['Note', 'for 12,121 baht']]);
  expect(other({ Date: '2026-05-18' })).toEqual([]);
});

test('a search finds what the row says, in any order and in small letters', () => {
  const words = wordsOf(row({}), false, false);
  for (const find of ['aapl', '2026-05-18', '18 may 2026', 'buy webull', 'webull aapl', ' AAPL ']) expect.soft(finds(words, find), find).toBe(true);
  for (const find of ['ko', 'aapl sell', '283.51', '14:05']) expect.soft(finds(words, find), find).toBe(false);
  expect(finds(words, '')).toBe(true);
});

test('beside the Sheet it finds what was typed as well, but no amount that is hidden', () => {
  for (const find of ['row 42', '283.51', '12,121', '14:05']) expect.soft(finds(wordsOf(row({}), true, false), find), find).toBe(true);
  for (const find of ['12,121', '1.28']) expect.soft(finds(wordsOf(row({}), true, true), find), `${find}, hidden`).toBe(false);
});

test('a row without a ticker is found as cash, and one that the app worked out by those words', () => {
  const words = wordsOf(row({ ticker: '', action: 'WITHDRAW', broker: '', inferred: true, sheet: null }), true, false);
  for (const find of ['cash', 'withdrawal', 'worked out']) expect.soft(finds(words, find), find).toBe(true);
});
