"""What every portfolio route answers (docs/vaultchart/spec.md 9.3), written once.

The TypedDicts below are the contract. `problems()` compares a real answer with them, and the browser's types are
written from them:
  scripts/py -m scripts.charts.contract            rewrite scripts/charts/web/src/data/api.ts

Rules that hold in every answer:
  * A number the owner reads is a Figure: a value, or None with the reason in `withheld` (it could be worked out, but
    would mislead) or `missing` (something could not be read). Plain numbers are only counts and points of a line.
  * Shares and returns are fractions: 0.05 is 5%.
  * A return with a value says its period and its method.
"""
import types
import typing
from pathlib import Path
from typing import Literal, NotRequired, TypedDict

TYPESCRIPT = Path(__file__).parent / "web/src/data/api.ts"

Period = Literal["1W", "1M", "3M", "6M", "YTD", "1Y", "ALL"]
HoldingPeriod = Literal["1D", "1W", "1M", "3M", "6M", "YTD", "1Y", "ALL"]
Method = Literal["simple", "money", "time"]
Metric = Literal["value", "cost", "gain", "loss"]
Grouping = Literal["sector", "industry", "country", "kind", "currency", "broker"]
Basis = Literal["average", "fifo"]
Currency = Literal["THB", "USD"]


class Figure(TypedDict):
    """One number on the screen."""
    value: float | None
    period: NotRequired[HoldingPeriod]
    method: NotRequired[Method]
    as_of: NotRequired[str]                    # only when it is older than the answer's own as_of
    estimate: NotRequired[Literal[True]]
    withheld: NotRequired[str]
    missing: NotRequired[str]


class Change(TypedDict):
    """The same result as money and as a fraction."""
    amount: Figure
    pct: Figure


ByMethod = dict[Method, Figure]


class Words(TypedDict):
    text: str


class Value(TypedDict):
    """A figure inside a sentence, so that the browser writes it, and can hide it."""
    id: str                                    # what it is: "ahead", "you" or "index"
    figure: Figure


Sentence = list[Words | Value]


# ---------- the parts every portfolio route starts with ----------
class About(TypedDict):
    base: Currency
    basis: Basis
    portfolio: str                             # "Total", or a portfolio's name
    as_of: str
    first_trade: str


class Sheet(TypedDict):
    """The last reading of the ledger."""
    ok: bool | None
    at: float                                  # seconds since 1970; 0 before the first reading
    error: str
    latest_trade: str
    read_on: str


class Index(TypedDict):
    id: str                                    # the fund's ticker
    name: str


class PortfolioLine(TypedDict):
    """One line for the Total and for each portfolio."""
    id: str
    holdings: int
    value: Figure
    share: Figure                              # of the Total
    today: Change
    unrealized: Change
    total: Change                              # total gain and simple return since the first trade


class Unpriced(TypedDict):
    ticker: str
    reason: str


# ---------- /api/portfolio ----------
class Summary(TypedDict):
    value: Figure
    cost: Figure
    net_invested: Figure
    today: Change                              # each holding's own latest session, on the shares held now
    yesterday: Change                          # the session before it
    unrealized: Change
    from_prices: Figure                        # the two parts of the unrealized gain
    from_currency: Figure
    realized: Figure
    income: Figure
    unrecorded_dividends: Figure               # an estimate, never part of the total gain
    trade_fees: Figure                         # already inside the realized and unrealized gain
    account_fees: Figure                       # fees that belong to no trade
    fees: Figure                               # both together
    cash_currency_gain: Figure | None          # None when this portfolio holds no cash
    total: Change
    highest: Figure
    highest_1y: Figure


class CashLine(TypedDict):
    value: Figure
    share: Figure
    cost_share: Figure
    drift: Figure
    currencies: str                            # "THB + USD"


class Methods(TypedDict):
    """Since the first trade, each way of measuring."""
    simple: Figure
    time: Figure
    time_with_cash: Figure | None
    money_year: Figure
    money_whole: Figure
    index_year: Figure                         # the S&P 500 fund's own price, a year


class SameMoney(TypedDict):
    """The same deposits and withdrawals, made in an index fund."""
    value: Figure
    ahead: Figure                              # this portfolio's total gain minus that of the index position
    total: Change
    today: Change
    yesterday: Change
    session: Figure                            # the fund's own latest session, in the display currency


class IndexPeriod(TypedDict):
    gain: Figure
    returns: ByMethod
    gap: ByMethod                              # the portfolio's return minus the index's


class DayMove(TypedDict):
    day: str
    pct: Figure


class Days(TypedDict):
    """The daily returns of a period."""
    best: DayMove
    worst: DayMove
    up: Figure                                 # of the days that moved, how many ended up


