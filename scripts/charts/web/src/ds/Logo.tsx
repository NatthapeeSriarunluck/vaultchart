import { useEffect, useState } from 'react';

const noLogo = new Set<string>();
/** Where the logo of a symbol is. Funds, currencies and futures have none. */
export const logoOf = (symbol: string) => /\.BKFUND$|[=^]/.test(symbol) ? undefined : '/api/logo?symbol=' + encodeURIComponent(symbol);
/** Company logo served by our own server; falls back to the first letter (funds, currencies, futures). */
export function Logo({ symbol, size = 20 }: { symbol: string; size?: number }) {
  const src = logoOf(symbol), [failed, setFailed] = useState(!src || noLogo.has(symbol));
  useEffect(() => setFailed(!src || noLogo.has(symbol)), [src, symbol]);
  const style = { width: size, height: size, borderRadius: Math.round(size / 4) };
  if (failed) return <span style={style} className="grid flex-none place-items-center bg-raised text-[12px] font-semibold text-dim">{symbol[0]}</span>;
  return <img style={style} className="flex-none bg-white object-cover" alt="" loading="lazy" src={src}
    onError={() => { noLogo.add(symbol); setFailed(true); }} />;
}
