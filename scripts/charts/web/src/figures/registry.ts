// Every figure the app shows, by id (docs/vaultchart/spec.md, 11.3). The ids are those of docs/vaultchart/research/current-app.md.
// The element that shows a figure carries its id in `data-fig`; tests/browser/registry.spec.ts opens every place listed here
// and looks for it. Only the tests import this file, so it adds nothing to the download.
//
// When a figure moves, change its place. When one is dropped, delete its entry and add the id to `retired` with the reason.

export type Kind =
  | 'dom'        // text on the page
  | 'chart'      // drawn: a canvas or an SVG; a bar or slice that is an element of its own also carries its value
  | 'popover'    // in the tooltip of the marked element, on the pages that are not rebuilt yet
  | 'input'      // a field's value
  | 'canvas';    // on the candle chart, covered by the engine's own tests and not by attribute
/** What the value is. Two words when the figure shows two: "+฿420 (+1.2%)" is `gain percent`. */
export type Format = 'money' | 'gain' | 'price' | 'percent' | 'points' | 'ratio' | 'shares' | 'count' | 'days' | 'date' | 'text';
/** One thing to do before the figure shows. */
export type Step =
  | ['set', key: string, value: unknown]            // a saved setting, put in place before the page opens
  | ['choose', control: string, option: string]     // an option of a labelled group of buttons or of a select
  | ['press', button: string, which?: 'last']       // the first button with this name, or the last
  | ['open', details: string];                      // the details that open on hover, on focus and on tap (ds/Popover.tsx)
/** `part`: only this half of an amount with its percentage, or of what was received and what is expected, is shown here. */
export type Place = { page: string; steps?: Step[]; part?: 'amount' | 'pct' | 'recorded' };
export type Figure = { label: string; kind: Kind; places: Place[]; from: string; format: Format | `${Format} ${Format}` };

export const figures: Record<string, Figure> = {};
/** Figures that are gone, with the reason. Spec 8.4 lists the ones that will go when their page is replaced. */
export const retired: Record<string, string> = {
  F039: 'The same money in the S&P 500. It is F162 for that index.', F044: 'Each index over the period. It is F154 for that index, time-weighted.', F058: 'Net invested. It is F042.',
  F048: 'The deepest fall in value. There is one kind of fall, so it is F050.',
  F052: 'A second copy of the Sharpe ratio. It is F177 of all time.', F053: 'A second copy of beta. It is F181 of all time.',
  F068: 'The name of a period. It is F164.', F070: 'The simple return over a period. It is F154.', F072: 'The simple return of the S&P 500 over a period. It is F154 for that index.',
  F074: 'The holding at the head of its row. It is F020 in every set of columns.', F075: 'The shares held. They are F029.', F080: 'The move of the last session. It is F026, and F024 as a percentage.',
  F081: 'Unrealized gain. It is F027.', F082: 'Unrealized gain as a percentage. It is F025.', F083: 'Realized gain. It is F033.', F085: 'Cost. It is F032.', F086: 'Unrealized gain. It is F027, and F025 as a percentage.',
  F087: 'Realized gain. It is F033.', F088: 'Total gain. It is F035.', F089: 'Dividends expected in a year. They are the expected part of F034.',
  F133: 'Yield on value, again. It is F051.', F143: 'The income projected for a year, again. It is F132.', F144: 'The income of a month on average, again. It is F135.', F145: 'Yield on value, again. It is F051.',
  F165: 'The time-weighted return over a period. It is F154.', F166: 'The total gain over a period. It is F069.', F167: 'The time-weighted return of an index over a period. It is F154 for that index.',
  F172: 'The time-weighted return of a month. It is F158.', F173: 'The time-weighted return of a year. It is F158.',
  F185: 'Volatility of each period. It is F180 with its period.', F186: 'The Sharpe ratio of each period. It is F177 with its period.', F187: 'The Sortino ratio of each period. It is F178 with its period.', F188: 'The deepest fall of each period. It is F174 with its period.',
  F189: 'Beta of each period. It is F181 with its period.', F190: 'Alpha of each period. It is F182 with its period.', F191: 'The Calmar ratio of each period. It is F179 with its period.',
  F192: 'The deepest fall since the first trade, again. It is F050.', F194: 'How far below the high it is now, again. It is F047.', F195: 'A second copy of volatility. It is F180 of all time.', F198: 'A second copy of beta. It is F181 of all time.',
  F200: 'The chart of the fall in the investments. There is one kind of fall, so it is the first choice of F183.',
};

/** The figures of one place (or of several that show the same ones): id, label, where the value comes from, format.
 *  `from` is the field of the API's answer: `portfolio.` is /api/portfolio, `lots.`, `trades.`, `grid.`, `series.` (its kinds), `goal.` and
 *  `rebalance.` (/api/plan) the others. Nothing here is worked out in the browser. */
function at(places: Place | Place[], kind: Kind, rows: [id: string, label: string, from: string, format: Figure['format']][]) {
  for (const [id, label, from, format] of rows) {
    if (figures[id]) throw new Error(`${id} is registered twice`);
    figures[id] = { label, kind, places: [places].flat(), from, format };
  }
}
const on = (page: string, ...steps: Step[]): Place => ({ page, steps });
const home = (...steps: Step[]) => on('/', ...steps), positions = (...steps: Step[]) => on('/holdings', ...steps), closed = (...steps: Step[]) => on('/holdings/closed', ...steps);
const allocation = on('/holdings/allocation'), income = (...steps: Step[]) => on('/performance/income', ...steps), returns = (...steps: Step[]) => on('/performance', ...steps), risk = (...steps: Step[]) => on('/performance/risk', ...steps), purchases = on('/performance/purchases');
const goal = on('/plan/goal'), rebalance = on('/plan'), transactions = on('/ledger'), calendar = on('/reviews/calendar');

