// What the candle chart shows, in words, from the figures of the engine (`ui.view` of candle/engine.js).
import type { View } from '../../../candle/engine.js';
import { shortName } from '../../../data/names';

const BARS: Record<string, string> = { '1m': '1-minute bars', '5m': '5-minute bars', '15m': '15-minute bars', '30m': '30-minute bars', '1h': 'hourly bars', '4h': '4-hour bars', '1d': 'daily bars', '1w': 'weekly bars', '1M': 'monthly bars' };
const share = (v: number) => `${Math.abs(v * 100).toFixed(2)}%`;
const count = (n: number, what: string) => n ? [`${n} ${what}${n === 1 ? '' : 's'}`] : [];
const all = (words: string[]) => words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

export function inWords({ symbol, name, interval, currency, from, to, last, high, low, cost, bought, sold, indicators }: View) {
  const than = last.pct == null ? '' : last.pct ? `, ${last.by} (${share(last.pct)}) ${last.pct > 0 ? 'higher' : 'lower'} than the bar before` : ', the same as the bar before';
  // On which day of a week or a month a price was is not known, so the bar itself is named, by its first day or by its month.
  const bar = (at: string) => interval === '1w' ? `the week of ${at}` : interval === '1M' ? at.replace(/^\d+ /, '') : at, when = (word: string, at: string) => `${bar(at) === at ? word : 'in'} ${bar(at)}`;
  const traded = [...count(bought, 'purchase'), ...count(sold, 'sale')];
  return [
    `${[shortName(symbol), name].filter(Boolean).join(', ')}: ${BARS[interval]} from ${bar(from)} to ${bar(to)}.`,
    `The last price, ${when('of', last.at)}, is ${last.price} ${currency}${than}.`,
    `In view the highest price is ${high.price} ${when('on', high.at)}, and the lowest ${low.price} ${when('on', low.at)}.`,
    cost && `Your average cost is ${cost.price} ${currency}; the last price is ${cost.pct ? `${share(cost.pct)} ${cost.pct > 0 ? 'above' : 'below'} it` : 'the same'}.`,
    traded.length > 0 && `Your trades in view: ${all(traded)}.`,
    indicators.length ? `Indicators: ${all(indicators)}.` : 'No indicators.',
  ].filter(Boolean).join(' ');
}
