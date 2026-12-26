// The rows of the Google Sheet as they were typed: what may be read of them while amounts are hidden, and the words that a search looks through.
import type { TradeRow } from '../../data/api';
import { shortName } from '../../data/names';
import { DOTS, dated } from '../../figures/format';

export const SIDES: Record<TradeRow['action'], string> = { BUY: 'Buy', SELL: 'Sell', DIVIDEND: 'Dividend', INTEREST: 'Interest', FEE: 'Fee', DEPOSIT: 'Deposit', WITHDRAW: 'Withdrawal' };
/** The app adds these rows, so the Sheet has none for them. */
export const WORKED_OUT = 'worked out';

/** A purchase or a sale: its price is that of the market. What stands under Price in any other row is an amount. */
export const traded = (r: TradeRow) => r.action === 'BUY' || r.action === 'SELL';

const word = (text: string) => !/\d/.test(text);
/** What a cell looks like when it can hold no amount, by its column. Whatever does not, may be one that was typed in the wrong place, and nothing is known of the columns that are not here. */
const PLAIN: Record<string, (text: string, traded: boolean) => boolean> = {
  Date: text => /^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}([/.-])\d{1,2}\2\d{2,4}|\d{1,2} [a-z]{3,9} \d{4})$/i.test(text),
  Time: text => /^\d{1,2}:\d\d(:\d\d)?$/.test(text),
  Ticker: text => /^([a-z][a-z0-9.\-=^]*|\d{1,6}\.[a-z]{1,6})$/i.test(text) && !/\d[.,]\d/.test(text),
  Action: word, Currency: word, Broker: word,
  Price: (_, traded) => traded,
};
/** A cell as it was typed, or dots. */
export const typed = (column: string, text: string, hidden: boolean, traded: boolean) => !hidden || PLAIN[column]?.(text, traded) ? text : DOTS;

/** The columns that stand under what the app read. */
const OWN = ['Date', 'Ticker', 'Action', 'Shares', 'Price', 'Commission', 'Currency', 'Broker'];
/** The cells of the other columns, such as Note and Time. */
export const other = (cells: Record<string, string>) => Object.entries(cells).filter(([column]) => !OWN.includes(column));

/** What a search looks through: of the row on the page, and with `sheet` of what was typed as well, as far as it can be read. */
export const wordsOf = (r: TradeRow, sheet: boolean, hidden: boolean) => [r.date, dated(r.date), r.ticker ? `${r.ticker} ${shortName(r.ticker)}` : 'Cash', SIDES[r.action], r.broker, r.inferred && WORKED_OUT, sheet && r.sheet && typedWords(r.sheet, hidden, traded(r))].filter(Boolean).join(' ');
export const typedWords = ({ row, cells }: NonNullable<TradeRow['sheet']>, hidden: boolean, traded = false) => [`row ${row}`, ...Object.entries(cells).map(([column, text]) => typed(column, text, hidden, traded))].join(' ');
export const finds = (words: string, find: string) => find.toLowerCase().split(/\s+/).every(part => words.toLowerCase().includes(part));
