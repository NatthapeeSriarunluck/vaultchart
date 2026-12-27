# Vaultchart

The portfolio tracker in this repository: it reads the trade ledger and shows what is owned, what it is worth, how it has done and whether any holding needs a decision.

## Language

### What is owned

**Ledger**:
The record of every trade and cash movement, kept in the Google Sheet. Every figure in Vaultchart is worked out from it.
_Avoid_: Transactions file, trades file, database

**Holding**:
One security currently owned, counted across every broker it is held at.
_Avoid_: Position (as a separate idea), asset, line

**Closed holding**:
A security that was owned and has been fully sold.
_Avoid_: Closed position, sold stock

**Lot**:
One purchase of a **Holding**, with its date, quantity and price.
_Avoid_: Tranche, buy

**Portfolio**:
A named set of **Holdings**. Every **Holding** belongs to exactly one **Portfolio**, and a **Portfolio** holds no **Cash**: the cash of its brokers counts only in its **Time-weighted return**.
_Avoid_: Group, sleeve, bucket, account

**Cash**:
Money not invested in any **Holding**. It belongs to the **Total** and to no **Portfolio**.

**Total**:
Every **Portfolio** together, plus **Cash**.
_Avoid_: All, "the portfolio" (when it means everything)

### What it is worth

**Value**:
What a **Holding**, **Portfolio** or the **Total** would fetch at the latest known prices, in the display currency.
_Avoid_: Market value, balance, net worth

**Cost**:
What was paid, fees included, for the shares of a **Holding** still owned.
_Avoid_: Cost basis, cost value, book value

**Net invested**:
Deposits minus withdrawals to date. For a **Portfolio**, money spent on purchases (fees included) minus money received from sales and dividends.
_Avoid_: Cash deposits, invested capital, contributions

**Fair value**:
What the valuation model says a **Holding** is worth. It is an estimate, and exists only for holdings that have a model.
_Avoid_: Intrinsic value, target price

### How it has done

**Unrealized gain**:
**Value** minus **Cost** for shares still owned.
_Avoid_: Unr. gain, paper gain, open gain

**Realized gain**:
Sale proceeds minus the **Cost** of the shares sold, after fees.
_Avoid_: Closed gain, booked profit

**Income**:
Dividends and interest recorded in the **Ledger**.
_Avoid_: Passive income, payouts

**Projected income**:
Dividends expected over the next twelve months if each **Holding** pays what it paid in the last twelve. It is an estimate.
_Avoid_: Upcoming dividends, forward income

**Total gain**:
**Value** minus **Net invested**. For a **Holding** or a **Portfolio** that is **Unrealized gain** plus **Realized gain** plus **Income**. For the **Total** two more parts are added: the currency gain on **Cash**, less fees charged to the account that belong to no trade. Fees paid on a trade are already inside the unrealized and realized gain, and expected dividends not yet received are not part of it.
_Avoid_: Profit, P&L, total profit, total return (for an amount)

**Period**:
A span of time a figure covers, named by its start: one week, one month, three months, six months, year to date, one year, or since the first trade. A month is a calendar month.
_Avoid_: Range, window, timeframe, zoom

**Simple return**:
**Total gain** over a **Period**, divided by the money at work in it: the **Value** at the start plus **Net invested** since. For a single **Holding** the money at work is the **Value** at the start plus purchases since, so selling part of it does not inflate the figure. The return shown wherever no other method is named.

**Money-weighted return**:
The yearly rate that the money earned, given when each deposit and withdrawal happened.
_Avoid_: IRR, MWR (in text shown to the reader)

**Time-weighted return**:
The return of the account, with the effect of deposit and withdrawal timing removed. Where the ledger keeps **Cash**, the cash that waits beside the **Holdings** counts in it, as in a broker's own figure; where it keeps none, it is the return of the **Holdings** alone.
_Avoid_: TWR (in text shown to the reader)

**Same money in the index**:
What the **Total** or a **Holding** would be worth if every deposit, purchase, sale and withdrawal had been made in an S&P 500 fund on the same day. For a **Holding**, each dividend received is also taken out of the index position, and that position can be emptied but never go below zero.
_Avoid_: Benchmark value, counterfactual, what-if

**Fall from the high**:
How far the investments stand below their highest level so far, on the **Time-weighted return** of the **Holdings** alone. Money put in or taken out is no part of it.
_Avoid_: Drawdown (in text shown to the reader), % off high

### Whether to act

**Memo**:
The written case for owning a **Holding**: the answers to the playbook's five questions.
_Avoid_: Thesis (for the document), note, write-up

**Breaker**:
A measurable condition, written into a **Memo**, that means the case for a **Holding** has failed. A hard breaker means sell; two soft breakers mean sell; one soft breaker means review.
_Avoid_: Stop, trigger, alert, gate

**Reading**:
One reported figure for a **Breaker**, with its period and source.
_Avoid_: Data point, check

**Verdict**:
What the playbook says to do with a **Holding** today: buy, hold, review, sell, or exit by a date. It follows from the **Memo** and the **Breakers**, never from a price move alone.
_Avoid_: Signal, rating, recommendation, action

**Needs attention**:
A **Holding** whose **Verdict** is not hold, whose **Memo** is ninety days old or more, or missing, or which has a **Breaker** due for a **Reading**.
_Avoid_: Alert, warning, to-do

### Looking back

**Year in review**:
An animated summary of one calendar year of the **Total**.
_Avoid_: Wrap
