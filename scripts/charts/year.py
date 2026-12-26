"""/api/year: the findings of the Year in review (docs/vaultchart/spec.md 8.6), over one calendar year of the Total. Pure: no network, no files.

A year runs from the close of 31 December, or from the first entry of the ledger, to its last day, or to today."""
from datetime import date

from . import decisions, measures
from .answers import EPS, LEVEL, NOTHING_HELD, NO_MONEY, SPY, fig, run, share, written
from .memos import number
from .portfolio import EPS as DUST

TOP = 3                         # holdings that the sentence about the gains counts together
CENT = 0.005
STILL = 0.0005                  # a return below it would be written as 0.0%


def answer(v, y):
    """`v`: the Total in the currency asked for. `y`: the year, as text."""
    b, years = v.book, measures.buckets(v.book.dates, "Y")
    s = next((s for s in years if s.id == y), None)
    if s is None:
        raise LookupError(f"There is nothing to look back on in {y[:10]}: the first entry is from {written(b.dates[0])}.")
    over, first, book = y < b.last[:4], max(s.start, 0), decisions.answer(v)
    index, parts, made, fell, acts = same_money(v, s), split(v, s), gains(v, s), v.me.falls(s), fired(book, y)
    unplanned = [{"date": x["date"], "ticker": x["ticker"]} for x in reversed(book["items"]) if x["no_memo"] and x["date"][:4] == y]
    until = f"{y}-12-31" if over else b.last
    return {**v.about(), "year": y, "years": [s.id for s in years], "over": over, "start": b.dates[first], "end": until,
            "slides": [ended(v, s, over), in_index(v, s, index, over), sources(parts), fall(v, s, fell), holdings(made), activity(v, s), discipline(book, acts, unplanned, until)],
            "line": {"dates": b.dates[first:s.end + 1], "value": b.value[first:s.end + 1], "index": index.value if index else None, "investments": run(v, "me", s, "time", first)[:s.end + 1 - first]},
            "parts": steps(v, s, parts),
            "fall": {"start": b.dates[fell.from_at], "end": b.dates[fell.low_at], "trades": [{"date": t["date"], "action": t["action"]} for t in traded(v, fell)]} if fell and fell.deepest < 0 else None,
            "made": [{"ticker": ticker, "gain": fig(gain)} for ticker, gain in made], "weights": weights(v, s),
            "fired": [{**x, "delay": fig(x["delay"], "The journal does not say when it fired." if x["acted"] else "The journal does not say that you acted on it.")} for x in acts], "no_memo": unplanned}


def slide(id, note, *say, missing=""):
    """`say`: text, and (id, value) for a figure in it. `missing`: why there is no finding."""
    return {"id": id, "say": [{"text": x} if isinstance(x, str) else {"id": x[0], "figure": fig(x[1])} for x in say], "note": note, "missing": missing}


def some(id, n, one, many):
    return (id, n), f" {one if n == 1 else many}"


# ---------- the seven findings ----------
def ended(v, s, over):
    r = v.me.simple(s)
    way = [] if r is None else [", neither up nor down"] if abs(r) < STILL else [f", {'up' if r > 0 else 'down'} ", ("pct", r)]
    return slide("ended", NO_MONEY if r is None else "Simple return, deposits excluded: the gain of the year over what was there at its start and the money added since.",
                 f"You ended {s.id} at " if over else f"So far in {s.id} you are at ", ("value", v.me.at(s.end)), *way, ".")


def in_index(v, s, track, over):
    note = "What was there when the year began, and each deposit and withdrawal since on its day, put into the fund SPY instead. Price only."
    if track is None:
        return slide("index", note, missing=v.no_price(SPY)["missing"])
    ahead = v.me.gain(s) - (track.value[-1] - sum(track.flow))
    same = "level with it." if abs(ahead) < max(LEVEL * max(track.value), EPS) else f"{'ahead' if ahead > 0 else 'behind'} by "
    return slide("index", note, f"The same money in the S&P 500 would {'have been' if over else 'be'} ", ("same", track.value[-1]), f". You {'were' if over else 'are'} {same}",
                 *([("ahead", ahead), "."] if same.endswith("by ") else []))


def sources(parts):
    added, way = parts["added"], lambda x: "added" if x >= 0 else "took away"
    fees = [", and account fees took ", ("fees", parts["fees"])] if parts["fees"] < -CENT else []
    return slide("sources", "Prices: what each holding did in its own currency, after the fees on trades. Currency: what exchange rates did to the holdings and the cash. Together the parts are the whole change of the value.",
                 "You put in " if added >= 0 else "You took out ", ("added", added), f". Prices {way(parts['prices'])} ", ("prices", parts["prices"]),
                 f", currency {way(parts['currency'])} ", ("currency", parts["currency"]), f"{',' if fees else ' and'} income {way(parts['income'])} ", ("income", parts["income"]), *fees, ".")


