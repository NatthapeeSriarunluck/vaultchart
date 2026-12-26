// How a number is written. Every figure on the portfolio pages goes through one of these styles.
import type { Currency } from '../data/api';

const made = new Map<string, Intl.NumberFormat>();
/** A number with commas and between `least` and `most` decimals. The browser takes far longer to make a format than to use one, and `toLocaleString` makes one each time. */
export function grouped(v: number, least: number, most: number) {
  const key = least + ' ' + most, format = made.get(key) ?? new Intl.NumberFormat('en-US', { minimumFractionDigits: least, maximumFractionDigits: most });
  made.set(key, format);
  return format.format(v);
}
const fixed = (v: number, d: number) => grouped(Math.abs(v), d, d);
/** A minus before a negative number, and with `plus` a plus before a positive one. A number that rounds to nothing has no sign. */
const signed = (v: number, text: string, plus = '') => (!/[1-9]/.test(text) ? '' : v < 0 ? '−' : plus) + text;

/** Money in the currency the page shows. */
function money(base: Currency) {
  const symbol = base === 'THB' ? '฿' : '$', usual = base === 'THB' ? 0 : 2;
  const plain = (v: number, d = usual, plus = '') => signed(v, symbol + fixed(v, d), plus);
  const compact = (v: number, plus = '') => {
    const a = Math.abs(v), unit = ([[1e9, 'B'], [1e6, 'M'], [1e3, 'K']] as const).find(([n]) => a >= 0.9995 * n);      // 999,600 rounds to 1.0M, not to 1000K
    return signed(v, symbol + (unit ? (a / unit[0]).toFixed(a / unit[0] < 9.95 ? 1 : 0) + unit[1] : a.toFixed(0)), plus);
  };
  return { money: plain, compact, signed: (v: number) => plain(v, usual, '+') };
}
const CURRENCIES = { THB: money('THB'), USD: money('USD') };
/** What stands for an amount while amounts are hidden. */
export const DOTS = '•••••';
let hidden = false;
/** Hide every amount of money and number of shares, or show them again. The app sets it before it draws (app/App.tsx). Percentages, market prices and average costs stay. */
export const hideAmounts = (on: boolean) => { hidden = on; };
type Money = ReturnType<typeof money>;
/** Whether amounts are hidden is asked at each number: a chart keeps these while the next one is on its way. */
const own = (f: Money): Money => ({ money: (...a) => hidden ? DOTS : f.money(...a), compact: (...a) => hidden ? DOTS : f.compact(...a), signed: v => hidden ? DOTS : f.signed(v) });
const OWN = { THB: own(CURRENCIES.THB), USD: own(CURRENCIES.USD) };
/** The owner's money, in the currency the page shows. */
export const formats = (base: Currency) => OWN[base];
/** A market price in that currency, which is nobody's secret. */
export const priced = (base: Currency) => CURRENCIES[base];

/** A number of shares, with its decimals at any size. */
export const amount = (v: number, most = 4) => hidden ? DOTS : grouped(v, 0, most);
/** A sentence of the server's that may name a number of units, or quote a cell of the Sheet: one that is not a number, or a number where the ticker or the action should be. */
export const told = (text: string) => hidden ? text.replace(/\d[\d,.]*(e[+-]?\d+)?(?= units\b)|(?<=to float: )(['"]).*?\2|(?<=the action )"[^"]*\d[^"]*"|(?<=^Sheet row .*)(?<= )[\d.,]*\d(?= .*was left out: )/g, DOTS) : text;
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A day of the server's, as "12 Dec". */
export const day = (iso: string) => `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]}`;
/** The same with its year, "12 Dec 2026". */
export const dated = (iso: string) => `${day(iso)} ${iso.slice(0, 4)}`;
/** A sentence of the server's with its days as the app writes them. One that says how a day is typed keeps them. */
export const inWords = (text: string) => / written like /.test(text) ? told(text) : told(text).replace(/\b\d{4}-\d\d-\d\d\b/g, dated);
export const pct = (v: number, d = 2) => signed(v, fixed(v * 100, d) + '%', '+');

const styles = {
  money: (v: number, b: Currency) => formats(b).money(v),
  money2: (v: number, b: Currency) => formats(b).money(v, 2),
  compact: (v: number, b: Currency) => formats(b).compact(v),
  gain: (v: number, b: Currency) => formats(b).signed(v),
  gains: (v: number, b: Currency) => formats(b).compact(v, '+'),       // a gain where there is little room
  size: (v: number, b: Currency) => formats(b).money(Math.abs(v)),              // the words beside it say which way: "Sell ฿1,200"
  price: (v: number) => signed(v, fixed(v, 2)),                                  // its currency stands beside it
  charge: (v: number) => hidden ? DOTS : signed(v, fixed(v, 2)),                 // the owner's money, with its currency beside it
  pct: (v: number) => pct(v),
  pct1: (v: number) => pct(v, 1),
  share: (v: number) => signed(v, fixed(v * 100, 2) + '%'),
  share1: (v: number) => signed(v, fixed(v * 100, 1) + '%'),
  share0: (v: number) => signed(v, fixed(v * 100, 0) + '%'),
  by: (v: number) => fixed(v * 100, 1) + '%',                                    // the same of a percentage: "down 1.2%"
  points: (v: number) => signed(v, fixed(v * 100, 2) + ' pp', '+'),
  points1: (v: number) => signed(v, fixed(v * 100, 1) + ' pp', '+'),
  ratio: (v: number) => signed(v, fixed(v, 2)),
  ratio1: (v: number) => signed(v, fixed(v, 1)),
  shares: (v: number) => amount(v),
  days: (v: number) => `${v} ${v === 1 ? 'day' : 'days'}`,
  count: (v: number) => String(v),
};
export type Style = keyof typeof styles;
export const write = (v: number, as: Style, base: Currency) => styles[as](v, base);
/** Styles whose colour says up or down. */
export const TONED: ReadonlySet<Style> = new Set<Style>(['gain', 'gains', 'pct', 'pct1', 'points', 'points1']);