class IndexRisk(TypedDict):
    volatility: Figure
    sharpe: Figure
    sortino: Figure
    calmar: Figure
    fall: Figure                               # the deepest in the period: on the time-weighted return, or on the index fund's price
    fall_from: str                             # the day of the high it fell from; empty when nothing fell
    fall_day: str                              # the day of the low
    fall_days: Figure                          # from that high to that low
    recovery: Figure                           # days from that low until it was back at the high; none while it is not
    fall_now: Figure
    longest_fall: Figure                       # days
    days: Days


class Risk(IndexRisk):
    beta: Figure
    alpha: Figure
    correlation: Figure                        # of the daily returns with those of the S&P 500 fund
    index: IndexRisk                           # the S&P 500 fund over the same days


class PeriodRow(TypedDict):
    id: Period
    start: str                                 # the close the period starts from; the first trade's day for "ALL"
    days: int
    gain: Figure
    returns: ByMethod
    finding: dict[Method, Sentence]            # what to lead with, for each way of measuring (spec 7.9)
    index: dict[str, IndexPeriod]
    risk: Risk


class Falls(TypedDict):
    """How far the investments stand below their high, on the time-weighted return since the first trade."""
    investments_now: Figure
    investments: Figure                        # the deepest
    investments_days: Figure                   # from that high to that low
    investments_from: str
    investments_to: str


class RecentRow(TypedDict):
    id: str                                    # a date, or a month
    label: str
    title: str
    pct: Figure


class Recent(TypedDict):
    day: list[RecentRow]
    week: list[RecentRow]
    month: list[RecentRow]


class AgainstIndex(TypedDict):
    """One holding against the same money put in the S&P 500 fund: every purchase, sale and dividend, on its own day."""
    value: Figure                              # what that would be worth now
    gain: Figure                               # its total gain
    ahead: Change                              # the holding's total gain minus it, and that over everything spent on the holding


class HoldingRow(TypedDict):
    ticker: str
    name: str
    portfolio: str
    currency: str
    brokers: list[str]
    kind: str
    sector: str
    industry: str
    country: str
    first: str
    price_date: str | None                     # None when the price is the last trade's
    session: Literal["pre", "post"] | None     # the price is from before the market opens, or from after it closed
    price_old: bool                            # the newest price is more than four days old
    shares: Figure
    avg_cost: Figure                           # own currency, like price, low and high
    price: Figure
    low_52w: Figure
    high_52w: Figure
    from_high: Figure
    value: Figure
    weight: Figure
    cost: Figure
    cost_share: Figure
    drift: Figure                              # weight minus cost share
    today: Change
    unrealized: Change
    from_prices: Figure
    from_currency: Figure
    realized: Figure
    income: Figure                             # recorded dividends
    dividends: Figure                          # what it should have paid, an estimate
    total: Change                              # total gain, over everything ever spent on it
    periods: dict[HoldingPeriod, Change]
    share_price: Figure                        # the US share behind it, in dollars
    fair_price: Figure
    fair_gap: Figure
    fair_value: Figure
    index: AgainstIndex


class WithCash(TypedDict):
    """The holdings and the cash together, for the last line of a table that has a line for the cash."""
    value: Figure
    weight: Figure
    cost: Figure
    cost_share: Figure
    drift: Figure


class HoldingTotals(TypedDict):
    """The holdings held now, without the cash."""
    value: Figure
    weight: Figure
    cost: Figure
    today: Change
    unrealized: Change
    realized: Figure
    income: Figure
    dividends: Figure
    total: Change
    ahead: Change                              # against the same money in the S&P 500, as in AgainstIndex
    periods: dict[HoldingPeriod, Figure]
    with_cash: WithCash


class ClosedRow(TypedDict):
    ticker: str
    name: str
    portfolio: str
    currency: str
    first: str
    last: str
    days: Figure
    realized: Change                           # pct is over the cost of the shares sold
    cost: Figure
    income: Figure
    dividends: Figure
    total: Figure
    index: AgainstIndex


class NamedFigure(TypedDict):
    name: str
    value: Figure


class ClosedStats(TypedDict):
    count: int
    winners: int
    losers: int
    win_rate: Figure
    average_win: Figure
    average_loss: Figure
    won_per_lost: Figure
    biggest_win: NamedFigure | None
    biggest_loss: NamedFigure | None
    realized: Change
    cost: Figure


class Part(TypedDict):
    id: str                                    # a ticker or "Cash"
    amount: Figure                             # under a broker, only what is kept there
    share: Figure                              # of everything, not of the group


class Slice(Part):
    """A holding, or a group by its name."""
    parts: NotRequired[list[Part]]             # the holdings in the group, largest first


class Allocation(TypedDict):
    holdings: dict[Metric, list[Slice]]
    groups: dict[Grouping, dict[Metric, list[Slice]]]


class Concentration(TypedDict):
    names: int
    largest: str
    effective: Figure
    top1: Figure
    top3: Figure
    top5: Figure


