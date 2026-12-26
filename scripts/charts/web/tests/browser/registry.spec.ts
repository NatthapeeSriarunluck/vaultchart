// Every figure is where the registry says it is, and nowhere else, and it is right (docs/vaultchart/spec.md, 11.3).
import { check } from './figures';
import { BROKEN, expect, reveal, shown, test } from './support';
import { figures, type Place } from '../../src/figures/registry';

type View = { place: Place; ids: string[]; halves: Map<string, Place['part']> };
const views = new Map<string, View>();
for (const [id, f] of Object.entries(figures)) for (const { part, ...place } of f.places) {
  const key = JSON.stringify(place), view: View = views.get(key) ?? { place, ids: [], halves: new Map() };
  view.ids.push(id);
  if (part) view.halves.set(id, part);
  views.set(key, view);
}
const name = ({ page, steps = [] }: Place) => [page, ...steps.map(s => s.slice(1).filter(Boolean).join(' '))].join(' › ');
const newMoney = ({ steps = [] }: Place) => Number(steps.find(s => s[1] === 'newMoney.THB')?.[2] ?? 0);
const onPage = (page: string) => new Set(Object.entries(figures).filter(([, f]) => f.places.some(p => p.page === page)).map(([id]) => id));

/** A dash the app shows for a missing value (some pages use the long one), standing alone: not the one in a range such as "12.10 – 15.40". */
const BLANK = /(?<!\d )(?<![\p{L}\p{N}])–(?=$|[\s)%·;,.]|x\b)|—/u;
/** Every number a figure is made of is there. The 500 in "S&P 500" is not one of them. */
const whole = (text: string, format: string) => (text.replaceAll('S&P 500', '').match(/\d[\d.,]*/g) ?? []).length >= format.split(' ').filter(part => part !== 'text').length;

for (const [how, use] of [['light', { look: 'light' }], ['on a phone', { viewport: { width: 390, height: 844 } }]] as const) test.describe(how, () => {
  test.use(use);
  for (const { place, ids } of views.values())
    test(name(place), async ({ page }) => {
      await reveal(page, place);
      const lists = page.getByRole('button', { name: 'Holdings and watchlist', exact: true });      // beside the candle chart, or on a phone behind this
      if (ids.includes('F312') && await lists.count()) { await lists.click(); await shown(page); }
      for (const id of ids.filter(id => figures[id].kind !== 'canvas')) await expect.soft(page.locator(`[data-fig~="${id}"]`).filter({ visible: true }), `${id} ${figures[id].label}`).not.toHaveCount(0);
      expect.soft((await check(page, undefined, newMoney(place))).wrong).toEqual([]);
    });
});

for (const { place, ids, halves } of views.values())
  test(name(place), async ({ page }) => {
    await reveal(page, place);
    for (const id of ids.filter(id => figures[id].kind !== 'canvas')) {
      const { kind, label } = figures[id], format = halves.has(id) ? figures[id].format.split(' ')[halves.get(id) === 'pct' ? 1 : 0] : figures[id].format, marks = page.locator(`[data-fig~="${id}"]`).filter({ visible: true });
      await expect(marks, `${id} ${label}`).not.toHaveCount(0);
      const found = await marks.evaluateAll((els, kind) => els.map((el, i) => {
        const { row, view, bench } = (el as HTMLElement).dataset, parts = els.some(x => (x as HTMLElement).dataset.part);
        return { of: parts ? [row, view, bench].join() : String(i), text: kind === 'input' ? (el as HTMLInputElement).value
          : kind === 'popover' ? (el as HTMLElement).title
          : kind === 'chart' ? (el.getBoundingClientRect().height > 0 ? 'drawn' : '')
          : (el as HTMLElement).innerText ?? el.textContent };   // an SVG has no innerText
      }), kind);
      // The parts of one figure, such as an amount and its percentage, are elements of their own: read them together.
      const together = new Map<string, string>();
      for (const { of, text } of found) together.set(of, together.has(of) ? `${together.get(of)} ${text}` : text);
      const says = [...together.values()];
      expect.soft(says.filter(text => text.match(BROKEN)), `${id} ${label} is broken`).toEqual([]);
      // The fixture is made so that every figure has a value somewhere: a dash or a blank in every row is a fault.
      const present = (text: string) => kind === 'chart' || format === 'text' ? /[\p{L}\p{N}]/u.test(text) : whole(text, format) && !BLANK.test(text);
      expect.soft(says.filter(present), `${id} ${label} has a value, among ${JSON.stringify(says.slice(0, 3))}`).not.toEqual([]);
    }
    const { wrong, compared } = await check(page, undefined, newMoney(place));
    expect.soft(wrong, `figures that are wrong, of ${compared} compared`).toEqual([]);
    const here = onPage(place.page), marked = await page.locator('[data-fig]').evaluateAll(els => els.flatMap(el => el.getAttribute('data-fig')!.split(' ')));
    expect([...new Set(marked)].filter(id => !here.has(id)), 'figures on this page that the registry does not place here').toEqual([]);
  });
