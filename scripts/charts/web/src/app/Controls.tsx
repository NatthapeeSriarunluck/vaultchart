// The right-hand side of the navbar: which portfolio, how fresh the figures are, and how the owner likes the app shown.
import { useEffect, useState, type ReactNode } from 'react';
import type { Currency } from '../data/api';
import { SLOW, signOut, turn, useAnswer } from '../data/client';
import type { Portfolio } from '../data/scope';
import { inWords, told } from '../figures/format';
import { ICON, ON, Seg, BTN } from '../ds/Button';
import { Menu } from '../ds/Menu';
import { Popover } from '../ds/Popover';
import { cx } from '../ds/cx';
import { setTheme, useTheme } from '../ds/theme';
import { useAccount } from './account';
import { Link, pickPortfolio } from './place';
import { TOTAL, yearPath } from './routes';
import { turnAmounts, useBasis, useCurrency, useHidden, useKeys } from './settings';

export const Icon = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 20 20" aria-hidden="true" className="h-[18px] w-[18px] flex-none fill-none stroke-current" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{children}</svg>;
const Setting = ({ name, note, children }: { name: string; note?: string; children: ReactNode }) => <div className="max-md:[&_button]:min-h-11"><div className="mb-1.5 text-[12px] font-medium text-dim">{name}</div>{children}{note && <div className="mt-1.5 text-[12px] leading-snug text-dim">{note}</div>}</div>;

export function Picker({ p, lines, ended }: { p: string; lines: Portfolio['portfolios']; ended: boolean }) {
  const [base, setBase] = useCurrency(), [basis] = useBasis();
  const [known, setKnown] = useState(lines);      // the last ones stay when an answer fails, so that there is a way to the others
  if ((lines.length || ended && known.length) && lines !== known) setKnown(lines);
  const all: { id: string; holdings?: number }[] = known.length ? known : [{ id: TOTAL }];
  return <>
    <Menu title="Portfolio and currency" opens={() => turn({ base: base === 'THB' ? 'USD' : 'THB' }, true)} label={<span className="flex min-w-0 max-w-[170px] gap-1"><span className="truncate">{p}</span><span className="flex-none">· {base}</span></span>}>{close => <>
      <Setting name="Portfolio" note="Cash belongs to the Total only.">
        <div role="group" aria-label="Portfolio" className="grid gap-0.5">
          {all.map(({ id, holdings }) => <button key={id} aria-pressed={id === p} onClick={() => { pickPortfolio(id); close(); }}
            className={cx('group flex min-h-9 items-center justify-between gap-4 rounded-control px-2.5 text-left text-[13px] max-md:min-h-11', id === p ? cx(ON, 'font-semibold') : 'text-text hover:bg-raised')}>
            <span>{id}</span>{holdings != null && <span className={cx('text-[12px] font-normal', id === p ? 'text-text' : 'text-dim group-hover:text-text')}>{holdings} {holdings === 1 ? 'holding' : 'holdings'}</span>}</button>)}
        </div></Setting>
      <Setting name="Show in"><Seg<Currency> label="Currency" items={[['THB', 'THB'], ['USD', 'USD']]} value={base} onChange={setBase} /></Setting></>}
    </Menu>
    {basis === 'fifo' && <Popover label="Cost basis" className="mx-0! flex-none px-0!" content={<>Cost basis: first in, first out. A sale is matched with the oldest shares. You set it under <span className="max-md:hidden">Account</span><span className="md:hidden">More</span>.</>}>
      <span className="rounded-md border border-line px-1.5 py-0.5 text-[12px] font-semibold text-dim">FIFO</span></Popover>}
  </>;
}

export function HideAmounts() {
  const [hidden] = useHidden();
  return <button className={cx(ICON, hidden && 'text-acc!')} aria-pressed={hidden} aria-label="Hide amounts" title={`${hidden ? 'Show' : 'Hide'} amounts and share counts ( . )`} onClick={turnAmounts}>
    <Icon>{hidden ? <path d="M3 3l14 14M8.2 5.3A9 9 0 0 1 10 5c5 0 8 5 8 5a14 14 0 0 1-2.3 2.8M12.3 14.6A8 8 0 0 1 10 15c-5 0-8-5-8-5a14 14 0 0 1 3.4-3.6M8.6 8.6a2 2 0 0 0 2.8 2.8" /> : <><path d="M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5z" /><circle cx="10" cy="10" r="2.2" /></>}</Icon></button>;
}