# "from" is a word Python keeps for itself, so this one is written the other way.
Correlation = TypedDict("Correlation", {"labels": list[str], "matrix": list[list[float]], "average": float, "days": int, "from": str, "to": str})


class PayerRow(TypedDict):
    ticker: str
    name: str
    currency: str
    payments: int
    last_paid: str
    per_share: Figure                          # own currency, last twelve months
    annual: Figure
    share: Figure                              # of the projected year
    value: Figure
    value_share: Figure                        # of the value of the holdings that pay
    yield_on_value: Figure
    yield_on_cost: Figure
    months: dict[str, Figure]                  # only the months it is expected to pay in


class Payment(TypedDict):
    date: str
    ticker: str
    amount: Figure


class IncomeBar(TypedDict):
    id: str                                    # 2026-05, 2026-Q2 or 2026
    received: Figure | None
    projected: Figure | None


class Income(TypedDict):
    """Projected figures repeat the last twelve months, before tax."""
    annual: Figure
    monthly: Figure
    daily: Figure
    yield_on_value: Figure
    yield_on_cost: Figure
    rows: list[PayerRow]
    months: list[NamedFigure]                  # the next twelve; they add up to `annual`
    calendar: list[Payment]
    bars: dict[Literal["M", "Q", "Y"], list[IncomeBar]]


class CompanyGain(TypedDict):
    id: str                                    # the company's ticker; a fund's own
    name: str
    gain: Figure


class Earnings(TypedDict):
    symbol: str
    name: str
    date: str
    days: int
    when: str
    eps_estimate: float | None
    revenue_estimate: float | None


class FairValue(TypedDict):
    as_of: str | None
    covered: Figure
    value: Figure
    gap: Figure
    coverage: Figure


class PriceCount(TypedDict):
    """How recent the prices of the holdings are."""
    current: int
    old: int                                   # the newest price is more than four days old
    none: int                                  # no price could be read, so the last trade's stands in


class PortfolioAnswer(About):
    finding: Sentence                          # one sentence for Home, over the whole history (spec 7.9)
    prices: PriceCount
    usdthb: float
    sheet: Sheet
    portfolios: list[PortfolioLine]            # the Total first
    cash_row: CashLine | None                  # the Total's cash, to stand under the portfolios whichever is chosen
    indexes: list[Index]
    unpriced: list[Unpriced]
    summary: Summary
    cash: CashLine | None
    methods: Methods
    yearly: dict[str, ByMethod]                # "me" and each index, since the first trade
    same_money: dict[str, SameMoney]
    periods: list[PeriodRow]
    falls: Falls
    recent: Recent
    holdings: list[HoldingRow]
    totals: HoldingTotals
    closed: list[ClosedRow]
    closed_stats: ClosedStats
    allocation: Allocation
    concentration: Concentration | None
    correlation: Correlation | None
    income: Income
    companies: list[CompanyGain]               # best first
    earnings: list[Earnings]
    fair: FairValue


# ---------- /api/lots ----------
class LotRow(TypedDict):
    id: str                                    # ticker|date, with a number behind it for a second purchase that day
    ticker: str
    name: str
    currency: str
    open: str
    closed: str | None
    held: Figure                               # days
    price: Figure                              # after splits, own currency
    bought: Figure
    left: Figure
    cost: Figure
    total: Change
    index: Change                              # the gap to the same money in the S&P 500, and that gap over the cost


class HeldLot(TypedDict):
    """A purchase with shares left, at what it cost itself."""
    id: str
    ticker: str
    open: str
    shares: Figure
    cost: Figure                               # a share, own currency
    gain: Figure                               # price over cost
    held: Figure


class LotStats(TypedDict):
    count: int
    closed: int
    winners: int
    losers: int
    beat: int
    judged: int
    win_rate: Figure
    beat_rate: Figure
    total: Figure


class LotsAnswer(About):
    stats: LotStats
    lots: list[LotRow]                         # newest first
    held: list[HeldLot]                        # oldest first


# ---------- /api/trades ----------
class SheetRow(TypedDict):
    """A row of the Sheet as it was typed."""
    row: int                                   # its number there
    cells: dict[str, str]                      # column -> what stands in it, without the empty ones


class TradeRow(TypedDict):
    id: str                                    # date|ticker|ACTION|currency, with a number behind it when that repeats
    date: str
    ticker: str
    action: Literal["BUY", "SELL", "DIVIDEND", "INTEREST", "FEE", "DEPOSIT", "WITHDRAW"]
    currency: str
    broker: str
    shares: Figure | None                      # as typed, before splits
    price: Figure | None
    fee: Figure | None
    amount: Figure
    realized: Figure | None
    inferred: bool                             # booked by the app from a balance check, not typed in the Sheet
    sheet: SheetRow | None                     # the row it was made from; None for one the app booked


class OtherRow(SheetRow):
    """A row of the Sheet that is no transaction: a balance check, or one the app could not use."""
    why: str
    check: bool                                # a balance check


