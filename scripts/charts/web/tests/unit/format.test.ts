// How a number of shares, or an amount beside its currency, is written.
import { afterEach, expect, test } from 'vitest';
import { DOTS, amount, formats, hideAmounts } from '../../src/figures/format';

afterEach(() => hideAmounts(false));

test('it keeps its decimals at any size, so that 3,055.75 units are not 3,056', () => {
  expect([3055.75, 2150.5, 905.25, 1000, 0.00845].map(v => amount(v, 6))).toEqual(['3,055.75', '2,150.5', '905.25', '1,000', '0.00845']);
  expect([1234.56789, 0.123456].map(v => amount(v))).toEqual(['1,234.5679', '0.1235']);
});

test('it is dots while amounts are hidden', () => {
  hideAmounts(true);
  expect(amount(3055.75)).toBe(DOTS);
});

test('an amount in short takes the next unit when it rounds up to it', () => {
  expect([999, 999.6, 999_400, 999_600, 1_000_000, 999_600_000].map(v => formats('USD').compact(v))).toEqual(['$999', '$1.0K', '$999K', '$1.0M', '$1.0M', '$1.0B']);
});
