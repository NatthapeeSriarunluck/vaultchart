"""The server's answers, laid out by figure id and key like tests/charts/fixtures/main/expected.json (expected.md, section 6).

So this is also the list of where each figure stands in the API.
"""
import re

SLOTS = ("row", "view", "period", "method", "bench", "part")
METHODS = ("simple", "money", "time")


class Sheet:
    def __init__(self):
        self.figures = {}

    def put(self, ids, figure, **at):
        """A Figure (or a plain value) under one or more ids."""
        if figure is None:
            return
        key = " ".join(f"{s}={at[s]}" for s in SLOTS if at.get(s) is not None)
        value = figure["value"] if isinstance(figure, dict) else figure
        for id in ids.split():
            kept = self.figures.setdefault(id, {})
            assert key not in kept, f"{id} [{key}] is given twice"
            kept[key] = value

    def change(self, ids, pair, **at):
        self.put(ids, pair["amount"], **at, part="amount")
        self.put(ids, pair["pct"], **at, part="pct")


def portfolio(a, extra=False):
    """Every figure of /api/portfolio. extra: also the ones expected.json leaves out."""
    sheet = Sheet()
    put, change, s, m = sheet.put, sheet.change, a["summary"], a["methods"]
    put("F005 F123 F218", s["value"])
    line = next(x for x in a["portfolios"] if x["id"] == a["portfolio"])
    put("F317", line["share"])
    put("F318", line["holdings"])
    change("F006", s["today"])
    put("F002", s["today"]["pct"])
    change("F008", s["yesterday"])
    change("F003", s["unrealized"])
    put("F059 F081", s["unrealized"]["amount"])
    put("F082", s["unrealized"]["pct"])
    change("F004 F009", s["total"])
    put("F067", s["total"]["amount"])
    put("F011 F047", a["falls"]["investments_now"])
    put("F042 F058", s["net_invested"])
    put("F045", s["highest"])
    put("F046", s["highest_1y"])
    put("F049", a["falls"]["investments_days"])
    put("F050 F192", a["falls"]["investments"])
    put("F193", a["falls"]["investments_from"] or None, part="from")
    put("F193", a["falls"]["investments_to"] or None, part="to")
    put("F194", a["falls"]["investments_now"])
    put("F054", m["time"])
    put("F055", m["time_with_cash"])
    put("F056", m["money_year"], part="year")
    put("F056", m["money_whole"], part="whole")
    put("F057", m["index_year"])
    put("F060", s["from_prices"])
    put("F061", s["from_currency"])
    put("F062", s["realized"])
    put("F063", s["income"])
    put("F064", s["unrecorded_dividends"])
    put("F065", s["trade_fees"], part="trade")
    if a["portfolio"] == "Total":
        put("F065", s["account_fees"], part="account")
    put("F066", s["cash_currency_gain"])
    if a["cash"]:
        put("F125", a["cash"]["value"])
        put("F126", a["cash"]["share"])
        for ids, name in (("F028 F032", "value"), ("F021", "share"), ("F030", "cost_share"), ("F031", "drift")):
            put(ids, a["cash"][name], row="Cash")
    for bench, x in a["same_money"].items():
        put("F043", x["session"], bench=bench)
        put("F162", x["value"], bench=bench)
        put("F163", x["ahead"], bench=bench)
        put("F040", x["today"]["amount"], bench=bench, part="today")
        put("F040", x["yesterday"]["amount"], bench=bench, part="yesterday")
        change("F041", x["total"], bench=bench)
        if bench == "SPY":
            put("F007", x["session"])
            put("F010", x["ahead"])
            put("F039", x["value"])
            put("F040", x["today"]["amount"], part="today")
            put("F040", x["yesterday"]["amount"], part="yesterday")
            change("F041", x["total"])
    for who, rates in a["yearly"].items():
        for method in METHODS:
            put("F155", rates[method], method=method, bench=None if who == "me" else who)

    for row in a["periods"]:
        p, risk = row["id"], row["risk"]
        put("F069 F166", row["gain"], period=p)
        put("F070", row["returns"]["simple"], period=p)
        put("F165 F184", row["returns"]["time"], period=p)
        for method in METHODS:
            put("F154", row["returns"][method], period=p, method=method)
        for bench, x in row["index"].items():
            for method in METHODS:
                put("F154", x["returns"][method], period=p, method=method, bench=bench)
            put("F167", x["returns"]["time"], period=p, bench=bench)
            put("F168", x["gap"]["time"], period=p, bench=bench)
            for method in METHODS:
                put("F168", x["gap"][method], period=p, method=method, bench=bench)
            if p == "ALL":
                put("F044", x["returns"]["time"], bench=bench)
        put("F071", row["index"]["SPY"]["gain"], period=p)
        put("F072", row["index"]["SPY"]["returns"]["simple"], period=p)
        for ids, name in (("F188", "fall"), ("F181 F189", "beta"), ("F182 F190", "alpha"), ("F340", "correlation")):
            put(ids, risk[name], period=p)
        for x, bench in ((risk, None), (risk["index"], "SPY")):
            for id, name in (("F174", "fall"), ("F175", "fall_now"), ("F176", "longest_fall"), ("F049", "fall_days"), ("F338", "recovery")):
                put(id, x[name], period=p, bench=bench)
            put("F193", x["fall_from"] or None, period=p, bench=bench, part="from")
            put("F193", x["fall_day"] or None, period=p, bench=bench, part="to")
            for id, figure in (("F196", x["days"]["best"]["pct"]), ("F197", x["days"]["worst"]["pct"]), ("F199", x["days"]["up"])):
                put(id, figure, period=p, bench=bench)
                if p == "ALL" and not bench:
                    put(id, figure)
        for ids, name in (("F177 F186", "sharpe"), ("F178 F187", "sortino"), ("F179 F191", "calmar"), ("F180 F185", "volatility")):
            put(ids, risk[name], period=p)
            put(ids, risk["index"][name], period=p, bench="SPY")
    for view, rows in a["recent"].items():
        for r in rows:
            put("F073", r["pct"], row=r["id"], view=view)

    for h in a["holdings"]:
        t = h["ticker"]
        for ids, name in (("F028 F078 F094 F250", "value"), ("F021 F079", "weight"), ("F022 F077", "price"), ("F023 F076 F249", "avg_cost"), ("F029 F075", "shares"), ("F032 F085", "cost"),
                          ("F030", "cost_share"), ("F031", "drift"), ("F033 F087 F083 F253", "realized"), ("F089 F254", "dividends"), ("F038", "from_high"), ("F091", "share_price"),
                          ("F092", "fair_price"), ("F093", "fair_gap"), ("F095", "fair_value")):
            put(ids, h[name], row=t)
        put("F026", h["today"]["amount"], row=t)
        put("F024", h["today"]["pct"], row=t)
        change("F080", h["today"], row=t)
        put("F027 F081", h["unrealized"]["amount"], row=t)
        put("F025 F082", h["unrealized"]["pct"], row=t)
        change("F086 F251", h["unrealized"], row=t)
        put("F252", h["from_prices"], row=t, part="price")
        put("F252", h["from_currency"], row=t, part="currency")
        put("F034", h["income"], row=t, part="recorded")
        put("F034", h["dividends"], row=t, part="estimate")
        put("F037", h["low_52w"], row=t, part="low")
        put("F037", h["high_52w"], row=t, part="high")
        put("F035 F084", h["total"]["amount"], row=t)
        put("F036", h["total"]["pct"], row=t)
        for p, x in h["periods"].items():
            put("F017", x["amount"], row=t, period=p)
            put("F018", x["pct"], row=t, period=p)
        against(put, h, h["total"]["amount"])
    for p, x in a["totals"]["periods"].items():
        put("F019", x, period=p)
    for ids, name in (("F078", "value"), ("F079", "weight"), ("F083", "realized")):
        put(ids, a["totals"][name])
    put("F080", a["totals"]["today"]["amount"], part="amount")
    whole, fair = a["totals"], a["fair"]
    for id, name in (("F028", "value"), ("F021", "weight"), ("F032", "cost"), ("F030", "cost_share"), ("F031", "drift")):
        put(id, whole["with_cash"][name])
    for amount, pct, name in (("F026", "F024", "today"), ("F027", "F025", "unrealized"), ("F035", "F036", "total")):
        put(amount, whole[name]["amount"])
        put(pct, whole[name]["pct"])
    put("F033", whole["realized"])
    put("F034", whole["income"], part="recorded")
    put("F034", whole["dividends"], part="estimate")
    change("F332", whole["ahead"])
    for id, name in (("F094", "covered"), ("F095", "value"), ("F093", "gap"), ("F341", "coverage")):
        put(id, fair[name])

    for c in a["closed"]:
        t = c["ticker"]
        put("F112", c["realized"]["amount"], row=t)
        put("F113", c["realized"]["pct"], row=t)
        put("F114", c["cost"], row=t)
        put("F117", c["days"], row=t)
        put("F253", c["realized"]["amount"], row=t)
        put("F254", c["dividends"], row=t)
        put("F034", c["income"], row=t, part="recorded")
        put("F084", c["total"], row=t)
        against(put, c, c["total"])
    x = a["closed_stats"]
    for id, name in (("F105", "win_rate"), ("F106", "average_win"), ("F107", "average_loss"), ("F108", "won_per_lost"), ("F114", "cost")):
        put(id, x[name])
    put("F109", x["biggest_win"] and x["biggest_win"]["value"])
    put("F110", x["biggest_loss"] and x["biggest_loss"]["value"])
    put("F112", x["realized"]["amount"])
    put("F113", x["realized"]["pct"])

    for metric, slices in a["allocation"]["holdings"].items():
        for one in slices:
            put("F118", one["share"], row=one["id"], part=metric)
            put("F335", one["amount"], row=one["id"], part=metric)
    for view, metrics in a["allocation"]["groups"].items():
        for metric, slices in metrics.items():
            for one in slices:
                put("F121", one["amount"], row=one["id"], view=view, part=metric)
                put("F122", one["share"], row=one["id"], view=view, part=metric)
                for x in one["parts"]:
                    put("F336", x["amount"], row=f"{one['id']}|{x['id']}", view=view, part=metric)
                    put("F337", x["share"], row=f"{one['id']}|{x['id']}", view=view, part=metric)
    if a["concentration"]:
        for id, name in (("F127", "effective"), ("F128", "top1"), ("F129", "top3"), ("F130", "top5")):
            put(id, a["concentration"][name])

    income = a["income"]
    put("F132 F143", income["annual"])
    put("F135 F144", income["monthly"])
    put("F136", income["daily"])
    put("F051", income["yield_on_value"])
    put("F134", income["yield_on_cost"])
    for r in income["rows"]:
        t = r["ticker"]
        for id, name in (("F147", "per_share"), ("F150", "annual"), ("F151", "yield_on_value"), ("F152", "yield_on_cost"), ("F137", "share")):
            put(id, r[name], row=t)
        for month, amount in r["months"].items():
            put("F141", amount, row=t, view=month)
        if extra:
            put("F137", r["value_share"], row=t, part="value")
    for m in income["months"]:
        put("F142", m["value"], view=m["name"])
    for bars in income["bars"].values():
        for b in bars:
            put("F139", b["received"], row=b["id"])
            put("F140", b["projected"], row=b["id"])
    if extra:
        for p in income["calendar"]:
            put("F138", p["amount"], row=f"{p['ticker']}|{p['date']}")
    for c in a["companies"]:
        put("F169", c["gain"], row=c["id"])
    return sheet.figures


