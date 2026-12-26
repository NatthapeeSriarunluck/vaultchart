import { readFileSync, readdirSync } from 'node:fs';
import { createElement as h, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Sentence } from '../../src/data/api';
import { Card } from '../../src/ds/Card';
import { EmptyState } from '../../src/ds/EmptyState';
import { Figure, FigureCell, wide } from '../../src/ds/Figure';
import { Mark } from '../../src/ds/Mark';
import { MOVE } from '../../src/ds/Motion';
import { place } from '../../src/ds/Popover';
import { Say } from '../../src/ds/Say';
import { Skeleton } from '../../src/ds/Skeleton';
import { Fig } from '../../src/figures/Fig';
import { DOTS, hideAmounts } from '../../src/figures/format';

vi.mock('../../src/data/scope', () => ({ useScope: () => ({ base: 'THB', basis: 'average', p: 'Total' }) }));      // without the client, which needs a browser

const html = (node: ReactNode) => renderToStaticMarkup(node);
/** What is read: the words, without what is hidden. */
const words = (node: ReactNode) => html(node).replace(/<span[^>]* hidden=""[^>]*>[^<]*<\/span>/g, '').replace(/<\/(div|p|h2|small)>|<div/g, ' $&').replace(/<[^>]+>/g, '').replaceAll('&amp;', '&').replace(/\s+/g, ' ').trim();
afterEach(() => hideAmounts(false));

describe('where a popover goes', () => {
  const PAGE = { width: 1440, height: 900 }, PHONE = { width: 390, height: 844 }, size = { width: 300, height: 200 };
  const at = (left: number, top: number, width = 80, height = 24) => ({ left, top, right: left + width, bottom: top + height });
  test('under what it belongs to, along its left edge', () => expect(place(at(100, 100), size, PAGE)).toEqual({ left: 100, top: 130, room: 762 }));
  test('above when there is no room below', () => expect(place(at(100, 800), size, PAGE)).toMatchObject({ left: 100, top: 594 }));
  test('moved along so that it stays 8 px inside the window', () => {
    expect(place(at(1400, 100), size, PAGE).left).toBe(1132);
    expect(place(at(-20, 100), size, PAGE).left).toBe(8);
    expect(place(at(300, 100), size, PHONE).left).toBe(82);
  });
  test('where neither side has room, on the larger one and no taller than it, so that it never lies over what it belongs to', () => {
    expect(place(at(20, 400), { width: 300, height: 700 }, PHONE)).toEqual({ left: 20, top: 430, room: 406 });
    expect(place(at(20, 500), { width: 300, height: 700 }, PHONE)).toEqual({ left: 20, top: 8, room: 486 });
  });
  test('one as wide as the window begins at its edge', () => expect(place(at(200, 100), { width: 374, height: 200 }, PHONE).left).toBe(8));
});

describe('Figure', () => {
  const draw = (v: object, more: object = {}) => h(Figure, { id: 'F009', label: 'Your return', v: v as never, as: 'pct1', scope: 'simple · since 3 Mar 2021', size: 'l', ...more });
  const made = { value: 0.1361, period: 'ALL', method: 'simple' };
  test('says its label, the value and what it covers, with the marks the tests read', () => {
    expect(words(draw(made))).toBe('Your return +13.6% simple · since 3 Mar 2021');
    for (const mark of ['data-fig="F009"', 'data-raw="0.1361"', 'data-kind="return"', 'data-period="ALL"', 'data-method="simple"']) expect(html(draw(made))).toContain(mark);
  });
  test('without a value it is a dash with the reason in words, not in a tooltip', () => {
    for (const why of ['withheld', 'missing']) {
      const at = draw({ value: null, [why]: 'Needs 6 months of history; there are 4.' });
      expect(words(at)).toBe('Your return — Needs 6 months of history; there are 4. simple · since 3 Mar 2021');
      expect(html(at)).not.toContain('title=');
    }
  });
  test('an estimate has its look and its word', () => {
    expect(words(draw({ ...made, estimate: true }))).toBe('Your return +13.6% est. · simple · since 3 Mar 2021');
    expect(html(draw({ ...made, estimate: true }))).toContain('vc-est');
    expect(html(draw(made))).not.toContain('vc-est');
  });
  test('an old one says from which day it is', () => expect(words(draw({ ...made, as_of: '2025-12-12' }, { scope: undefined }))).toBe('Your return +13.6% from 12 Dec'));
  test('while there is no answer it says what is known already, and has a still block in the place of the value', () => {
    expect(words(draw(undefined as never))).toBe('Your return simple · since 3 Mar 2021');
    expect(html(draw(undefined as never))).toMatch(/<span aria-hidden="true"[^>]*bg-raised/);
    expect(html(draw(undefined as never))).not.toContain('data-fig');
  });
  test('the sign of the currency is smaller and the text stays the same', () => {
    const at = h(Figure, { id: 'F005', label: 'Total', v: { value: -1234567.4 }, as: 'money', size: 'display' });
    expect(words(at)).toBe('Total −฿1,234,567');
    expect(html(at)).toMatch(/−<span class="text-\[\.6em\] leading-none">฿<\/span>1,234,567/);
  });
  test('amounts hide', () => {
    hideAmounts(true);
    expect(words(h(Figure, { id: 'F005', label: 'Total', v: { value: 1234567 }, as: 'money', size: 'display' }))).toBe(`Total ${DOTS}`);
  });
  test('the width it asks room for is never less than what is drawn: digits of 0.6 em, a sign of the currency of 0.6 times its size', () => {
    expect(wide('฿1,234,567')).toBeGreaterThanOrEqual(7 * 0.6 + 2 * 0.2 + 0.4);
    expect(wide('฿1,234,567')).toBeLessThan(5.6);
    expect(wide('−$12,345.67')).toBeGreaterThanOrEqual(7 * 0.6 + 0.41 + 0.52 + 0.38);
    expect(wide('+13.6%')).toBeGreaterThanOrEqual(3 * 0.6 + 0.2 + 0.56 + 0.8);
  });
});

