// The symbols of a list with their quotes: a row for each that chooses the company beside the list, or a table with every column. A price is nobody's gain, so its changes have a sign and no colour.
import { Link, useChoice } from '../../app/place';
import { chartPath, holdingPath } from '../../app/routes';
import { shortName } from '../../data/names';
import { Seg } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { FigureCell } from '../../ds/Figure';
import { Logo } from '../../ds/Logo';
import { Section } from '../../ds/Section';
import { Skeleton } from '../../ds/Skeleton';
import { Table, type Col } from '../../ds/Table';
import { Fig, mark } from '../../figures/Fig';
import { big, digits, num, signed, within } from '../holding/CompanyData';
import type { Row, Watched } from './quotes';

const VIEWS = [['simple', 'Simple'], ['full', 'All columns']] as const, WAITING = 8;
/** `near`: the mouse or the focus is on one, or on none any more. `holding`: the holding that a row is about, in a list that is filled from the Sheet. `remove`: takes a symbol out of a list of the owner's own. */
type Of = { chosen: string; onChoose: (symbol: string) => void; near: (symbol?: string) => void; holding?: (symbol: string) => string | undefined; remove?: (symbol: string) => void };

/** Without `rows` it is not known yet what is held. */
export function Stocks({ rows, note, ...of }: { rows?: Row[]; note?: string } & Of) {
  const [view, setView] = useChoice<'simple' | 'full'>('view'), order = useChoice('sort'), notes = [note, view === 'full' && 'Beside a price, ▲ is above the close before and ▼ below it.'].filter(Boolean).join(' ');
  return <Section title="Stocks" scope={rows && `${rows.length} in this list`} control={<Seg label="Table detail" items={VIEWS} value={view} onChange={setView} />} note={notes}>
    {view === 'simple' && <Heads {...of} waiting={!rows} />}
    {!rows ? <div className="border-t border-line">{Array.from({ length: WAITING }, (_, i) => <div key={i} className="flex h-14 items-center gap-3 border-b border-line"><Skeleton className="h-7 w-7" /><Skeleton className="h-4 w-40" /></div>)}</div>
      : view === 'full' ? <Table name="Stocks" main cols={columns(of)} rows={rows} rowKey={r => r.symbol} order={order} usual="-pct" />
      : <ul aria-label="Stocks" className="m-0 list-none border-t border-line p-0">{rows.map(r => <Line key={r.symbol} r={r} {...of} />)}</ul>}
  </Section>;
}

const named = ({ q, asked }: Row) => q ? q.name : asked ? 'No price was found' : 'Waiting for a quote';
const ToHolding = ({ symbol, ticker, className }: { symbol: string; ticker: string; className?: string }) => <Link to={holdingPath(ticker)} data-holding={ticker} aria-label={`Open the holding ${shortName(symbol)}`} title="Open the holding"
  className={cx('rounded-control text-note text-acc no-underline hover:underline max-md:inline-grid max-md:min-h-11 max-md:min-w-11 max-md:place-items-center', className)}>Holding</Link>;
const Remove = ({ symbol, remove }: { symbol: string; remove: (symbol: string) => void }) => <button type="button" aria-label={`Remove ${symbol}`} title={`Remove ${symbol}`} onClick={() => remove(symbol)} className="grid h-7 w-7 flex-none place-items-center rounded-control text-dim hover:bg-raised hover:text-ink max-md:h-11 max-md:w-11">✕</button>;

/** The columns of a row, which its heads take as well. On a phone the change stands under the price. */
const PRICE = 'flex items-center gap-3 max-md:flex-col max-md:items-end max-md:gap-0', DAY = 'w-14 text-right', YEAR = 'w-22 flex-none text-right max-md:w-13';
/** What the numbers of the rows are. A screen reader hears it in the name of each row. `waiting`: only their room, as it is not known yet what stands behind the numbers. */
const Heads = ({ holding, remove, waiting }: Of & { waiting: boolean }) => <div aria-hidden="true" className={cx('flex items-end gap-1 pb-1.5 text-[12px]/4 font-medium text-dim', waiting && 'invisible')}>
  <span className="flex min-w-0 flex-1 items-end justify-end gap-3 px-2"><span className={PRICE}><span>Last</span><span className={DAY}>That day</span></span><span className={YEAR}>52-week range</span></span>
  {holding && <span className="invisible flex-none px-2 text-note">Holding</span>}{remove && <span className="w-7 flex-none max-md:w-11" />}</div>;

