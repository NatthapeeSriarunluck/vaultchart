// Allocation: how the money is divided, by one measure and one grouping, as a map, a ring and a list; how concentrated it is; and how the holdings move together (docs/vaultchart/spec.md, 8.5).
import { useEffect, useMemo, useRef, type ReactNode, type SyntheticEvent } from 'react';
import { Link, drill, useChoice } from '../../app/place';
import { TOTAL } from '../../app/routes';
import { useHidden } from '../../app/settings';
import { Donut } from '../../charts/Donut';
import { Treemap, type Tile } from '../../charts/Treemap';
import type { Concentration, Metric } from '../../data/api';
import { useScope } from '../../data/scope';
import { EmptyState } from '../../ds/EmptyState';
import { Figure } from '../../ds/Figure';
import { PAGE, SPACED, Section } from '../../ds/Section';
import { Fig, marks, say } from '../../figures/Fig';
import { BTN, Btn, Seg } from '../../ds/Button';
import { cx } from '../../ds/cx';
import type { PageProps } from '../parts';
import { paint, tiled } from './Look';
import { LookThrough } from './LookThrough';
import { Matrix } from './Matrix';
import { ShareList } from './ShareList';
import { GROUPINGS, MEASURES, shares, type By, type Share } from './shares';

const FUNDS: ReadonlySet<string> = new Set(['Thai mutual funds', 'ETFs', 'Funds']);      // the types that hold other companies, as FUNDS on the server
const FEW = 8;      // groups that a ring has room for
const PART: Record<Metric, string> = { value: '', cost: '', gain: 'Only what stands above its cost counts here, so a share is of all the unrealized gains.', loss: 'Only what stands below its cost counts here, so a share is of all the unrealized losses.' };
const CLASSED = 'Sector, industry and country come from a short list in scripts/charts/classify.py. A Thai DR is classed as the company behind it, and what is not on the list goes by its type.';
const ABOUT: Partial<Record<By, string>> = { sector: CLASSED, industry: CLASSED, country: CLASSED.replace('goes by its type', 'is not classified'), currency: 'Currency is what a holding is bought and sold in. A Thai DR trades in THB, whatever is behind it.', broker: 'A holding that is kept at more than one broker is divided between them.' };

export const Allocation = ({ D }: PageProps) => <div className={cx(PAGE, SPACED)}><Divided D={D} /><Summary D={D} /><Concentrated c={D.concentration} />{D.holdings.some(r => FUNDS.has(r.kind)) && <LookThrough />}<Matrix c={D.correlation} /></div>;

function Divided({ D }: PageProps) {
  const [view, setView] = useChoice<Metric>('view'), [by, setBy] = useChoice<By>('by'), [path] = useChoice('path'), { base } = useScope(), [hidden] = useHidden();
  const { groups, open, shown } = useMemo(() => shares(D.allocation, view, by, path), [D, view, by, path]), box = useRef<HTMLDivElement>(null), back = useRef<HTMLButtonElement>(null);
  const measure = MEASURES.find(m => m[0] === view)![1], [, word, words] = GROUPINGS.find(g => g[0] === by)!, title = `${measure} by ${word.toLowerCase()}`;
  const tiles = useMemo(() => shown.map((s): Tile => ({ id: s.id, name: s.name, size: s.share.value ?? 0, says: say(s.share, 'share1', base), marks: marks(s.figs[1], s.share, 'share1', s.at),
    under: [say(s.share, 'share1', base), <Fig key="amount" id={s.figs[0]} v={s.amount} as="money" {...s.at} />], holding: s.ticker, open: s.ticker || s.cash ? undefined : () => drill(s.id), ...tiled(s.colour) })), [shown, base, hidden]);      // eslint-disable-line react-hooks/exhaustive-deps
  useFocus(open?.id, box, back);
  const names = useMemo(() => new Map(D.holdings.map(r => [r.ticker, r.name])), [D]), about = (r: Share) => r.cash ? `kept in ${D.cash?.currencies}` : names.get(r.id);
  return <Section title={title} note={[PART[view], ABOUT[by]].filter(Boolean).join(' ') || undefined}>
    <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2"><Pick label="Show" items={MEASURES} value={view} onChange={setView} /><Pick label="Group by" items={GROUPINGS.map(([id, name]) => [id, name] as const)} value={by} onChange={setBy} /></div>
    {!groups.length ? <None view={view} show={() => setView('value')} /> : <div className="@container">
      <nav aria-label="Where you are" className="mb-2 flex min-h-6 items-center gap-2 text-note max-md:min-h-11">
        {open ? <><button ref={back} type="button" onClick={() => drill('')} className="min-h-6 rounded-control text-acc hover:underline max-md:min-h-11">All {words}</button><span aria-hidden="true" className="text-dim">›</span><span aria-current="location" className="text-ink">{open.name}</span></> : <span className="text-dim">All {words}</span>}</nav>
      <div ref={box} onPointerOver={near} onPointerLeave={near} onFocus={near} onBlur={near} className="grid gap-x-10 gap-y-6 @min-[900px]:grid-cols-[minmax(0,1fr)_400px] [&_li[data-near]]:brightness-115 [&_svg:has([data-near])_path:not([data-near])]:opacity-30">
        <div className="self-start @min-[900px]:sticky @min-[900px]:top-20"><Treemap name={`Map: ${title}${open ? `, ${open.name}` : ''}`} tiles={tiles} k={open?.id} className="h-[560px] max-lg:h-[440px] max-md:h-[360px]" /></div>
        <div className={cx('grid content-start gap-x-10 gap-y-5', groups.length <= FEW && '@min-[560px]:grid-cols-[180px_minmax(0,1fr)] @min-[900px]:grid-cols-1')}>
          {groups.length <= FEW && <Donut name={`Ring: ${title}`} one={open?.id} className="w-45 justify-self-center" slices={groups.map(s => ({ ...s, fig: s.figs[1], colour: s.colour && paint(s.colour), holding: s.ticker, open: s.ticker || s.cash ? undefined : () => drill(s.id) }))}>
            {open ? <><Fig id={open.figs[1]} v={open.share} as="share1" className="text-h2 font-sans font-normal text-ink" {...open.at} /><span className="line-clamp-2 text-[12px]/4 text-dim">{open.name}</span></>
              : <><span className="text-h2 font-sans font-normal text-ink">{groups.length}</span><span className="text-[12px]/4 text-dim">{groups.length === 1 ? word.toLowerCase() : words}</span></>}</Donut>}
          <ShareList name={title} head={open ? 'Holding' : word} amount={measure} rows={shown} open={open} about={about} /></div>
      </div></div>}
  </Section>;
}

