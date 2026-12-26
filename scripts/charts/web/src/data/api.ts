// Written by `scripts/py -m scripts.charts.contract` from scripts/charts/contract.py. Change that file, not this one.

export type Period = '1W' | '1M' | '3M' | '6M' | 'YTD' | '1Y' | 'ALL';
export type HoldingPeriod = '1D' | '1W' | '1M' | '3M' | '6M' | 'YTD' | '1Y' | 'ALL';
export type Method = 'simple' | 'money' | 'time';
export type Metric = 'value' | 'cost' | 'gain' | 'loss';
export type Grouping = 'sector' | 'industry' | 'country' | 'kind' | 'currency' | 'broker';
export type Basis = 'average' | 'fifo';
export type Currency = 'THB' | 'USD';
export type SeriesKind = 'value' | 'return' | 'gain' | 'cash' | 'investments_fall' | 'volatility' | 'sharpe' | 'sortino' | 'beta' | 'alpha' | 'index' | 'index_fall' | 'holding_gain' | 'holding_price';
export type Verdict = 'sell' | 'exit' | 'review' | 'buy' | 'hold';
export type BreakerState = 'fired' | 'ok' | 'watch' | 'no_reading' | 'draft';
export type ByMethod = Record<Method, Figure>;
export type Sentence = (Words | Value)[];

export type Words = {
  text: string;
};

/** One number on the screen. */
export type Figure = {
  value: number | null;
  period?: HoldingPeriod;
  method?: Method;
  as_of?: string;
  estimate?: true;
  withheld?: string;
  missing?: string;
};

/** A figure inside a sentence, so that the browser writes it, and can hide it. */
export type Value = {
  id: string;
  figure: Figure;
};

/** How recent the prices of the holdings are. */
export type PriceCount = {
  current: number;
  old: number;
  none: number;
};

/** The last reading of the ledger. */
export type Sheet = {
  ok: boolean | null;
  at: number;
  error: string;
  latest_trade: string;
  read_on: string;
};

/** The same result as money and as a fraction. */
export type Change = {
  amount: Figure;
  pct: Figure;
};

/** One line for the Total and for each portfolio. */
export type PortfolioLine = {
  id: string;
  holdings: number;
  value: Figure;
  share: Figure;
  today: Change;
  unrealized: Change;
  total: Change;
};

export type CashLine = {
  value: Figure;
  share: Figure;
  cost_share: Figure;
  drift: Figure;
  currencies: string;
};

export type Index = {
  id: string;
  name: string;
};

export type Unpriced = {
  ticker: string;
  reason: string;
};

export type Summary = {
  value: Figure;
  cost: Figure;
  net_invested: Figure;
  today: Change;
  yesterday: Change;
  unrealized: Change;
  from_prices: Figure;
  from_currency: Figure;
  realized: Figure;
  income: Figure;
  unrecorded_dividends: Figure;
  trade_fees: Figure;
  account_fees: Figure;
  fees: Figure;
  cash_currency_gain: Figure | null;
  total: Change;
  highest: Figure;
  highest_1y: Figure;
};

/** Since the first trade, each way of measuring. */
export type Methods = {
  simple: Figure;
  time: Figure;
  time_with_cash: Figure | null;
  money_year: Figure;
  money_whole: Figure;
  index_year: Figure;
};

/** The same deposits and withdrawals, made in an index fund. */
export type SameMoney = {
  value: Figure;
  ahead: Figure;
  total: Change;
  today: Change;
  yesterday: Change;
  session: Figure;
};

export type IndexPeriod = {
  gain: Figure;
  returns: ByMethod;
  gap: ByMethod;
};

export type DayMove = {
  day: string;
  pct: Figure;
};

/** The daily returns of a period. */
export type Days = {
  best: DayMove;
  worst: DayMove;
  up: Figure;
};

export type IndexRisk = {
  volatility: Figure;
  sharpe: Figure;
  sortino: Figure;
  calmar: Figure;
  fall: Figure;
  fall_from: string;
  fall_day: string;
  fall_days: Figure;
  recovery: Figure;
  fall_now: Figure;
  longest_fall: Figure;
  days: Days;
};

