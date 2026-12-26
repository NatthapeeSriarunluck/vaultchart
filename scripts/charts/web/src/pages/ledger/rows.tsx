// The columns of the transactions: what the app made of each row, or that with what stands in the Sheet under it; and the rows of the Sheet that gave none.
import { SOON } from '../../data/saved';
import type { ReactNode } from 'react';
import { Link } from '../../app/place';
import { holdingPath } from '../../app/routes';
import type { Figure as Value, OtherRow, TradeRow } from '../../data/api';
import { shortName } from '../../data/names';
import { FigureCell } from '../../ds/Figure';
import { Logo } from '../../ds/Logo';
import { Popover } from '../../ds/Popover';
import type { Col } from '../../ds/Table';
import { cx } from '../../ds/cx';
import { Price, mark, marks } from '../../figures/Fig';
import { dated, grouped, told } from '../../figures/format';
import { Shares } from '../holding/Lines';
import { SIDES, WORKED_OUT, other, traded, typed } from './typed';

const Added = () => <Popover label="Why the Sheet has no such row" className="-my-1 max-md:-my-3" content="The Sheet has no such row: the app adds a deposit or withdrawal so that cash fits.">
  <span className="whitespace-nowrap rounded-control border border-line px-1.5 text-[12px]/4 text-text">{WORKED_OUT}</span></Popover>;
/** The price of a fund has four decimals, and a typing mistake may be in any of them. */
const Paid = ({ v, r }: { v: number; r: TradeRow }) => <span className="text-ink"><span {...mark('F238', 'price', v, { row: r.id })}>{grouped(v, 2, 4)}</span><span className="ml-1 text-[12px] text-dim">{r.currency}</span></span>;
/** Where nothing was typed the fee is not known: a dash, which keeps its marks. */
const Fee = ({ v, r }: { v: Value; r: TradeRow }) => v.value || r.sheet?.cells.Commission ? <span className={v.value ? 'text-ink' : 'text-text'}><Price id="F239" v={v} as="charge" ccy={r.currency} row={r.id} /></span> : <span {...marks('F239', v, 'charge', { row: r.id })} className="text-dim">—</span>;
/** Whether it counts. One whose amount is being read does. */
const counts = ({ amount }: TradeRow) => amount.value != null || amount.missing === SOON;
const Amount = ({ r }: { r: TradeRow }) => counts(r) ? <FigureCell top={{ id: 'F240', v: r.amount, as: 'money', row: r.id }} />
  : <Popover label="Why it is not counted" className="max-md:-my-3" content={r.amount.withheld ?? r.amount.missing}><span {...marks('F240', r.amount, 'money', { row: r.id })} className="text-dim">not counted</span></Popover>;

/** What was sold but never bought has no page to lead to; a click on its row opens its chart. */
const Ticker = ({ r }: { r: TradeRow }) => {
  const name = { 'data-fig': 'F235', 'data-row': r.id, 'data-holding': r.ticker }, look = 'min-w-0 truncate font-semibold text-ink';
  return <span className="flex items-center gap-2"><Logo symbol={r.ticker} size={18} />{!counts(r) ? <span {...name} className={look}>{shortName(r.ticker)}</span> : <Link to={holdingPath(r.ticker)} {...name} className={cx(look, 'no-underline hover:text-acc')}>{shortName(r.ticker)}</Link>}</span>;
};

/** One thing that the app read, in the words of the page. */
const READ = {
  date: (r: TradeRow) => <span data-fig="F234" data-row={r.id} className="whitespace-nowrap text-ink">{dated(r.date)}</span>,
  ticker: (r: TradeRow) => r.ticker ? <Ticker r={r} /> : <span className="text-dim">Cash</span>,
  side: (r: TradeRow) => <span data-fig="F236" data-row={r.id} className="text-ink">{SIDES[r.action]}</span>,
  qty: (r: TradeRow) => r.shares && <span className="text-ink"><Shares id="F237" v={r.shares} row={r.id} /></span>,
  price: (r: TradeRow) => r.price?.value != null ? <Paid v={r.price.value} r={r} /> : null,
  fee: (r: TradeRow) => r.fee && <Fee v={r.fee} r={r} />,
  broker: (r: TradeRow) => r.broker && <span data-fig="F242" data-row={r.id} className="whitespace-nowrap text-ink">{r.broker}</span>,
};
type Read = keyof typeof READ;
const BY: Record<Read | 'amount' | 'realized', Col<TradeRow>['top']> = {
  date: { k: 'date', label: 'Date', by: r => r.date, first: -1 }, ticker: { k: 'ticker', label: 'Holding', by: r => r.ticker || null }, side: { k: 'side', label: 'Side', by: r => SIDES[r.action] },
  qty: { k: 'qty', label: 'Quantity', by: r => r.shares?.value }, price: { k: 'price', label: 'Price', by: r => r.price?.value }, fee: { k: 'fee', label: 'Fee', by: r => r.fee?.value },
  amount: { k: 'amount', label: 'Amount', by: r => r.amount.value }, realized: { k: 'realized', label: 'Realized gain', id: 'F241', v: r => r.realized ?? undefined, as: 'gain' }, broker: { k: 'broker', label: 'Broker', by: r => r.broker || null },
};
const WORDS: ReadonlySet<Read> = new Set<Read>(['date', 'ticker', 'side', 'broker']);

