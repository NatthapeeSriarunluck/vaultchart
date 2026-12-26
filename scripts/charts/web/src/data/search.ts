// Symbols that fit what is typed, from /api/search. Asked once the typing rests.
import { useEffect, useState } from 'react';
import { getJSON } from './json';

export type Found = { symbol: string; name?: string; exchange?: string };
const REST = 180;      // ms
/** The last answer, with the text `q` that it is for. While another one is on its way it is that of an earlier text. */
export function useFound(q: string) {
  const [answer, set] = useState<{ q: string; found: Found[]; failed?: boolean }>();
  useEffect(() => {
    if (!q) return;
    let live = true;
    const timer = setTimeout(() => getJSON('/api/search?q=' + encodeURIComponent(q)).then(found => { if (live) set({ q, found }); }, () => { if (live) set({ q, found: [], failed: true }); }), REST);
    return () => { live = false; clearTimeout(timer); };
  }, [q]);
  return answer;
}
