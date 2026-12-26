// The holding against the same money in the S&P 500 (docs/vaultchart/spec.md, 8.3 and 9.1): what is between them, and how it came to that day by day.
import { useMemo } from 'react';
import { finer } from '../../charts/scale';
import { SeriesChart, type Drawn } from '../../charts/SeriesChart';
import type { AgainstIndex, Figure as Value, HoldingAnswer } from '../../data/api';
import { SOON } from '../../data/saved';
import { Figure } from '../../ds/Figure';
import { Fig, say } from '../../figures/Fig';
import { dated, formats, write } from '../../figures/format';
import { shortName } from '../../data/names';
import { Block } from './Block';
import type { PartProps } from './Holding';
import { Row3 } from './Lines';

const SAME = 'The same money in the S&P 500', NAME = 'Total gain by day';
const LEVEL = 0.0005;      // a smaller gap is no gap, as in the sentence of Home (scripts/charts/answers.py)
const standing = ({ pct, amount }: AgainstIndex['ahead']) => { const v = pct.value ?? amount.value ?? 0; return Math.abs(v) < LEVEL ? 'level' : v > 0 ? 'ahead' : 'behind'; };

export function Against({ a }: PartProps) {
  const total = a.now?.total.amount ?? a.sold?.total, index = (a.now ?? a.sold)?.index, drawn = useMemo(() => chart(a), [a]);
  if (!total || !index) return null;
  return <Block title="Against the index" scope={`Since your first purchase, in ${a.base}`}>
    <Finding a={a} total={total} index={index} />
    <p className="m-0 mt-6 mb-1.5 text-label text-dim uppercase">{NAME}</p>
    <SeriesChart drawn={drawn} />
    {!a.now && <p className="m-0 mt-3 max-w-[70ch] text-note text-dim">It is fully sold, so its gain stays as it was.{(index.value.value ?? 0) > 0 && ' What the same sales left in the index still moves.'}</p>}
  </Block>;
}

function Finding({ a, total, index: { gain, ahead } }: { a: HoldingAnswer; total: Value; index: AgainstIndex }) {
  const row = a.ticker, known = ahead.amount.value != null, soon = ahead.amount.missing === SOON;
  return <Row3>
    <Figure id="F084" label="Total gain" v={total} as="gain" size="l" row={row} />
    {(known || soon) && <Figure id="F324" label="Gain of the same money in the S&P 500" v={gain} as="gain" toned={false} size="l" row={`${row}|${a.against.dates.at(-1)}`} bench="SPY"
      detail={<p className="m-0">Every purchase, sale and dividend received, on its own day, made in a fund that follows the S&P 500 (SPY). A sale that is larger than what is in the fund empties it.</p>} />}
    <Figure id="F332" label="The difference" v={ahead.amount} as="gain" toned={standing(ahead) !== 'level'} size="l" row={row} part="amount"
      scope={soon ? '\u00a0' : known && <><b className="font-semibold text-ink">{standing(ahead)}</b>{ahead.pct.value != null && <> · <Fig id="F332" v={ahead.pct} as="pct1" toned={false} row={row} part="pct" /> of what you spent</>}</>} />
  </Row3>;
}

function chart(a: HoldingAnswer): Drawn {
  const { base } = a, who = shortName(a.ticker), last = (id: string) => a.against.lines.find(l => l.id === id)?.values.at(-1), money = (v?: number | null) => v == null ? '—' : write(v, 'money', base), index = (a.now ?? a.sold)?.index;
  return { a: a.against, fig: 'F324', name: NAME, of: a.ticker, as: 'money', bare: true, show: { me: { role: 'me', name: who }, SPY: { role: 'index', name: SAME } },
    axis: (v, step) => step < 1 ? formats(base).money(v, 2) : finer(formats(base).compact(v), v, step),
    summary: s => `From ${dated(s.dates[0] ?? s.as_of)} to ${dated(s.dates.at(-1) ?? s.as_of)} the total gain of ${who} came to ${money(last('me'))}${last('SPY') == null || !index ? ', and there is no comparison with the S&P 500'
      : `, and that of the same money in the S&P 500 to ${money(last('SPY'))}: ${standing(index.ahead)}${standing(index.ahead) === 'level' ? '' : ` by ${say(index.ahead.amount, 'size', base)}`}`}.` };
}