class TradesAnswer(About):
    rows: list[TradeRow]                       # newest first
    others: list[OtherRow]                     # newest first; with the Total only, as they belong to no portfolio


# ---------- /api/grid ----------
class GridRow(TypedDict):
    id: str                                    # 2026-05, 2026-Q2 or 2026
    start: str
    end: str
    returns: ByMethod
    index: dict[str, ByMethod]
    gap: dict[str, ByMethod]
    realized: Figure | None                    # None when nothing was sold


class GridAnswer(About):
    indexes: list[Index]
    months: list[GridRow]                      # oldest first
    quarters: list[GridRow]
    years: list[GridRow]


# ---------- /api/series ----------
SeriesKind = Literal["value", "return", "gain", "cash", "investments_fall",
                     "volatility", "sharpe", "sortino", "beta", "alpha", "index", "index_fall",
                     "holding_gain", "holding_price"]
SERIES_KINDS = tuple(k for k in typing.get_args(SeriesKind) if not k.startswith("holding_"))      # what /api/series is asked for: the other two are part of /api/holding


class SeriesLine(TypedDict):
    id: str                                    # "me", "invested", "cash" or an index
    name: str
    values: list[float | None]


class Mark(TypedDict):
    date: str
    action: Literal["BUY", "SELL"]


class SeriesAnswer(About):
    kind: SeriesKind
    period: Period
    method: Method | None
    dates: list[str]                           # the first is the period's start
    lines: list[SeriesLine]
    marks: list[Mark]                          # trades inside the period, for the charts of a price
    withheld: NotRequired[str]


# ---------- /api/plan/rebalance and /api/plan/goal ----------
class PlanListing(TypedDict):
    """What to trade of one of the securities through which a company is held: its US share, or a Thai receipt on it."""
    ticker: str
    trade: Figure
    shares: Figure                             # above zero is a purchase


class PlanRow(TypedDict):
    id: str                                    # a company
    value: Figure
    now: Figure
    target: Figure
    typed: bool
    gap: Figure
    trade: Figure                              # above zero is a purchase
    listings: list[PlanListing]                # they share its trade by what they are worth now


class PlanCash(TypedDict):
    """The cash of the Total, which has a target of its own."""
    value: Figure                              # without the new money
    now: Figure
    target: Figure                             # the share to keep
    typed: bool
    after: Figure                              # what is left once the trades are done


class RebalanceAnswer(About):
    rows: list[PlanRow]
    cash: PlanCash | None                      # None for a portfolio, which holds none
    whole: Figure                              # what every share is a share of: the holdings, the cash and the new money
    targets: Figure                            # what they add up to
    complete: bool                             # the targets add up to 100%; until then nothing is said about trades
    buy: Figure
    sell: Figure
    net: Figure
    new_money: Figure
    scaled: dict[str, float]                   # the typed targets brought to 100%, in percent; the cash is under "Cash"
    equal: dict[str, float]                    # the same share for every company, in percent, with the cash as it is


class GoalPoint(TypedDict):
    month: str
    value: Figure
    paid: Figure
    growth: Figure


class GoalPlan(TypedDict):
    """What a month should have brought: the month before, the deposit, and a month's growth at the expected rate."""
    value: Figure
    paid: Figure
    growth: Figure


class GoalMet(TypedDict):
    value: bool
    paid: bool
    growth: bool


class GoalPast(GoalPoint):
    plan: GoalPlan
    met: GoalMet | None                        # None for the month that is not over


class GoalAnswer(About):
    monthly: float
    rate: float
    years: float
    value: Figure
    goal: Figure
    progress: Figure
    past: list[GoalPast]                       # month ends so far
    future: list[GoalPoint]


# ---------- /api/health ----------
class HealthItem(TypedDict):
    id: str
    level: Literal["problem", "note"]
    title: str
    lines: list[str]


class HealthSource(TypedDict):
    id: str
    name: str
    ok: bool | None                            # None before the first reading
    at: float | None
    detail: str


class HealthAnswer(TypedDict):
    as_of: str
    items: list[HealthItem]
    sources: list[HealthSource]
    not_assigned: list[str]                    # holdings the portfolios tab does not list


# ---------- /api/memos and /api/attention ----------
Verdict = Literal["sell", "exit", "review", "buy", "hold"]
BreakerState = Literal["fired", "ok", "watch", "no_reading", "draft"]


class Reading(TypedDict):
    period: str
    value: float | bool                        # a yes or no for something that happens
    text: str                                  # the value as it is said: "68.4%"; "" for a yes or no
    source: str
    recorded: NotRequired[str]                 # when it was written down; older ones have no date