def against(put, row, gain):
    for part in ("amount", "pct"):
        put("F332", row["index"]["ahead"][part], row=row["ticker"], part=part)
    put("N01", gain, row=row["ticker"], part="gain")
    put("N01", row["index"]["value"], row=row["ticker"], part="value")
    put("N01", row["index"]["gain"], row=row["ticker"], part="index")
    put("N01", row["index"]["ahead"]["amount"], row=row["ticker"], part="gap")


def lots(a):
    sheet = Sheet()
    put, s = sheet.put, a["stats"]
    put("F202", s["count"])
    put("F203", s["win_rate"])
    put("F204", s["beat_rate"])
    put("F205", s["total"])
    for x in a["lots"]:
        for id, name in (("F208", "price"), ("F210", "cost"), ("F214", "held")):
            put(id, x[name], row=x["id"])
        put("F209", x["left"], row=x["id"], part="left")
        put("F209", x["bought"], row=x["id"], part="bought")
        put("F211", x["total"]["amount"], row=x["id"])
        put("F212", x["total"]["pct"], row=x["id"])
        sheet.change("F213", x["index"], row=x["id"])
    for x in a["held"]:
        for id, name in (("F258", "shares"), ("F259", "cost"), ("F260", "gain"), ("F261", "held")):
            put(id, x[name], row=x["id"])
    return sheet.figures