function Line({ r, chosen, onChoose, near, holding, remove }: { r: Row } & Of) {
  const { symbol, q } = r, on = symbol === chosen, ticker = holding?.(symbol);
  return <li className={cx('flex items-center gap-1 border-b border-line', on ? 'bg-acc/10' : 'hover:bg-raised')}>
    <button type="button" aria-pressed={on} onClick={() => onChoose(symbol)} onPointerEnter={() => near(symbol)} onPointerLeave={() => near()} onFocus={() => near(symbol)} onBlur={() => near()} className="flex h-14 min-w-0 flex-1 items-center gap-3 rounded-control px-2 text-left -outline-offset-2!">
      <Logo symbol={symbol} size={28} />
      <span data-fig="F263" data-row={symbol} className="min-w-0 flex-1"><b className="block text-table font-semibold text-ink">{shortName(symbol)}</b><span className={cx('block truncate text-[12px]/4', on ? 'text-text' : 'text-dim')}>{named(r)}</span></span>
      {q && <><span className={PRICE}><span {...mark('F264', 'price', q.last, { row: symbol })} className="text-right text-table text-ink">{num(q.last, digits(q))}</span>
        <Fig id="F265" v={{ value: q.pct }} as="pct1" toned={false} row={symbol} className={cx(DAY, 'text-table text-text max-md:text-[12px]/4')} />{q.pct != null && <span className="sr-only">that day,</span>}</span>
        <span className={YEAR}><Range q={q} row={symbol} on={on} /></span></>}
    </button>
    {ticker && <ToHolding symbol={symbol} ticker={ticker} className="flex-none px-2" />}
    {remove && <Remove symbol={symbol} remove={remove} />}
  </li>;
}

const LOW = 0.25;      // of the way from the lowest price of a year to the highest: under it the price is near its low
/** Where the last price stands between the lowest and the highest of a year. */
function Range({ q, row, on }: { q: Watched; row: string; on: boolean }) {
  if (q.last == null || q.year_low == null) return null;
  const at = within(q.last, q.year_low, q.year_high), low = at < LOW, words = `52-week range ${num(q.year_low, digits(q))} to ${num(q.year_high, digits(q))}${low ? ', near its low' : ''}`;
  return <span className="relative inline-block w-16 align-middle max-md:w-11"><span data-fig="F266" data-row={row} role="img" aria-label={words} title={words} className="relative block h-px bg-dim"><i className="absolute -top-1 -ml-1 h-2 w-2 rounded-full bg-ink" style={{ left: `${at * 100}%` }} /></span>
    {low && <span aria-hidden="true" className={cx('absolute top-1.5 right-0 whitespace-nowrap text-[12px]/4', on ? 'text-text' : 'text-dim')}>near low</span>}</span>;
}

const two = (top: React.ReactNode, under: React.ReactNode) => <span className="inline-block text-ink">{top}<span className="block text-[12px]/4 text-dim">{under}</span></span>;
/** A dash opens its reason. */
const missing = (id: string, row: string, why: string) => <FigureCell top={{ id, v: { value: null, missing: why }, as: 'price', row }} />;
const ONE_PRICE = 'It has one price a day.', SIDES = { up: ['▲', 'above the close before'], down: ['▼', 'below the close before'] } as const;
/** `side`: it is said whether the price is over or under the close before. A price has as many decimals as its exchange gives it. */
function Quoted({ id, v, q, side }: { id: string; v: number | null; q: Watched; side?: boolean }) {
  if (v == null) return missing(id, q.symbol, ONE_PRICE);
  const way = side && q.prev != null && v !== q.prev ? SIDES[v > q.prev ? 'up' : 'down'] : undefined;
  return <span title={way && `${way[1][0].toUpperCase()}${way[1].slice(1)}`} className="whitespace-nowrap">{way && <><i aria-hidden="true" className="mr-1 text-[12px] not-italic text-dim">{way[0]}</i><span className="sr-only">{way[1]}, </span></>}<span {...mark(id, 'price', v, { row: q.symbol })}>{num(v, digits(q))}</span></span>;
}

