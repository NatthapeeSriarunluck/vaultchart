// How fast the app is (docs/vaultchart/spec.md, 10 and 11.7), on the built app and the fixture. Each number is the median of five runs.
import { gzipSync } from 'node:zlib';
import type { Page, Response } from '@playwright/test';
import { PAGES } from '../../src/app/routes';
import { test as base, expect, open, shown } from './support';

const LIMIT = { home: 1500, code: 120, fonts: 90, change: 100, task: 50, shift: 0.02 };      // ms, kB gzipped, kB, ms, ms, share of the window
const RUNS = [1, 2, 3, 4, 5];
const HOME = '[data-fig="F005"]:not(:empty)';

type Shift = PerformanceEntry & { value: number; hadRecentInput: boolean; sources: { node: Node | null }[] };
type Meter = {
  /** Times the next click: when it was, and how many `ms` later what `there` picks was painted. */
  time(there: string): void;
  timed?: Promise<{ from: number; ms: number }>;
  /** The longest task since then, once the last of them has been drawn. */
  longest(from: number): Promise<number>;
  /** When Home's figures came into the page and when they were painted. */
  home?: Promise<{ placed: number; at: number }>;
  shift(): { value: number; moved: string[] };
};
declare global { interface Window { meter: Meter; own: { all: object; stamp: PropertyDescriptor } } }

// setFixedTime replaces more than the date: a frame comes from a timer, the time of an event is when it is first read, and `performance`
// lists no entries. So the browser's own are set aside before that, and given back before the app starts. Only the date stays fixed.
const keep = () => {
  const { performance, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame, cancelAnimationFrame, requestIdleCallback, cancelIdleCallback } = window;
  if ('isFake' in Date) throw new Error('The clock was replaced first, so nothing here can be measured');
  window.own = { all: { performance, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame, cancelAnimationFrame, requestIdleCallback, cancelIdleCallback },
    stamp: Object.getOwnPropertyDescriptor(Event.prototype, 'timeStamp')! };
};
/** Gives them back and puts the meter in the page. It runs in the page, so it can use nothing from outside itself. */
const measure = (home: string) => {
  Object.assign(window, window.own.all);
  Object.defineProperty(Event.prototype, 'timeStamp', window.own.stamp);
  const watch = (type: string) => {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) throw new Error(`This browser does not report ${type}, so nothing would ever be over its limit`);
    const seen: PerformanceEntry[] = [], observer = new PerformanceObserver(list => { seen.push(...list.getEntries()); });
    observer.observe({ type, buffered: true });
    return () => { seen.push(...observer.takeRecords()); return seen; };
  };
  const tasks = watch('longtask'), shifts = watch('layout-shift');
  const frame = () => new Promise<number>(done => requestAnimationFrame(() => done(performance.now())));
  /** One frame after the first frame that finds it in the page. */
  const painted = async (there: string) => {
    const end = performance.now() + 10_000;
    do { if (await frame() > end) throw new Error(`Nothing on ${location.pathname} is ${there} after 10 s`); } while (!document.querySelector(there));
    return frame();
  };
  /** The moment it comes into the page. The app may ask for more before the next frame, so a frame is too late to tell what came first. */
  const placed = (there: string) => new Promise<number>(done => {
    const changes = new MutationObserver(() => { if (document.querySelector(there)) { changes.disconnect(); done(performance.now()); } });
    changes.observe(document, { childList: true, subtree: true });
  });
  const name = (node: Node | null) => node instanceof Element ? `${node.tagName.toLowerCase()}.${(node.getAttribute('class') ?? '').split(' ').slice(0, 4).join('.')}` : node?.nodeName ?? 'gone';
  const meter: Meter = window.meter = {
    time(there) {
      if (document.querySelector(there)) throw new Error(`${there} is on ${location.pathname} before the click, so its coming cannot be timed`);
      addEventListener('click', e => {
        const from = e.timeStamp;
        meter.timed = painted(there).then(at => ({ from, ms: at - from }));
      }, { capture: true, once: true });
    },
    async longest(from) {
      await new Promise(done => setTimeout(done, 100));
      return Math.max(0, ...tasks().filter(t => t.startTime + t.duration > from).map(t => t.duration));
    },
    shift() {
      const moves = (shifts() as Shift[]).filter(s => !s.hadRecentInput);
      return { value: moves.reduce((sum, s) => sum + s.value, 0), moved: [...new Set(moves.flatMap(s => s.sources.map(from => name(from.node))))] };
    },
  };
  if (location.pathname === '/') meter.home = Promise.all([placed(home), painted(home)]).then(([placed, at]) => ({ placed, at }));
};