const keyOf = (el: Element | null) => { const at = el?.closest<HTMLElement>('[data-tile], [data-key]')?.dataset; return at?.tile ?? at?.key; };
/** What the pointer or the focus is on, and the same group in the two other drawings, are marked. This changes no state, so the map is not laid out again. */
function near(e: SyntheticEvent<HTMLElement>) {
  const id = e.type === 'pointerleave' || e.type === 'blur' ? undefined : keyOf(e.target as Element);
  for (const el of e.currentTarget.querySelectorAll<HTMLElement>('[data-tile], [data-key]')) el.toggleAttribute('data-near', id !== undefined && keyOf(el) === id);
}
/** What was pressed goes when a group opens or closes. The focus then goes to the way back, or to the row of the group one comes from. */
function useFocus(open: string | undefined, box: { current: HTMLElement | null }, back: { current: HTMLElement | null }) {
  const was = useRef(open);
  useEffect(() => {
    const before = was.current;
    was.current = open;
    if (before === open || document.activeElement !== document.body) return;
    const to = open ? back.current : [...box.current?.querySelectorAll<HTMLElement>('tr[data-key]') ?? []].find(row => row.dataset.key === before)?.querySelector('button');
    to?.focus({ preventScroll: true });
  }, [open]);      // eslint-disable-line react-hooks/exhaustive-deps
}

/** A choice of the page: buttons, and on a phone, where they would take half the screen, a list. */
function Pick<T extends string>({ label, items, value, onChange }: { label: string; items: readonly (readonly [T, string])[]; value: T; onChange: (id: T) => void }) {
  return <><div className="max-md:hidden"><Seg label={label} items={items} value={value} onChange={onChange} /></div>
    <label className="grid min-w-0 flex-1 gap-1 text-[12px] text-dim md:hidden">{label}<select value={value} onChange={e => onChange(e.target.value as T)} className="h-11 w-full min-w-0 rounded-control border border-line bg-bg px-2 text-[16px] text-ink">{items.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label></>;
}
const None = ({ view, show }: { view: Metric; show: () => void }) => view === 'gain' || view === 'loss' ? <EmptyState action={<Btn onClick={show}>Show the value</Btn>}>{view === 'gain' ? 'No holding stands above its cost.' : 'No holding stands below its cost.'}</EmptyState>
  : <EmptyState action={<Link to="/holdings/closed" className={cx(BTN, 'max-md:min-h-11 max-md:content-center')}>Open what was sold</Link>}>Nothing is held now.</EmptyState>;

const Said = ({ label, children }: { label: string; children: ReactNode }) => <div className="flex items-baseline gap-3 max-md:block"><dt className="text-note text-dim">{label}</dt><dd className="m-0 text-body text-ink">{children}</dd></div>;
const Summary = ({ D }: PageProps) => <dl aria-label="Summary" className="m-0 flex flex-wrap items-baseline gap-x-12 gap-y-3 border-y border-line py-4 max-md:grid max-md:grid-cols-2 max-md:gap-x-5">
  <Said label="Portfolio value"><Fig id="F123" v={D.summary.value} as="money" /></Said><Said label="Holdings"><span data-fig="F124">{D.holdings.length}</span></Said>
  {D.cash ? <><Said label="Cash on hand"><Fig id="F125" v={D.cash.value} as="money" /></Said><Said label="Cash, share of the value"><Fig id="F126" v={D.cash.share} as="share1" /></Said></> : D.portfolio !== TOTAL && <div className="max-md:col-span-2"><dt className="sr-only">Cash</dt><dd className="m-0 text-note text-dim">Cash belongs only to the Total.</dd></div>}</dl>;

function Concentrated({ c }: { c: Concentration | null }) {
  if (!c) return null;
  return <Section title="How concentrated" scope="shares of the holdings without the cash · a Thai DR counts as the company behind it">
    <div className="grid grid-cols-4 gap-x-8 max-md:grid-cols-2 max-md:gap-x-5 max-md:[&>:nth-child(n+3)]:mt-5">
      <Figure id="F127" label="Behaves like" v={c.effective} as="ratio1" size="l" scope="equally large holdings" /><Figure id="F128" label="Largest holding" v={c.top1} as="share1" size="l" scope={c.largest} />
      <Figure id="F129" label="Largest 3 together" v={c.top3} as="share1" size="l" /><Figure id="F130" label="Largest 5 together" v={c.top5} as="share1" size="l" /></div>
    {c.names > 1 && <p data-fig="F131" className="m-0 mt-5 max-w-[84ch] text-body text-text">You hold {c.names} names, and because their sizes differ your money is as spread out as over <Fig id="F127" v={c.effective} as="ratio1" /> equally large ones. The closer that number is to the real count, the more evenly it is spread.</p>}
  </Section>;
}
