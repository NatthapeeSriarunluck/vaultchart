// The owner's drawings as this browser keeps them, under `vc.drawings`: the only copy there is. Two windows of the app may draw at once, so
// what is done in one of them is made to what is there now, by the id of each drawing, and is never written over what the other one did.

export const baseStyle = { color: '#e8a33d', width: 2, dash: 'solid', fill: true, text: 'Text', size: 14 };
/** Drawings saved by the first version had no ids, styles or point lists. The id is their place in the list, so that every reading gives them the same one. */
const upgrade = (d, i) => d.pts ? d : { id: `first${i}`, type: d.type, style: { ...baseStyle }, pts: d.type === 'hline' ? [{ t: 0, p: d.p }] : [d.a, d.b] };
/** What is kept under this text, by symbol; undefined when it holds no drawings that can be read. */
export function readDrawings(text) {
  try { return Object.fromEntries(Object.entries(JSON.parse(text) ?? undefined).map(([symbol, list]) => [symbol, list.map(upgrade)])); } catch { return undefined; }
}

const byId = list => new Map(list.map(d => [d.id, d])), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Makes to `list` what was drawn, changed and taken away between `was` and `now`. */
export function follow(list, was = [], now = []) {
  const before = byId(was), after = byId(now), there = byId(list), changed = byId(now.filter(d => !same(before.get(d.id), d)));
  return [...list.filter(d => after.has(d.id) || !before.has(d.id)).map(d => changed.get(d.id) ?? d), ...[...changed.values()].filter(d => !there.has(d.id))];
}
/** The same for every symbol. */
export const followAll = (all, was, now) => Object.fromEntries([...new Set([...Object.keys(all), ...Object.keys(now)])].map(symbol => [symbol, follow(all[symbol] ?? [], was[symbol], now[symbol])]));