export type Risk = {
  volatility: Figure;
  sharpe: Figure;
  sortino: Figure;
  calmar: Figure;
  fall: Figure;
  fall_from: string;
  fall_day: string;
  fall_days: Figure;
  recovery: Figure;
  fall_now: Figure;
  longest_fall: Figure;
  days: Days;
  beta: Figure;
  alpha: Figure;
  correlation: Figure;
  index: IndexRisk;
};

export type PeriodRow = {
  id: Period;
  start: string;
  days: number;
  gain: Figure;
  returns: ByMethod;
  finding: Record<Method, Sentence>;
  index: Record<string, IndexPeriod>;
  risk: Risk;
};

/** How far the investments stand below their high, on the time-weighted return since the first trade. */
export type Falls = {
  investments_now: Figure;
  investments: Figure;
  investments_days: Figure;
  investments_from: string;
  investments_to: string;
};

export type RecentRow = {
  id: string;
  label: string;
  title: string;
  pct: Figure;
};

export type Recent = {
  day: RecentRow[];
  week: RecentRow[];
  month: RecentRow[];
};

/** One holding against the same money put in the S&P 500 fund: every purchase, sale and dividend, on its own day. */
export type AgainstIndex = {
  value: Figure;
  gain: Figure;
  ahead: Change;
};

export type HoldingRow = {
  ticker: string;
  name: string;
  portfolio: string;
  currency: string;
  brokers: string[];
  kind: string;
  sector: string;
  industry: string;
  country: string;
  first: string;
  price_date: string | null;
  session: 'pre' | 'post' | null;
  price_old: boolean;
  shares: Figure;
  avg_cost: Figure;
  price: Figure;
  low_52w: Figure;
  high_52w: Figure;
  from_high: Figure;
  value: Figure;
  weight: Figure;
  cost: Figure;
  cost_share: Figure;
  drift: Figure;
  today: Change;
  unrealized: Change;
  from_prices: Figure;
  from_currency: Figure;
  realized: Figure;
  income: Figure;
  dividends: Figure;
  total: Change;
  periods: Record<HoldingPeriod, Change>;
  share_price: Figure;
  fair_price: Figure;
  fair_gap: Figure;
  fair_value: Figure;
  index: AgainstIndex;
};

/** The holdings and the cash together, for the last line of a table that has a line for the cash. */
export type WithCash = {
  value: Figure;
  weight: Figure;
  cost: Figure;
  cost_share: Figure;
  drift: Figure;
};

/** The holdings held now, without the cash. */
export type HoldingTotals = {
  value: Figure;
  weight: Figure;
  cost: Figure;
  today: Change;
  unrealized: Change;
  realized: Figure;
  income: Figure;
  dividends: Figure;
  total: Change;
  ahead: Change;
  periods: Record<HoldingPeriod, Figure>;
  with_cash: WithCash;
};

export type ClosedRow = {
  ticker: string;
  name: string;
  portfolio: string;
  currency: string;
  first: string;
  last: string;
  days: Figure;
  realized: Change;
  cost: Figure;
  income: Figure;
  dividends: Figure;
  total: Figure;
  index: AgainstIndex;
};

export type NamedFigure = {
  name: string;
  value: Figure;
};

export type ClosedStats = {
  count: number;
  winners: number;
  losers: number;
  win_rate: Figure;
  average_win: Figure;
  average_loss: Figure;
  won_per_lost: Figure;
  biggest_win: NamedFigure | null;
  biggest_loss: NamedFigure | null;
  realized: Change;
  cost: Figure;
};

export type Part = {
  id: string;
  amount: Figure;
  share: Figure;
};

/** A holding, or a group by its name. */
export type Slice = {
  id: string;
  amount: Figure;
  share: Figure;
  parts?: Part[];
};

export type Allocation = {
  holdings: Record<Metric, Slice[]>;
  groups: Record<Grouping, Record<Metric, Slice[]>>;
};

export type Concentration = {
  names: number;
  largest: string;
  effective: Figure;
  top1: Figure;
  top3: Figure;
  top5: Figure;
};

export type Correlation = {
  labels: string[];
  matrix: number[][];
  average: number;
  days: number;
  from: string;
  to: string;
};