// ----- Home -----
const half = (place: Place, part: Place['part']): Place => ({ ...place, part }), opened = (details: string) => home(['open', details]), TABLE: Step = ['press', 'Show as table'];
const gains = opened('Growth: its gains');
at(home(), 'dom', [
  ['F001', 'Each portfolio: Value', 'portfolio.portfolios[].value', 'money'],
  ['F317', 'Each portfolio: Weight', 'portfolio.portfolios[].share', 'percent'],
  ['F318', 'Each portfolio: Holdings', 'portfolio.portfolios[].holdings', 'count'],
  ['F319', 'Each portfolio: Need attention', 'attention.portfolios[]', 'count'],
  ['F320', 'Needs attention: weight', 'attention.rows[].weight', 'percent'],
  ['F321', 'Needs attention: days left', 'attention.rows[].days', 'days'],
  ['F005', 'Portfolio value', 'portfolio.summary.value', 'money'],
  ['F006', 'Today', 'portfolio.summary.today', 'gain percent'],
  ['F010', 'Against the S&P 500', 'portfolio.finding[ahead]', 'money'],
  ['F011', 'Investments below their all-time high', 'portfolio.falls.investments_now', 'percent'],
]);
at(gains, 'dom', [
  ['F002', 'Each portfolio: Today', 'portfolio.portfolios[].today.pct', 'percent'],
  ['F003', 'Each portfolio: Unrealized gain', 'portfolio.portfolios[].unrealized', 'gain percent'],
]);
at([half(home(), 'pct'), gains], 'dom', [['F004', 'Each portfolio: Total gain', 'portfolio.portfolios[].total', 'gain percent']]);
at(opened('Total · 20 May 2026'), 'dom', [['F322', 'How recent the prices are', 'portfolio.prices', 'count']]);
at(opened('Today'), 'dom', [['F008', 'The session before', 'portfolio.summary.yesterday', 'gain percent']]);
at([half(home(), 'pct'), half(returns(), 'pct')], 'dom', [['F009', 'Your return, simple, all time', 'portfolio.summary.total.pct', 'gain percent']]);
at(home(), 'dom', [['F007', 'S&P 500 today', 'portfolio.same_money.SPY.session, today', 'percent']]);
at([home(), home(TABLE)], 'chart', [['F012', 'Value, net invested and the same money in the S&P 500', 'series.value', 'money']]);
at([home(['choose', 'Chart', 'Return']), home(['choose', 'Chart', 'Return'], TABLE)], 'chart', [['F013', 'Simple return, and the same money in the S&P 500', 'series.return, simple', 'percent']]);
const asTable = (chart: string) => [returns(['choose', 'Chart', chart]), returns(['choose', 'Chart', chart], TABLE)];
at(asTable('Gain'), 'chart', [['F014', 'Day by day: Total gain', 'series.gain', 'gain']]);
at(asTable('Cash'), 'chart', [['F015', 'Day by day: Cash', 'series.cash', 'money']]);
at(asTable('Below the high'), 'chart', [['F016', 'Day by day: Below the high', 'series.investments_fall', 'percent']]);
const EVERY = ['Overview', 'Cost', 'Gain', 'Price', 'Detail', 'Valuation'], sets = (...names: string[]) => names.map(name => positions(['choose', 'Columns', name]));
const bars = positions(['choose', 'View', 'Bars']), map = positions(['choose', 'View', 'Map']), pie = positions(['choose', 'View', 'Pie']);
at(bars, 'dom', [
  ['F017', 'Gain', 'portfolio.holdings[].periods[].amount', 'gain'],
  ['F019', 'Gain on what is held now, over the period', 'portfolio.totals.periods[]', 'gain'],
]);
at([bars, map], 'dom', [['F018', 'Simple return', 'portfolio.holdings[].periods[].pct', 'percent']]);
at(sets(...EVERY), 'dom', [['F020', 'Holding', 'portfolio.holdings[].ticker, name', 'text']]);
at([...sets(...EVERY), map, pie, home()], 'dom', [['F021', 'Weight', 'portfolio.holdings[].weight; portfolio.cash.share; portfolio.totals.with_cash.weight', 'percent']]);
at(sets('Overview', 'Price', 'Detail'), 'dom', [['F022', 'Price', 'portfolio.holdings[].price', 'price']]);
at(sets('Overview', 'Detail'), 'dom', [
  ['F023', 'Average cost', 'portfolio.holdings[].avg_cost', 'price'],
  ['F029', 'Shares', 'portfolio.holdings[].shares', 'shares'],
]);
at(sets('Detail'), 'dom', [
  ['F024', 'Today %', 'portfolio.holdings[].today.pct; portfolio.totals.today.pct', 'percent'],
  ['F026', 'Today', 'portfolio.holdings[].today.amount; portfolio.totals.today.amount', 'gain'],
]);
at(sets('Overview', 'Gain', 'Detail'), 'dom', [['F025', 'Unrealized gain %', 'portfolio.holdings[].unrealized.pct; portfolio.totals.unrealized.pct', 'percent']]);
at(sets('Overview', 'Cost', 'Gain', 'Detail'), 'dom', [['F027', 'Unrealized gain', 'portfolio.holdings[].unrealized.amount; portfolio.totals.unrealized.amount', 'gain']]);
at([...sets('Overview', 'Cost', 'Detail'), home()], 'dom', [['F028', 'Value', 'portfolio.holdings[].value; portfolio.cash.value; portfolio.totals.with_cash.value', 'money']]);
at(sets('Cost'), 'dom', [
  ['F030', 'Cost weight', 'portfolio.holdings[].cost_share; portfolio.cash.cost_share; portfolio.totals.with_cash.cost_share', 'percent'],
  ['F031', 'Change in weight', 'portfolio.holdings[].drift; portfolio.cash.drift; portfolio.totals.with_cash.drift', 'points'],
  ['F032', 'Cost', 'portfolio.holdings[].cost; portfolio.totals.with_cash.cost', 'money'],
]);
at(sets('Gain', 'Detail'), 'dom', [
  ['F033', 'Realized gain', 'portfolio.holdings[].realized; portfolio.totals.realized', 'gain'],
  ['F035', 'Total gain', 'portfolio.holdings[].total.amount; portfolio.totals.total.amount', 'gain'],
  ['F036', 'Total gain %', 'portfolio.holdings[].total.pct; portfolio.totals.total.pct', 'percent'],
]);
at(sets('Gain'), 'dom', [
  ['F034', 'Income received, and income expected', 'portfolio.holdings[].income, dividends; portfolio.totals.income, dividends', 'money'],
  ['F090', 'First buy', 'portfolio.holdings[].first', 'date'],
]);
at(sets('Price'), 'dom', [
  ['F037', '52-week range', 'portfolio.holdings[].low_52w, high_52w', 'price price'],
  ['F038', 'From the 52-week high', 'portfolio.holdings[].from_high', 'percent'],
]);
at(sets('Valuation'), 'dom', [
  ['F091', 'Share price', 'portfolio.holdings[].share_price', 'price'],
  ['F092', 'Fair value a share', 'portfolio.holdings[].fair_price', 'price'],
  ['F093', 'To fair value', 'portfolio.holdings[].fair_gap; portfolio.fair.gap', 'percent'],
  ['F094', 'Value', 'portfolio.holdings[].value; portfolio.fair.covered', 'money'],
  ['F095', 'Value at fair value', 'portfolio.holdings[].fair_value; portfolio.fair.value', 'money'],
  ['F341', 'Share of the value that has a model', 'portfolio.fair.coverage', 'percent'],
]);
at(sets('Overview'), 'dom', [['F332', 'Against the same money in the S&P 500', 'portfolio.holdings[].index.ahead; portfolio.totals.ahead; holding.now.index.ahead; holding.sold.index.ahead', 'gain percent']]);
at([returns(), home()], 'dom', [
  ['F162', 'Same money in each benchmark', 'portfolio.same_money[].value', 'money'],
  ['F042', 'Net invested', 'portfolio.summary.net_invested', 'money'],
]);
at([returns(), half(home(), 'pct'), opened('Same money in the S&P 500')], 'dom', [
  ['F041', 'Same money in each benchmark: Since the start', 'portfolio.same_money[].total', 'gain percent'],
]);
at([returns(), opened('Your return')], 'dom', [
  ['F054', 'Time-weighted, all time', 'portfolio.methods.time', 'percent'],
  ['F056', 'Money-weighted, all time and a year', 'portfolio.methods.money_whole, money_year', 'percent percent'],
]);
at([returns(), home()], 'dom', [
  ['F067', 'Total gain', 'portfolio.summary.total.amount', 'gain'],
]);
at(returns(), 'dom', [
  ['F040', 'Same money in each benchmark: Today', 'portfolio.same_money[].today, yesterday', 'gain percent'],
  ['F043', 'Each benchmark: Today', 'portfolio.same_money[].session', 'percent'],
  ['F055', 'Time-weighted, holdings alone, all time', 'portfolio.methods.time_holdings', 'percent'],
  ['F057', 'S&P 500 held throughout, a year', 'portfolio.methods.index_year', 'percent'],
]);
at([returns(), opened('Total gain')], 'dom', [
  ['F059', 'Unrealized gain', 'portfolio.summary.unrealized.amount', 'gain'],
  ['F060', '· from prices', 'portfolio.summary.from_prices', 'gain'],
  ['F061', '· from currency', 'portfolio.summary.from_currency', 'gain'],
  ['F062', 'Realized gain', 'portfolio.summary.realized', 'gain'],
  ['F063', 'Income', 'portfolio.summary.income', 'gain'],
  ['F064', 'Dividends not recorded (estimate)', 'portfolio.summary.unrecorded_dividends', 'money'],
  ['F065', 'Fees of the account, and fees on trades', 'portfolio.summary.account_fees, trade_fees', 'money'],
  ['F066', 'Currency gain on cash', 'portfolio.summary.cash_currency_gain', 'gain'],
]);
at(returns(), 'dom', [
  ['F069', 'Total gain', 'portfolio.periods[].gain', 'gain'],
  ['F071', 'S&P 500 gain, same money', 'portfolio.periods[].index.SPY.gain', 'gain'],
]);
const recent = (step: string) => returns(['press', 'Recent days, weeks and months'], ['choose', 'Each bar is one', step]);
at([recent('Month'), recent('Week'), recent('Day')], 'dom', [['F073', 'Recent days, weeks and months: Return', 'portfolio.recent[]', 'percent']]);

