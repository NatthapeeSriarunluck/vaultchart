// What is typed, once the typing has paused, so that not every keystroke is sent to the server.
import { useEffect, useState } from 'react';

const PAUSE = 150;      // ms
/** And whether there is something newer that is not sent yet. */
export function useSettled<T>(value: T): [T, boolean] {
  const key = JSON.stringify(value), [settled, set] = useState({ key, value });
  useEffect(() => { const timer = setTimeout(() => set(was => was.key === key ? was : { key, value }), PAUSE); return () => clearTimeout(timer); }, [key]);      // eslint-disable-line react-hooks/exhaustive-deps
  return [settled.value, settled.key !== key];
}
