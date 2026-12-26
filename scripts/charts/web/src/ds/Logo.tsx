import { useEffect, useState } from 'react';

const noLogo = new Set<string>();
/** Company logo served by our own server; falls back to the first letter (funds, currencies, futures). */
export function Logo({ symbol, size = 20 }: { symbol: string; size?: number }) {
  const [failed, setFailed] = useState(noLogo.has(symbol) || /\.BKFUND$|[=^]/.test(symbol));
  useEffect(() => setFailed(noLogo.has(symbol) || /\.BKFUND$|[=^]/.test(symbol)), [symbol]);
  const style = { width: size, height: size, borderRadius: Math.round(size / 4) };
  if (failed) return <span style={style} className="grid flex-none place-items-center bg-raised text-[12px] font-semibold text-dim">{symbol[0]}</span>;
  return <img style={style} className="flex-none bg-white object-cover" alt="" loading="lazy" src={'/api/logo?symbol=' + encodeURIComponent(symbol)}
    onError={() => { noLogo.add(symbol); setFailed(true); }} />;
}