describe('FigureCell', () => {
  const cell = (v: object, pct: object) => h(FigureCell, { top: { id: 'F003', v: v as never, as: 'gain', part: 'amount', row: 'KO' }, under: { id: 'F003', v: pct as never, as: 'pct', part: 'pct', row: 'KO' } });
  test('has the amount and under it the percentage, each with its marks', () => {
    expect(words(cell({ value: 1200 }, { value: 0.032 }))).toMatch(/^\+฿1,200 ?\+3\.20%$/);
    expect(html(cell({ value: 1200 }, { value: 0.032 }))).toMatch(/data-part="amount".*data-part="pct"/);
  });
  test('a dash is a button that opens the reason', () => {
    expect(html(cell({ value: null, missing: 'No price.' }, { value: 0.03 }))).toMatch(/<button[^>]*aria-expanded="false"[^>]*><span data-fig="F003"/);
    expect(html(cell({ value: 1200 }, { value: 0.03 }))).not.toContain('<button');
  });
});

describe('Say', () => {
  const said: Sentence = [{ text: 'Since 3 Mar 2021 you are ' }, { id: 'ahead', figure: { value: -38000 } }, { text: ' behind the same money in the S&P 500.' }];
  const say = (of: Sentence) => h(Say, { of, as: { ahead: ['F010', 'size'] } });
  test('writes the words, and each value through its style and figure', () => {
    expect(words(say(said))).toBe('Since 3 Mar 2021 you are ฿38,000 behind the same money in the S&P 500.');
    expect(html(say(said))).toContain('data-fig="F010"');
  });
  test('amounts hide', () => { hideAmounts(true); expect(words(say(said))).toBe(`Since 3 Mar 2021 you are ${DOTS} behind the same money in the S&P 500.`); });
  test('a value without a number is a dash with its reason, and an estimate has its word', () => {
    expect(words(say([{ id: 'ahead', figure: { value: null, missing: 'no price' } }]))).toBe('— (no price)');
    expect(words(say([{ id: 'ahead', figure: { value: 5, estimate: true } }]))).toBe('฿5 est.');
  });
  test('a value it was not told how to write is an error, never a number written in some way', () => expect(() => html(say([{ id: 'gap', figure: { value: 3 } }]))).toThrow('gap'));
});

test('Fig draws an estimate as one, and keeps its tooltip where nothing else gives the reason', () => {
  expect(html(h(Fig, { id: 'F064', v: { value: 5, estimate: true }, as: 'money' }))).toContain('vc-est');
  expect(html(h(Fig, { id: 'F064', v: { value: null, missing: 'No price.' }, as: 'money' }))).toContain('title="No price."');
  expect(html(h(Fig, { id: 'F064', v: { value: null, missing: 'No price.' }, as: 'money', worded: true }))).not.toContain('title=');
});

test('every mark has a shape and its word, and no two shapes are the same but that of sell and exit', () => {
  const all = (['sell', 'exit', 'review', 'buy', 'due'] as const).map(of => html(h(Mark, { of }))), shape = (mark: string) => mark.match(/<svg.*<\/svg>/)![0];
  expect(all.map(mark => mark.replace(/<[^>]+>/g, ''))).toEqual(['Sell', 'Exit', 'Review', 'Buy', 'Due']);
  expect(shape(all[0])).toBe(shape(all[1]));
  expect(new Set(all.map(shape)).size).toBe(4);
});

test('a card is a section named by its label, with what it covers, one control and a note at its foot', () => {
  const card = html(h(Card, { label: 'Needs attention', scope: 'every holding', control: h('button', null, 'Sort'), foot: 'How', children: 'Body' }));
  expect(card).toMatch(/<section aria-labelledby="([^"]+)".*<h2 id="\1"[^>]*>Needs attention<\/h2>/);
  expect(card.replace(/<[^>]+>/g, '|').split('|').filter(Boolean)).toEqual(['Needs attention', 'every holding', 'Sort', 'Body', 'How']);
});

test('a skeleton is out of the way of a screen reader and does not move', () => {
  const at = html(h(Skeleton, { className: 'h-9 w-40' }));
  expect(at).toContain('aria-hidden="true"');
  expect(at).toContain('h-9 w-40');
  expect(at).not.toMatch(/animate|pulse|shimmer/);
});

test('an empty state is one sentence and one action', () => expect(words(h(EmptyState, { action: h('button', null, 'Show all'), children: 'No trades yet.' }))).toBe('No trades yet. Show all'));

test('what is moved by code takes the time and the curve of the tokens', () => {
  const css = readFileSync(new URL('../../src/ds/tokens.css', import.meta.url), 'utf8'), token = (name: string) => css.match(new RegExp(`${name}: ([^;]+);`))![1];
  expect(MOVE).toEqual({ duration: parseFloat(token('--time-move')), easing: token('--ease-move') });
});

test('no text is smaller than 12 px, units, signs and initials included (docs/vaultchart/spec.md, 7.3)', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(file => /\.(tsx?|css)$/.test(file));
  const small = files.flatMap(file => [...readFileSync(`src/${file}`, 'utf8').matchAll(/(?:text-\[|font-size: ?|fontSize: ?)([\d.]+)(?:px)?\b/g)].filter(([, size]) => Number(size) >= 1 && Number(size) < 12).map(([what]) => `${file}: ${what}`));
  expect(files.length).toBeGreaterThan(100);
  expect(small).toEqual([]);
});
