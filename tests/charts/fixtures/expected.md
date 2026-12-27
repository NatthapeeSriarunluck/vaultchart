# How the expected values are worked out

`main/expected.json` holds the correct value of every money and return figure for the main fixture. "Correct" means by the definitions in `docs/vaultchart/spec.md` 9.1 and 9.2, not what the app shows today. `expected.py` writes it from the fixture's files alone. It shares no code with `scripts/charts/portfolio.py`, so the two can check each other.

This file is the full rule book: everything the script does is written here in words.

## 1. Inputs

T, the last day, is 2026-05-20. All files are in `main/`.

**Prices.** `prices/<ticker>.csv`, column `close`, already adjusted for splits. Ignore rows after T. The price on a day is the newest close on or before it. `symbols.json` gives `currency`, `market`, `splits` `[date, new, old]`, `dividends` `[date, amount a share]` (in the ticker's own currency) and `pre`. The fund `DEMOEQ.BKFUND` is not in it: currency THB, no splits or dividends.

**The open US day.** It is before the US market opens on T. So for every ticker with `market` "us", T has a price of its own: `pre` where there is one, else the last close again. Elsewhere T has a price only if the file has a row for it.

**Exchange rate.** `THB=X` is baht for one dollar; same newest-on-or-before rule, weekends included. Money moved on day d is converted at day d's rate. A value on day d is converted at day d's rate.

**Ledger.** `ledger.csv`. Numbers may contain thousands commas. Rows run by date, and in file order within a day, with two exceptions, each for one ticker on one day, in this order:
1. When it has two or more rows that day and all of them have a time (in `Time`, or else in `Note`, such as `Webull 15:00`), they are taken in time order. The day's rows without a ticker (cash) are one group here.
2. When, in the order reached so far, a sale would come to over 0.000001 shares more than are held, that ticker's sales that day come after its purchases.

| Action | Meaning |
|---|---|
| Buy | Cost = shares × price + commission |
| Sell | Proceeds = shares × price − commission |
| Dividend, Interest | Amount = shares × price, or just price when shares is empty; minus commission (tax withheld) |
| Fee, Deposit, Withdraw | Amount = price |
| Balance | Price is the cash really held at that broker in that currency at the end of that day |
| anything else | Ignored |

A buy or sale dated before a split is restated: shares × new ÷ old, price ÷ (new ÷ old). A purchase or sale with no number of shares is ignored, and so is any row whose date is not a real one written like `2026-05-18`.

**Selling more than is held.** Only the shares held are sold, with the same part of the commission; the rest of the row is ignored. So a sale while nothing is held, such as one of something never bought (GE), is ignored completely, its cash and fee included, and its date starts nothing.

**Webull's cash** joins the ledger as Balance rows for broker Webull: every day in `webull_cash.json`, each currency listed there, zeros included; and for T the `cash` in `webull.json`, with THB 0.

**Brokers.** The one a purchase or sale names in `Broker`, or for a row without one in the first word of its `Note`, when it is one of Dime, Webull, Wealthx, Bitkub, Krungsri, Ktam, Lh, Settrade and Innovestx, in capitals or not. Any other row belongs to `Not recorded`. A purchase adds its shares to what its broker keeps, a sale takes them from its own broker, never below nothing, and a sale that empties the holding empties every broker. The part of a holding at a broker is what is kept there ÷ what is kept at all of them.

**Portfolios.** `portfolios.csv`. `BTC-USD` is not listed, so it goes to the portfolio for its type, called `Bitcoin`.

**Memos.** `theses.json`: `stocks` has a memo for each company. A holding belongs to the memo whose `held_as` names it (`AAPL and AAPL80.BK`), else to the one of the company behind it. A holding of kind `US stocks` or `Thai DRs on US stocks` (section 6) needs a memo (a receipt on a fund would not, but none is held here); an ETF, a fund or bitcoin does not, but follows the memo file where that names it, as it does the fund `DEMOEQ.BKFUND`. A memo with an empty `thesis` is not written. `index_default.held_as` names the index fund that new money goes to.

**Journal.** `journal.json`. Only the dates of its entries of type `review` enter a figure. The other entries, and the memo that one of them keeps of MSFT, are texts.

Without a memo file F327, F328 and F330 do not exist. `expected.py` then leaves out the other new figures of the holding view and Reviews as well, F323 to F326, unless it is asked for them.

## 2. Contexts

A context is `currency|basis|portfolio`: THB or USD; `average` or `fifo`; `Total`, `Quality`, `Growth`, `World index` or `Bitcoin`. 20 in all.

**Cost basis.** Cost is kept both in the holding's own currency and in the context's currency (each purchase at its own day's rate). A sale removes, under `average`, the sold share of the whole cost; under `fifo`, the cost of the oldest shares. Realized gain = proceeds − cost removed.

A sale that would leave at most 0.0000001 shares plus 10⁻¹² of the most shares held since the holding was last empty sells it out: it removes the whole cost, nothing is held after it, and every lot of the ticker is closed that day. A purchase that small is still a holding.

**Money in and out (F).**
- A portfolio: purchases − sale proceeds − recorded dividends of its holdings, on their days. No cash. It starts on its own first row that counts.
- Total: deposits − withdrawals. It starts on the first row that counts, a deposit before the first purchase included. Cash is kept for each currency: deposits, sale proceeds, dividends and interest add to it; withdrawals, purchases and fee rows take from it. At the end of each day, in this order:
  1. A currency below zero was topped up by a deposit the ledger does not show: add the shortfall as money in and set the cash to zero.
  2. A currency with a Balance row that day: the true cash is the sum, over brokers, of each broker's newest Balance row in that currency so far. Set the cash to it. A gap of more than 0.005 is money in (or out). A smaller one is rounding: it sets the cash and is counted in F066.

  Rule 2's gap is also a row in the transactions: action DEPOSIT or WITHDRAW. Rule 1's is not.

  The app follows cash only when the ledger has a Deposit or Balance row, and this fixture has them. Without one the Total works like a portfolio, with interest as money out and account fees as money in.

**Value** = holdings at the day's price and rate, plus cash (Total only).

## 3. Periods

`1W, 1M, 3M, 6M, YTD, 1Y, ALL`, each ending on T.

- The start date is the same date one week, month, quarter, half-year or year earlier (clamped to the month's last day); for YTD, 31 December. The start value is the value at that day's close. Money that moved after that day counts.
- `ALL` starts from zero before the context's first day (section 2); its start date is that day and every flow counts, the first day's own return included. If D is 0 (the first chart date), a flow's exponent is 1.
- D, the days in a period, is T minus the start date. Every yearly figure uses D.
- A period that starts before the context's first day is withheld: `null`.

**A single holding** also has `1D`: from the close of the day before the day its newest price belongs to. For a holding, a period that starts before its first purchase starts from zero and is not withheld.

## 4. Returns

V0 start value, V1 value at T, F net money in during the period.

| Method | Rule |
|---|---|
| `simple` | (V1 − V0 − F) ÷ (V0 + F). `null` when V0 + F is zero or less |
| `money` | r that solves V0(1+r) + Σ Fd(1+r)^((T−d)÷D) = V1. If D is 365 or more the figure is the yearly rate (1+r)^(365÷D) − 1, else r. If several rates solve it, the one nearest zero. −1 when money only went in and nothing is left. `null` when no rate above −1 and up to 1,000,000 solves it |
| `time` | The daily chain below, from the day after the start date to T (`ALL`: from the start date). `null` when nothing was held or bought on any of those days |

**Daily chain.** H is the value of the holdings alone, no cash. For each day: P = H − H(day before) − (purchases − proceeds − dividends). G = today's purchases valued at today's close, minus their cost. Shares bought and sold again on the same day are valued at what they were sold for, S, not at the close; a sale takes the shares held the day before first. W = H − G + S: the older shares at the close plus the cost of today's purchases. Then the day's return is
- P ÷ today's purchases, if nothing was held the day before (none if nothing was bought);
- P ÷ H(day before), if W is zero;
- (1 + (P − G) ÷ H(day before)) × (1 + G ÷ W) − 1 otherwise.

It is never below −1: a commission can cost more than what was held, but no more than everything can be lost. A day of −1 does not reach into later periods, which chain their own days only. A day on which all that was bought cost nothing counts as a day with nothing bought.

A dividend without a ticker enters only in Total. Interest and fee rows enter nowhere: they come from the account, not from what is held. They do count in the total gain, in the simple and money-weighted returns, and with cash.

**With cash.** When the ledger has a Deposit or a Balance row, `time` is not the chain above but this one: the day's return is (W − W(day before) − F) ÷ (W(day before) + F if F is positive), where W is the holdings plus the cash and F the money in less the money out, both of the context. It is still `null` where the chain above is. The chain above stays what the falls, the daily figures and the risk figures are measured on, and gives F055, the holdings alone.

For Total, W and F are the value and the money in of section 2. A portfolio has cash of its own for this only: its buys, sales and dividends, and the Deposit, Withdraw, Interest and Fee rows of its brokers, run as in section 2 without balance checks. A broker's rows count in the portfolio that has the most of its Buy rows, the first by name of equals; a row that names no known broker counts in the portfolio with the most Buy rows of all.

**The same money in an index** (`SPY`, `QQQ`; price in the context's currency, on the day). Net each day's money. Money in buys units at that day's price. Money out sells units, but never more than the position is worth: it is emptied and the rest is not taken. So the index's own net money in can differ from the portfolio's. Index figures use the index position's V0, V1 and its own money in and out for `simple` and `money`. For `time` it is the price at T over the price on the start date, minus 1.

**One holding against the index** (`N01`): purchases put in, sale proceeds and recorded dividends taken out, from the first purchase to T, even after the holding was sold. Total gain of the index position = value at T + taken out − put in.

**One purchase against the index** (F213): the same, for one lot. Sales use up the oldest lots first under both bases; a sale's proceeds are shared among the lots by shares. Dividends are not counted.

## 5. Falls and risk

**The fall.** There is one, measured on the time-weighted return, so money moving in or out is no part of it. Over a period, an index starts at 1 at the close of the start date (`ALL`: before the context's first day) and follows the daily chain on each day after it. The high starts at that 1. Each day, if the index is above the high, the high becomes the index. The fall is index ÷ high − 1. After a day of −1 the index is zero, so the fall stays −1 to the end of that period. `null` when nothing was held or bought on any of those days, as for `time`.

Sources, read on 2026-12-23: the NFA's [guide for disclosure documents](https://www.nfa.futures.org/members/member-resources/files/cta-disclosure-documents.pdf) (pages 16 and 17) and Interactive Brokers' [white paper on risk measures](https://brokerage.ibkr.com/download/IBWP-Risk-Measures-and-Exposure-White-Paper-LLC.pdf) measure it on an index that starts at 1,000 and is compounded by the returns; the CFTC ([25 July 1995](https://www.govinfo.gov/content/pkg/FR-1995-07-25/pdf/95-17871.pdf)) says a decline from withdrawals is no drawdown.

**Risk over a period** uses the daily chain's returns on the period's days, leaving out days with nothing held the day before. n such days, sample variance (n − 1).

| Figure | Rule |
|---|---|
| Volatility | √(variance × 365) |
| Sharpe | mean × 365 ÷ volatility |
| Sortino | mean × 365 ÷ √(mean of min(return, 0)² × 365), the mean taken over all n days |
| Calmar | yearly time-weighted return ÷ −(deepest fall in the period) |
| Beta | covariance with SPY's daily returns ÷ SPY's variance, over the same days |
| Alpha | (mean − beta × SPY's mean) × 365 |
| Correlation | covariance with SPY's daily returns ÷ √(variance × SPY's variance), over the same days |

SPY's own figures: the same rules on SPY's daily returns over the same days; its Calmar uses SPY's price return from the start date and the deepest fall of its price, whose first high is the price on the start date. Volatility, Sharpe, Sortino, Calmar and Alpha are `null` when D is under 181, the fewest days six calendar months can have; Beta and Correlation are not. Volatility, Sharpe and Sortino are `null` when n is under 2, Beta, Alpha and Correlation when n is under 4, and Correlation too when either did not move. A yearly return in Calmar uses D.

**Rolling figures** (F183): the same over the 30 days ending on each day, in a history of 181 days or more; the first 30 days (the context's first day and the 29 after it) have no key at all, not `null`.

## 6. The file

```
{"as_of": "2026-05-20",
 "contexts": {"THB|average|Total": {"F005": {"": 502078.375125}, "F154": {"period=1M method=simple": 0.01, "period=1M method=simple bench=SPY": 0.02}}},
 "any": {"F265": {"row=AAPL": 0.005}}}
```

A key names only the parts that vary, always in this order, joined by one space: `row= view= period= method= bench= part=`. Values are numbers at 12 significant digits, or `null` for withheld. Percentages are fractions. A missing key means the figure does not exist in that context.

`row` is the ticker as in the ledger, unless the table says otherwise. "Open" holdings have shares at T; "closed" ones were bought and fully sold and are not held now. `Cash` is a row in Total only.

### Each context, single figures

| Ids | Value |
|---|---|
| F005, F123, F218 | Value at T |
| F317; F318 | Value at T ÷ the Total's value at T; how many holdings are open. (F317 to F322 are new in phase 3, F323 to F334 in phase 4, F335 to F341 in phase 5, F370 to F390 in phase 7 and F391 to F396 in phase 8; the ids before them are those of the inventory) |
| F006 `part=amount`, `part=pct` | Sum of F026; that ÷ (value − that) |
| F002 | F006 pct |
| F008 `part=amount`, `part=pct` | Sum over open holdings, on shares held now, of the session before the latest one; that ÷ (value − F006 amount − that). That session ends where the latest one starts (the price on the day before the newest price's day, call it d, at d's rate) and starts from the price on the day before the day that d's price belongs to, at that day's rate |
| F003, F059, F081 with no row, F082 with no row | Unrealized gain. F003: `part=amount`, `part=pct` (÷ cost). F059 and F081: amount. F082: pct |
| F004, F009 `part=amount`, `part=pct` | Total gain; simple return over `ALL` |
| F067 | Total gain = value − net invested |
| F010 | Total gain − the SPY position's total gain. That is value − value as long as nothing was left untaken from the SPY position |
| F011, F047, F194 | The fall now, `ALL` |
| F039 | The SPY position's value |
| F040 `part=today`, `yesterday`, also with `bench=` | The SPY position's value × the move: v − v÷(1+t), then w − w÷(1+y) with w = v÷(1+t), where t and y are SPY's latest and previous session moves |
| F041 `part=amount`, `part=pct`, also with `bench=` | The SPY position's total gain; its simple return over `ALL` |
| F042, F058 | Net invested, `ALL` |
| F007 | F043 for SPY |
| F043 `bench=` | The index's latest session move in the context's currency |
| F044 `bench=` | F154 `period=ALL method=time bench=` |
| F045, F046 | Highest value on any day; highest from the 1Y start date on (from the first day if history is shorter) |
| F050, F192; F049 | Deepest fall, `ALL`; days from that high to that low |
| F193 `part=from`, `part=to` | Its dates, as text; `null` when there was no fall |
| F051, F134 | Projected income ÷ value; ÷ cost |
| F054, F055 | Time-weighted `ALL`; the holdings alone (only where cash is kept) |
| F056 `part=year`, `part=whole` | Money-weighted `ALL`: yearly rate (`null` if D is under 365), and r for the whole period |
| F057 | SPY's price return over `ALL`, a year (`null` if D is under 365) |
| F060, F061 | Unrealized gain from prices: Σ (value − cost, both in the holding's own currency) at T's rate. From currency: the rest |
| F062 | Realized gain |
| F063 | Recorded dividends and interest |
| F064 | Estimated dividends (F089), only for holdings, open or closed, with no recorded dividend |
| F065 `part=trade`, `part=account` | Commissions of all trades, as far as they count (section 1); fee rows (Total only) |
| F066 | Currency gain on cash (Total): Σ over days of cash held the day before × the change in its rate, plus the roundings of cash rule 2, each at its day's rate. Check: F067 = F059 + F062 + F063 − fee rows + F066 |
| F125, F126 | Cash at T; ÷ value (Total) |
| F127 | 1 ÷ Σ share². Shares are of the holdings without cash, counted by company (a Thai receipt counts as the company behind it: `AAPL80.BK` is AAPL) |
| F128, F129, F130 | Share of the largest 1, 3, 5 |
| F132, F143 | Projected income a year: for each open holding, shares now × dividends a share dated after T − 365 days up to T, at T's rate |
| F135, F144; F136 | ÷ 12; ÷ 365 |
| F196, F197 with no key | Best and worst daily return, `ALL`, leaving out the same days as section 5 |
| F199 with no key | Of those same days whose return is not zero (over 1e-12 in size), the share above zero |
| F202, F203, F204, F205 | Over the lots: how many; share with a gain; share with F213 pct above zero, among those that have one; sum of gains |
| F105 to F108 | Over closed holdings by realized gain: share of winners; average win; average loss; Σ wins ÷ −Σ losses. `null` when there is nothing to divide by |
| F109, F110 | Biggest win; biggest loss. `null` if none |
| F112, F113, F114 with no row | Closed holdings: Σ realized; ÷ Σ cost of shares sold; Σ cost of shares sold |
| F078, F079, F080, F083 with no row | Open holdings: Σ value; Σ weight; Σ F026; Σ realized. F080 is keyed `part=amount`; the other three have no part |
| F019 `period=` | Σ of F017 over open holdings |
| F028, F032, F021, F030, F031 with no row | The last line of the holdings table, Cash included: value; cost; value ÷ value; cost ÷ cost; F021 − F030. `null` for the shares when there is nothing to divide by |
| F026, F024; F027, F025; F033; F034 `part=recorded`, `part=estimate`, all with no row | The same line over open holdings: Σ F026 and F006 pct; Σ F027, that ÷ Σ cost; Σ F033; Σ F034 |
| F035, F036; F332 `part=amount`, `part=pct`, all with no row | Σ F035, that ÷ everything ever spent on the open holdings; Σ F332, that ÷ the same |
| F094, F095, F093, F341 with no row | Over open holdings with a model: Σ value; Σ F095; the second ÷ the first − 1; the first ÷ the context's value. F095 and F093 are `null` when none has a model |

### Each `Total` context: the holding view and Reviews

These cover the Total whichever portfolio is chosen on the page.

| Ids | Rows | Value |
|---|---|---|
| F323 | open and closed | Commissions of its purchases and sales, as far as they count, each at its day's rate. Tax withheld from a dividend is not one. Σ F323 = F065 `part=trade` |
| F324 `row=<ticker>\|<date>`, also with `bench=SPY` | open and closed | Total gain (F035) as it stood at that day's close: value + realized + recorded dividends − what was spent, up to and including that day. With `bench=SPY`: the same for the index position of N01, its value + taken out − put in. After a holding is sold both lines go on to T: its own stays level, the index's moves as long as a part of the position is left |
| F326 `part=change`, `part=added`, `part=gain` | | Since the last review: V(T) − V(day); Σ F after that day; the first − the second. The day is that of the newest `review` in the journal up to T, 2026-05-04 here, or T − 7 days when there is none. The review was made at that day's close, so what moved on the day itself does not count. From zero when the day is before the first one |
| F327 | | Value of the holdings that `index_default.held_as` names ÷ the Total |
| F328 `row=<kind of case>` | | Share of the Total: `shown` and `contradicted` for a memo with that `power`, `unproven` for one with any other; `no_memo` when it is not written, or a holding that needs one has none; `unneeded`; `cash`. `unread` is for a memo that has a mistake in it, and there is none here. Only the rows above zero. Σ F328 = 1 |
| F330 `row=<company>`, or the ticker of a holding that needs no memo | open | Value of all holdings of that memo ÷ the Total. Σ F330 + F126 = 1 |

F324 has a row for the day of the first purchase, each day the holding was bought or sold, and T. The app gives every day in between too: `test_answers.py` and `test_holding.py` compare those with `day_by_day` of the script.

### Each `Total` context, by calendar year: the Year in review

A year goes from the close of 31 December (the first one from zero, on the day of the first entry) to its last day or T. `row=2025`, or `row=2025|<ticker, "Cash" or date>`.

| Ids | Value |
|---|---|
| F370, F389 | Value at the end; at the start, 0 in the first year |
| F371 | Simple return of the year: F158 of that row. Absent when it is under 0.05%, which has no figure at one decimal: the app says "neither up nor down" |
| F372 | F389 put into SPY at the start's close, then each day's F at that day's price, by the rule of section 4 for the same money: its value at the end |
| F373 | The year's gain − that position's gain. Absent when it is under 0.05% of the most that the position was worth in the year: the app says "level" |
| F374 | Σ F over the year |
| F375 | From prices: for each holding, its gain in its own currency at the rate of the day of the sale, or of the last day for what is left. What was held at the start counts as bought at that day's close; a sale takes its share of the average cost, whatever the cost basis; dividends are not in it |
| F376 | From currency: for each holding, its gain without dividends − its part of F375; plus F066 over the year's days |
| F377; F378 | Dividends and interest of the year; −(fee rows). Check: F389 + F374 + F375 + F376 + F377 + F378 = F370, and over all years F374 = F042, F377 = F063, F378 = −F065 `part=account` |
| F379; F380 `part=bought`, `part=sold` | Deepest fall of the investments in the year (section 5, the start's close is the first high); purchases and sales after the day of the high, up to and including the day of the low. Absent without a fall |
| F387 `row=<year>\|<ticker>` | Total gain at the end − at the start, for what was held at the start or traded in the year. Over all years it adds up to the holding's total gain |
| F381; F382 | Σ of the three largest F387 ÷ Σ of all above half a cent; the lowest one, when it is below minus half a cent |
| F383 `part=opened`, `part=closed`, `part=trades` | Holdings bought in the year of which there was none at the start; those held at the start or bought since of which none is left; purchases and sales that count |
| F384 | Their commissions and the fee rows |
| F385 `part=fired`, `part=acted`, `part=no_memo`, `part=delay` | From the journal, for a year that is not over before its first entry: breakers that fired in the year, and of those the ones acted on; the days in between, on average. What answers a `breaker_fired` is the first `acted` on or after its day for the same holding that names the same breaker, or when either names none; one `acted` can answer several. An `acted` that answers none counts as both, in the year it was acted on, and has no days. Purchases of a company, from the first entry on, with no memo written or reviewed in the 90 days up to them |
| F388 `row=<year>\|<ticker or Cash>`, `part=start`, `part=end` | Share of the value at the start and at the end |
| F390 `row=<year>\|<date>`, `part=value`, `index`, `investments` | The three lines on the start date, at the end of each month and on the last day: V; the position of F372; the time-weighted return since the start |

### Each context, by period

| Ids | Value |
|---|---|
| F069, F166 `period=` | V1 − V0 − F |
| F071 `period=` | The same for the SPY position |
| F154 `period= method=`, also with `bench=` | Return |
| F070, F072 `period=` | F154 simple; for SPY |
| F165 `period=`; F167 `period= bench=`; F168 `period= bench=` | F154 time; the index's; the difference |
| F168 `period= method= bench=` | F154 − F154 of the index. `null` when either is |
| F155 `method=`, also with `bench=` | `ALL`, a year. `simple` and `time`: (1 + return)^(365÷D) − 1, so −1 stays −1. `money`: the yearly rate. `null` if D is under 365 |
| F162, F163 `bench=` | The index position's value; total gain − its total gain |
| F158, F159, F160 `row= method=` | F158 the portfolio, F159 SPY, F160 the difference, each with a row for every calendar month `2026-05`, quarter `2026-Q2` and year `2026`. Each starts at the close of the last day before it (the first from zero). `money` gives r, never yearly |
| F172 `row=`; F173 `row=` | F158 time for months; for years |
| F170 `row=`; F171 `row=` | Realized gain in each month (F170) and each year (F171) that has a sale |
| F073 `row= view=` | Time-weighted return. `view=day`: each of the last 7 days, row = the date. `view=week`: the last 7 stretches of 7 days ending on T, T−7, …, row = the last date. `view=month`: the last 7 calendar months, row = the month |
| F174, F188; F175; F176 `period=`, also with `bench=SPY` (not F188) | Deepest fall; the last one; longest run of days with a fall of more than 1e-9 |
| F193 `period= part=from`, `part=to`; F049 `period=`, both also with `bench=SPY` | The day of the high before the deepest fall and the day of its low, as text, `null` when there was no fall; days between them |
| F338 `period=`, also with `bench=SPY` | Days from that low to the first day on which the index is back at the high, to within 1e-9. `null` when there was no fall, or it is not over |
| F196, F197, F199 `period=`, also with `bench=SPY` | The best and the worst of the daily returns that Risk uses, and of those that moved the share above zero. For SPY its returns on the same days |
| F177, F186; F178, F187; F179, F191; F180, F185 `period=`, also with `bench=SPY` | Sharpe; Sortino; Calmar; volatility |
| F181, F189; F182, F190; F340 `period=` | Beta; alpha; correlation |
| F184 `period=` | F154 time |

### Each context, by holding

| Ids | Rows | Value |
|---|---|---|
| F028, F078, F094, F250 | open, F028 also `Cash` | Value |
| F021, F079 | open, F021 also `Cash` | ÷ the context's value |
| F022, F077 | open | Price at T, own currency |
| F023, F076, F249 | open | Cost ÷ shares, own currency |
| F029, F075 | open | Shares |
| F026, F080 `part=amount`, F024, F080 `part=pct` | open | Latest session: shares now × (price at T's rate − price on the day before the newest price's day, at that day's rate); price over price − 1, both converted |
| F027, F081, F086 `part=amount`, F251 `part=amount` | open | Unrealized gain |
| F025, F082, F086 `part=pct`, F251 `part=pct` | open | ÷ cost |
| F252 `part=price`, `part=currency` | open | As F060, F061 |
| F032, F085 | open, F032 also `Cash` | Cost (for Cash, its value) |
| F030; F031 | open and `Cash` | Cost ÷ Σ cost, Cash included; F021 − F030 |
| F033, F087, F083 | open | Realized gain |
| F253 | open and closed | Realized gain |
| F034 `part=recorded`, `part=estimate` | open; `part=recorded` also closed | Recorded dividends; F089 |
| F089, F254 | open; F254 also closed | Estimated dividends: for each dividend date up to T, shares held before that day's trades × amount, at that day's rate |
| F035, F084; F036 | open; F084 also closed, where nothing is unrealized | Unrealized + realized + recorded dividends; that ÷ everything ever spent buying it |
| F017, F018 `period=` (with `1D`) | open | Total gain at T − total gain at the start date's close; that ÷ (value at the start + purchases since) |
| F037 `part=low`, `part=high`; F038 | open | Lowest and highest close from T − 365 days to T, own currency, T's price included; price ÷ high − 1 |
| F091, F092, F093, F095 | open, with a model (a Thai receipt uses its US share's) | Newest regular close of the US share (not `pre`); fair value a share, from `scripts.valuation` on `assumptions.json`; ÷ F091 − 1; value × (1 + F093) |
| F112, F113, F114, F117 | closed | Realized; ÷ cost of shares sold; that cost; days from first buy to last sale |
| F147, F150, F151, F152 | open, paid in the last year | Dividends a share in the last year, own currency; income a year; ÷ value; ÷ cost |
| F137 | same | F150 ÷ F143 |
| F141 `row=<ticker> view=<month>`; F142 `view=<month>` | same | Projected income by month. Twelve calendar months from T's. A payment is due one year after it was last paid; one due in T's month next year goes into the first column. Σ F142 = F143 |
| F140 `row=<month, quarter or year>` | | Projected payments by due date, with the real year |
| F139 `row=<month, quarter or year>` | | Recorded dividends (not interest) |
| F169 `row=<company>` | open and closed | Total gain of all holdings of that company |
| F332 `part=amount`, `part=pct` | open and closed | N01 `part=gap`; that ÷ everything ever spent buying it, as in F036 |
| N01 `part=gain`, `index`, `gap`, `value` | open and closed | F035 (for closed: realized + recorded dividends); the index position's total gain; the difference; the index position's value |
| F118 `row= part=<metric>` | open and `Cash` | Share of the metric: `value`, `cost`, `gain` (unrealized above zero), `loss` (below zero, as a positive number). Only rows above zero. Cash has cost = value and no gain or loss |
| F121, F122 `row=<group> view=<grouping> part=<metric>` | groups | Amount; share. Groupings: `sector`, `industry`, `country` from `scripts.charts.classify`, `kind`, `currency` and `broker` (section 1), which gives each broker its part of a holding. Cash is the group `Cash`, and under `currency` its currencies joined, `THB + USD` |
| F335 `row= part=<metric>` | open and `Cash` | The amount that F118 is the share of |
| F336, F337 `row=<group>\|<ticker> view=<grouping> part=<metric>` | a holding, or `Cash`, inside a group | Its amount there; that ÷ the metric's whole, not the group's. Σ F336 over the groups of one grouping = F335 |
| F391, F392 `row=<fund>` | open funds with a list | Its value; the part of it whose companies its list names, cash left out. The lists are in `main/lists`, and `funds.json` says which is whose. A list of an older day on the same page does not count |
| F393 to F396 `row=<company>` | open, without the cash | Every fund with a list is replaced by the companies on it, each at the fund's value × its weight; a fund on the list of another is replaced as well. Held directly (all holdings of that company); through funds; the two together; that ÷ the value of all holdings. GOOGL counts as GOOG, and a name without a code is the company of that name in the inner fund. The 20 largest, and whatever is held directly |
| F394 to F396 `row=Others`, `row=Not named` | | The companies that are not listed; what no list names, cash of the funds with it. Σ F395 = the value of all holdings |

`kind` is `Thai mutual funds` for `.BKFUND`, `Thai DRs on US stocks` for a number before `.BK`, `Crypto` for `-USD`, `ETFs` for `kind` "ETF" in `symbols.json`, else `US stocks`. `classify(ticker, company, kind)`.

### Each context, lots and transactions

Lots: every purchase, row `ticker|date`.

| Ids | Value |
|---|---|
| F208; F209 `part=left`, `part=bought` | Price; shares, all after splits |
| F210; F211; F212 | Cost; proceeds so far + value left − cost; ÷ cost |
| F213 `part=amount`, `part=pct` | Gain − the index position's gain; that ÷ cost |
| F214 | Days from purchase to the last sale that emptied it, or to T |
| F258, F259, F260, F261 | Lots with shares left: shares; cost a share in own currency; price at T ÷ that − 1; days since purchase |

Transactions: every row that counts, row `date|ticker|ACTION|currency`, ticker empty for cash rows. Balance rows are not listed.

| Ids | Value |
|---|---|
| F237, F238 | Shares and price as typed, before splits (buys and sales) |
| F239 | Commission or tax as typed, own currency, also when only part of a sale counts (buys, sales, dividends and interest; 0 when blank) |
| F240 | Cost, proceeds or amount, in the context's currency |
| F241 | Realized gain (sales) |

### Charts, in `THB|average|Total` only

On the period's start date (`ALL`: first day), each month's last day inside it, and T. `row` is the date.

| Ids | Value |
|---|---|
| F012 `part=value`, `invested`, `index` | Value; net invested; SPY position's value |
| F013 `row= period=`, also `bench=SPY` | Simple return since the period's start |
| F014 `row= period=` | Gain since the period's start |
| F015; F016 | Cash; the fall |
| F161 `row= period= method=`, also `bench=SPY` and `QQQ` | Return since the period's start. `money` gives r for the stretch so far, never yearly |
| F183 `row= part=volatility`, `sharpe`, `sortino`, `beta`, `alpha` | Rolling figures |
| F201 `part=price`, `part=fall` | SPY's price in baht; below its highest since the context's first day |
| F201 `view=<ticker> part=price`, `part=fall` | The same for everything ever held |

For F013, F014 and F161 the start date itself is 0 (for `ALL`, the first day's own result).

### `any`: prices, the same in every context

Rows: every ticker in `symbols.json` except `THB=X`, `EURUSD=X` and `GC=F`, plus the fund. "Last" is the newest close in the file, never `pre`; "before" is the close before it.

| Ids | Value |
|---|---|
| F264; F272 | Last; before |
| F270; F265, F271, F313, F262 `row= period=1D` | Last − before; last ÷ before − 1 |
| F262 `row= period=` | Last ÷ the newest close on or before the start date − 1. The start date is a week, or 1, 3, 6 or 12 calendar months, before the symbol's own newest day (section 3's rule for short months); `null` when its history starts later |
| F280 | Last ÷ the oldest of the newest 30 closes − 1 |
| F286 | Last ÷ the highest `high` in the 365 days up to the newest row − 1, at most 0. Not for the fund |
| F314 | Open holdings: last ÷ average cost (own currency, `average`) − 1 |
| F325 `row=<ticker>\|<date>` | Everything ever held, on the days of F324: the price on that day, own currency, adjusted for splits. On T that is `pre` where there is one (section 1) |

## 7. Left out, and why

| Figures | Reason |
|---|---|
| F001 | F005 of that portfolio's context |
| F048, F052, F053, F088, F133, F145, F195, F198, F200 | Retired (spec 8.4) |
| F096 to F104 | Passed through from Webull's answer |
| F219 to F222, F224 to F233, F339, F342 to F347 | Calculators: the answer depends on typed inputs. Hand-worked cases: `test_plan.py`. `planned()` in `tests/browser/figures.ts` works them out a second time from F005, F028, F029, F058 and the months of F223 |
| F138 | F150 split over last year's payment dates; the months are F141 |
| F223 | F012 at month ends; whether a month met the plan: `test_plan.py` |
| F266 | Drawn from two prices passed through |
| F247, F248 | Correlation is unchanged and already tested in `test_insights.py` |
| F319 to F321 | Memos and what needs attention: hand-worked cases in `test_memos.py`. The weight in F320 is F021 |
| F322 | How many prices are current, old or absent: `test_finding.py` |
| F329 | A memo's age in days: `test_memos.py` |
| F331 | Expected revenue, passed through from Finnhub: `test_reviews.py` |
| F333 | A breaker's readings, passed on from the memo file: `test_memos.py`; those since the last review: `test_reviews.py` |
| F334 | Forward P/E, passed through from Yahoo |
| F273 to F278, F281 to F297 | Passed through, except F286 |
| F298 to F310 | The candle engine's own tests |
| Texts, dates and counts | Checked by the registry's own reveal steps |

## 8. Where today's app gives another answer

Checked on 2026-12-22 against the server's answers and `main/parity.json`, for Total, World index and Bitcoin, both currencies and both cost bases (Quality and Growth do not exist in today's app). Figures often have more than one cause, so an id can stand in several rows. Every figure not listed here is the same in both. N01 is new and section 7 lists the figures left out, so there is nothing to compare for those. Phase 1 changes these and no others, apart from figures `expected.json` does not hold that use NVDA's value: F137 `part=value`, and the retired ones and calculators of section 7.

| Figures | Today | Expected |
|---|---|---|
| Every figure that includes NVDA's value: F002 to F006, F008 to F014, F016 to F019, F021, F022, F024 to F028, F031, F035, F036, F038, F047, F051, F054 to F056, F059, F060, F067, F069, F070, F073, F077 to F082, F084, F086, F094, F095, F118, F121 to F123, F126 to F130, F151, F154, F155, F158, F160, F161, F163, F165, F166, F168, F169, F172 to F175, F177 to F191, F194, F200, F205, F211 to F213, F218, F250 to F252, F260 | P20: NVDA is valued at the last close, 56.00, because its shares are added up without the split and it looks sold out. Value ฿199.996 too high | The price before the market opens, 55.42, like every other US holding |
| F013, F014, F161 (1M, 3M, 6M, 1Y); F017 to F019 (3M, 6M) | P4: the chart starts a day before the table; a holding's months are 30, 91 and 182 days | One start date everywhere. In 1M the chart ends at 6.93% and the table beside it says 6.75% |
| F262 (1M, 3M, 6M) | P4: the watchlist's months are 30, 91 and 182 days | Calendar months, as everywhere else |
| F017 to F019, F084, F169 | P10: recorded dividends are left out | Total gain includes them |
| F154, F158 to F160 `method=money` | P3: an approximation (modified Dietz) | The rate that solves the flows |
| F155, F057, F056 | A year counted from 491 days, and shown for 273 days of Bitcoin | 490 days; the yearly rate is withheld under 365 |
| F165 to F168, F174 to F182 for Bitcoin's 1Y | The figure since the first trade, labelled 1Y | Withheld: the history is shorter |
| F177 to F180, F183, F185 to F187, F191 | P2: spread over all days, divided by n; volatility shown for a week | Days with money invested, n − 1; withheld under 181 days |
| F177 to F179, F182, F186, F187, F190, F191 `period=6M` | Withheld: the six months to 20 May have 181 days, and 182 were asked for | Shown: six calendar months are always enough |
| Total only: F054, F073, F154, F155, F158, F160, F161, F165, F168, F172, F173, F177 to F187, F189 to F191, F200, where time-weighted | Interest and account fees count in the time-weighted return | Left out. On this ledger that moves a return by at most 0.08 percentage points |
| F011, F016, F047 to F049, F174 to F176, F179, F188, F191; by the first day's costs alone F050, F192, F193, F200 | Two falls: one of the value, whose high drops by the amount taken out, and one of the investments. Selling nearly everything after a small fall reads as −100%, a deposit makes an earlier fall smaller, and a loss on the first day of a period is no fall. Days are counted from the last day at the high | One fall, on the time-weighted return from the period's own start (section 5). Days are counted from the day the high was set |
| F174, its date | The first day of the period when nothing fell | None: the page leaves "Low on" out |
| F141, F142 | P5: payments due in this month next year are dropped | In the first column, so the months add up to the year |
| F261 | P21: rounded to the nearest day, so in the evening a lot bought two days ago shows "3 days" | Whole days between the two dates |
| F213 | The lot's return minus the index's return | The gap in money ÷ cost, with sales taken out of the index too |
| F224 to F226, F229 to F233, for the Total | P12: cash is a row like any holding, and equal weights give it a share too | Cash is no row but a share to keep; equal weights leave it as it is. What is not kept can be spent, also with "Only buy" |
| F229, F231 with new money | Shares of what is there now | Shares of the holdings, the cash and the new money, as the targets are |
| F225, F226, F232, F233 while the targets do not add up | Trades towards targets that add up to more or less than 100% | Withheld |

`parity.json` holds F313 and F314 as percent (1.5), `expected.json` as fractions (0.015).