at(opened('Total · 20 May 2026'), 'dom', [['F078', 'Value', 'portfolio.totals.value', 'money']]);

// ----- Ledger, Health -----
at(on('/ledger/health', ['press', 'Check against Webull']), 'dom', [
  ['F096', 'Webull check: holding', 'webull.rows[].ticker', 'text'],
  ['F097', 'Sheet', 'webull.rows[].sheet', 'shares'],
  ['F098', 'Webull', 'webull.rows[].webull', 'shares'],
  ['F099', 'Difference', 'webull.rows[].diff, match, unlabelled', 'shares'],
  ['F100', 'Webull average cost', 'webull.rows[].cost', 'price'],
  ['F101', 'Webull last price', 'webull.rows[].last', 'price'],
  ['F102', 'Holdings checked, and how many differ', 'webull.rows, mismatches', 'count count'],
  ['F103', 'Cash at Webull', 'webull.cash', 'money'],
  ['F104', 'Account value there', 'webull.total_value', 'money'],
]);
at(on('/ledger/health'), 'dom', [
  ['F353', 'About your data', 'health.items[].title, lines', 'text'],
  ['F354', 'Last read', 'health.sources[].at', 'date'],
  ['F355', 'State', 'health.sources[].ok', 'text'],
]);
at(closed(), 'dom', [
  ['F105', 'Win rate', 'portfolio.closed_stats.win_rate', 'percent'],
  ['F106', 'Average win', 'portfolio.closed_stats.average_win', 'gain'],
  ['F107', 'Average loss', 'portfolio.closed_stats.average_loss', 'gain'],
  ['F108', 'Won for every 1 lost', 'portfolio.closed_stats.won_per_lost', 'ratio'],
  ['F109', 'Biggest win', 'portfolio.closed_stats.biggest_win', 'gain'],
  ['F110', 'Biggest loss', 'portfolio.closed_stats.biggest_loss', 'gain'],
  ['F111', 'Closed: holding', 'portfolio.closed[].ticker', 'text'],
  ['F112', 'Closed: realized gain', 'portfolio.closed[].realized.amount; portfolio.closed_stats.realized', 'gain'],
  ['F113', 'Closed: return on cost', 'portfolio.closed[].realized.pct; portfolio.closed_stats.realized', 'percent'],
  ['F114', 'Closed: cost of shares sold', 'portfolio.closed[].cost; portfolio.closed_stats.cost', 'money'],
  ['F115', 'Closed: first buy', 'portfolio.closed[].first', 'date'],
  ['F116', 'Closed: last sale', 'portfolio.closed[].last', 'date'],
  ['F117', 'Closed: days held', 'portfolio.closed[].days', 'days'],
]);

