import { useEffect, type RefObject } from 'react';

/** What a finger has brought up on a chart stays when it is lifted, as nothing hovers there, and goes with a touch elsewhere. `on`: whether something is up. */
export function useAway(box: RefObject<HTMLElement | null>, on: boolean, clear: () => void) {
  useEffect(() => {
    if (!on) return;
    const away = (e: PointerEvent) => { if (e.pointerType === 'touch' && !box.current!.contains(e.target as Node)) clear(); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [on]);      // eslint-disable-line react-hooks/exhaustive-deps
}