class Breaker(TypedDict):
    """A sign, written down in advance, that the reason to own a company no longer holds."""
    kind: Literal["hard", "soft"]
    measure: str                               # as the file has it, with its unit: "Gross margin, %"
    name: str                                  # without the unit
    rule: str                                  # when it fires, in words: "Fires below 70% for two quarters"
    limit: str                                 # the level as it is said: "70%"; "" for an event
    op: Literal["<", ">", "event"]
    value: float | bool                        # true for an event, which has no level
    periods: int                               # how many readings in a row must breach it
    readings: list[Reading]                    # oldest first
    state: BreakerState                        # "watch": it breaches, but not for long enough yet
    next_check: str | None                     # the first day it is due: a date, though the file may name only the month
    due: bool
    note: str


class Question(TypedDict):
    id: Literal["why", "how long", "proof", "price misses", "wrong if"]
    answered: bool | None                      # None: it turns on a share price that is not known


class MemoPrice(TypedDict):
    """The company's own share, in dollars, at the last close. It can open a purchase; it never causes a sale."""
    status: Literal["ok", "no_model", "failed"]
    price: float | None
    buy: float | None                          # at or below this it is cheap enough
    as_of: str | None


class Memo(TypedDict):
    id: str                                    # the company's ticker
    name: str
    tickers: list[str]                         # as held, largest first; none when it is no longer held
    portfolios: list[str]
    weight: Figure                             # of the Total, from the ledger and never from the memo file
    written: bool                              # it is in the memo file and has a claim
    draft: bool                                # the memo itself, or one of its breakers, waits to be accepted
    claim: str
    power: str
    date: str | None
    age: int | None                            # days
    questions: list[Question]
    breakers: list[Breaker]
    price: MemoPrice
    fair_gap: Figure                           # the model's fair value over the price now, less 1
    attention: bool                            # it has a row in Needs attention, or shares one
    next: str | None                           # the day a reading or the memo itself falls due; the first one missed, else the next to come
    verdict: Verdict | None                    # None: no longer held, or not read, as its price or its entry could not be; the reason says which
    reason: str
    unsure: bool                               # something of it could not be read: it has no verdict, or a worse one may be hidden


class Unneeded(TypedDict):
    """A fund, an ETF or bitcoin that the memo file does not name: it needs no memo."""
    ticker: str
    name: str
    portfolio: str
    weight: Figure


class MemosAnswer(TypedDict):
    today: str
    available: bool
    reason: str                                # why not, when it is not
    as_of: str | None                          # the memo file's own date
    old: bool                                  # that date is more than 100 days ago
    exit_by: str | None                        # a holding without a memo must have one, or be sold, by then
    legacy_deadline: str | None
    memos: list[Memo]                          # held companies, largest first; then memos of what is no longer held
    unneeded: list[Unneeded]                   # largest first


class AttentionRow(TypedDict):
    rank: int                                  # 1 to 5; the lower, the sooner
    verdict: Literal["sell", "exit", "review", "buy", "due"]
    tickers: list[str]                         # as held, largest first: every ticker of the company, or of all the companies the row stands for
    name: str                                  # the company's ticker; "" when the row stands for several, whose reason is the whole sentence
    weight: Figure | None                      # of the Total; None for a row that stands for several
    reason: str                                # ends without a full stop when `days` follows it
    date: str | None                           # the deadline, or since when it is due
    days: int | None                           # left until an exit date; None for every other row


class AttentionLine(TypedDict):
    """Something to know that is not counted."""
    kind: Literal["not_read", "draft", "price", "data"]
    text: str
    tickers: list[str]


class AttentionAnswer(TypedDict):
    today: str
    state: Literal["calm", "calm_with_gaps", "attention", "unknown"]
    text: str                                  # the state in words; "" when the rows speak for themselves
    warning: str                               # above the rows, when something could not be checked
    rows: list[AttentionRow]                   # all of them; Reviews shows every one
    first: int                                 # how many of them Home shows
    more: int                                  # how many there are besides
    lines: list[AttentionLine]
    count: int                                 # all rows
    unsure: bool                               # something could not be checked, so there may be more
    portfolios: dict[str, int | None]          # holdings (tickers) that need attention, in the Total and in each portfolio; None when unknown


# ---------- /api/holding ----------
class HoldingLot(TypedDict):
    """A purchase with shares left, at what it cost itself, and its result against the same money in the S&P 500."""
    id: str                                    # as in /api/lots
    open: str
    shares: Figure                             # left
    price: Figure                              # what was paid for one, after splits, own currency
    cost: Figure                               # a share with its fee, own currency
    gain: Figure                               # price now over cost
    held: Figure                               # days
    index: Change                              # as in /api/lots: of the whole purchase, the part sold since included