const test = base.extend({
  context: async ({ context }, use) => { await context.addInitScript(keep); await use(context); },
  page: async ({ page }, use) => { await page.addInitScript(measure, HOME); await use(page); },
});
test.use({ trace: 'off' });      // a trace copies the page at every step, which would be measured too

/** The median must be within the limit. The runs are printed either way: each pull request states them. */
function within(limit: number, what: string, runs: number[], unit: string, more = '') {
  const digits = unit ? 0 : 3, median = [...runs].sort((a, b) => a - b)[Math.floor(runs.length / 2)];
  const said = `${what}: ${median.toFixed(digits)}${unit} of ${limit}${unit}, the median of ${runs.map(v => v.toFixed(digits)).join(', ')}`;
  console.log(said);
  expect.soft(median, said + more).toBeLessThanOrEqual(limit);
}
/** What a first visit starts from. */
const forget = (page: Page) => page.evaluate(() => localStorage.clear());

// Another page that loads at the same moment makes these longer than the app is, so scripts/charts/browser.py runs what is @alone after all the others.
test.describe('timings', { tag: '@alone' }, () => {
  test.describe.configure({ mode: 'default' });      // one after the other, not side by side

  test("Home's figures, the code before them and the fonts", async ({ page }) => {
    const responses: Response[] = [], home: number[] = [], runs = { code: [] as number[], fonts: [] as number[] }, names = { code: new Set<string>(), fonts: new Set<string>() };
    page.on('response', r => { if (/^\/assets\/.*\.woff2$|\.(js|css)$/.test(new URL(r.url()).pathname)) responses.push(r); });
    for (const _ of RUNS) {
      responses.length = 0;
      await open(page, '/');
      const { at, early } = await page.evaluate(async () => {
        const { placed, at } = await window.meter.home!;
        return { at, early: performance.getEntriesByType('resource').filter(e => e.startTime < placed).map(e => e.name) };
      });
      home.push(at);
      // The figures ask for their own font as they are painted, a few ms before or after that frame, so every font that Home asks for counts.
      const fonts = responses.filter(r => r.url().endsWith('.woff2')), code = responses.filter(r => !fonts.includes(r) && early.includes(r.url()));
      for (const [kind, files] of [['code', code], ['fonts', fonts]] as const) {
        const sizes = await Promise.all(files.map(async r => { const body = await r.body(); return (kind === 'code' ? gzipSync(body, { level: 9 }) : body).length / 1000; }));      // as gate.py does it
        runs[kind].push(sizes.reduce((sum, kb) => sum + kb, 0));
        files.forEach((r, i) => names[kind].add(`${new URL(r.url()).pathname} ${sizes[i].toFixed(1)} kB`));
      }
      await forget(page);
    }
    within(LIMIT.home, "Home's figures", home, ' ms');
    // gate.py takes the first screen from the build. This is what the browser really asked for by then, with whatever import() brought in too early.
    within(LIMIT.code, "Code before Home's figures", runs.code, ' kB', `\n${[...names.code].join('\n')}`);
    within(LIMIT.fonts, 'Fonts of Home', runs.fonts, ' kB', `\n${[...names.fonts].join('\n')}`);
    for (const kind of ['code', 'fonts'] as const) expect(names[kind].size, `${kind} seen: none would mean that it comes from somewhere else`).toBeGreaterThan(0);
  });

  test('a change of page, period, portfolio or method', async ({ page }) => {
    const changes = new Map<string, { ms: number; task: number }[]>();
    const link = (nav: string, name: string) => page.getByRole('navigation', { name: nav, exact: true }).getByRole('link', { name, exact: true });
    const button = (group: string, name: string | RegExp) => page.getByRole('group', { name: group, exact: true }).first().getByRole('button', { name, exact: true });
    const time = async (what: string, press: ReturnType<typeof link>, there: string) => {
      await page.evaluate(there => window.meter.time(there), there);
      await press.click();
      const { from, ms } = await page.evaluate(() => window.meter.timed!);
      await shown(page, page => page.waitForLoadState('networkidle'));      // not until the app rests: what it fetches ahead after the change is no part of it
      // A table or chart that was still on its way is part of the change too.
      const task = await page.evaluate(from => window.meter.longest(from), from);
      changes.set(what, [...changes.get(what) ?? [], { ms, task }]);
    };
    const picker = async () => { if (!await button('Portfolio', /^Total/).isVisible()) await page.getByTitle('Portfolio and currency', { exact: true }).click(); };
    for (const _ of RUNS) {
      await open(page, '/');
      const total = await page.locator(HOME).getAttribute('data-raw');
      await time('Period, on Home', button('Period', '1Y'), '[data-fig="F012"][data-period="1Y"]');
      await time('Chart, on Home', button('Chart', 'Return'), '[data-fig="F013"]');
      await picker();
      await button('Portfolio', /^Quality/).click();
      await expect(page.locator(HOME)).not.toHaveAttribute('data-raw', total!);
      await shown(page);
      await picker();
      await time('Portfolio, back to one already fetched', button('Portfolio', /^Total/), `[data-fig="F005"][data-raw="${total}"]`);
      await time('Page, Home to Holdings', link('Main', 'Holdings'), 'table[aria-label="Holdings"] [data-fig="F028"]');
      await time('Page, Holdings to Allocation', link('Holdings pages', 'Allocation'), '[data-fig="F123"]');
      await time('Page, Allocation back to Holdings', link('Holdings pages', 'Table'), 'table[aria-label="Holdings"] [data-fig="F028"]');
      await time('Page, Holdings to Performance', link('Main', 'Performance'), '[data-fig="F154"]');
      await time('Method, on Performance', button('How the return is measured', 'Time-weighted'), '[data-fig="F154"][data-method="time"]');
      await forget(page);
    }
    for (const [what, runs] of changes) {
      within(LIMIT.change, what, runs.map(r => r.ms), ' ms');
      within(LIMIT.task, `${what}, longest task (0: none over 50 ms)`, runs.map(r => r.task), ' ms');
    }
  });
});

