// What the colours of a map or a grid stand for: the five strengths of each, with the values at both ends.
import { tint } from './tint';

/** `end`: the largest value of the scale as it is written, without a sign (`reach` in tint.ts gives it). */
export const TintScale = ({ end }: { end: string }) => <div aria-hidden="true" className="mt-3 flex items-center gap-2 text-[12px] text-dim"><span>−{end}</span>
  <span className="flex gap-0.5">{[-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map(n => <i key={n} className="h-3 w-5 rounded-[2px]" style={tint(n).style} />)}</span><span>+{end}</span></div>;