def fall(v, s, fell):
    note = "Time-weighted: money that you put in or take out is no fall, and does not make one smaller."
    if fell is None:
        return slide("fall", note, missing=NOTHING_HELD)
    if fell.deepest >= 0:
        return slide("fall", note, f"In {s.id} your investments never stood below an earlier high of the year.")
    start, end = v.book.dates[fell.from_at], v.book.dates[fell.low_at]
    count = lambda action: sum(t["action"] == action for t in traded(v, fell))
    return slide("fall", note, "Your investments fell ", ("fall", fell.deepest), f" from {written(start)} to {written(end)}. In that stretch you bought ", *some("bought", count("BUY"), "time", "times"), " and sold ", *some("sold", count("SELL"), "time", "times"), ".")


def holdings(made):
    won, lost = [x for _, x in made if x > CENT], [x for _, x in made if x < -CENT]
    note = "What each holding made in the year, sold or not, with its dividends. The share is of all that the holdings with a gain made."
    if not made:
        return slide("holdings", note, missing=NOTHING_HELD)
    top = won[:TOP]
    first = ["No holding gained."] if not won else [f"{number(len(top)).capitalize()} holding{'s' if len(top) > 1 else ''} made ", ("top", sum(top) / sum(won)), " of the gains."]
    then = [" None lost."] if not lost else [" One cost " if len(lost) == 1 else f" {number(len(lost)).capitalize()} lost, and the worst cost ", ("cost", lost[-1]), "."]
    return slide("holdings", note, *first, *then)


def activity(v, s):
    before, after = held(v, s.start), held(v, s.end)
    trades = [t for t in v.book.trades if within(v, s, t) and t["amount"] is not None]
    bought, dealt = {t["ticker"] for t in trades if t["action"] == "BUY"}, sum(t["action"] in ("BUY", "SELL") for t in trades)
    fees = sum(t["charged"] for t in trades if t["action"] in ("BUY", "SELL")) + sum(t["amount"] for t in trades if t["action"] == "FEE")
    return slide("activity", "Opened: there was none of it when the year began. Closed: there is none of it left. Fees are those on trades and those of the account.",
                 "You opened ", *some("opened", len(bought - before), "holding", "holdings"), ", closed ", ("closed", len((before | bought) - after)), ", and made ", *some("trades", dealt, "trade", "trades"), ". Fees were ", ("charged", fees), " in all.")


def discipline(book, acts, unplanned, until):
    note = "From the journal only. Nothing is guessed about the time before its first entry."
    if not book["available"]:
        return slide("discipline", note, missing=f"{book['reason'][:1].upper()}{book['reason'][1:]}.")
    if book["first"] is None or book["first"] > until:
        return slide("discipline", note, missing="The journal has no entries yet." if book["first"] is None else f"The journal begins on {written(book['first'])}, after this year.")
    waited = [x["delay"] for x in acts if x["delay"] is not None]
    acted = [] if not acts else [" You acted on ", ("acted", sum(x["acted"] is not None for x in acts)), *([", after ", *some("delay", sum(waited) / len(waited), "day", "days"), " on average"] if waited else []), "."]
    since = [f"Your journal begins on {written(book['first'])}, so this covers the time from then on. "] if book["first"][:4] == until[:4] else []
    return slide("discipline", note, *since, *some("fired", len(acts), "breaker", "breakers"), " fired.", *acted, " Of your purchases, ", ("no_memo", len(unplanned)), " had no memo.")


# ---------- what they stand on ----------
def traded(v, fell):
    """The purchases and sales between the high and the low of a fall."""
    start, end = v.book.dates[fell.from_at], v.book.dates[fell.low_at]
    return [t for t in v.book.trades if t["action"] in ("BUY", "SELL") and t["amount"] is not None and start < t["date"] <= end]


def within(v, s, t):
    return (s.start < 0 or t["date"] > v.book.dates[s.start]) and t["date"] <= v.book.dates[s.end]


def held(v, day):
    """The tickers of which there was some at the close of a day of the Book."""
    return {h.ticker for h in v.book.holdings.values() if day >= 0 and h.close(day)[1] > 0}


def same_money(v, s):
    """What was there when the year began, and the money of the year, in the S&P 500 fund instead. None without its prices."""
    b, first = v.book, max(s.start, 0)
    flow = b.flow[:s.end + 1] if s.start < 0 else [b.value[s.start], *b.flow[s.start + 1:s.end + 1]]
    return measures.same_money(flow, b.prices(SPY)[first:s.end + 1]) if SPY in b.market.closes else None


def split(v, s):
    """{part: amount}: all that made the value at the end out of the one at the start. What the account was charged is below zero."""
    booked = lambda *actions: sum(t["amount"] for t in v.book.trades if t["action"] in actions and within(v, s, t))
    prices, income, fees = sum(from_prices(v, h, s) for h in v.book.holdings.values()), booked("DIVIDEND", "INTEREST"), booked("FEE")
    # What is left of the gain is what exchange rates did, to the holdings and to the cash.
    currency = measures.rounded(v.me.gain(s) - prices - income + fees, v.me.at(s.start), v.me.at(s.end), v.me.added(s), prices)
    return {"added": v.me.added(s), "prices": prices, "currency": currency, "income": income, "fees": -fees}