export type PayerRow = {
  ticker: string;
  name: string;
  currency: string;
  payments: number;
  last_paid: string;
  per_share: Figure;
  annual: Figure;
  share: Figure;
  value: Figure;
  value_share: Figure;
  yield_on_value: Figure;
  yield_on_cost: Figure;
  months: Record<string, Figure>;
};

export type Payment = {
  date: string;
  ticker: string;
  amount: Figure;
};

export type IncomeBar = {
  id: string;
  received: Figure | null;
  projected: Figure | null;
};

/** Projected figures repeat the last twelve months, before tax. */
export type Income = {
  annual: Figure;
  monthly: Figure;
  daily: Figure;
  yield_on_value: Figure;
  yield_on_cost: Figure;
  rows: PayerRow[];
  months: NamedFigure[];
  calendar: Payment[];
  bars: Record<'M' | 'Q' | 'Y', IncomeBar[]>;
};

export type CompanyGain = {
  id: string;
  name: string;
  gain: Figure;
};

export type Earnings = {
  symbol: string;
  name: string;
  date: string;
  days: number;
  when: string;
  eps_estimate: number | null;
  revenue_estimate: number | null;
};

export type FairValue = {
  as_of: string | null;
  covered: Figure;
  value: Figure;
  gap: Figure;
  coverage: Figure;
};

export type PortfolioAnswer = {
  base: Currency;
  basis: Basis;
  portfolio: string;
  as_of: string;
  first_trade: string;
  finding: Sentence;
  prices: PriceCount;
  usdthb: number;
  sheet: Sheet;
  portfolios: PortfolioLine[];
  cash_row: CashLine | null;
  indexes: Index[];
  unpriced: Unpriced[];
  summary: Summary;
  cash: CashLine | null;
  methods: Methods;
  yearly: Record<string, ByMethod>;
  same_money: Record<string, SameMoney>;
  periods: PeriodRow[];
  falls: Falls;
  recent: Recent;
  holdings: HoldingRow[];
  totals: HoldingTotals;
  closed: ClosedRow[];
  closed_stats: ClosedStats;
  allocation: Allocation;
  concentration: Concentration | null;
  correlation: Correlation | null;
  income: Income;
  companies: CompanyGain[];
  earnings: Earnings[];
  fair: FairValue;
};

export type LotStats = {
  count: number;
  closed: number;
  winners: number;
  losers: number;
  beat: number;
  judged: number;
  win_rate: Figure;
  beat_rate: Figure;
  total: Figure;
};

export type LotRow = {
  id: string;
  ticker: string;
  name: string;
  currency: string;
  open: string;
  closed: string | null;
  held: Figure;
  price: Figure;
  bought: Figure;
  left: Figure;
  cost: Figure;
  total: Change;
  index: Change;
};

/** A purchase with shares left, at what it cost itself. */
export type HeldLot = {
  id: string;
  ticker: string;
  open: string;
  shares: Figure;
  cost: Figure;
  gain: Figure;
  held: Figure;
};

export type LotsAnswer = {
  base: Currency;
  basis: Basis;
  portfolio: string;
  as_of: string;
  first_trade: string;
  stats: LotStats;
  lots: LotRow[];
  held: HeldLot[];
};

/** A row of the Sheet as it was typed. */
export type SheetRow = {
  row: number;
  cells: Record<string, string>;
};

export type TradeRow = {
  id: string;
  date: string;
  ticker: string;
  action: 'BUY' | 'SELL' | 'DIVIDEND' | 'INTEREST' | 'FEE' | 'DEPOSIT' | 'WITHDRAW';
  currency: string;
  broker: string;
  shares: Figure | null;
  price: Figure | null;
  fee: Figure | null;
  amount: Figure;
  realized: Figure | null;
  inferred: boolean;
  sheet: SheetRow | null;
};

/** A row of the Sheet that is no transaction: a balance check, or one the app could not use. */
export type OtherRow = {
  row: number;
  cells: Record<string, string>;
  why: string;
  check: boolean;
};

export type TradesAnswer = {
  base: Currency;
  basis: Basis;
  portfolio: string;
  as_of: string;
  first_trade: string;
  rows: TradeRow[];
  others: OtherRow[];
};

export type GridRow = {
  id: string;
  start: string;
  end: string;
  returns: ByMethod;
  index: Record<string, ByMethod>;
  gap: Record<string, ByMethod>;
  realized: Figure | null;
};

