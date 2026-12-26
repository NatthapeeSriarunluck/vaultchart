// The owner's choices, kept in this browser (docs/vaultchart/spec.md, 5.4). The last answers of the server are in saved.ts.
import { useMemo, useSyncExternalStore } from 'react';

/** What this browser remembers, under `vc.`. When its storage is full or blocked a value lasts until the page is left. */
const held = new Map<string, string>(), watching = new Set<() => void>();
function raw(key: string) { try { return held.get(key) ?? localStorage.getItem('vc.' + key); } catch { return null; } }
function parsed<T>(text: string | null, fallback: T): T { try { return text == null ? fallback : JSON.parse(text); } catch { return fallback; } }
export const store = {
  has: (key: string) => raw(key) != null,
  get: <T,>(key: string, fallback: T): T => parsed(raw(key), fallback),
  set(key: string, value: unknown) {
    const text = JSON.stringify(value);
    try { localStorage.setItem('vc.' + key, text); held.delete(key); } catch { held.set(key, text); }
    watching.forEach(tell => tell());
  },
};
// The app does not load itself again while something would be lost by it (app/newer.ts).
globalThis.addEventListener?.('vc-leave', e => { if (held.size) e.preventDefault(); });
// The browser says `storage` when another window of the app changed something. This one then follows.
const watch = (tell: () => void) => { watching.add(tell); window.addEventListener('storage', tell); return () => { watching.delete(tell); window.removeEventListener('storage', tell); }; };
/** A choice that is remembered in this browser, the same everywhere it is used. A saved value that is no longer offered falls back. */
export function useSaved<T>(key: string, fallback: T, offered?: readonly T[]): [T, (value: T) => void] {
  const text = useSyncExternalStore(watch, () => raw(key)), kept = useMemo(() => parsed<T | undefined>(text, undefined), [text]);
  return [kept === undefined || (offered && !offered.includes(kept)) ? fallback : kept, value => store.set(key, value)];
}
/** Whether this browser could keep what was last set of each of these. What it could not keep is gone when the page is left. */
export const useKept = (...keys: readonly string[]) => useSyncExternalStore(watch, () => !keys.some(key => held.has(key)));