// ----- Holdings, Allocation -----
const dividedBy = (word: string) => on('/holdings/allocation', ['choose', 'Group by', word]), inGroup = on('/holdings/allocation', ['press', 'Technology']);
at(dividedBy('Holding'), 'dom', [
  ['F335', 'Each holding: its value, cost, unrealized gain or loss', 'portfolio.allocation.holdings[].amount', 'money'],
  ['F118', 'Each holding: its share', 'portfolio.allocation.holdings[].share', 'percent'],
]);
at(inGroup, 'dom', [
  ['F336', 'Each holding of a group: its value, cost, unrealized gain or loss there', 'portfolio.allocation.groups[][].parts[].amount', 'money'],
  ['F337', 'Each holding of a group: its share', 'portfolio.allocation.groups[][].parts[].share', 'percent'],
]);
at([allocation, opened('Total · 20 May 2026')], 'dom', [
  ['F125', 'Cash on hand', 'portfolio.cash.value', 'money'],
]);
at(allocation, 'dom', [
  ['F119', 'Sector, industry, country, type, currency or broker', 'portfolio.allocation.groups[][].id', 'text'],
  ['F120', 'Holdings in it', 'portfolio.allocation.groups[][].parts[].id', 'text'],
  ['F121', 'Its value, cost, unrealized gain or loss', 'portfolio.allocation.groups[][].amount', 'money'],
  ['F122', 'Its share', 'portfolio.allocation.groups[][].share', 'percent'],
  ['F123', 'Portfolio value', 'portfolio.summary.value', 'money'],
  ['F124', 'Holdings', 'portfolio.holdings', 'count'],
  ['F126', 'Cash, share of the value', 'portfolio.cash.share', 'percent'],
  ['F127', 'Behaves like', 'portfolio.concentration.effective', 'ratio'],
  ['F128', 'Largest holding', 'portfolio.concentration.top1, largest', 'percent'],
  ['F129', 'Largest 3 together', 'portfolio.concentration.top3', 'percent'],
  ['F130', 'Largest 5 together', 'portfolio.concentration.top5', 'percent'],
  ['F131', 'How spread out the portfolio is, as a sentence', 'portfolio.concentration.names, effective', 'count ratio'],
  ['F391', 'Through the funds: the value of each fund', 'look.funds[].value', 'money'],
  ['F392', 'Through the funds: the part of a fund whose companies are known', 'look.funds[].named', 'percent'],
  ['F393', 'Through the funds: held directly', 'look.rows[].direct', 'money'],
  ['F394', 'Through the funds: held through funds', 'look.rows[].inside', 'money'],
  ['F395', 'Through the funds: together', 'look.rows[].amount; look.others, look.unnamed', 'money'],
  ['F396', 'Through the funds: the share of it', 'look.rows[].share; look.others, look.unnamed', 'percent'],
]);

// ----- Performance, Income -----
at(income(), 'dom', [
  ['F132', 'Projected income, next 12 months', 'portfolio.income.annual', 'money'],
  ['F051', 'Yield on value', 'portfolio.income.yield_on_value', 'percent'],
  ['F134', 'Yield on cost', 'portfolio.income.yield_on_cost', 'percent'],
  ['F135', 'A month, on average', 'portfolio.income.monthly', 'money'],
  ['F136', 'A day, on average', 'portfolio.income.daily', 'money'],
  ['F138', 'Payments in the calendar', 'portfolio.income.calendar[]', 'money'],
  ['F141', 'Projected dividends by holding and month', 'portfolio.income.rows[].months', 'money'],
  ['F142', 'Projected dividends by month', 'portfolio.income.months[]', 'money'],
  ['F146', 'Income: company', 'portfolio.income.rows[].ticker', 'text'],
  ['F147', 'Paid a share, 12 months', 'portfolio.income.rows[].per_share', 'price'],
  ['F148', 'Payments', 'portfolio.income.rows[].payments', 'count'],
  ['F149', 'Last paid', 'portfolio.income.rows[].last_paid', 'date'],
  ['F150', 'Income a year', 'portfolio.income.rows[].annual', 'money'],
  ['F151', 'Yield on value', 'portfolio.income.rows[].yield_on_value', 'percent'],
  ['F152', 'Yield on cost', 'portfolio.income.rows[].yield_on_cost', 'percent'],
]);
at([income(), income(['choose', 'Share of', 'Value'])], 'chart', [['F137', 'Who pays', 'portfolio.income.rows[].share, value_share', 'percent']]);
at([income(), income(['choose', 'Period length', 'Quarterly']), income(['choose', 'Period length', 'Yearly']), income(TABLE)], 'chart', [
  ['F139', 'Dividends received', 'portfolio.income.bars[][].received', 'money'],
  ['F140', 'Dividends projected', 'portfolio.income.bars[][].projected', 'money'],
]);

