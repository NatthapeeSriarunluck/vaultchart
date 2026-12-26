// Changing a control changes the figures it governs, to the right values, and no others (docs/vaultchart/spec.md, 11.3).
import type { Page } from '@playwright/test';
import { PAGES, sectionOf } from '../../src/app/routes';
import { figures, type Place } from '../../src/figures/registry';
import { USUAL, check, told, type Scope } from './figures';
import { expect, open, reveal, setStored, shown, take, test } from './support';

const PERIODS = [['1W', '1W'], ['1M', '1M'], ['3M', '3M'], ['6M', '6M'], ['YTD', 'YTD'], ['1Y', '1Y'], ['ALL', 'All']] as const, METHODS = [['money', 'Money-weighted'], ['time', 'Time-weighted'], ['simple', 'Simple']] as const;
const DAYS = [['1D', '1 day'], ['1W', '1 week'], ['1M', '1 month'], ['3M', '3 months'], ['6M', '6 months'], ['1Y', '1 year']] as const;
type Control = { page: string; name: string; sets: 'period' | 'method'; options: readonly (readonly [string, string])[]; governs: string[]; first?: Place['steps']; beside?: string };      // `beside`: a table that has the same figures for every period at once
const between = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => 'F' + (from + i));

const CONTROLS: Control[] = [
  { page: '/', first: [['press', 'Show as table']], name: 'Period', sets: 'period', options: PERIODS, governs: ['F012'] },
  { page: '/holdings?view=bars', name: 'Period', sets: 'period', options: [['1D', '1D'], ...PERIODS], governs: ['F017', 'F018', 'F019'] },
  { page: '/holdings?view=map', name: 'Period', sets: 'period', options: [['1D', '1D'], ...PERIODS], governs: ['F018'] },
  { page: '/performance', name: 'Period', sets: 'period', options: PERIODS, governs: ['F014', 'F161'] },      // the table has every period at once; what follows the choice is in returns.spec.ts
  { page: '/performance', name: 'How the return is measured', sets: 'method', options: METHODS, governs: ['F154', 'F155', 'F158', 'F159', 'F160', 'F161', 'F168'] },
  { page: '/performance?view=gain&cols=gap', name: 'Period', sets: 'period', options: PERIODS, governs: ['F014'] },
  { page: '/performance?view=investments_fall&cols=realized', name: 'Period', sets: 'period', options: PERIODS, governs: ['F016'] },
  { page: '/performance?view=cash&cols=gap', name: 'How the return is measured', sets: 'method', options: METHODS, governs: ['F154', 'F155', 'F160', 'F168'] },
  { page: '/performance?view=gain&cols=bars', name: 'How the return is measured', sets: 'method', options: METHODS, governs: ['F154', 'F155', 'F158', 'F159', 'F160', 'F168'] },
  { page: '/performance/risk', name: 'Period', sets: 'period', options: PERIODS, beside: 'Every measure, period by period', governs: ['F047', 'F049', 'F050', ...between(174, 183), 'F193', 'F196', 'F197', 'F199', 'F338', 'F340'] },
  { page: '/performance/purchases', first: [['press', 'Show as table']], name: 'Period', sets: 'period', options: PERIODS, governs: ['F201'] },
  { page: '/performance/purchases?of=NVDA&view=off', first: [['press', 'Show as table']], name: 'Period', sets: 'period', options: PERIODS, governs: ['F201'] },
  { page: '/markets', name: 'Period', sets: 'period', options: DAYS, governs: ['F262'] },
];

/** The figures on the page, as text: those a control governs, and the rest. */
const split = (all: Awaited<ReturnType<typeof check>>['all'], governs: string[]) => ({ rest: [...new Set(all.filter(f => !governs.includes(f.id)).map(told))].sort(), own: all.filter(f => governs.includes(f.id)) });

