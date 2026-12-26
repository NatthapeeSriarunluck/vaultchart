import { expect, test } from 'vitest';
import { shortName } from '../../src/data/names';
import { cx, tone } from '../../src/ds/cx';

test('shortName drops the Thai market and fund endings', () => {
  expect(['AAPL80.BK', 'DEMOEQ.BKFUND', 'AAPL', 'BTC-USD'].map(shortName)).toEqual(['AAPL80', 'DEMOEQ', 'AAPL', 'BTC-USD']);
});

test('tone is up, down or nothing', () => {
  expect([0.5, -0.5, 0, 1e-12, null, undefined].map(tone)).toEqual(['up', 'down', '', '', '', '']);
});

test('cx joins only the class names that are there', () => {
  expect(cx('a', false, null, undefined, '', 'b')).toBe('a b');
});
