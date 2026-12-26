// What a row of the Google Sheet has to say, for the Method page: what scripts/charts/holdings.py and portfolios.py read, and what they do with the rest.
// Double asterisks as in notes.ts. Every example is invented.
import type { Note } from './notes';

const COLUMNS = ['Date', 'Ticker', 'Action', 'Shares', 'Price', 'Commission', 'Currency', 'Note'];
/** `needs`: the columns without which the row says nothing. `also`: the other ones that are read. `rows`: an example, its cells in the order of `columns`. */
export type Format = Note & { needs?: string; also?: string; columns?: string[]; rows?: string[][]; list?: string[] };

export const FORMATS: Format[] = [
  { name: 'The columns', text: [
    'There is one row for each trade and each movement of cash. The first heading must be Date. The others are found by name, in any order: Ticker, Action, Shares, Price, Commission, Currency and Note, and two that may be absent, Broker and Time. Any other column counts in no figure.',
    'A date is written like 2026-05-18. A number may have commas for thousands, and an empty one counts as 0. An empty Currency is USD. Capitals make no difference in Action and Ticker.',
    'In a row that is no trade, the amount is Price. When Shares is filled in as well it is shares × price, and when only Shares is, it is that number.',
    'A ticker is written as Yahoo Finance writes it: KO, AAPL80.BK for a Thai receipt, BTC-USD for Bitcoin. A Thai mutual fund ends in .BKFUND.',
    'The broker is the word in Broker or, when that is empty, the first word of the Note. The app knows Dime, Webull, Wealthx, Bitkub, Krungsri, Ktam, Lh, Settrade and Innovestx; with any other word a trade says “Not recorded”. A time such as 21:35 is read from Time, or else from the Note.'] },
  { name: 'Buy', needs: 'Date, Ticker and Shares', also: 'Price, Commission, Currency, broker and time', columns: COLUMNS, rows: [['2026-03-02', 'KO', 'Buy', '10', '71.50', '1.37', 'USD', 'Webull 21:35']], text: [
    'Price is that of one share, and Commission is the fee. The cost is shares × price + commission: here 10 × 71.50 + 1.37 = 716.37 USD.',
    'A holding keeps the currency of its earliest row, whatever a later one says.'] },
  { name: 'Sell', needs: 'Date, Ticker and Shares', also: 'Price, Commission, broker and time', columns: COLUMNS, rows: [['2026-04-20', 'KO', 'Sell', '4', '74.00', '1.13', 'USD', 'Webull 22:10']], text: [
    'It brings in shares × price − commission: here 4 × 74.00 − 1.13 = 294.87 USD.',
    'When more is sold than there is, only what is held is sold, with that part of the commission. The rest counts in no figure, and Data health lists it under “Sales with no purchase on record”.'] },
  { name: 'Dividend', needs: 'Date and an amount', also: 'Ticker, Commission and Currency', columns: COLUMNS, rows: [['2026-04-01', 'KO', 'Dividend', '10', '0.51', '0.77', 'USD', '']], text: [
    'Put in what was paid in all, or the shares and the dividend of one share. Commission is the tax withheld, and is taken off: here 10 × 0.51 − 0.77 = 4.33 USD.',
    'With a ticker it belongs to that holding. Without one, or with one that was never bought, it counts for the **Total** only. Div and Dividends are read the same.'] },
  { name: 'Interest', needs: 'Date and an amount', also: 'Commission and Currency', columns: COLUMNS, rows: [['2026-03-31', '', 'Interest', '', '4.20', '0.63', 'USD', '']], text: [
    'Commission is the tax withheld, and is taken off: here 4.20 − 0.63 = 3.57 USD. It belongs to no holding. Interest income is read the same.'] },
  { name: 'Fee', needs: 'Date and an amount', also: 'Currency', columns: COLUMNS, rows: [['2026-03-31', '', 'Fee', '', '5.00', '', 'USD', '']], text: [
    'A charge that belongs to no trade. The fee of a trade goes into Commission of that trade; here Commission is not read. Fees, Tax, Taxes and Interest expense are read the same.'] },
  { name: 'Deposit', needs: 'Date and an amount', also: 'Currency', columns: COLUMNS, rows: [['2026-01-05', '', 'Deposit', '', '50,000', '', 'THB', '']], text: [
    'Money put into an account. One such row is enough for the app to follow cash, through the whole history: see **How cash is followed**.'] },
  { name: 'Withdraw', needs: 'Date and an amount', also: 'Currency', columns: COLUMNS, rows: [['2026-02-10', '', 'Withdraw', '', '8,000', '', 'THB', '']], text: [
    'Money taken out of an account. It changes the figures only when cash is followed. Withdrawal is read the same.'] },
  { name: 'Balance', needs: 'Date, an amount and the broker', also: 'Currency', columns: COLUMNS, rows: [['2026-05-15', '', 'Balance', '', '1,250.00', '', 'USD', 'Dime']], text: [
    'The cash that was really in the account at the end of the day, one row for each broker and each currency. It is a check and no movement of money: **How cash is followed** says what happens with a difference. Without an amount it says that there is none left. Cash and Cash balance are read the same.'] },
  { name: 'The portfolios tab', columns: ['Ticker', 'Portfolio'], rows: [['KO', 'Quality'], ['VT', 'World index']], text: [
    'A second tab of the Sheet says which **Portfolio** each holding is in. Its headings must be exactly Ticker and Portfolio. It is read by a link of its own, set up as SHEET_PORTFOLIOS_CSV_URL. The portfolios stand in the order of the tab.'], list: [
    'A holding that is not listed goes by its type: Stocks, ETFs & funds or Bitcoin. Data health lists it under “Holdings not yet assigned to a portfolio”.',
    'When a ticker is listed twice, the last row counts.',
    'A row with only one of the two is left out, and so is one with the name Total. Data health lists these, and tickers listed in two portfolios, under “Rows of the portfolios tab”.',
    'When the tab cannot be read, the names read before stay in use. When there are none, every holding goes by its type.'] },
  { name: 'Rows it does not understand', text: [
    'Such a row counts in no figure, and Data health lists it with the reason under “Sheet rows that were left out”. That happens with:'], list: [
    'an Action that is none of those above;',
    'an empty Action, in a row with a Ticker, Shares or a Price;',
    'a Buy or a Sell without a Ticker, or without a number of Shares;',
    'a Buy or a Sell with Shares below zero, as the Action already says which way it went;',
    'Shares, Price or Commission with anything but a number in it, such as “ten”;',
    'a Date that is missing, or not written like 2026-05-18.'] },
  { name: 'What stops the reading', text: [
    'When the Sheet is no longer shared by its link, or when its first heading is not Date, none of it is read. The app then keeps the copy it read before, and the top of the page says “Sheet not reachable”.'] },
];