// ----- Performance -----
at(returns(), 'dom', [
  ['F153', 'Benchmark', 'portfolio.indexes[].name', 'text'],
  ['F154', 'Return over each period', 'portfolio.periods[].returns, index[].returns, finding', 'percent'],
  ['F155', 'Return since the start, a year', 'portfolio.yearly', 'percent'],
  ['F163', 'Ahead or behind', 'portfolio.same_money[].ahead', 'gain'],
  ['F164', 'Each period', 'portfolio.periods[].id', 'text'],
  ['F168', 'Against each benchmark', 'portfolio.periods[].index[].gap', 'points'],
]);
// The chart, the grid by month and the bars, and what is closed until it is asked for.
const shows = (view: string, ...steps: Step[]) => returns(['choose', 'Show', view], ...steps), drawn = ['Months', 'Quarters', 'Years'].map(size => shows('Bars', ['choose', 'Period length', size])), listed = shows('Bars', ['press', 'Show as table', 'last']);
at(asTable('Return'), 'chart', [['F161', 'Day by day: Return', 'series.return', 'percent']]);
at(drawn, 'chart', [['F156', 'Bars: Return by month, quarter or year', 'grid.months[], quarters[], years[]', 'percent']]);
at(listed, 'dom', [['F157', 'Bars: Period', 'grid.months[].id, quarters[], years[]', 'text']]);
at([shows('Returns'), ...drawn, listed], 'dom', [
  ['F158', 'Month by month: Return', 'grid.months[].returns, quarters[], years[]', 'percent'],
  ['F159', 'Month by month: the first benchmark', 'grid.months[].index[], quarters[], years[]', 'percent'],
]);
at([shows('Difference'), ...drawn, listed], 'dom', [['F160', 'Month by month: Difference', 'grid.months[].gap[], quarters[], years[]', 'points']]);
at(shows('Realized gain'), 'dom', [
  ['F170', 'Realized gain: of a month', 'grid.months[].realized', 'gain'],
  ['F171', 'Realized gain: of a year', 'grid.years[].realized', 'gain'],
]);
at(returns(['press', 'What made and lost money']), 'dom', [['F169', 'What made and lost money: Total gain', 'portfolio.companies[].gain', 'gain']]);

// ----- Performance, Risk -----
at(risk(), 'dom', [
  ['F045', 'Highest value', 'portfolio.summary.highest', 'money'],
  ['F046', 'Highest value in a year', 'portfolio.summary.highest_1y', 'money'],
  ['F049', 'From high to low', 'portfolio.periods[].risk.fall_days, index.fall_days, falls.investments_days', 'days'],
  ['F174', 'Deepest fall', 'portfolio.periods[].risk.fall', 'percent'],
  ['F175', 'Below the high now', 'portfolio.periods[].risk.fall_now', 'percent'],
  ['F176', 'Longest stretch below a high', 'portfolio.periods[].risk.longest_fall', 'days'],
  ['F338', 'Time to recover', 'portfolio.periods[].risk.recovery, index.recovery', 'days'],
  ['F177', 'Sharpe ratio', 'portfolio.periods[].risk.sharpe, index.sharpe', 'ratio'],
  ['F178', 'Sortino ratio', 'portfolio.periods[].risk.sortino, index.sortino', 'ratio'],
  ['F179', 'Calmar ratio', 'portfolio.periods[].risk.calmar, index.calmar', 'ratio'],
  ['F180', 'Volatility', 'portfolio.periods[].risk.volatility, index.volatility', 'percent'],
  ['F181', 'Beta', 'portfolio.periods[].risk.beta', 'ratio'],
  ['F182', 'Alpha', 'portfolio.periods[].risk.alpha', 'percent'],
  ['F340', 'Correlation', 'portfolio.periods[].risk.correlation', 'ratio'],
  ['F184', 'Every period: return, time-weighted', 'portfolio.periods[].returns.time', 'percent'],
  ['F193', 'That fall ran', 'portfolio.periods[].risk.fall_from, fall_day, falls.investments_from, investments_to', 'date date'],
  ['F196', 'Best day', 'portfolio.periods[].risk.days.best, index.days.best', 'percent'],
  ['F197', 'Worst day', 'portfolio.periods[].risk.days.worst, index.days.worst', 'percent'],
  ['F199', 'Days that ended up', 'portfolio.periods[].risk.days.up, index.days.up', 'percent'],
]);
at(risk(['choose', 'Period', '1Y']), 'dom', [
  ['F047', 'Investments below their all-time high', 'portfolio.falls.investments_now', 'percent'],
  ['F050', 'Deepest fall since the first trade', 'portfolio.falls.investments', 'percent'],
]);
at(['Below the high', 'Volatility', 'Sharpe', 'Sortino', 'Beta', 'Alpha'].flatMap(measure => [risk(['choose', 'Chart', measure]), risk(['choose', 'Chart', measure], TABLE)]), 'chart', [['F183', 'One measure over time', 'series.investments_fall, volatility, sharpe, sortino, beta, alpha', 'ratio']]);