/** What the app worked out, one line to a row. */
const one = (k: Read, wide: number, draw = READ[k] as (r: TradeRow) => ReactNode): Col<TradeRow> => ({ top: BY[k], wide, text: WORDS.has(k), draw });
export const COLUMNS: Col<TradeRow>[] = [
  one('date', 116), one('ticker', 150), one('side', 184, r => <span className="whitespace-nowrap">{READ.side(r)}{r.inferred && <span className="ml-1.5"><Added /></span>}</span>), one('qty', 104), one('price', 132), one('fee', 100),
  { top: BY.amount, wide: 116, draw: r => <Amount r={r} /> }, { top: BY.realized, wide: 122 }, one('broker', 96),
];

// ----- as in the Sheet -----
const MONO = 'font-mono text-[12px]/4 text-dim';
/** `price`: what the app read as the price of a trade, which is no secret. */
type Cells = { cells: Record<string, string>; row: string; hidden: boolean; price?: number | null };
const Cell = ({ column, cells, row, hidden, price }: Cells & { column: string }) => cells[column] ? <span {...(column === 'Price' && price != null ? mark('F351', 'price', price, { row, part: column }) : { 'data-fig': 'F351', 'data-row': row, 'data-part': column })}>{typed(column, cells[column], hidden, price != null)}</span> : null;
/** A line without anything keeps its height, so that the lines of a row stand level. In a card on a phone it takes no room, and there is no cell when both are like that. */
const Lines = ({ top, under }: { top: ReactNode; under?: ReactNode }) => <span className="block min-w-0"><span className="block md:min-h-5">{top}</span><span className="block text-[12px]/4 md:min-h-4">{under}</span></span>;
/** What the app read, and under it what stands in the Sheet. */
const both = (k: Read, of: string[], r: TradeRow, hidden: boolean) => {
  const cells = r.sheet?.cells ?? {}, top = READ[k](r), under = of.some(column => cells[column]) ? <span className={cx('[overflow-wrap:anywhere]', MONO)}><span className="sr-only">in the Sheet: </span>{of.map((column, i) => <span key={column}>{i > 0 && ' '}<Cell column={column} cells={cells} row={r.id} hidden={hidden} price={traded(r) ? r.price?.value : undefined} /></span>)}</span>
    : k === 'side' && !r.sheet && <Added />;
  return top || under ? <Lines top={top} under={under} /> : null;
};
const RowNumber = ({ n, row }: { n: number; row: string }) => <span data-fig="F350" data-row={row} className={cx(MONO, 'text-ink!')}>{n}</span>;
const Named = ({ cells, only, ...rest }: Cells & { only: string[] }) => <span className="flex flex-wrap gap-x-4 gap-y-0.5">{only.map(column => <span key={column} className="min-w-0 text-[12px]/4 text-dim [overflow-wrap:anywhere]">{column} <span className="font-mono text-text"><Cell column={column} cells={cells} {...rest} /></span></span>)}</span>;

export const beside = (hidden: boolean): Col<TradeRow>[] => {
  const two = (k: Read, wide: number, ...of: string[]): Col<TradeRow> => one(k, wide, r => both(k, of, r, hidden));
  return [
    { top: { k: 'row', label: 'Row', by: r => r.sheet?.row }, wide: 52, text: true, draw: r => <Lines top={r.sheet ? <><span className="text-ink md:hidden">Row </span><RowNumber n={r.sheet.row} row={r.id} /></> : <span className="text-dim"><span className="md:hidden">No row</span><span className="max-md:hidden">—</span></span>} /> },
    two('date', 112, 'Date'), two('ticker', 134, 'Ticker'), two('side', 120, 'Action'), two('qty', 100, 'Shares'), two('price', 124, 'Price', 'Currency'), two('fee', 92, 'Commission'),
    { top: BY.amount, wide: 108, draw: r => <Lines top={<Amount r={r} />} /> }, two('broker', 106, 'Broker'),
    { top: { k: 'other', label: 'Also in the Sheet' }, wide: 172, text: true, draw: r => !r.sheet ? <span className="text-[12px]/4 text-text">No row in the Sheet. The app worked it out.</span>
      : other(r.sheet.cells).length > 0 && <Named only={other(r.sheet.cells).map(([column]) => column)} cells={r.sheet.cells} row={r.id} hidden={hidden} /> },
  ];
};
/** The rows that gave no transaction. Whether what stands under Price is the price of a trade is not known there. */
export const without = (hidden: boolean): Col<OtherRow>[] => [
  { top: { k: 'row', label: 'Row' }, text: true, draw: r => <RowNumber n={r.row} row={`sheet-${r.row}`} /> },
  { top: { k: 'cells', label: 'In the Sheet' }, text: true, draw: r => <Named only={Object.keys(r.cells)} cells={r.cells} row={`sheet-${r.row}`} hidden={hidden} /> },
  { top: { k: 'why', label: 'Why' }, text: true, draw: r => <span className="block text-note text-text"><span className="block text-ink">{!r.check && <i aria-hidden="true" className="mr-2 inline-block h-2 w-2 rotate-45 rounded-[2px] bg-due" />}{r.check ? 'Balance check' : 'Left out'}</span>
    <span data-fig="F352" data-row={`sheet-${r.row}`} className="block first-letter:uppercase">{told(r.why)}</span></span> },
];