export type GridAnswer = {
  base: Currency;
  basis: Basis;
  portfolio: string;
  as_of: string;
  first_trade: string;
  indexes: Index[];
  months: GridRow[];
  quarters: GridRow[];
  years: GridRow[];
};

export type SeriesLine = {
  id: string;
  name: string;
  values: (number | null)[];
};

export type Mark = {
  date: string;
  action: 'BUY' | 'SELL';
};

export type SeriesAnswer = {
  base: Currency;
  basis: Basis;
  portfolio: string;
  as_of: string;
  first_trade: string;
  kind: SeriesKind;
  period: Period;
  method: Method | null;
  dates: string[];
  lines: SeriesLine[];
  marks: Mark[];
  withheld?: string;
};

/** What to trade of one of the securities through which a company is held: its US share, or a Thai receipt on it. */
export type PlanListing = {
  ticker: string;
  trade: Figure;
  shares: Figure;
};

export type PlanRow = {
  id: string;
  value: Figure;
  now: Figure;
  target: Figure;
  typed: boolean;
  gap: Figure;
  trade: Figure;
  listings: PlanListing[];
};

/** The cash of the Total, which has a target of its own. */
export type PlanCash = {
  value: Figure;
  now: Figure;
  target: Figure;
  typed: boolean;
  after: Figure;
};

export type RebalanceAnswer = {
  base: Currency;
  basis: Basis;
  portfolio: string;
  as_of: string;
  first_trade: string;
  rows: PlanRow[];
  cash: PlanCash | null;
  whole: Figure;
  targets: Figure;
  complete: boolean;
  buy: Figure;
  sell: Figure;
  net: Figure;
  new_money: Figure;
  scaled: Record<string, number>;
  equal: Record<string, number>;
};

/** What a month should have brought: the month before, the deposit, and a month's growth at the expected rate. */
export type GoalPlan = {
  value: Figure;
  paid: Figure;
  growth: Figure;
};

export type GoalMet = {
  value: boolean;
  paid: boolean;
  growth: boolean;
};

export type GoalPast = {
  month: string;
  value: Figure;
  paid: Figure;
  growth: Figure;
  plan: GoalPlan;
  met: GoalMet | null;
};

export type GoalPoint = {
  month: string;
  value: Figure;
  paid: Figure;
  growth: Figure;
};

export type GoalAnswer = {
  base: Currency;
  basis: Basis;
  portfolio: string;
  as_of: string;
  first_trade: string;
  monthly: number;
  rate: number;
  years: number;
  value: Figure;
  goal: Figure;
  progress: Figure;
  past: GoalPast[];
  future: GoalPoint[];
};

export type HealthItem = {
  id: string;
  level: 'problem' | 'note';
  title: string;
  lines: string[];
};

export type HealthSource = {
  id: string;
  name: string;
  ok: boolean | null;
  at: number | null;
  detail: string;
};

export type HealthAnswer = {
  as_of: string;
  items: HealthItem[];
  sources: HealthSource[];
  not_assigned: string[];
};

export type Question = {
  id: 'why' | 'how long' | 'proof' | 'price misses' | 'wrong if';
  answered: boolean | null;
};

export type Reading = {
  period: string;
  value: number | boolean;
  text: string;
  source: string;
  recorded?: string;
};

/** A sign, written down in advance, that the reason to own a company no longer holds. */
export type Breaker = {
  kind: 'hard' | 'soft';
  measure: string;
  name: string;
  rule: string;
  limit: string;
  op: '<' | '>' | 'event';
  value: number | boolean;
  periods: number;
  readings: Reading[];
  state: BreakerState;
  next_check: string | null;
  due: boolean;
  note: string;
};

/** The company's own share, in dollars, at the last close. It can open a purchase; it never causes a sale. */
export type MemoPrice = {
  status: 'ok' | 'no_model' | 'failed';
  price: number | null;
  buy: number | null;
  as_of: string | null;
};

export type Memo = {
  id: string;
  name: string;
  tickers: string[];
  portfolios: string[];
  weight: Figure;
  written: boolean;
  draft: boolean;
  claim: string;
  power: string;
  date: string | null;
  age: number | null;
  questions: Question[];
  breakers: Breaker[];
  price: MemoPrice;
  fair_gap: Figure;
  attention: boolean;
  next: string | null;
  verdict: Verdict | null;
  reason: string;
  unsure: boolean;
};