// ----- Performance, Purchases -----
at([on('/performance/purchases', ['choose', 'Chart', 'Price']), on('/performance/purchases', ['choose', 'Chart', 'Below the high'])], 'chart', [['F201', 'Price of the S&P 500 fund or of a holding, with your purchases and sales', 'series.index, index_fall; marks', 'price']]);
at(purchases, 'dom', [
  ['F202', 'Purchases', 'lots.stats.count, closed', 'count'],
  ['F203', 'Win rate', 'lots.stats.win_rate, winners', 'percent'],
  ['F204', 'Win rate against the S&P 500', 'lots.stats.beat_rate, beat, judged', 'percent'],
  ['F205', 'Gain on all of them', 'lots.stats.total', 'gain'],
  ['F206', 'Holding', 'lots.lots[].ticker, name', 'text'],
  ['F207', 'Bought', 'lots.lots[].open', 'date'],
  ['F208', 'Price', 'lots.lots[].price', 'price'],
  ['F209', 'Shares left, of those bought', 'lots.lots[].left, bought', 'shares shares'],
  ['F210', 'Cost', 'lots.lots[].cost', 'money'],
  ['F211', 'Gain', 'lots.lots[].total.amount', 'gain'],
  ['F212', 'Gain, %', 'lots.lots[].total.pct', 'percent'],
  ['F213', 'Against the S&P 500', 'lots.lots[].index', 'gain percent'],
  ['F214', 'Held', 'lots.lots[].held', 'days'],
]);

// ----- Plan: Goal and Rebalance -----
at(goal, 'input', [
  ['F215', 'Deposit each month', 'typed', 'money'],
  ['F216', 'Expected return', 'typed', 'percent'],
  ['F217', 'For this many years', 'typed', 'count'],
]);
at(goal, 'dom', [
  ['F218', 'Value now', 'portfolio.summary.value', 'money'],
  ['F219', 'My goal', 'goal.goal', 'money'],
  ['F220', 'Progress', 'goal.progress', 'percent'],
  ['F222', 'Planned, by month', 'goal.future[]', 'money'],
  ['F223', 'What it came to, by month', 'goal.past[]', 'money'],
  ['F345', 'What the plan asked, by month', 'goal.past[].plan', 'money'],
]);
at(on('/plan/goal', TABLE), 'chart', [['F221', 'The road there', 'goal.past[], future[]', 'money']]);
at(rebalance, 'dom', [
  ['F224', 'Targets add up to', 'rebalance.targets', 'percent'],
  ['F227', 'Holding', 'rebalance.rows[].id', 'text'],
  ['F228', 'Value', 'rebalance.rows[].value', 'money'],
  ['F229', 'Now', 'rebalance.rows[].now', 'percent'],
  ['F231', 'Gap', 'rebalance.rows[].gap', 'points'],
  ['F342', 'Cash to keep: now', 'rebalance.cash.value, now', 'money percent'],
  ['F346', 'What every share is taken of', 'rebalance.whole', 'money'],
]);
at(rebalance, 'input', [
  ['F230', 'Target', 'typed; rebalance.rows[].target', 'percent'],
  ['F343', 'Cash to keep: Target', 'typed; rebalance.cash.target', 'percent'],
]);
at(on('/plan', ['set', 'newMoney.THB', 60000]), 'dom', [
  ['F225', 'To buy', 'rebalance.buy', 'money'],
  ['F226', 'To sell', 'rebalance.sell', 'money'],
  ['F233', 'Net cash needed', 'rebalance.net', 'money'],
  ['F344', 'Cash afterwards', 'rebalance.cash.after', 'money'],
  ['F339', 'Each share and receipt: Shares', 'rebalance.rows[].listings[].shares', 'shares'],
  ['F232', 'Buy or sell', 'rebalance.rows[].trade', 'money'],
  ['F347', 'Each share and receipt: Buy or sell', 'rebalance.rows[].listings[].trade', 'money'],
]);

// ----- The view of a holding, as a page; the panel shows the same parts -----
// Bought in both markets, with a memo, a model and everything that is known of a company; and one that was sold completely: it has no value, and its sales have a result.
const held = (...steps: Step[]) => on('/h/AAPL', ...steps), sold = (...steps: Step[]) => on('/h/MSFT', ...steps), charted = (last?: 'last') => ['press', 'Show as table', last] as Step;
at(held(), 'dom', [
  ['F249', 'Shares held and average cost', 'holding.now.shares, avg_cost', 'shares price'],
  ['F250', 'Value', 'holding.now.value', 'money'],
  ['F251', 'Unrealized gain', 'holding.now.unrealized', 'gain percent'],
  ['F252', 'Unrealized, from prices and from currency', 'holding.now.from_prices, from_currency', 'gain gain'],
  ['F257', 'Bought', 'holding.lots[].open', 'date'],
  ['F258', 'Shares left', 'holding.lots[].shares', 'shares'],
  ['F259', 'Cost a share', 'holding.lots[].cost', 'price'],
  ['F260', 'Gain a share', 'holding.lots[].gain', 'percent'],
  ['F261', 'Held', 'holding.lots[].held', 'days'],
]);
at([held(), sold()], 'dom', [
  ['F253', 'Realized gain', 'holding.now.realized; holding.sold.realized.amount', 'gain'],
  ['F254', 'Dividends (estimate)', 'holding.now.dividends; holding.sold.dividends', 'money'],
  ['F255', 'First buy', 'holding.now.first; holding.sold.first', 'date'],
  ['F256', 'Trades', 'holding.trades[] that are a purchase or a sale', 'count'],
  ['F323', 'Fees', 'holding.fees', 'money'],
]);
at(held(), 'dom', [
  ['F076', 'Average cost', 'holding.now.avg_cost', 'price'],
  ['F077', 'Price', 'holding.now.price', 'price'],
  ['F079', 'Weight', 'holding.now.weight', 'percent'],
]);
at([held(), sold()], 'dom', [['F084', 'Total gain', 'holding.now.total.amount; holding.sold.total.amount', 'gain']]);
at([held(), held(charted()), sold()], 'chart', [['F324', 'Total gain by day', 'holding.against.lines[].values', 'money']]);
at([held(), held(charted('last')), sold()], 'chart', [['F325', 'Price by day', 'holding.price.lines[].values', 'price']]);
at([held(), sold()], 'chart', [['F333', 'Breaker: its readings', 'memos.memos[].breakers[].readings', 'text']]);
at([held(), on('/reviews/all'), on('/reviews/all', ['choose', 'View', 'Claims'])], 'dom', [['F329', 'Memo age', 'memos.memos[].age', 'days']]);
at([], 'dom', [['F334', 'Forward P/E', 'details.forward_pe', 'ratio']]);
/** What stands on another page as well. */
function also(places: Place | Place[], ids: string) { for (const id of ids.split(' ')) figures[id] = { ...figures[id], places: [...figures[id].places, ...[places].flat()] }; }
also(held(), 'F037 F038 F091 F092 F093 F094 F095 F208 F213');
also([held(), sold()], 'F332');
also([half(held(), 'recorded'), half(sold(), 'recorded')], 'F034');
also(sold(), 'F113 F114 F116 F117');

