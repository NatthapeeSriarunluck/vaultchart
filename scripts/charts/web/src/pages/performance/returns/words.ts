// Words that several parts of the page Returns share.
import type { Portfolio } from '../../../data/scope';
import { TOTAL } from '../../../app/routes';
import { METHOD_ITEMS } from '../../../data/periods';
import type { Method } from '../../../data/api';

/** "Simple return", "Money-weighted return" or "Time-weighted return". */
export const methodName = (method: Method) => `${METHOD_ITEMS.find(([id]) => id === method)![1]} return`;
/** Whose return it is: the owner's, or that of the portfolio that is chosen. */
export const whose = ({ portfolio }: Pick<Portfolio, 'portfolio'>) => portfolio === TOTAL ? 'You' : portfolio;