class HoldingAnswer(About):
    """One holding, held now or fully sold. It is always counted in the Total, whichever portfolio is chosen."""
    ticker: str
    name: str
    of: str                                    # its own portfolio; "" when it has none
    currency: str
    kind: str
    brokers: list[str]                         # where it is kept now
    now: HoldingRow | None                     # None when it is fully sold
    sold: ClosedRow | None                     # None while it is held
    fees: Figure                               # paid on its trades; they are inside the gains already
    split: bool                                # its shares were split since the first purchase: `trades` stand as typed, everything else counts it
    lots: list[HoldingLot]                     # oldest first
    trades: list[TradeRow]                     # newest first, dividends among them
    fair_as_of: str | None                     # when the valuation models were made; its fair value is in `now`
    against: SeriesAnswer                      # its total gain, and that of the same money in the S&P 500, day by day since the first purchase
    price: SeriesAnswer                        # its price in its own currency, over the same days


# ---------- /api/journal ----------
class KeptMemo(TypedDict):
    """The memo of a holding as it was when the holding was sold."""
    claim: str
    power: str
    date: str | None
    questions: list[Question]
    breakers: list[Breaker]


class JournalEntry(TypedDict):
    date: str
    ticker: str                                # of the company; "" for a review of everything
    type: Literal["memo_written", "memo_reviewed", "breaker_fired", "acted", "review"]
    breaker: str
    note: str
    memo: KeptMemo | None


class JournalAnswer(TypedDict):
    """What scripts/thesis/journal.json records. Nothing before its first entry is guessed."""
    available: bool
    reason: str                                # why not, when it is not
    first: str | None
    entries: list[JournalEntry]                # newest first


# ---------- /api/decisions ----------
class Decision(TypedDict):
    id: str                                    # that of the transaction, or the day, company and kind of a journal entry
    date: str
    lane: Literal["buy", "sale", "memo_written", "memo_reviewed", "breaker_fired", "acted", "review"]
    ticker: str                                # empty for a review of everything
    opens: str                                 # the ticker whose view it opens; empty when it was never held
    amount: Figure | None                      # of a purchase or sale
    breaker: str
    note: str
    no_memo: bool                              # a purchase the journal, kept by then, has no memo for in the 90 days before


class DecisionsAnswer(About):
    """Purchases and sales beside what the journal says, over every portfolio."""
    available: bool                            # whether the journal could be read
    reason: str
    first: str | None                          # the day of the journal's first entry: what was thought before it is not known
    items: list[Decision]                      # newest first


# ---------- /api/reviews ----------
class NewReading(TypedDict):
    """A breaker's reading written down since the last review."""
    name: str                                  # the company
    tickers: list[str]
    measure: str                               # the breaker's name
    period: str
    text: str                                  # "68.4%", "happened" or "has not happened"
    recorded: str
    state: BreakerState                        # of the breaker as this reading left it


class NewMemo(TypedDict):
    name: str
    tickers: list[str]
    date: str


class SinceReview(TypedDict):
    """What is new since the last review; the change is counted from the close of its day."""
    date: str
    reviewed: bool                             # False: no review is known, so it is the last seven days
    note: str                                  # then why, in words
    change: Figure                             # in the Total's value
    added: Figure                              # of that, money put in less money taken out
    gain: Figure                               # the rest
    trades: list[TradeRow]                     # bought and sold, newest first
    readings: list[NewReading]                 # newest first
    undated: int                               # readings that nobody dated: a new one may be among them
    memos: list[NewMemo]                       # newest first


class IndexFund(TypedDict):
    """The fund that new money goes to unless a company earns it."""
    ticker: str
    share: Figure                              # of the Total
    target: str                                # in the owner's words; the file has no number for it


class Resting(TypedDict):
    """The part of the Total that rests on one kind of case."""
    id: Literal["shown", "unproven", "contradicted", "no_memo", "unread", "unneeded", "cash"]
    share: Figure
    names: list[str]                           # the companies or holdings, largest first


class Dated(TypedDict):
    """One line of the calendar."""
    id: str
    date: str
    week: str                                  # the Monday before it
    kind: Literal["earnings", "dividend", "memo", "breaker", "deadline"]
    name: str                                  # the company or the holding; "" for a deadline of all
    tickers: list[str]                         # as held; the first one opens
    text: str
    days: int                                  # from today
    eps: Figure | None                         # earnings: the analysts' estimate, dollars a share
    revenue: Figure | None                     # and of the revenue, dollars
    amount: Figure | None                      # a dividend, expected from what was paid a year before


class ReviewsAnswer(TypedDict):
    base: Currency
    today: str
    until: str                                 # the last day of the calendar
    available: bool                            # whether the memo file could be read; without it only trades, earnings and dividends are here
    unread: list[str]                          # the companies held whose entry could not be read in full: dates and readings of theirs may be missing
    since: SinceReview
    fund: IndexFund | None
    resting: list[Resting]                     # in this order, only those with a holding in them; they add up to the Total
    calendar: list[Dated]                      # soonest first


# ---------- /api/year ----------
class YearSlide(TypedDict):
    """One finding of the Year in review."""
    id: Literal["ended", "index", "sources", "fall", "holdings", "activity", "discipline"]
    say: Sentence                              # empty when there is no finding
    note: str                                  # how it is worked out
    missing: str                               # why there is no finding; "" when there is one


