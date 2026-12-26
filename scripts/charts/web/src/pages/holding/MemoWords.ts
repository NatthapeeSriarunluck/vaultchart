// The words of a memo and of its verdict, where those of the server need another form on the screen.
import type { Memo } from '../../data/api';
import { MONTHS } from '../../figures/format';
import { VERDICTS } from './marks';

/** Days after which a memo is read again: MEMO_DAYS of scripts/thesis. */
export const REVIEW_AFTER = 90;

export const sentence = (text: string) => text && text[0].toUpperCase() + text.slice(1).replace(/\.?$/, '.');
/** "2026-07-01" as "Jul 2026". */
export const month = (iso: string) => `${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;

/** The verdict, and the reason the server gives for it, with what both would say said once: "Your rule says sell" is left out after "Sell",
 *  and an exit has its word in its reason, "Write one or exit by 30 Jan 2027". */
export function finding({ verdict, reason }: Pick<Memo, 'verdict' | 'reason'>): { word: string; rest: string } {
  if (verdict === 'exit') return { word: '', rest: reason };
  return { word: verdict ? `${VERDICTS[verdict]}.` : 'No verdict.', rest: reason.replace(/ ?Your rule says sell\.$/, '') };
}

/** What each answer about the Power of a company means (wiki/playbook.md, Part 1, question 3). */
export const POWER: Record<string, string> = { Shown: 'fitting evidence exists', Unproven: 'the evidence does not tell yet', Contradicted: 'the evidence points against it', None: 'no Power is claimed' };

/** Whether the source of a reading is an address of the web and nothing else. */
export function isWeb(source: string) {
  if (!/^https?:\/\/[^\s/]\S*$/i.test(source)) return false;
  try { return !!new URL(source).hostname; } catch { return false; }
}