/** On a phone, where a card has no other way to the chart, the link of a symbol covers its logo and its name too. */
function columns({ holding, remove }: Pick<Of, 'holding' | 'remove'>): Col<Row>[] {
  const of = (draw: (q: Watched) => React.ReactNode) => (r: Row) => r.q && draw(r.q), count = (id: string, v: number | null, q: Watched) => v == null ? missing(id, q.symbol, q.symbol.endsWith('.BKFUND') ? 'A fund is not traded on an exchange.' : 'No volume is given for it.') : <span {...mark(id, 'shares', v, { row: q.symbol })}>{big(v)}</span>;
  return [
    { top: { k: 'symbol', label: 'Symbol', by: r => r.symbol }, under: { k: 'name', label: 'Name', by: r => r.q?.name }, text: true, draw: r => { const ticker = holding?.(r.symbol); return <span className="relative flex min-w-40 items-center gap-3 max-md:min-h-11"><Logo symbol={r.symbol} size={28} />
      <span className="min-w-0 flex-1"><span className="flex items-baseline gap-2"><Link to={chartPath(r.symbol)} data-fig="F267" data-row={r.symbol} data-holding={ticker ?? r.symbol} title="Open the chart" className="font-semibold text-ink no-underline hover:text-acc max-md:after:absolute max-md:after:inset-0">{shortName(r.symbol)}</Link>
          {ticker && <ToHolding symbol={r.symbol} ticker={ticker} className="text-[12px]/4 max-md:relative max-md:ml-auto max-md:-my-3 max-md:text-note" />}</span>
        <small data-fig="F268" data-row={r.symbol} className="block w-0 min-w-full truncate text-[12px]/4 text-dim">{named(r)}</small></span>{remove && <span className="relative flex-none"><Remove symbol={r.symbol} remove={remove} /></span>}</span>; } },
    { top: { k: 'last', label: 'Last', by: r => r.q?.last }, draw: of(q => <span className="text-ink"><Quoted id="F269" v={q.last} q={q} /></span>) },
    { top: { k: 'pct', label: '% Change', by: r => r.q?.pct }, under: { k: 'chg', label: 'Change', by: r => r.q?.change }, draw: of(q => two(<Fig id="F271" v={{ value: q.pct }} as="pct" toned={false} row={q.symbol} />, <span {...mark('F270', 'price', q.change, { row: q.symbol })}>{signed(q.change, digits(q))}</span>)) },
    { top: { k: 'open', label: 'Open', by: r => r.q?.open }, under: { k: 'prev', label: 'Prev close', by: r => r.q?.prev }, draw: of(q => two(<Quoted id="F273" v={q.open} q={q} side />, <Quoted id="F272" v={q.prev} q={q} />)) },
    { top: { k: 'high', label: 'High', by: r => r.q?.high }, under: { k: 'low', label: 'Low', by: r => r.q?.low }, draw: of(q => q.high == null && q.low == null ? missing('F274', q.symbol, ONE_PRICE) : two(<Quoted id="F274" v={q.high} q={q} side />, <Quoted id="F275" v={q.low} q={q} side />)) },
    { top: { k: 'ext', label: 'Outside hours', by: r => r.q?.ext?.pct }, draw: of(q => q.ext ? two(<Fig id="F276" v={{ value: q.ext.pct }} as="pct" toned={false} row={q.symbol} part="pct" />, <><span {...mark('F276', 'price', q.ext.price, { row: q.symbol, part: 'price' })}>{num(q.ext.price, digits(q))}</span> {q.ext.session === 'pre' ? 'pre-market' : 'after hours'}</>)
      : missing('F276', q.symbol, 'There is no price before or after hours just now.')) },
    { top: { k: 'vol', label: 'Volume', by: r => r.q?.volume }, under: { k: 'avg', label: 'Avg vol (3M)', by: r => r.q?.avg_volume }, draw: of(q => q.volume == null && q.avg_volume == null ? count('F277', null, q) : two(count('F277', q.volume, q), count('F278', q.avg_volume, q))) },
  ];
}
