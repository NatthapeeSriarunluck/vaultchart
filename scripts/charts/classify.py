"""Sector, industry and country for the allocation view.

A small lookup by company code (the US share behind a Thai DR), using the usual market-data sector names.
Add a line here when you buy something new; anything missing is grouped by its asset type instead.
"""
US = "United States"
COMPANIES = {
    "AMZN": ("Consumer Cyclical", "Internet Retail", US),
    "APP": ("Communication Services", "Advertising", US),
    "AXON": ("Industrials", "Aerospace & Defense", US),
    "DDOG": ("Technology", "Software - Application", US),
    "GOOG": ("Communication Services", "Internet Content & Information", US),
    "GOOGL": ("Communication Services", "Internet Content & Information", US),
    "MA": ("Financial Services", "Credit Services", US),
    "MELI": ("Consumer Cyclical", "Internet Retail", "Uruguay"),
    "META": ("Communication Services", "Internet Content & Information", US),
    "MU": ("Technology", "Semiconductors", US),
    "NFLX": ("Communication Services", "Entertainment", US),
    "PLTR": ("Technology", "Software - Infrastructure", US),
    "SHOP": ("Technology", "Software - Application", "Canada"),
    "UBER": ("Technology", "Software - Application", US),
    "AAPL": ("Technology", "Consumer Electronics", US),
    "MSFT": ("Technology", "Software - Infrastructure", US),
    "NVDA": ("Technology", "Semiconductors", US),
    "TSLA": ("Consumer Cyclical", "Auto Manufacturers", US),
}
# Things that are not single companies, by ticker. A Thai receipt on a fund that is not here needs a line of its own (E1VFVN3001.BK):
# the price source calls every receipt a share, so it would count as a company and be asked for a memo.
OTHER = {
    "VOO": ("Index fund", "US large companies", US),
    "SPY": ("Index fund", "US large companies", US),
    "QQQ": ("Index fund", "US large growth companies", US),
    "TLUS500-UH-X.BKFUND": ("Index fund", "US large companies", US),
    "LHPHOTONICS.BKFUND": ("Sector fund", "Semiconductors and photonics", "Global"),
    "BTC-USD": ("Crypto", "Bitcoin", "Global"),
}


def classify(ticker, code, kind):
    """{'sector', 'industry', 'country'} for a holding; `code` is the company behind a DR, `kind` its asset type."""
    sector, industry, country = OTHER.get(ticker) or COMPANIES.get(code) or (kind or "Other", kind or "Other", "Not classified")
    return {"sector": sector, "industry": industry, "country": country}
