// The candle chart in words, as a screen reader says it.
import { expect, test } from 'vitest';
import type { View } from '../../src/candle/engine.js';
import { inWords } from '../../src/pages/markets/chart/words';

const VIEW: View = {
  symbol: 'AAPL80.BK', name: 'Apple Inc.', interval: '1d', currency: 'THB', from: '3 Dec 2025', to: '19 May 2026', last: { at: '19 May 2026', price: '28.75', by: '0.13', pct: -0.0045 },
  high: { at: '21 Jan 2026', price: '29.10' }, low: { at: '2 Apr 2026', price: '23.40' }, cost: { price: '23.20', pct: 0.2392 }, bought: 3, sold: 1, indicators: ['Vol 20', 'SMA 50', 'RSI 14'],
};

test('it names the symbol, the bars, the last price and its change, the highest and the lowest, the cost, the trades and the indicators', () => {
  expect(inWords(VIEW)).toBe('AAPL80, Apple Inc.: daily bars from 3 Dec 2025 to 19 May 2026. The last price, of 19 May 2026, is 28.75 THB, 0.13 (0.45%) lower than the bar before. '
    + 'In view the highest price is 29.10 on 21 Jan 2026, and the lowest 23.40 on 2 Apr 2026. Your average cost is 23.20 THB; the last price is 23.92% above it. Your trades in view: 3 purchases and 1 sale. Indicators: Vol 20, SMA 50 and RSI 14.');
});

test('it says nothing of what there is not', () => {
  const words = inWords({ ...VIEW, name: '', interval: '1M', last: { ...VIEW.last, by: '', pct: null }, cost: null, bought: 0, sold: 0, indicators: [] });
  expect(words).toBe('AAPL80: monthly bars from Dec 2025 to May 2026. The last price, in May 2026, is 28.75 THB. In view the highest price is 29.10 in Jan 2026, and the lowest 23.40 in Apr 2026. No indicators.');
});

test('a bar of a week is named by the day on which it begins, as the day of its price is not known', () => {
  const words = inWords({ ...VIEW, interval: '1w', from: '1 Dec 2025', to: '18 May 2026', last: { ...VIEW.last, at: '18 May 2026' }, high: { at: '19 Jan 2026', price: '29.10' }, low: { at: '30 Mar 2026', price: '23.40' } });
  expect(words).toContain('weekly bars from the week of 1 Dec 2025 to the week of 18 May 2026. The last price, in the week of 18 May 2026, is 28.75 THB');
  expect(words).toContain('In view the highest price is 29.10 in the week of 19 Jan 2026, and the lowest 23.40 in the week of 30 Mar 2026.');
});

test('a bar of an hour has its time', () => {
  const words = inWords({ ...VIEW, interval: '1h', last: { ...VIEW.last, at: '19 May 2026 15:30' } });
  expect(words).toContain('The last price, of 19 May 2026 15:30, is 28.75 THB');
});

test('a price that did not move is neither higher nor lower, and one at the cost is the same', () => {
  const words = inWords({ ...VIEW, last: { ...VIEW.last, pct: 0 }, cost: { price: '28.75', pct: 0 }, bought: 0, sold: 2 });
  expect(words).toContain('is 28.75 THB, the same as the bar before.');
  expect(words).toContain('the last price is the same.');
  expect(words).toContain('Your trades in view: 2 sales.');
});