def steps(v, s, parts):
    """The parts one after another, each with the `level` that the value has reached with it. The last one is the value at the end."""
    level, out = 0.0, []
    for id, x in (("start", v.me.at(s.start)), *parts.items()):
        level += x
        out.append({"id": id, "amount": fig(x), "level": round(level, 2)})
    end = v.me.at(s.end)
    return [*out, {"id": "end", "amount": fig(end), "level": round(end, 2)}]


def from_prices(v, h, s):
    """The part of a holding's gain in the year that came from its price, by the rule of answers.price_part: the gain in its own currency, at the rate of the day it
    was sold or of the last day. What was held when the year began counts as bought at the price of that day; a sale takes its part of the average cost."""
    b, shares, most, own, out = v.book, 0.0, 0.0, 0.0, 0.0
    rate = lambda day: b.market.rate(h.currency, b.base, day)
    trades = [t for t in b.trades if t["ticker"] == h.ticker and t["action"] in ("BUY", "SELL") and t["amount"] is not None and t["date"] <= b.dates[s.end]]
    earlier = [t for t in trades if not within(v, s, t)]
    for n, t in enumerate(trades):
        if n == len(earlier) and s.start >= 0:
            own = h.close(s.start)[1] / rate(b.dates[s.start])
        paid = t["amount"] / rate(t["date"])
        if t["action"] == "BUY":
            shares, own = shares + t["qty"], own + paid
            most = max(most, shares)
        else:
            sold = min(t["qty"], shares)
            part = 1.0 if shares - sold <= DUST + 1e-12 * most else sold / shares
            out += (paid - own * part) * rate(t["date"]) if n >= len(earlier) else 0.0
            shares, own = shares * (1 - part), own * (1 - part)
    if len(trades) == len(earlier) and s.start >= 0:
        own = h.close(s.start)[1] / rate(b.dates[s.start])
    return out + h.close(s.end)[1] - own * rate(b.dates[s.end])


def gains(v, s):
    """[(ticker, gain in the year)] of what was held in it, the largest first."""
    there = held(v, s.start) | {t["ticker"] for t in v.book.trades if t["ticker"] in v.book.holdings and t["amount"] is not None and within(v, s, t)}
    gain = lambda h: h.close(s.end)[0] - (h.close(s.start)[0] if s.start >= 0 else 0.0)
    return sorted(((t, gain(v.book.holdings[t])) for t in there), key=lambda x: (-x[1], x[0]))


def weights(v, s):
    """The share of the value that each holding and the cash had when the year began and at its end, the largest at the end first."""
    b, none = v.book, "Nothing was held yet."
    at = lambda day, x: fig(share(x, b.value[day]), "There was nothing of value.") if day >= 0 else fig(None, none)
    rows = [{"id": t, "start": at(s.start, b.holdings[t].close(s.start)[1]), "end": at(s.end, b.holdings[t].close(s.end)[1])} for t in sorted(held(v, s.start) | held(v, s.end))]
    if b.cash is not None:
        rows.append({"id": "Cash", "start": at(s.start, b.cash_day[s.start]), "end": at(s.end, b.cash_day[s.end])})
    return sorted(rows, key=lambda r: -(r["end"]["value"] or 0.0))


def fired(book, y):
    """The breakers that the journal says fired in the year, and when it says that they were acted on, soonest first. That is the first entry from then on which can be
    about this breaker, as either may leave out its name, and one entry can answer several. One that was acted on fired, also when no entry says on which day: it
    belongs to the year it was acted on."""
    of, day = lambda x: x["opens"] or x["ticker"], date.fromisoformat
    soonest = sorted(book["items"], key=lambda x: x["date"])
    acts, answers, out = [x for x in soonest if x["lane"] == "acted"], [], []
    row = lambda x, on, then: {"date": on, "ticker": x["ticker"], "opens": x["opens"], "breaker": x["breaker"], "acted": then, "delay": (day(then) - day(on)).days if on and then else None}
    for x in (x for x in soonest if x["lane"] == "breaker_fired"):
        then = next((a for a in acts if of(a) == of(x) and a["date"] >= x["date"] and (a["breaker"] == x["breaker"] or not a["breaker"] or not x["breaker"])), None)
        answers.append(then)
        out.append(row(x, x["date"], then and then["date"]))
    alone = [a for a in acts if not any(a is x for x in answers)]
    return sorted((r for r in (*out, *(row(a, None, a["date"]) for a in alone)) if (r["date"] or r["acted"])[:4] == y), key=lambda r: r["date"] or r["acted"])
