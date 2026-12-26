// What moves (docs/vaultchart/spec.md, 7.7), with the browser's own animations. The Motion library would do the same for 7 kB in the first screen
// and 28 to 44 kB after it. Nothing here holds anything back: what is new is in its place and can be used from its first frame.
import { Component, createRef, type ReactNode } from 'react';

/** --time-move and --ease-move of ds/tokens.css. */
export const MOVE = { duration: 200, easing: 'cubic-bezier(.2, 0, 0, 1)' };
/** --time-draw and --ease-draw: a new order, and a tile that opens. */
export const DRAW = { duration: 280, easing: 'cubic-bezier(.16, 1, .3, 1)' };
let by = '';            // what the last input came from
export const pointed = () => { by = 'pointer'; };
const typed = () => { by = 'key'; };
/** Follows what the reader uses. The navbar, which is on every page, starts it. */
export function watchInput() {
  addEventListener('keydown', typed, true); addEventListener('pointerdown', pointed, true);
  return () => { removeEventListener('keydown', typed, true); removeEventListener('pointerdown', pointed, true); };
}
/** Whether something may move now: what a key does is there at once (6.4), so is the first page, and nothing moves for people who ask for less motion. */
export const moves = () => by === 'pointer' && !still();
/** Whether nothing may move at all. */
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const enter = (from: number) => (el: HTMLElement | null) => { if (el && moves()) el.animate([{ opacity: 0, transform: `translateY(${from}px)` }, { opacity: 1, transform: 'none' }], MOVE); };
/** Give one of these as the `ref` of what comes into the page: a page rises into its place, a menu comes down from its button. */
export const rise = enter(6), drop = enter(-6);

type Was = { copy: HTMLElement; at: DOMRect; size: string } | null;
/** A figure that changes because something else was chosen: the old one fades out over the new one, and no value between the two is ever shown.
 *  `k` says what was chosen, so a new price by itself changes the figure without a fade. The old one is a copy with no marks, over the page and not in it. */
export class Swap extends Component<{ k: string; children: ReactNode }> {
  box = createRef<HTMLSpanElement>();
  old?: HTMLElement;
  getSnapshotBeforeUpdate(before: { k: string }): Was {
    this.old?.remove();
    const now = this.box.current!.firstElementChild!;
    return before.k !== this.props.k && moves() ? { copy: now.cloneNode(true) as HTMLElement, at: now.getBoundingClientRect(), size: getComputedStyle(now).fontSize } : null;
  }
  componentDidUpdate(_: unknown, __: unknown, was: Was) {
    const box = this.box.current!, now = box.firstElementChild!;
    if (!was || was.copy.textContent === now.textContent) return;
    const { copy, at, size } = was, to = now.getBoundingClientRect();
    for (const el of copy.querySelectorAll('*')) for (const name of el.getAttributeNames()) if (name.startsWith('data-')) el.removeAttribute(name);
    copy.ariaHidden = 'true';
    Object.assign(copy.style, { position: 'absolute', left: `${at.left - to.left}px`, top: `${at.top - to.top}px`, fontSize: size, whiteSpace: 'nowrap', pointerEvents: 'none' });
    box.append(this.old = copy);
    now.animate({ opacity: [0, 1] }, MOVE);
    copy.animate({ opacity: [1, 0] }, { ...MOVE, fill: 'forwards' }).onfinish = () => copy.remove();
  }
  render() { return <span ref={this.box} className="relative inline-block"><span>{this.props.children}</span></span>; }
}
