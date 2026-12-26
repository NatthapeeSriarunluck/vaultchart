// The bars: the navbar on every page, the tabs of a section, and on a phone the bar at the bottom.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAttention } from '../data/attention';
import { MOVE, moves, watchInput } from '../ds/Motion';
import { ICON, ON } from '../ds/Button';
import { Dialog } from '../ds/Dialog';
import { Menu } from '../ds/Menu';
import { cx } from '../ds/cx';
import { Account, AccountSettings, Freshness, HideAmounts, Icon, Picker, ThemeButton, type Fresh } from './Controls';
import { Link } from './place';
import { SECTIONS, TOTAL, sectionOf, type Page, type Section } from './routes';

/** From which width each item has room. The others are in the menu "More", whose button then looks like the item when its page is open. */
const ROOM = [['flex', 'hidden'], ['flex', 'hidden'], ['hidden min-[840px]:flex', 'min-[840px]:hidden', 'max-[839.98px]:**:aria-[expanded]:bg-acc/10 max-[839.98px]:**:aria-[expanded]:text-acc'],
  ['hidden min-[920px]:flex', 'min-[920px]:hidden', 'max-[919.98px]:**:aria-[expanded]:bg-acc/10 max-[919.98px]:**:aria-[expanded]:text-acc'], ['hidden min-[980px]:flex', 'min-[980px]:hidden', 'max-[979.98px]:**:aria-[expanded]:bg-acc/10 max-[979.98px]:**:aria-[expanded]:text-acc'],
  ['hidden min-[1060px]:flex', 'min-[1060px]:hidden', 'max-[1059.98px]:**:aria-[expanded]:bg-acc/10 max-[1059.98px]:**:aria-[expanded]:text-acc'], ['hidden min-[1180px]:flex', 'min-[1180px]:hidden', 'max-[1179.98px]:**:aria-[expanded]:bg-acc/10 max-[1179.98px]:**:aria-[expanded]:text-acc']];
const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
/** How many holdings need attention, beside Reviews in both bars. When that is not known, or not any more, it says so: never nothing, never 0. */
function useCount(): [count: string, name: string, colour: string] | undefined {
  const { data: A, error } = useAttention(), n = A?.portfolios[TOTAL], unsure = !!error || !!A?.unsure;      // the same number as in the Total's row on Home
  if (A ? n == null || !n && unsure : error) return ['?', 'Reviews. Memos could not be read', 'text-due'];
  return n ? [`${n}${unsure ? '?' : ''}`, `Reviews, ${unsure ? 'at least ' : ''}${n} ${n === 1 ? 'needs' : 'need'} attention`, 'text-text'] : undefined;
}
export type Bars = { page?: Page; p: string; fresh: Fresh; search: () => void; list: () => void; review?: string };

export function Navbar({ page, p, fresh, search, list, review }: Bars) {
  const here = page && sectionOf(page), count = useCount();
  useEffect(watchInput, []);
  const item = (s: Section, className: string, close?: () => void) => <Link key={s.name} to={s.pages[0].path} onClick={close} aria-current={s === here ? 'page' : undefined}
    aria-label={s.name === 'Reviews' ? count?.[1] : undefined} className={cx('h-9 items-center max-[840px]:px-2 whitespace-nowrap rounded-control px-2.5 text-[13px] font-medium no-underline', className, s === here ? ON : 'text-dim hover:bg-raised hover:text-ink')}>{s.name}{s.name === 'Reviews' && count && <span className={cx('ml-1.5 text-[12px] tabular-nums', count[2])}>{count[0]}</span>}</Link>;
  return (
    <header className={cx('vc-bar sticky top-0 z-30 flex h-16 flex-none items-center gap-1 border-b border-line bg-panel px-4 max-md:h-[52px] max-md:gap-0 max-md:px-2', page?.id === 'chart' && 'max-md:hidden')}>
      <Link to="/" aria-label="Vaultchart, home" className="mr-3 text-[16px] font-semibold tracking-tight text-ink no-underline max-md:hidden">Vault<span className="text-acc">chart</span></Link>
      <nav aria-label="Main" className="flex flex-none items-center gap-0.5 max-md:hidden">
        {SECTIONS.map((s, i) => item(s, ROOM[i][0]))}
        <span className={cx('min-[1180px]:hidden', here && ROOM[SECTIONS.indexOf(here)][2])}><Menu left label="More">{close => <div className="grid gap-0.5">{SECTIONS.map((s, i) => item(s, cx('flex', ROOM[i][1]), close))}</div>}</Menu></span>
      </nav>
      <span className="flex-1 max-md:hidden" />
      <Picker p={p} lines={fresh.D?.portfolios ?? []} ended={fresh.ended} />
      <span className="flex-1 md:hidden" />
      <button onClick={search} aria-keyshortcuts="Control+K Meta+K" className={cx(ICON, 'text-[13px] min-[1240px]:border min-[1240px]:border-line min-[1240px]:px-2.5')} aria-label="Search" title={`Search holdings, symbols, pages and actions (${MAC ? '⌘' : 'Ctrl '}K)`}>
        <Icon><circle cx="9" cy="9" r="5" /><path d="m13 13 4 4" /></Icon><span className="max-[1239.98px]:hidden">Search</span><kbd className="rounded-control bg-raised px-1.5 py-0.5 font-sans text-[12px] text-text max-[1239.98px]:hidden">{MAC ? '⌘K' : 'Ctrl K'}</kbd></button>
      <HideAmounts />
      <Freshness {...fresh} />
      <span className="contents max-md:hidden"><ThemeButton /><Account list={list} review={review} /></span>
    </header>
  );
}