def trades(a):
    sheet = Sheet()
    for t in a["rows"]:
        if t["amount"]["value"] is None:                # shares sold with no purchase on record: listed, but no figure counts them
            continue
        for id, name in (("F237", "shares"), ("F238", "price"), ("F239", "fee"), ("F240", "amount"), ("F241", "realized")):
            sheet.put(id, t[name], row=t["id"])
    return sheet.figures


def grid(a):
    sheet = Sheet()
    put = sheet.put
    for size, rows in (("month", a["months"]), ("quarter", a["quarters"]), ("year", a["years"])):
        for r in rows:
            for method in METHODS:
                put("F158", r["returns"][method], row=r["id"], method=method)
                put("F159", r["index"]["SPY"][method], row=r["id"], method=method)
                put("F160", r["gap"]["SPY"][method], row=r["id"], method=method)
            if size != "quarter":
                put("F172" if size == "month" else "F173", r["returns"]["time"], row=r["id"])
                put("F170" if size == "month" else "F171", r["realized"], row=r["id"])
    return sheet.figures


def series(get, every_day=False, held=()):
    """The charts. get(kind, period, method) is /api/series with both indexes; with a ticker as well, the chart of that holding's price."""
    sheet = Sheet()

    def put(id, answer, line, **at):
        dates = answer["dates"]
        values = next((x["values"] for x in answer["lines"] if x["id"] == line), [])
        for i, (day, value) in enumerate(zip(dates, values)):
            if every_day or i == len(dates) - 1 or (i == 0 and id != "F183") or dates[i + 1][:7] != day[:7]:       # a rolling figure has no first day
                sheet.put(id, value, row=day, **at)

    value = get("value", "ALL", "simple")
    for part, line in (("value", "me"), ("invested", "invested"), ("index", "SPY")):
        put("F012", value, line, part=part)
    for period in ("1W", "1M", "3M", "6M", "YTD", "1Y", "ALL"):
        for method in METHODS:
            x = get("return", period, method)
            for bench in (None, "SPY", "QQQ"):
                put("F161", x, bench or "me", period=period, method=method, bench=bench)
            if method == "simple":
                put("F013", x, "me", period=period)
                put("F013", x, "SPY", period=period, bench="SPY")
        put("F014", get("gain", period, "simple"), "me", period=period)
    put("F015", get("cash", "ALL", "simple"), "cash")
    put("F016", get("investments_fall", "ALL", "simple"), "me")
    for part in ("volatility", "sharpe", "sortino", "beta", "alpha"):
        put("F183", get(part, "ALL", "simple"), "me", part=part)
    put("F201", get("index", "ALL", "simple"), "SPY", part="price")
    put("F201", get("index_fall", "ALL", "simple"), "SPY", part="fall")
    for ticker in held:
        put("F201", get("index", "ALL", "simple", ticker), ticker, view=ticker, part="price")
        put("F201", get("index_fall", "ALL", "simple", ticker), ticker, view=ticker, part="fall")
    return sheet.figures