export function ThemeButton({ className = ICON, children }: { className?: string; children?: ReactNode }) {
  const light = useTheme() === 'light';
  return <button className={className} onClick={() => setTheme(light ? 'dark' : 'light')} title={light ? 'Switch to the dark theme' : 'Switch to the light theme'} aria-label="Switch theme">
    <Icon>{light ? <path d="M16 11.5A6.5 6.5 0 0 1 8.5 4 6.5 6.5 0 1 0 16 11.5z" /> : <><circle cx="10" cy="10" r="3.2" /><path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M4.3 15.7l1.4-1.4M14.3 5.7l1.4-1.4" /></>}</Icon>{children}</button>;
}

// ----- how fresh the figures are -----
const ago = (t: number) => { const min = Math.max(0, Math.floor((Date.now() / 1000 - t) / 60)), days = Math.floor(min / 1440); return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : days < 1 ? `${Math.floor(min / 60)} h ago` : `${days} ${days === 1 ? 'day' : 'days'} ago`; };
const day = (iso: string) => iso && new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** Its day when that is not today, and its year when that is not this one. */
const dated = (ms: number, time: string) => {
  const then = new Date(ms), now = new Date();
  return then.toDateString() === now.toDateString() ? time : `${then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: then.getFullYear() === now.getFullYear() ? undefined : 'numeric' })}, ${time}`;
};
/** When figures came, in short: 14:02, or 21 Dec, 14:02. */
export const moment = (ms: number) => dated(ms, new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
export type Fresh = { D?: Portfolio; error: string; ended: boolean; at: number; saved: boolean; syncing: boolean; sync: () => void };

export function Freshness({ D, error, at, saved, syncing, sync }: Fresh) {
  const sheet = D?.sheet, old = D ? [...D.unpriced.map(u => u.ticker), ...D.holdings.filter(r => r.price_old).map(r => r.ticker)] : [], late = !!error || sheet?.ok === false || old.length > 0;
  const text = !sheet ? (error && error !== SLOW ? 'No figures' : 'Loading') : sheet.ok === false ? `Sheet not reachable · to ${day(sheet.latest_trade)}` : `Sheet to ${day(sheet.latest_trade)} · ${sheet.at ? ago(sheet.at) : `read ${day(sheet.read_on)}`}`;
  const why = [saved && `as of ${moment(at)}`, error && (error === SLOW ? 'newer figures are on their way' : 'the last update failed'), old.length > 0 && 'a price is old or missing'].filter(Boolean).join(', ');      // what the colour of the dot says, in words
  // The dot is a new one each time figures come, so it fades in once.
  return <div className="flex flex-none items-center">
    <Menu plain wide title="Where the figures come from" name={[text, why].filter(Boolean).join(' · ')} label={<><i key={at} className={cx('flex-none transition-opacity duration-(--time-move) starting:opacity-0', late ? 'h-2.5 w-2.5 rotate-45 rounded-[2px] bg-due' : 'h-2 w-2 rounded-full bg-dim')} /><span className="whitespace-nowrap text-[12.5px] max-[1359.98px]:hidden">{text}</span></>}>
      <div className="text-[13px] font-semibold text-ink">Where the figures come from</div>
      {(error || sheet?.ok === false || old.length > 0) && <div className="grid gap-1.5 rounded-xl border border-due/40 bg-due/10 px-3 py-2 text-[12.5px] leading-snug text-ink">
        {error && <div>{error !== SLOW && 'Update failed: '}{told(error)}</div>}
        {sheet?.ok === false && <div>The Sheet could not be read ({told(sheet.error ?? '')}), so this is the last copy that was read.</div>}
        {old.length > 0 && <div>No price of the last few days for {[...new Set(old)].join(', ')}.</div>}</div>}
      {sheet && <Sources />}
      {sheet && <Link to="/ledger/health" className="justify-self-start text-[12.5px] text-acc no-underline hover:underline max-md:flex max-md:min-h-11 max-md:items-center">Open Data health</Link>}
      {sheet && <div className="grid gap-1 text-[12px] leading-snug text-dim">
        <div>Trades from the holdings Sheet up to {day(sheet.latest_trade)}, {sheet.at ? `read at ${moment(sheet.at * 1000)}` : `read ${day(sheet.read_on)}`}. It is read again every five minutes.</div>
        <div>Prices may be delayed. 1 USD = {D.usdthb.toFixed(2)} THB.</div>
        {at > 0 && <div>Figures updated {moment(at)}.</div>}</div>}
      <button className={cx(BTN, 'md:hidden max-md:min-h-11')} aria-disabled={syncing} onClick={sync}>{syncing ? 'Reading…' : 'Read the Sheet again'}</button>
    </Menu>
    <button className={cx(ICON, 'max-md:hidden')} aria-disabled={syncing} onClick={sync} aria-label="Read the Sheet again" title="Read the trades Sheet again now">
      <span className={cx('flex', syncing && 'animate-spin motion-reduce:animate-none')}><Icon><path d="M16 10a6 6 0 1 1-1.8-4.3M16.5 3v3.5H13" /></Icon></span></button>
  </div>;
}
/** The mark of what was read, and that of what needs a look. */
export const Sign = ({ bad }: { bad: boolean }) => <i aria-hidden="true" className={cx('inline-block flex-none', bad ? 'h-2 w-2 rotate-45 rounded-[2px] bg-due' : 'h-1.5 w-1.5 rounded-full bg-dim')} />;
function Sources() {
  const { data, error } = useAnswer('/api/health', {});
  if (!data) return <div className="text-[12px] text-dim">{error || 'Loading the sources…'}</div>;
  return <ul className="m-0 grid list-none gap-1.5 p-0 text-[12.5px]">{data.sources.map(s => <li key={s.id} className="grid grid-cols-[8px_auto_minmax(0,1fr)] items-baseline gap-2">
    <span className="flex justify-center self-center"><Sign bad={s.ok === false} /></span><span className="text-text">{s.name}</span>
    <span className="text-right text-[12px] text-dim">{[s.detail && inWords(s.detail), s.ok ? s.at && moment(s.at * 1000) : s.at ? `not read since ${moment(s.at * 1000)}` : 'not read'].filter(Boolean).join(' · ')}</span></li>)}</ul>;
}

// ----- account -----
/** `review`: the year there is to look back on. */
export function AccountSettings({ list, review }: { list: () => void; review?: string }) {
  const [basis, setBasis] = useBasis(), [keys, setKeys] = useKeys(), account = useAccount();
  useEffect(() => turn({ basis: basis === 'fifo' ? 'average' : 'fifo' }, true), []);      // eslint-disable-line react-hooks/exhaustive-deps -- once, when it opens
  return <>
    {review && <Link to={yearPath(review)} className={cx(BTN, 'max-md:min-h-11 max-md:content-center')}>Year in review {review}</Link>}
    <Setting name="Cost basis" note="Which purchase a sale is matched against. The total gain is the same either way.">
      <Seg label="Cost basis" items={[['average', 'Average'], ['fifo', 'First in, first out']] as const} value={basis} onChange={setBasis} /></Setting>
    <label className="flex items-center gap-2 text-[13px] max-md:min-h-11"><input type="checkbox" checked={keys} onChange={e => setKeys(e.target.checked)} /> Single-key shortcuts</label>
    <button className={cx(BTN, 'text-left max-md:min-h-11')} onClick={list}>Keyboard shortcuts</button>
    {account && <div className="grid gap-2 border-t border-line pt-3 text-[12.5px] text-dim">Signed in as {account}<a href="/auth/logout" onClick={signOut} className={cx(BTN, 'max-md:min-h-11')}>Sign out</a></div>}
  </>;
}
export function Account({ list, review }: { list: () => void; review?: string }) {
  const account = useAccount();
  return <Menu plain name="Account" title="Cost basis and shortcuts" label={<span className="grid h-7 w-7 place-items-center rounded-full bg-raised text-[12px] font-semibold uppercase text-text">{account?.[0] ?? <Icon><circle cx="10" cy="7.2" r="2.8" /><path d="M4.5 16.5a5.5 5.5 0 0 1 11 0" /></Icon>}</span>}>
    {close => <AccountSettings review={review} list={() => { close(); list(); }} />}</Menu>;
}