/** A fund, an ETF or bitcoin that the memo file does not name: it needs no memo. */
export type Unneeded = {
  ticker: string;
  name: string;
  portfolio: string;
  weight: Figure;
};

export type MemosAnswer = {
  today: string;
  available: boolean;
  reason: string;
  as_of: string | null;
  old: boolean;
  exit_by: string | null;
  legacy_deadline: string | null;
  memos: Memo[];
  unneeded: Unneeded[];
};

export type AttentionRow = {
  rank: number;
  verdict: 'sell' | 'exit' | 'review' | 'buy' | 'due';
  tickers: string[];
  name: string;
  weight: Figure | null;
  reason: string;
  date: string | null;
  days: number | null;
};

/** Something to know that is not counted. */
export type AttentionLine = {
  kind: 'not_read' | 'draft' | 'price' | 'data';
  text: string;
  tickers: string[];
};

export type AttentionAnswer = {
  today: string;
  state: 'calm' | 'calm_with_gaps' | 'attention' | 'unknown';
  text: string;
  warning: string;
  rows: AttentionRow[];
  first: number;
  more: number;
  lines: AttentionLine[];
  count: number;
  unsure: boolean;
  portfolios: Record<string, number | null>;
};

/** A purchase with shares left, at what it cost itself, and its result against the same money in the S&P 500. */
export type HoldingLot = {
  id: string;
  open: string;
  shares: Figure;
  price: Figure;
  cost: Figure;
  gain: Figure;
  held: Figure;
  index: Change;
};

/** One holding, held now or fully sold. It is always counted in the Total, whichever portfolio is chosen. */
export type HoldingAnswer = {
  base: Currency;
  basis: Basis;
  portfolio: string;
  as_of: string;
  first_trade: string;
  ticker: string;
  name: string;
  of: string;
  currency: string;
  kind: string;
  brokers: string[];
  now: HoldingRow | null;
  sold: ClosedRow | null;
  fees: Figure;
  split: boolean;
  lots: HoldingLot[];
  trades: TradeRow[];
  fair_as_of: string | null;
  against: SeriesAnswer;
  price: SeriesAnswer;
};

/** The memo of a holding as it was when the holding was sold. */
export type KeptMemo = {
  claim: string;
  power: string;
  date: string | null;
  questions: Question[];
  breakers: Breaker[];
};

export type JournalEntry = {
  date: string;
  ticker: string;
  type: 'memo_written' | 'memo_reviewed' | 'breaker_fired' | 'acted' | 'review';
  breaker: string;
  note: string;
  memo: KeptMemo | null;
};

/** What scripts/thesis/journal.json records. Nothing before its first entry is guessed. */
export type JournalAnswer = {
  available: boolean;
  reason: string;
  first: string | null;
  entries: JournalEntry[];
};

/** A breaker's reading written down since the last review. */
export type NewReading = {
  name: string;
  tickers: string[];
  measure: string;
  period: string;
  text: string;
  recorded: string;
  state: BreakerState;
};

export type NewMemo = {
  name: string;
  tickers: string[];
  date: string;
};

/** What is new since the last review; the change is counted from the close of its day. */
export type SinceReview = {
  date: string;
  reviewed: boolean;
  note: string;
  change: Figure;
  added: Figure;
  gain: Figure;
  trades: TradeRow[];
  readings: NewReading[];
  undated: number;
  memos: NewMemo[];
};

/** The fund that new money goes to unless a company earns it. */
export type IndexFund = {
  ticker: string;
  share: Figure;
  target: string;
};

/** The part of the Total that rests on one kind of case. */
export type Resting = {
  id: 'shown' | 'unproven' | 'contradicted' | 'no_memo' | 'unread' | 'unneeded' | 'cash';
  share: Figure;
  names: string[];
};

/** One line of the calendar. */
export type Dated = {
  id: string;
  date: string;
  week: string;
  kind: 'earnings' | 'dividend' | 'memo' | 'breaker' | 'deadline';
  name: string;
  tickers: string[];
  text: string;
  days: number;
  eps: Figure | null;
  revenue: Figure | null;
  amount: Figure | null;
};