def days_of(chart, every_day):
    """[(date, {line: value})] of a chart of one holding: its first day, each day it was traded and the last one, or every day."""
    lines = {line["id"]: line["values"] for line in chart["lines"]}
    kept = {*chart["dates"][:1], *chart["dates"][-1:], *(mark["date"] for mark in chart["marks"])}
    return [(day, {id: values[i] for id, values in lines.items()}) for i, day in enumerate(chart["dates"]) if every_day or day in kept]


def holdings(views, every_day=False):
    """The figures only the holding view has. views: /api/holding of everything ever held."""
    sheet = Sheet()
    for a in views:
        t = a["ticker"]
        sheet.put("F323", a["fees"], row=t)
        for day, values in days_of(a["against"], every_day):
            for line, value in values.items():
                sheet.put("F324", value, row=f"{t}|{day}", bench=None if line == "me" else line)
    return sheet.figures


def holding_prices(views, every_day=False):
    """The other chart of the holding view, the same whatever the currency and the cost basis."""
    sheet = Sheet()
    for a in views:
        for day, values in days_of(a["price"], every_day):
            sheet.put("F325", values["me"], row=f"{a['ticker']}|{day}")
    return sheet.figures


def reviews(a, memos):
    """The figures of Reviews, from /api/reviews and /api/memos."""
    sheet = Sheet()
    for part in ("change", "added", "gain"):
        sheet.put("F326", a["since"][part], part=part)
    if a["fund"]:
        sheet.put("F327", a["fund"]["share"])
    for x in a["resting"]:
        sheet.put("F328", x["share"], row=x["id"])
    for id, rows in (("id", memos["memos"]), ("ticker", memos["unneeded"])):
        for x in rows:
            sheet.put("F330", x["weight"], row=x[id])
    return sheet.figures


