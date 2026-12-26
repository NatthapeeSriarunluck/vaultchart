// How a number of shares, or an amount beside its currency, is written.
import { afterEach, expect, test, vi } from 'vitest';
import { DOTS, amount, formats, grouped, hideAmounts, write } from '../../src/figures/format';

afterEach(() => hideAmounts(false));

test('it keeps its decimals at any size, so that 3,055.75 units are not 3,056', () => {
  expect([3055.75, 2150.5, 905.25, 1000, 0.00845].map(v => amount(v, 6))).toEqual(['3,055.75', '2,150.5', '905.25', '1,000', '0.00845']);
  expect([1234.56789, 0.123456].map(v => amount(v))).toEqual(['1,234.5679', '0.1235']);
});

test('it is dots while amounts are hidden', () => {
  hideAmounts(true);
  expect(amount(3055.75)).toBe(DOTS);
});

test('every number is written as the browser itself writes it, also a tiny, a huge, a negative or no real one', () => {
  for (const v of [0, -0, 0.005, 1.005, 2.675, -1234.565, 999.995, 1e-9, 123456789.125, 1e15, 1e21, NaN, Infinity])
    for (const [least, most] of [[0, 0], [1, 1], [2, 2], [4, 4], [0, 4], [0, 6], [2, 4]] as const)
      expect(grouped(v, least, most)).toBe(v.toLocaleString('en-US', { minimumFractionDigits: least, maximumFractionDigits: most }));
});

test('a format is made once, not for each number', () => {
  write(1, 'pct', 'THB');
  const slow = vi.spyOn(Number.prototype, 'toLocaleString'), make = vi.spyOn(Intl, 'NumberFormat');
  try {
    for (let v = 0; v < 50; v++) write(v / 7, 'pct', 'THB');
    expect([slow.mock.calls.length, make.mock.calls.length]).toEqual([0, 0]);
  } finally { slow.mockRestore(); make.mockRestore(); }
});

test('an amount in short takes the next unit when it rounds up to it', () => {
  expect([999, 999.6, 999_400, 999_600, 1_000_000, 999_600_000].map(v => formats('USD').compact(v))).toEqual(['$999', '$1.0K', '$999K', '$1.0M', '$1.0M', '$1.0B']);
});