for (const { page: path, first, name, sets, options, governs, beside } of CONTROLS)
  test(`${path} › ${name} changes its own figures and no others`, async ({ page }) => {
    await open(page, path);
    for (const step of first ?? []) await take(page, step);
    const before = split((await check(page)).all, governs), shownSo = new Set<string>();
    for (const [id, label] of options) {
      await take(page, ['choose', name, label]);
      await shown(page);
      const { wrong, all } = await check(page), { rest, own } = split(all, governs);
      expect.soft(wrong, `${label}: figures that are wrong`).toEqual([]);
      expect.soft(rest, `${label}: figures this control does not govern`).toEqual(before.rest);
      // Values and drawn charts alike say which period or method they are for.
      const marked = page.locator(governs.map(f => `[data-fig="${f}"][data-${sets}]`).join()).filter({ visible: true });
      const says = await marked.evaluateAll((els, { sets, beside }) => els.filter(el => !beside || el.closest('table')?.ariaLabel !== beside).map(el => [(el as HTMLElement).dataset.fig, (el as HTMLElement).dataset[sets]]), { sets, beside });
      expect.soft(says, `${label}: something is marked`).not.toEqual([]);
      expect.soft(says.filter(([, x]) => x !== id), `${label}: figures still for another ${sets}`).toEqual([]);
      shownSo.add(own.map(told).join());
    }
    if (before.own.length) expect(shownSo.size, 'the governed figures change with the control').toBeGreaterThan(1);
  });

/** The pages about the owner's money. */
const MONEY = PAGES.filter(p => sectionOf(p).name !== 'Markets');
/** Choose in one of the two menus of the navbar, which may be open already. */
async function pick(page: Page, group: string, label: string) {
  const buttons = page.getByRole('group', { name: group, exact: true });
  if (!await buttons.isVisible()) await page.getByTitle(group === 'Cost basis' ? 'Cost basis and shortcuts' : 'Portfolio and currency', { exact: true }).click();
  await buttons.getByRole('button', { name: new RegExp('^' + label) }).click();      // a portfolio's button also says how many holdings it has
}
const CHANGES: [group: string, label: string, scope: Partial<Scope>][] = [
  ['Currency', 'USD', { base: 'USD' }], ['Cost basis', 'First in, first out', { basis: 'fifo' }], ['Portfolio', 'Quality', { p: 'Quality' }], ['Portfolio', 'Growth', { p: 'Growth' }],
  ['Currency', 'THB', { base: 'THB' }], ['Portfolio', 'World index', { p: 'World index' }], ['Cost basis', 'Average', { basis: 'average' }], ['Portfolio', 'Bitcoin', { p: 'Bitcoin' }], ['Portfolio', 'Total', { p: 'Total' }],
];
for (const { path, every } of [...MONEY, ...['/h/AAPL', '/h/KO', '/h/MSFT', '/h/DEMOEQ.BKFUND'].map(path => ({ path, every: true }))])      // the view of a holding is always of the Total
  test(`${path} is right after each change of currency, cost basis and portfolio`, async ({ page }) => {
    await open(page, path);
    let scope = USUAL;
    for (const [group, label, change] of CHANGES) {
      scope = { ...scope, ...change };
      await pick(page, group, label);
      await shown(page);
      // The old figures stay on screen, under their own currency, until the new ones are here: so look again until they are right.
      await expect.configure({ soft: true }).poll(async () => (await check(page, every ? { ...scope, p: 'Total' } : scope)).wrong, { message: `figures that are wrong in ${Object.values(scope).join(', ')}`, timeout: 5000 }).toEqual([]);
    }
  });

// The views behind a tab or a button, in the other currency and cost basis.
const places = new Map(Object.values(figures).flatMap(f => f.places).filter(p => !p.page.startsWith('/markets') && p.steps?.length).map(p => [JSON.stringify(p), p]));
for (const place of places.values())
  test(`${[place.page, ...place.steps!.map(s => s.slice(1).filter(Boolean).join(' '))].join(' › ')} in USD, first in first out`, async ({ page }) => {
    const newMoney = Number(place.steps!.find(s => s[1] === 'newMoney.THB')?.[2] ?? 0);
    await setStored(page, { currency: 'USD', costBasis: 'fifo', 'newMoney.USD': newMoney });
    await reveal(page, place);
    const { wrong } = await check(page, { base: 'USD', basis: 'fifo', p: 'Total' }, newMoney);
    expect(wrong, 'figures that are wrong').toEqual([]);
  });