class YearLine(TypedDict):
    """One value for each day of the year, from the close it starts from."""
    dates: list[str]
    value: list[float]
    index: list[float] | None                  # the same money in the S&P 500 fund; None without its prices
    investments: list[float | None]            # the time-weighted return since the start, on which the fall is measured


class YearPart(TypedDict):
    id: Literal["start", "added", "prices", "currency", "income", "fees", "end"]
    amount: Figure                             # the start and all between it and the end add up to the end
    level: float                               # what the value has reached with this part and those before it, for the chart


class YearFall(TypedDict):
    """The deepest fall: the day of the high and the day of the low."""
    start: str
    end: str
    trades: list[Mark]                         # the purchases and sales between them


class YearMade(TypedDict):
    ticker: str
    gain: Figure


class YearWeight(TypedDict):
    id: str                                    # a ticker or "Cash"
    start: Figure
    end: Figure


class YearFired(TypedDict):
    date: str | None                           # None when only the day it was acted on is written down
    ticker: str
    opens: str                                 # the ticker whose page shows it; "" when it was never held
    breaker: str
    acted: str | None                          # the day of the journal's entry that says so
    delay: Figure                              # days between the two


class YearPurchase(TypedDict):
    date: str
    ticker: str


class YearAnswer(About):
    """The Year in review: one calendar year of the Total."""
    year: str
    years: list[str]                           # every year there is something to look back on, oldest first
    over: bool                                 # whether the year has ended
    start: str                                 # the close it starts from; the day of the first entry in the first year
    end: str                                   # its last day, or today
    slides: list[YearSlide]                    # the seven findings, in this order
    line: YearLine
    parts: list[YearPart]
    fall: YearFall | None                      # None when there was none
    made: list[YearMade]                       # what each holding gained, the largest first
    weights: list[YearWeight]                  # the largest at the end first
    fired: list[YearFired]                     # soonest first
    no_memo: list[YearPurchase]                # purchases the journal has no memo for, soonest first


# ---------- /api/look ----------
class FundList(TypedDict):
    """A list that a fund company publishes."""
    name: str
    url: str
    day: str                                   # the day it is of; "" when it does not say
    published: bool                            # whether that is only the day it was published


class LookFund(TypedDict):
    ticker: str
    value: Figure
    named: Figure                              # the part of it whose companies are known
    count: int                                 # how many companies those are
    sources: list[FundList]                    # its own list first, then that of a fund inside it
    instead: str                               # whose list it is when the fund's own is not published; "" when it is its own
    why: str                                   # why it stays closed; "" when it is opened


class LookLine(TypedDict):
    direct: Figure
    inside: Figure                             # through the funds
    amount: Figure
    share: Figure                              # of everything held, without the cash


class LookRow(LookLine):
    id: str                                    # the company's code, or its name when no list has a code for it
    name: str
    ticker: str | None                         # the holding to open: the largest of that company


class LookRest(LookLine):
    count: int


class LookAnswer(About):
    """The holdings with each fund replaced by what it holds."""
    whole: Figure
    funds: list[LookFund]                      # largest first; none when no fund is held
    rows: list[LookRow]                        # largest first
    others: LookRest | None                    # the companies that are not listed
    unnamed: LookLine | None                   # cash in the funds, and what their lists do not name


ANSWERS = {"/api/portfolio": PortfolioAnswer, "/api/lots": LotsAnswer, "/api/trades": TradesAnswer, "/api/grid": GridAnswer, "/api/series": SeriesAnswer,
           "/api/plan/rebalance": RebalanceAnswer, "/api/plan/goal": GoalAnswer, "/api/health": HealthAnswer,
           "/api/memos": MemosAnswer, "/api/attention": AttentionAnswer,
           "/api/holding": HoldingAnswer, "/api/journal": JournalAnswer, "/api/reviews": ReviewsAnswer, "/api/decisions": DecisionsAnswer, "/api/year": YearAnswer, "/api/look": LookAnswer}
ALIASES = {"Period": Period, "HoldingPeriod": HoldingPeriod, "Method": Method, "Metric": Metric, "Grouping": Grouping, "Basis": Basis, "Currency": Currency,
           "SeriesKind": SeriesKind, "Verdict": Verdict, "BreakerState": BreakerState, "ByMethod": ByMethod, "Sentence": Sentence}


# ---------- does an answer keep to the contract? ----------
def fields(shape):
    """{name: (type, required)} of a TypedDict."""
    return {name: (hint, name in shape.__required_keys__) for name, hint in typing.get_type_hints(shape).items()}


