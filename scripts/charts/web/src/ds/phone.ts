// Whether the window is as narrow as a phone, where the classes of `max-md` count. It follows a window that changes.
import { useSyncExternalStore } from 'react';

export const PHONE = globalThis.matchMedia?.('(width < 720px)');      // the unit tests have no window
export const usePhone = () => useSyncExternalStore(tell => { PHONE.addEventListener('change', tell); return () => PHONE.removeEventListener('change', tell); }, () => PHONE.matches);
