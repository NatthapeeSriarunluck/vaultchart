// How a security is called.
export const shortName = (ticker: string) => ticker.replace('.BKFUND', '').replace(/\.BK$/, '');
/** The company behind a Thai depositary receipt (AMZN80.BK: AMZN), as `underlying` on the server. */
export const behind = (ticker: string) => ticker.replace(/\d+\.BK$/, '').replace('.BKFUND', '');
