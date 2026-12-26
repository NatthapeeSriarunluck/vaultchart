// One chart on one canvas: draws a plot, and goes there from the plot before when something else was chosen.
import type { Library } from './library';
import { becomes, type Plot } from './scale';
import { options, type Look } from './theme';

/** `draw` with `still` on goes there at once. */
export type Painter = { draw: (plot: Plot, look: Look, still: boolean) => void; finish: () => void; dispose: () => void };
const SERIES = { replaceMerge: ['series'] };      // a line that the next chart does not have goes away; one that it has is the same line

/** Draws the axes of `first`. Its lines are for the first `draw`, which belongs in a task of its own: the first time, both together take over 50 ms. */
export function painter(library: Library, canvas: HTMLCanvasElement, first: Plot, look: Look): Painter {
  canvas.style.width = canvas.style.height = '';      // the painter before this one wrote its last size there, and this one begins with another
  const chart = library.init(canvas, null, { renderer: 'canvas', devicePixelRatio, ...first.view.size }), zr = chart.getZr();
  chart.setOption({ ...options(first, look), series: [] });
  let now: Plot | undefined, size = first.view.size, moving = false;
  /** Everything that is on its way is there at once. The library does not see to that itself: a line drawn without moving is overwritten by the move before it. */
  const finish = () => { if (moving) zr.storage.traverse(el => { el.stopAnimation(undefined, true); }); moving = false; };
  return {
    draw(plot, look, still) {
      const before = now, to = plot.view.size, resized = to.width !== size.width || to.height !== size.height;
      finish();
      now = plot;
      size = to;
      if (resized) chart.resize({ ...to, silent: true });
      if (before && !still && !resized && look.time && becomes(before, plot)) {
        chart.setOption(options(before, look, plot), SERIES);        // the same picture, with the days of the next one waiting outside it
        chart.setOption(options(plot, look, before, true), SERIES);
        moving = true;
      } else {
        chart.setOption(options(plot, look), SERIES);
        zr.refreshImmediately();                                     // not a frame later: hidden amounts are gone at once
      }
    },
    finish,
    dispose: () => chart.dispose(),
  };
}
