// The notes of the Method page: what the definitions leave open. Each sentence is what scripts/charts/*.py does; the rules are those of docs/vaultchart/spec.md, 9.1.
// Between double asterisks stands the name of a definition, a note or a row of the Sheet: a link to it.

export type Note = { name: string; text: string[] };

export const notes = (base: string): Note[] => [
  { name: 'Total gain', text: [
    'Performance shows its parts under “Where the total gain came from”. They add up to it exactly. What stands below the sum there is not counted again: the unrealized gain in one figure, the fees on trades and the dividends that are not recorded.',
    'Over a **Period** it is the **Value** at the end, less the value at the start, less the money added in between.'] },
  { name: 'Simple return', text: [
    'An example: 100,000 at the start, 20,000 added since and 132,000 now make a gain of 12,000 on 120,000, which is +10%.',
    'There is no percentage when nothing was at work, or when more was taken out than was put to work.'] },
  { name: 'Money-weighted return', text: [
    'Over a year or more it is a rate for a year, over a shorter period the rate for that period. Performance has both for all time under “By method”. In the charts and in the grid by month it is never made yearly.',
    'Now and then more than one rate fits, and then the one nearest to zero is shown. When none fits there is a dash with the reason.'] },
  { name: 'Time-weighted return', text: [
    'The return of each day, one multiplied by the next.',
    'Where the ledger keeps cash, it is measured on the account: the holdings and the cash beside them, with interest and fees, and a deposit counts from the start of its day. That is how a broker measures it. A portfolio counts the deposits and withdrawals of the brokers it mostly buys at. “Time-weighted, holdings alone” on Performance leaves the cash out, and so do the falls and the risk figures.',
    'Where the ledger keeps no cash, it is measured on the holdings alone: what was held when the day began goes from the close before to the close of the day; what was bought that day goes from its cost to the close.'] },
  { name: 'Periods', text: [
    'A period starts from the close of the same date a week, some months or a year earlier. When the earlier month is shorter it starts from that month’s last day. “YTD” starts from the close of 31 December, and “All” from nothing, before the first trade or deposit.',
    'A period that starts before the first entry of the **Ledger** has a dash with the reason. For a single holding there is no dash: when it was bought later, it starts from nothing.',
    '“A year” on Performance is the return since the start as a steady rate for a year. It needs a full year of history.'] },
  { name: 'The index beside it', text: [
    `The S&P 500 and the Nasdaq 100 are followed through the funds SPY and QQQ. On Performance you can add others, up to four together. They count on price alone, in ${base}: the dividends of the fund are left out, while yours count once they are recorded. That flatters you a little.`,
    'For the simple and the money-weighted return the index is given the same money on the same days. The time-weighted return knows no amounts, so there it is the change in the price of the fund.',
    'The lines that begin with “Against” are your return less that of the index, in percentage points. “Ahead” and “behind” are in money: your total gain less the gain of the same money in the index.'] },
  { name: 'Same money in the index', text: [
    'It says what your own money would be worth there, not which of the two grew faster. For a **Portfolio** the money that moves is its purchases, sales and dividends; for one purchase it is the cost, and what the sales of its shares brought in.',
    'A sale can bring in more than the index position is worth. The position is then empty, so what is compared is gain with gain and not value with value.'] },
  { name: 'Falls', text: [
    'A fall counts from the highest close since the start of the chosen period, and that start is a high as well. The same days can therefore show a deeper fall in a longer period.',
    'On Risk, the days beside “Deepest fall” run from the day of the high to the day of the low. “Time to recover” runs from that low until the high was reached again, and “Longest stretch below a high” is the most days in a row under one.'] },
  { name: 'Risk', text: [
    'All of it comes from daily returns, time-weighted, on the days that began with money invested. The index counts on the same days.',
    'Volatility is the spread of those returns, for a year. Sharpe is their average over that spread, for a year, with no risk-free rate taken off. Sortino is the same with only the losses in the spread, over all the days. Calmar is the yearly time-weighted return over the deepest fall. Beta, alpha and correlation set each day beside the same day of the S&P 500.',
    'Volatility, Sharpe, Sortino, Calmar and alpha need a period of at least 181 days, which six calendar months always have. Under “Over time” each point looks back 30 days, and there must be 181 days of history; “Below the high” needs neither.'] },
  { name: 'Cost', text: [
    'A sale takes its part of the average cost of all the shares held. “Cost basis” in the Account menu can change that to first in, first out, where the oldest shares are sold first. It moves gain between unrealized and realized; the total gain and every return stay the same.',
    'Purchases, under Performance, follows each **Lot** by itself. It is always first in, first out, and a dividend is no part of the gain there.'] },
  { name: 'Currency', text: [
    `Every row is converted to ${base} at the exchange rate of its own day, and what is held now at the latest one, so the moves of the currency are in every gain. “Unrealized gain from prices” is what the price did in the holding’s own currency, at today’s rate. “From currency” is the rest.`,
    'Only USD and THB are converted. An amount in any other currency is counted as it is, and Data health lists that currency.'] },
  { name: 'Dividends', text: [
    'A dividend counts in gains and returns when it is recorded: see the row **Dividend**.',
    'For a holding with none recorded the app shows what it should have paid. That is the public dividend for a share times the shares held when that day began, before tax. It is marked as an estimate and is never counted in a gain.'] },
  { name: 'Projected income', text: [
    'Each payment of the last twelve months is expected again one year later, on the same day, for the shares held now, at today’s exchange rate and before tax.',
    '“Yield on value” sets a year of it against the value now, which has the cash in it for the **Total**. “Yield on cost” sets it against the cost of what is held.'] },
  { name: 'How cash is followed', text: [
    'Cash is followed once the Sheet has a **Deposit** or a **Balance** row, or the app can read the cash at Webull. Without any of these a purchase counts as money put in, and a sale as money taken out.',
    'Each currency is kept apart. When the purchases of a day cost more than there is, the difference counts as a deposit of that day. Money taken out cannot be guessed that way: what a sale brought in stays cash until a **Withdraw** or a **Balance** row says otherwise.',
    'On a day with a **Balance** row, the cash in that currency is set to the latest balances of all brokers together. A broker that never had such a row counts as holding none. The difference is booked as a deposit or a withdrawal of that day, marked “worked out” in Transactions.',
    'Webull needs no rows once it is connected: its cash is read there on each day that the app runs. When that fails the last balance on record is used, and Data health says so.'] },
  { name: 'Portfolios', text: [
    '**The portfolios tab** of the Sheet says which holding is in which portfolio. The weight of a portfolio is its part of the **Total**, so all of them and the cash make 100%.'] },
  { name: 'Order of trades', text: [
    'The trades of a day count in the order of the Sheet. When a holding has several that day and each has a time, they go by time. A sale that would come before the purchase its shares came from goes after it.',
    'A trade from before a stock split is restated in the shares and prices of today. Transactions shows it as it was typed.'] },
  { name: 'Rebalance', text: [
    'The shares are taken of the holdings, the cash and the new money together. A company is one row, its Thai receipts with it. Cash is no row: for the Total it is “Cash to keep (%)”.',
    'A target that you type stays. The companies without one, and the cash when nothing is typed for it, divide what is left, in proportion to what they are worth now. Until the targets add up to 100% nothing is said about what to buy or sell.',
    'When you only buy, the new money and the cash above what you keep go to the companies that are short of their target, by how short they are. What to trade in a company is divided over its listings as they are worth now. The amounts are at the latest prices and before fees.'] },
  { name: 'Goal', text: [
    'The plan puts in the deposit at the end of each month and lets everything grow at a steady rate that comes to the expected return in a year.',
    'A past month is set against where the month before really ended, with a month’s growth and the deposit added. The month that is still running is not judged.'] },
  { name: 'Prices', text: [
    'Prices and exchange rates come from Yahoo Finance and may be delayed. Thai mutual funds have the daily price from Finnomena, which can be some days behind. The dates of earnings come from Finnhub.',
    'A US share counts at its price before and after regular hours too, so its day begins with pre-market. “Today” is each holding’s own latest day of trading against the close before it: during the day in Bangkok a US share still shows the last US session.',
    'A price more than four days old is called old. A holding without any price counts at the price of its last trade and shows no move for the day. Data health lists both.',
    'An open page reads the prices again every five minutes, and when you come back to it after a minute or more. Another page that you open after that long first shows the prices already on screen, and a second later everything is read again. The Sheet is read at most every five minutes, or at once when you press “Read the Sheet again” at the top.'] },
];