// ----- Ledger, Transactions; the same rows stand in the view of a holding, and most of them in Reviews -----
const queue = on('/reviews');
at([transactions, queue], 'dom', [['F235', 'Holding', 'trades.rows[].ticker', 'text']]);
at([transactions, held(), sold(), queue], 'dom', [
  ['F234', 'Date', 'trades.rows[].date', 'date'],
  ['F236', 'Side', 'trades.rows[].action', 'text'],
  ['F237', 'Quantity', 'trades.rows[].shares', 'shares'],
  ['F238', 'Price', 'trades.rows[].price', 'price'],
  ['F239', 'Fee', 'trades.rows[].fee', 'money'],
  ['F240', 'Amount', 'trades.rows[].amount', 'money'],
]);
also(on('/performance/decisions'), 'F240');
at([transactions, held(), sold()], 'dom', [['F242', 'Broker', 'trades.rows[].broker', 'text']]);
at([transactions, sold()], 'dom', [['F241', 'Realized gain', 'trades.rows[].realized', 'gain']]);
const beside = on('/ledger', ['choose', 'Rows', 'As in the Sheet']);
also(beside, 'F234 F235 F236 F237 F238 F239 F240 F242');
at(beside, 'dom', [
  ['F350', 'Row', 'trades.rows[].sheet.row, others[].row', 'count'],
  ['F351', 'In the Sheet', 'trades.rows[].sheet.cells, others[].cells', 'text'],
  ['F352', 'Why', 'trades.others[].why', 'text'],
]);

// ----- Reviews -----
const every = on('/reviews/all'), claims = on('/reviews/all', ['choose', 'View', 'Claims']);
also(queue, 'F320 F321');
at(queue, 'dom', [
  ['F326', 'Since the last review: change in the Total, money added, gain or loss', 'reviews.since.change, added, gain', 'gain'],
  ['F327', 'Share of the index fund', 'reviews.fund.share', 'percent'],
  ['F328', 'What the Total rests on', 'reviews.resting[].share', 'percent'],
]);
at([every, claims], 'dom', [['F330', 'Every holding: weight', 'memos.memos[].weight; memos.unneeded[].weight', 'percent']]);
also(every, 'F093');
at(calendar, 'dom', [
  ['F243', 'Company', 'reviews.calendar[].name', 'text'],
  ['F244', 'Earnings date', 'reviews.calendar[].date', 'date'],
  ['F245', 'In', 'reviews.calendar[].days', 'days'],
  ['F246', 'Expected EPS', 'reviews.calendar[].eps', 'price'],
  ['F331', 'Expected revenue', 'reviews.calendar[].revenue', 'price'],
]);
also(calendar, 'F138');
at(allocation, 'dom', [
  ['F247', 'Move together: each pair', 'portfolio.correlation.matrix', 'ratio'],
  ['F248', 'Move together: the average pair', 'portfolio.correlation.average', 'ratio'],
]);

// ----- Markets, Watchlist -----
const watchlist = on('/markets', ['choose', 'Table detail', 'Simple']);
at(watchlist, 'chart', [['F262', 'Change of each symbol over the period', 'watch.changes[]', 'percent']]);
at(watchlist, 'dom', [
  ['F263', 'Symbol and name', 'watch.symbol, name', 'text'],
  ['F264', 'Last', 'watch.last', 'price'],
  ['F265', '% change', 'watch.pct', 'percent'],
]);
at(watchlist, 'chart', [['F266', 'Place in the 52-week range', 'watch.year_low, year_high', 'price price']]);
at(on('/markets', ['choose', 'Table detail', 'All columns']), 'dom', [
  ['F267', 'Symbol', 'watch.symbol', 'text'],
  ['F268', 'Name', 'watch.name', 'text'],
  ['F269', 'Last', 'watch.last', 'price'],
  ['F270', 'Change', 'watch.change', 'price'],
  ['F271', '% Change', 'watch.pct', 'percent'],
  ['F272', 'Prev close', 'watch.prev', 'price'],
  ['F273', 'Open', 'watch.open', 'price'],
  ['F274', 'High', 'watch.high', 'price'],
  ['F275', 'Low', 'watch.low', 'price'],
  ['F276', 'Outside hours', 'watch.ext.pct, ext.price', 'percent price'],
  ['F277', 'Volume', 'watch.volume', 'count'],
  ['F278', 'Avg vol (3M)', 'watch.avg_volume', 'count'],
]);
at(watchlist, 'chart', [['F281', 'Last 30 sessions', 'watch.spark', 'price']]);
at(watchlist, 'dom', [
  ['F279', 'Company', 'details.name, exchange, symbol', 'text'],
  ['F280', 'Last 30 sessions', 'watch.spark_change', 'percent'],
  ['F282', 'Last price', 'watch.last', 'price'],
  ['F283', 'Change', 'watch.change, pct', 'price percent'],
  ['F284', 'Pre-market or after hours', 'watch.ext.price, ext.pct', 'price percent'],
  ['F285', 'Market cap', 'details.market_cap', 'money'],
  ['F286', 'From 52-week high', 'watch.from_high', 'percent'],
  ['F287', 'P/E', 'details.pe', 'ratio'],
  ['F288', 'Analysts', 'details.consensus', 'text'],
  ['F289', 'EV/EBITDA', 'details.ev_ebitda', 'ratio'],
  ['F290', 'Revenue growth', 'details.growth', 'percent'],
  ['F291', '52-week range', 'watch.year_low, year_high', 'price price'],
  ['F292', 'Against its own five years: now', 'details.valuation[].now, label', 'ratio'],
  ['F293', 'Against its own five years: low and high', 'details.valuation[].low, valuation[].high', 'ratio ratio'],
  ['F294', 'Next earnings', 'details.earnings.t', 'date'],
  ['F295', 'EPS estimate', 'details.earnings.eps', 'price'],
  ['F296', 'Revenue estimate', 'details.earnings.revenue', 'money'],
  ['F297', 'Recent headlines', 'details.news', 'text'],
]);
also(watchlist, 'F334');
also([held(), sold()], 'F279 F280 F281 F282 F283 F285 F286 F287 F288 F289 F290 F291 F294 F295 F296 F334');
also(held(), 'F284 F292 F293 F297');