def look(a):
    """The figures of the fund look-through, from /api/look."""
    sheet = Sheet()
    for f in a["funds"]:
        if not f["why"]:
            sheet.put("F391", f["value"], row=f["ticker"])
            sheet.put("F392", f["named"], row=f["ticker"])
    for row, x in [*((r["id"], r) for r in a["rows"]), ("Others", a["others"]), ("Not named", a["unnamed"])]:
        for id, part in (("F393", "direct"), ("F394", "inside"), ("F395", "amount"), ("F396", "share")):
            if x:
                sheet.put(id, x[part], row=row)
    return sheet.figures


def years(answers):
    """The figures of the Year in review. answers: /api/year of every year."""
    sheet = Sheet()
    in_words = {"value": "F370", "pct": "F371", "same": "F372", "ahead": "F373", "added": "F374", "prices": "F375", "currency": "F376", "income": "F377", "fees": "F378", "fall": "F379", "top": "F381", "cost": "F382",
                "charged": "F384", "delay": "F385", "bought": "F380", "sold": "F380", "opened": "F383", "closed": "F383", "trades": "F383", "fired": "F385", "acted": "F385", "no_memo": "F385"}
    several = ("F380", "F383", "F385")
    for a in answers:
        y = a["year"]
        parts = {x["id"]: x["amount"] for x in a["parts"]}
        sheet.put("F389", parts["start"], row=y)
        said = {part["id"]: part["figure"] for slide in a["slides"] for part in slide["say"] if "id" in part}
        for id, figure in {**said, "fees": parts["fees"]}.items():                 # the sentence leaves fees of nothing out
            sheet.put(in_words[id], figure, row=y, part=id if in_words[id] in several else None)
        for x in a["made"]:
            sheet.put("F387", x["gain"], row=f"{y}|{x['ticker']}")
        for x in a["weights"]:
            for part in ("start", "end"):
                sheet.put("F388", x[part], row=f"{y}|{x['id']}", part=part)
        line = a["line"]
        for i, day in enumerate(line["dates"]):
            if i in (0, len(line["dates"]) - 1) or day[:7] != line["dates"][i + 1][:7]:
                for part in ("value", "index", "investments"):
                    sheet.put("F390", line[part][i], row=f"{y}|{day}", part=part)
    return sheet.figures


def prices(watch, quotes, held, extra=False):
    """The figures that are the same whatever the portfolio, from /api/watch, /api/quotes and /api/holdings."""
    sheet = Sheet()
    put = sheet.put
    for symbol, r in watch.items():
        put("F264", r["last"], row=symbol)
        put("F272", r["prev"], row=symbol)
        put("F270", r["change"], row=symbol)
        put("F265 F271", r["pct"], row=symbol)
        for period, change in r["changes"].items():
            put("F262", change, row=symbol, period=period)
        put("F280", r["spark_change"], row=symbol)
        if not symbol.endswith(".BKFUND") or extra:
            put("F286", r["from_high"], row=symbol)
    for symbol, r in quotes.items():
        put("F313", r["pct"], row=symbol)
    for p in held:
        put("F314", p["gain"], row=p["ticker"])
    return sheet.figures


