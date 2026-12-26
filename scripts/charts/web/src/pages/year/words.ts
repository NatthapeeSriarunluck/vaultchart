// The words of the Year in review: what each slide is about, and which figure each value in a sentence is.
import type { Currency, Sentence, YearAnswer } from '../../data/api';
import { say, type At } from '../../figures/Fig';
import type { Style } from '../../figures/format';

/** The slides in their order. The last one keeps the findings of the others. */
export const SLIDES = [['ended', 'The value'], ['index', 'The same money in the S&P 500'], ['sources', 'What made the change'], ['fall', 'The deepest fall'], ['holdings', 'What the holdings made'], ['activity', 'What you did'], ['discipline', 'Your rules'], ['keep', 'All seven findings']] as const;
export type Slide = typeof SLIDES[number][0];
export type Finding = YearAnswer['slides'][number];
export const nameOf = (id: Slide) => SLIDES.find(([slide]) => slide === id)![1];

type As = Record<string, readonly [figure: string, style: Style, at?: At]>;
/** The words around a value say which way it went ("behind by", "took away"), so it is written without its sign. */
export const as = (row: string): As => ({
  value: ['F370', 'money', { row }], pct: ['F371', 'by', { row, method: 'simple' }], same: ['F372', 'money', { row }], ahead: ['F373', 'size', { row }],
  added: ['F374', 'size', { row }], prices: ['F375', 'size', { row }], currency: ['F376', 'size', { row }], income: ['F377', 'size', { row }], fees: ['F378', 'size', { row }],
  fall: ['F379', 'by', { row }], bought: ['F380', 'count', { row, part: 'bought' }], sold: ['F380', 'count', { row, part: 'sold' }],
  top: ['F381', 'share0', { row }], cost: ['F382', 'size', { row }],
  opened: ['F383', 'count', { row, part: 'opened' }], closed: ['F383', 'count', { row, part: 'closed' }], trades: ['F383', 'count', { row, part: 'trades' }], charged: ['F384', 'size', { row }],
  fired: ['F385', 'count', { row, part: 'fired' }], acted: ['F385', 'count', { row, part: 'acted' }], no_memo: ['F385', 'count', { row, part: 'no_memo' }], delay: ['F385', 'ratio1', { row, part: 'delay' }],
});
/** A sentence as plain text, for the picture. */
export const plain = (of: Sentence, row: string, base: Currency) => of.map(part => 'text' in part ? part.text : say(part.figure, as(row)[part.id][1], base)).join('');
