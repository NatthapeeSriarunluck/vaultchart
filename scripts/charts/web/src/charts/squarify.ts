// Where the tiles of a map go. Pure functions: they know nothing of the page.
export type Rect = { x: number; y: number; w: number; h: number };

/** How far the least square tile of a row is from a square, when the row lies along a side of `length`. */
const worst = (row: number[], sum: number, length: number) => { const s = sum * sum, l = length * length; return Math.max(l * row[0] / s, s / (l * row[row.length - 1])); };
/** Tiles as large as `sizes`, which run from the largest down, each as near to a square as can be. They fill `box`, from its top left corner on
 *  (Bruls, Huizing and van Wijk, "Squarified treemaps", 2000). */
export function squarify(sizes: number[], box: Rect): Rect[] {
  const all = sizes.reduce((a, b) => a + b, 0), out: Rect[] = [];
  if (!(all > 0) || box.w <= 0 || box.h <= 0) return sizes.map(() => ({ x: box.x, y: box.y, w: 0, h: 0 }));
  const areas = sizes.map(size => size / all * box.w * box.h);
  let { x, y, w, h } = box;
  for (let from = 0; from < areas.length;) {
    const side = Math.max(1e-9, Math.min(w, h));
    let row = [areas[from]], sum = areas[from], to = from + 1;
    while (to < areas.length && worst([...row, areas[to]], sum + areas[to], side) <= worst(row, sum, side)) { sum += areas[to]; row = [...row, areas[to++]]; }
    const deep = sum / side, wide = w >= h;            // the row stands along the shorter side
    let at = 0;
    for (const area of row) { const long = area / Math.max(1e-9, deep); out.push(wide ? { x, y: y + at, w: deep, h: long } : { x: x + at, y, w: long, h: deep }); at += long; }
    if (wide) { x += deep; w -= deep; } else { y += deep; h -= deep; }
    from = to;
  }
  return out;
}
