type Key<R> = (r: R) => number | string | null | undefined;
/** The rows in order, cut to `limit` only after sorting. A row without a value goes last, whichever way the order runs. */
export function arrange<R>(rows: R[], key?: Key<R>, way = 1, limit?: number) {
  const sorted = key ? rows.slice().sort((a, b) => {
    const x = key(a), y = key(b);
    if (x == null || y == null) return (x == null ? 1 : 0) - (y == null ? 1 : 0);
    return (typeof x === 'string' ? x.localeCompare(String(y)) : (x as number) - (y as number)) * way;
  }) : rows;
  return sorted.slice(0, limit);
}