export const Covers = ({ className }: { className: string }) => <span className={cx('whitespace-nowrap text-[12px] text-dim', className)}>Covers every portfolio</span>;
/** The pages of a section, and whether the page follows the portfolio that is chosen. */
export function Tabs({ page, p }: { page: Page; p: string }) {
  const { name, pages } = sectionOf(page), row = useRef<HTMLElement>(null), line = useRef<HTMLElement>(null), was = useRef<DOMRect>(undefined);
  useLayoutEffect(() => {
    const on = line.current?.parentElement, from = was.current;
    was.current = undefined;
    if (!on) return;
    row.current!.scrollLeft = on.offsetLeft - (row.current!.clientWidth - on.clientWidth) / 2;
    if (!from || !moves()) return;
    const to = line.current!.getBoundingClientRect();
    line.current!.animate([{ transform: `translateX(${from.left - to.left}px) scaleX(${from.width / to.width})` }, { transform: 'none' }], MOVE);
  }, [page]);
  if (pages.length < 2 && !page.every) return null;
  // The line under the row is drawn inside it, so that a tab is as tall as the row. The one under the tab slides from where it is when another is chosen.
  return (
    <div className={cx('flex h-11 flex-none items-stretch justify-between gap-4 bg-panel px-4 shadow-[inset_0_-1px_var(--color-line)] max-md:px-0', pages.length < 2 && 'max-md:hidden')}>
      {pages.length > 1 ? <nav ref={row} aria-label={`${name} pages`} onClickCapture={() => { was.current = line.current?.getBoundingClientRect(); }} className="relative flex min-w-0 gap-1 overflow-x-auto [scrollbar-width:none] max-md:px-1.5 max-[374.98px]:gap-0">
        {pages.map(t => <Link key={t.id} to={t.path} aria-current={t === page ? 'page' : undefined}
          className={cx('relative flex flex-none items-center px-2.5 text-[13px] font-medium no-underline -outline-offset-2! max-md:px-3 max-[374.98px]:px-2.5', t === page ? 'text-ink' : 'text-dim hover:text-ink')}>{t.tab}{t === page && <i ref={line} className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-acc" />}</Link>)}
      </nav> : <span className="flex items-center px-2.5 text-[13px] font-medium text-ink">{page.title}</span>}
      {page.every && <Covers className="flex items-center max-md:hidden" />}
    </div>
  );
}

const PHONE: [name: string, icon: string][] = [['Home', 'M3 9.5 10 3l7 6.5V17h-4.5v-4.5h-5V17H3z'], ['Reviews', 'M4 5h12v11H4zM4 8.5h12M7 3v3M13 3v3'], ['Holdings', 'M3 7h14v9H3zM7.5 7V4.5h5V7'], ['Performance', 'M3 17h14M4 13l4-4 3 3 5-6']];
/** Five places a thumb can reach. "More" holds the other sections and the settings that have no room at the top. */
export function BottomBar({ page, list, review }: Pick<Bars, 'page' | 'list' | 'review'>) {
  const [more, setMore] = useState(false), count = useCount(), here = page && sectionOf(page), rest = SECTIONS.filter(s => !PHONE.some(([name]) => name === s.name)), place = 'flex h-full flex-col items-center justify-center gap-1 text-[12px]/4 font-medium tracking-tight no-underline -outline-offset-2!';
  if (page?.id === 'chart') return null;
  return <>
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid h-14 grid-cols-5 border-t border-line bg-panel md:hidden">
      {PHONE.map(([name, icon]) => { const s = SECTIONS.find(x => x.name === name)!; return <Link key={name} to={s.pages[0].path} aria-current={s === here ? 'page' : undefined} aria-label={name === 'Reviews' ? count?.[1] : undefined} className={cx('relative', place, s === here ? 'text-acc' : 'text-dim')}><Icon><path d={icon} /></Icon>{name}{name === 'Reviews' && count && <span className={cx('absolute top-1.5 left-1/2 ml-3 tabular-nums', count[2])}>{count[0]}</span>}</Link>; })}
      <button onClick={() => setMore(true)} aria-expanded={more} className={cx(place, here && rest.includes(here) ? 'text-acc' : 'text-dim')}><Icon><path d="M4 6h12M4 10h12M4 14h12" /></Icon>More</button>
    </nav>
    <Dialog open={more} onClose={() => setMore(false)} title="More" width={420}>
      <div className="grid gap-4">
        {rest.map(s => <div key={s.name}><div className="mb-1 text-[12px] font-medium text-dim">{s.name}</div>
          <div className="grid grid-cols-2 gap-1.5">{s.pages.map(t => <Link key={t.id} to={t.path} aria-current={t === page ? 'page' : undefined} className={cx('flex h-11 items-center rounded-control px-3 text-[13px] font-medium no-underline', t === page ? ON : 'bg-raised text-text')}>{t.tab}</Link>)}</div></div>)}
        <ThemeButton className="flex h-11 items-center gap-2 text-left text-[13px]">Switch theme</ThemeButton>
        <AccountSettings review={review} list={() => { setMore(false); list(); }} />
      </div>
    </Dialog>
  </>;
}