def browser_only(figures, a, lots, goal, plans):
    """Adds to one context's figures the ones parity.json has and expected.json does not: what the redesign retires but the API
    still has a number for, and the two calculators. plans: {view: /api/plan/rebalance}, goal: /api/plan/goal."""
    sheet = Sheet()
    sheet.figures = figures
    put = sheet.put
    short = lambda ticker: re.sub(r"\d+$", "", ticker.replace(".BKFUND", "").removesuffix(".BK"))      # as the old page named a company
    for h in a["holdings"]:
        put("F034", h["income"] if h["income"]["value"] > 0 else h["dividends"], row=h["ticker"])       # recorded, else the estimate
        put("F088", h["unrealized"]["amount"]["value"] + h["realized"]["value"], row=h["ticker"])      # the old "Total", without income
    put("F084", a["totals"]["total"]["amount"])
    put("F048", a["falls"]["investments"])
    if "F016" in figures:
        figures["F200"] = figures["F016"]
    for row in a["periods"]:
        put("F174", row["risk"]["fall_day"] or None, period=row["id"], part="date")
        if row["id"] != "ALL":                                              # ALL is already there, under the index alone
            for bench, x in row["index"].items():
                put("F044", x["returns"]["time"], period=row["id"], bench=bench)
    for view, metrics in a["allocation"]["groups"].items():
        if view != "broker":
            for metric, slices in metrics.items():
                for one in slices:
                    put("F120", ", ".join(short(x["id"]) for x in one["parts"]), row=one["id"], view=view, part=metric)
    put("F133 F145", a["income"]["yield_on_value"])
    for r in a["income"]["rows"]:                                          # the old table had a 0 in a month with no payment
        for month in a["income"]["months"]:
            if month["name"] not in r["months"]:
                put("F141", 0, row=r["ticker"], view=month["name"])
    s = lots["stats"]
    put("F202", s["closed"], part="closed")
    put("F203", s["winners"], part="won")
    put("F204", s["beat"], part="beat")
    put("F204", s["judged"], part="judged")

    put("F219", goal["goal"])
    put("F220", goal["progress"])
    for part in ("value", "paid", "growth"):
        for point in goal["future"][11::12]:                                # every twelfth month, as the old table showed
            put("F222", point[part], row=point["month"], part=part)
        for point in goal["past"]:
            put("F223", point[part], row=point["month"], part=part)
    percent = lambda figure: None if figure["value"] is None else figure["value"] * 100           # the old page held percents
    for view, plan in plans.items():
        put("F224", percent(plan["targets"]), view=view)
        put("F225", plan["buy"], view=view)
        put("F226", plan["sell"], view=view)
        put("F233", plan["net"], view=view)
        for r in plan["rows"]:
            at = {"row": r["id"], "view": view}
            put("F229", percent(r["now"]), **at)
            put("F230", percent(r["target"]), **at)
            put("F231", percent(r["gap"]), **at)
            put("F232", r["trade"], **at)
    return figures


def browser_prices(watch, quotes, held):
    """prices() as parity.json holds them: F313 and F314 as percents."""
    figures = prices(watch, quotes, held, extra=True)
    for id in ("F313", "F314"):
        figures[id] = {key: None if value is None else value * 100 for key, value in figures[id].items()}
    return figures


def merged(*parts):
    out = {}
    for part in parts:
        assert not out.keys() & part.keys(), out.keys() & part.keys()
        out |= part
    return out


def differences(found, wanted, ids=None):
    """{id: [(key, found, wanted)]} wherever two sets of figures are not the same. A withheld figure and an absent one count as the same."""
    out = {}
    for id in ids or sorted(found.keys() | wanted.keys()):
        a, b = found.get(id, {}), wanted.get(id, {})
        rows = [(k, a.get(k), b.get(k)) for k in sorted(a.keys() | b.keys()) if not same(a.get(k), b.get(k))]
        if rows:
            out[id] = rows
    return out


def same(a, b):
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(a - b) <= max(1e-9, 2e-11 * abs(b))
    return a == b