// ----- the Year in review: a slide for each finding, and the last one with all of them -----
const slide = (n: number) => on(`/year/2026?slide=${n}`), told = (n: number) => [slide(n), slide(8)];
at(told(1), 'dom', [['F370', 'Value when the year ends', 'year.slides[ended]', 'money'], ['F371', 'Simple return of the year', 'year.slides[ended]', 'percent']]);
at(told(2), 'dom', [['F372', 'The S&P 500 with the same money, when the year ends', 'year.slides[index]', 'money'], ['F373', 'Ahead of it, or behind', 'year.slides[index]', 'money']]);
at(told(3), 'dom', [
  ['F374', 'The year: Put in', 'year.slides[sources], parts[added]', 'money'],
  ['F375', 'The year: Prices', 'year.slides[sources], parts[prices]', 'money'],
  ['F376', 'The year: Currency', 'year.slides[sources], parts[currency]', 'money'],
  ['F377', 'The year: Income', 'year.slides[sources], parts[income]', 'money'],
  ['F378', 'The year: Fees', 'year.slides[sources], parts[fees]', 'money'],
]);
at(slide(3), 'dom', [['F389', 'Value when the year began', 'year.parts[start]', 'money']]);
also(slide(3), 'F370');
at(told(4), 'dom', [['F379', 'The deepest fall of the year', 'year.slides[fall]', 'percent'], ['F380', 'Purchases and sales in that stretch', 'year.slides[fall]', 'count']]);
at(told(5), 'dom', [['F381', 'Share of the gains of the best three', 'year.slides[holdings]', 'percent'], ['F382', 'What the worst one cost', 'year.slides[holdings]', 'money']]);
at(slide(5), 'dom', [['F387', 'What a holding made in the year', 'year.made[].gain', 'gain']]);
at(told(6), 'dom', [['F383', 'Holdings opened and closed, and trades', 'year.slides[activity]', 'count'], ['F384', 'Fees of the year', 'year.slides[activity]', 'money']]);
at(slide(6), 'dom', [['F388', 'Weight when the year began, and when it ends', 'year.weights[].start, weights[].end', 'percent']]);
at(told(7), 'dom', [['F385', 'Breakers that fired, those acted on, purchases with no memo', 'year.slides[discipline]', 'count']]);
at([slide(1), slide(2), slide(3), half(slide(4), 'pct')], 'chart', [['F390', 'The last day of a line, and both ends of the fall', 'year.line', 'money']]);

// ----- Markets, Chart -----
const chart = on('/markets/chart/SPY');
at(chart, 'canvas', [
  ['F298', 'Price', 'chart.bars', 'price'],
  ['F299', 'Last price', 'chart.bars', 'price'],
  ['F300', 'Your average cost and gain', 'holdings.positions[].avg_cost, qty', 'price percent'],
  ['F301', 'Your trades', 'trades', 'price'],
  ['F302', 'Entry levels', 'levels', 'price percent'],
  ['F303', 'Pre-market or after hours', 'ext', 'price percent'],
  ['F304', 'Legend: open, high, low, close', 'chart.bars', 'price'],
  ['F305', 'Legend: change', 'chart.bars', 'price percent'],
  ['F306', 'Legend: your trades on that bar', 'trades', 'shares price'],
  ['F307', 'Legend: indicator values', 'chart.bars', 'price'],
  ['F308', 'Price and date under the pointer', 'chart.bars', 'price date'],
  ['F309', 'Measure tool', 'chart.bars', 'price percent'],
  ['F310', 'Fibonacci levels', 'chart.bars', 'price'],
]);
at(chart, 'dom', [
  ['F311', 'Trades up to', 'holdings.latest_trade', 'date'],
  ['F312', 'Holding: price', 'quotes.price', 'price'],
  ['F313', 'Holding: today', 'quotes.pct', 'percent'],
  ['F314', 'Holding: gain', 'holdings.positions[].gain', 'percent'],
  ['F316', 'Watchlist: price and today', 'quotes.price, pct', 'price percent'],
]);
at(chart, 'popover', [['F315', 'Holding: shares, average cost and brokers', 'holdings.positions[].qty, avg_cost, brokers', 'shares price']]);
at([chart, on('/markets/chart/SPY', TABLE), held(['choose', 'Price as', 'Daily candles'])], 'dom', [['F365', 'The candle chart in words', 'chart.bars; holdings.positions[].avg_cost; trades', 'text']]);
at([on('/markets/chart/SPY', TABLE), held(['choose', 'Price as', 'Daily candles'], charted('last'))], 'dom', [['F366', 'Bars as a table: open, high, low, close', 'chart.bars', 'price'], ['F367', 'Bars as a table: volume', 'chart.bars', 'count']]);
