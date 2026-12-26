// When a page cannot be shown because its code is gone, the app may load itself again: only if the server has another version by now, and nothing is lost by it.

const ENTRY = /<script type="module"[^>]* src="(\/assets\/[^"]+)"/, KEY = 'vc.reloaded', REST = 10 * 60_000, PATIENCE = 5000;      // ms
/** Whether to load the app again. Not when the server cannot be reached, says that something is wrong or wants one to sign in; nor while something is typed or could not be kept
 *  in this browser; nor twice within ten minutes, so that it never goes on and on. `here`: whether one still waits for that page. */
export async function newer(here: () => boolean) {
  try {
    const answer = await fetch('/', { cache: 'no-store', signal: AbortSignal.timeout(PATIENCE) }), now = answer.ok && !answer.redirected && ENTRY.exec(await answer.text())?.[1];
    if (!now || now === document.querySelector('script[type="module"][src]')!.getAttribute('src') || !here()) return false;
    if (document.querySelector('dialog[open], [data-layer], :is(input, select, textarea):focus') || Math.abs(Date.now() - Number(sessionStorage.getItem(KEY))) < REST) return false;
    if (!dispatchEvent(new Event('vc-leave', { cancelable: true }))) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
    return true;
  } catch { return false; }
}