/** What a page of a holding has room for differs: with a memo and breakers, with neither, needing none, and sold. */
const HOLDINGS = ['AAPL', 'V', 'DEMOEQ.BKFUND', 'DIS'].map(title => ({ path: `/h/${title}`, title }));
for (const { path, title } of [...PAGES, ...HOLDINGS]) test(`${title} keeps still while it loads`, async ({ page }) => {
  const runs: number[] = [], moved = new Set<string>();
  for (const _ of RUNS) {
    await open(page, path);
    const shift = await page.evaluate(() => window.meter.shift());
    runs.push(shift.value);
    for (const name of shift.moved) moved.add(name);
    await forget(page);                   // or four of the five would be of a page that remembers the one before
  }
  within(LIMIT.shift, `Layout shift of ${path}`, runs, '', `\nWhat moved: ${[...moved].join(', ') || 'nothing'}`);
});

// Answers do not come in the order in which they stand on the page, and on a phone one line more moves all that is under it.
test.describe('on a phone, with one answer long after the others', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const late = (page: Page, answer: string) => page.route(url => url.pathname === answer, async route => { await new Promise(done => setTimeout(done, 700)); await route.continue(); });
  for (const [path, answer] of [['/reviews', '/api/attention'], ['/reviews', '/api/reviews'], ['/', '/api/attention'], ['/h/V', '/api/memos'], ['/h/DIS', '/api/journal'], ['/h/DEMOEQ.BKFUND', '/api/memos'],
    ['/markets', '/api/holdings'], ['/markets', '/api/watch'], ['/markets', '/api/details']])
    test(`${path} keeps still when ${answer} comes last, the first time and again`, async ({ page }) => {
      await late(page, answer);
      for (const time of ['the first time', 'with what was kept']) {
        await open(page, path);
        const { value, moved } = await page.evaluate(() => window.meter.shift());
        expect.soft(value, `${time}, moved: ${moved.join(', ') || 'nothing'}`).toBeLessThanOrEqual(LIMIT.shift);
      }
    });
});

test('the queue keeps still when more needs attention than the last time', async ({ page }) => {
  let fewer = true;
  await page.route(url => url.pathname === '/api/attention', async route => {
    const response = await route.fetch(), answer = await response.json();
    if (!fewer) await new Promise(done => setTimeout(done, 700));
    await route.fulfill({ response, json: fewer ? { ...answer, rows: answer.rows.slice(0, 1) } : answer });
  });
  await open(page, '/reviews');
  fewer = false;
  await open(page, '/reviews');
  await expect(page.locator('main').getByRole('listitem').nth(4)).toBeVisible();
  const { value, moved } = await page.evaluate(() => window.meter.shift());
  expect(value, moved.join(', ')).toBeLessThanOrEqual(LIMIT.shift);
});
