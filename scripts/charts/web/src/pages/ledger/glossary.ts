// Written by `scripts/py -m scripts.charts.glossary` from GLOSSARY.md. Change that file, not this one.

/** The other terms in a definition stand between double asterisks. */
export const GLOSSARY: { title: string; terms: { name: string; text: string }[] }[] = [
  { title: "What is owned", terms: [
    { name: "Ledger", text: "The record of every trade and cash movement, kept in the Google Sheet. Every figure in Vaultchart is worked out from it." },
    { name: "Holding", text: "One security currently owned, counted across every broker it is held at." },
    { name: "Closed holding", text: "A security that was owned and has been fully sold." },
    { name: "Lot", text: "One purchase of a **Holding**, with its date, quantity and price." },
    { name: "Portfolio", text: "A named set of **Holdings**. Every **Holding** belongs to exactly one **Portfolio**, and a **Portfolio** holds no **Cash**: the cash of its brokers counts only in its **Time-weighted return**." },
    { name: "Cash", text: "Money not invested in any **Holding**. It belongs to the **Total** and to no **Portfolio**." },
    { name: "Total", text: "Every **Portfolio** together, plus **Cash**." },
  ] },
  { title: "What it is worth", terms: [
    { name: "Value", text: "What a **Holding**, **Portfolio** or the **Total** would fetch at the latest known prices, in the display currency." },
    { name: "Cost", text: "What was paid, fees included, for the shares of a **Holding** still owned." },
    { name: "Net invested", text: "Deposits minus withdrawals to date. For a **Portfolio**, money spent on purchases (fees included) minus money received from sales and dividends." },
    { name: "Fair value", text: "What the valuation model says a **Holding** is worth. It is an estimate, and exists only for holdings that have a model." },
  ] },
  { title: "How it has done", terms: [
    { name: "Unrealized gain", text: "**Value** minus **Cost** for shares still owned." },
    { name: "Realized gain", text: "Sale proceeds minus the **Cost** of the shares sold, after fees." },
    { name: "Income", text: "Dividends and interest recorded in the **Ledger**." },
    { name: "Projected income", text: "Dividends expected over the next twelve months if each **Holding** pays what it paid in the last twelve. It is an estimate." },
    { name: "Total gain", text: "**Value** minus **Net invested**. For a **Holding** or a **Portfolio** that is **Unrealized gain** plus **Realized gain** plus **Income**. For the **Total** two more parts are added: the currency gain on **Cash**, less fees charged to the account that belong to no trade. Fees paid on a trade are already inside the unrealized and realized gain, and expected dividends not yet received are not part of it." },
    { name: "Period", text: "A span of time a figure covers, named by its start: one week, one month, three months, six months, year to date, one year, or since the first trade. A month is a calendar month." },
    { name: "Simple return", text: "**Total gain** over a **Period**, divided by the money at work in it: the **Value** at the start plus **Net invested** since. For a single **Holding** the money at work is the **Value** at the start plus purchases since, so selling part of it does not inflate the figure. The return shown wherever no other method is named." },
    { name: "Money-weighted return", text: "The yearly rate that the money earned, given when each deposit and withdrawal happened." },
    { name: "Time-weighted return", text: "The return of the account, with the effect of deposit and withdrawal timing removed. Where the ledger keeps **Cash**, the cash that waits beside the **Holdings** counts in it, as in a broker's own figure; where it keeps none, it is the return of the **Holdings** alone." },
    { name: "Same money in the index", text: "What the **Total** or a **Holding** would be worth if every deposit, purchase, sale and withdrawal had been made in an S&P 500 fund on the same day. For a **Holding**, each dividend received is also taken out of the index position, and that position can be emptied but never go below zero." },
    { name: "Fall from the high", text: "How far the investments stand below their highest level so far, on the **Time-weighted return** of the **Holdings** alone. Money put in or taken out is no part of it." },
  ] },
  { title: "Whether to act", terms: [
    { name: "Memo", text: "The written case for owning a **Holding**: the answers to the playbook's five questions." },
    { name: "Breaker", text: "A measurable condition, written into a **Memo**, that means the case for a **Holding** has failed. A hard breaker means sell; two soft breakers mean sell; one soft breaker means review." },
    { name: "Reading", text: "One reported figure for a **Breaker**, with its period and source." },
    { name: "Verdict", text: "What the playbook says to do with a **Holding** today: buy, hold, review, sell, or exit by a date. It follows from the **Memo** and the **Breakers**, never from a price move alone." },
    { name: "Needs attention", text: "A **Holding** whose **Verdict** is not hold, whose **Memo** is ninety days old or more, or missing, or which has a **Breaker** due for a **Reading**." },
  ] },
  { title: "Looking back", terms: [
    { name: "Year in review", text: "An animated summary of one calendar year of the **Total**." },
  ] },
];