export type ReviewsAnswer = {
  base: Currency;
  today: string;
  until: string;
  available: boolean;
  unread: string[];
  since: SinceReview;
  fund: IndexFund | null;
  resting: Resting[];
  calendar: Dated[];
};

export type Decision = {
  id: string;
  date: string;
  lane: 'buy' | 'sale' | 'memo_written' | 'memo_reviewed' | 'breaker_fired' | 'acted' | 'review';
  ticker: string;
  opens: string;
  amount: Figure | null;
  breaker: string;
  note: string;
  no_memo: boolean;
};

/** Purchases and sales beside what the journal says, over every portfolio. */
export type DecisionsAnswer = {
  base: Currency;
  basis: Basis;
  portfolio: string;
  as_of: string;
  first_trade: string;
  available: boolean;
  reason: string;
  first: string | null;
  items: Decision[];
};

/** One finding of the Year in review. */
export type YearSlide = {
  id: 'ended' | 'index' | 'sources' | 'fall' | 'holdings' | 'activity' | 'discipline';
  say: Sentence;
  note: string;
  missing: string;
};

/** One value for each day of the year, from the close it starts from. */
export type YearLine = {
  dates: string[];
  value: number[];
  index: number[] | null;
  investments: (number | null)[];
};

export type YearPart = {
  id: 'start' | 'added' | 'prices' | 'currency' | 'income' | 'fees' | 'end';
  amount: Figure;
  level: number;
};

/** The deepest fall: the day of the high and the day of the low. */
export type YearFall = {
  start: string;
  end: string;
  trades: Mark[];
};

export type YearMade = {
  ticker: string;
  gain: Figure;
};

export type YearWeight = {
  id: string;
  start: Figure;
  end: Figure;
};

export type YearFired = {
  date: string | null;
  ticker: string;
  opens: string;
  breaker: string;
  acted: string | null;
  delay: Figure;
};

export type YearPurchase = {
  date: string;
  ticker: string;
};

/** The Year in review: one calendar year of the Total. */
export type YearAnswer = {
  base: Currency;
  basis: Basis;
  portfolio: string;
  as_of: string;
  first_trade: string;
  year: string;
  years: string[];
  over: boolean;
  start: string;
  end: string;
  slides: YearSlide[];
  line: YearLine;
  parts: YearPart[];
  fall: YearFall | null;
  made: YearMade[];
  weights: YearWeight[];
  fired: YearFired[];
  no_memo: YearPurchase[];
};

/** A list that a fund company publishes. */
export type FundList = {
  name: string;
  url: string;
  day: string;
  published: boolean;
};

export type LookFund = {
  ticker: string;
  value: Figure;
  named: Figure;
  count: number;
  sources: FundList[];
  instead: string;
  why: string;
};

export type LookRow = {
  direct: Figure;
  inside: Figure;
  amount: Figure;
  share: Figure;
  id: string;
  name: string;
  ticker: string | null;
};

export type LookRest = {
  direct: Figure;
  inside: Figure;
  amount: Figure;
  share: Figure;
  count: number;
};

export type LookLine = {
  direct: Figure;
  inside: Figure;
  amount: Figure;
  share: Figure;
};

/** The holdings with each fund replaced by what it holds. */
export type LookAnswer = {
  base: Currency;
  basis: Basis;
  portfolio: string;
  as_of: string;
  first_trade: string;
  whole: Figure;
  funds: LookFund[];
  rows: LookRow[];
  others: LookRest | null;
  unnamed: LookLine | null;
};

export type Answers = {
  '/api/portfolio': PortfolioAnswer;
  '/api/lots': LotsAnswer;
  '/api/trades': TradesAnswer;
  '/api/grid': GridAnswer;
  '/api/series': SeriesAnswer;
  '/api/plan/rebalance': RebalanceAnswer;
  '/api/plan/goal': GoalAnswer;
  '/api/health': HealthAnswer;
  '/api/memos': MemosAnswer;
  '/api/attention': AttentionAnswer;
  '/api/holding': HoldingAnswer;
  '/api/journal': JournalAnswer;
  '/api/reviews': ReviewsAnswer;
  '/api/decisions': DecisionsAnswer;
  '/api/year': YearAnswer;
  '/api/look': LookAnswer;
};