def problems(value, shape, at="answer"):
    """Every place where `value` is not what `shape` says, as text; [] when it fits."""
    origin, args = typing.get_origin(shape), typing.get_args(shape)
    if typing.is_typeddict(shape):
        if not isinstance(value, dict):
            return [f"{at}: expected {shape.__name__}, got {type(value).__name__}"]
        wanted = fields(shape)
        out = [f"{at}.{name}: not in {shape.__name__}" for name in value if name not in wanted]
        for name, (hint, required) in wanted.items():
            if name in value:
                out += problems(value[name], hint, f"{at}.{name}")
            elif required:
                out.append(f"{at}.{name}: missing")
        if shape is Figure and not out:
            out += figure_problems(value, at)
        return out
    if origin is Literal:
        return [] if any(value is a or (type(value) is type(a) and value == a) for a in args) else [f"{at}: {value!r} is not one of {args}"]
    if origin in (typing.Union, types.UnionType):
        tries = [problems(value, a, at) for a in args]
        return [] if any(not t for t in tries) else min(tries, key=len) if isinstance(value, dict) else [f"{at}: {type(value).__name__} fits none of {args}"]
    if origin is list:
        return [p for i, v in enumerate(value) for p in problems(v, args[0], f"{at}[{i}]")] if isinstance(value, list) else [f"{at}: expected a list"]
    if origin is dict:
        if not isinstance(value, dict):
            return [f"{at}: expected an object"]
        absent = [k for k in typing.get_args(args[0]) if k not in value]          # a fixed set of keys means all of them
        return [f"{at}[{k}]: missing" for k in absent] + [p for k, v in value.items() for p in problems(k, args[0], f"{at} key") + problems(v, args[1], f"{at}[{k}]")]
    if shape is type(None):
        return [] if value is None else [f"{at}: expected null"]
    if shape is float:
        fits = isinstance(value, (int, float)) and not isinstance(value, bool) and value == value and abs(value) != float("inf")
    elif shape is int:
        fits = isinstance(value, int) and not isinstance(value, bool)
    else:
        fits = isinstance(value, shape)
    return [] if fits else [f"{at}: expected {shape.__name__}, got {value!r}"]


def figure_problems(f, at):
    """The rules of a Figure that types cannot say (spec 11.4)."""
    reasons = [k for k in ("withheld", "missing") if f.get(k)]
    if f["value"] is None:
        return [] if len(reasons) == 1 else [f"{at}: no value and {'two reasons' if reasons else 'no reason'}"]
    if reasons:
        return [f"{at}: has a value and is marked {reasons[0]}"]
    return [f"{at}: a return without its period"] if f.get("method") and not f.get("period") else []


# ---------- TypeScript ----------
def typescript(hint):
    origin, args = typing.get_origin(hint), typing.get_args(hint)
    for name, alias in ALIASES.items():
        if hint == alias:
            return name
    if typing.is_typeddict(hint):
        return hint.__name__
    if origin is Literal:
        return " | ".join("true" if a is True else f"'{a}'" for a in args)
    if origin in (typing.Union, types.UnionType):
        return " | ".join(typescript(a) for a in args)
    if origin is list:
        inner = typescript(args[0])
        return f"({inner})[]" if " | " in inner else f"{inner}[]"
    if origin is dict:
        return f"Record<{typescript(args[0])}, {typescript(args[1])}>"
    return {float: "number", int: "number", str: "string", bool: "boolean", type(None): "null"}[hint]


def shapes():
    """Every TypedDict the answers use, each after the ones it needs."""
    out = []

    def visit(hint):
        if typing.is_typeddict(hint):
            if hint in out:
                return
            for inner, _ in fields(hint).values():
                visit(inner)
            out.append(hint)
        for arg in typing.get_args(hint):
            visit(arg)

    for answer in ANSWERS.values():
        visit(answer)
    return out


def write():
    """The browser's types, as text."""
    lines = ["// Written by `scripts/py -m scripts.charts.contract` from scripts/charts/contract.py. Change that file, not this one.", ""]
    for name, alias in ALIASES.items():
        if name not in ("ByMethod", "Sentence"):
            lines.append(f"export type {name} = " + " | ".join(f"'{a}'" for a in typing.get_args(alias)) + ";")
    lines += ["export type ByMethod = Record<Method, Figure>;", "export type Sentence = (Words | Value)[];", ""]
    for shape in shapes():
        doc = (shape.__doc__ or "").strip().split("\n")[0]
        lines += ([f"/** {doc} */"] if doc else []) + [f"export type {shape.__name__} = {{"]
        lines += [f"  {name}{'' if required else '?'}: {typescript(hint)};" for name, (hint, required) in fields(shape).items()]
        lines += ["};", ""]
    lines.append("export type Answers = {")
    lines += [f"  '{route}': {shape.__name__};" for route, shape in ANSWERS.items()]
    return "\n".join(lines + ["};", ""])


if __name__ == "__main__":
    TYPESCRIPT.parent.mkdir(exist_ok=True)
    TYPESCRIPT.write_text(write(), encoding="utf-8", newline="\n")
    print(f"wrote {TYPESCRIPT.name}: {len(shapes())} types")
