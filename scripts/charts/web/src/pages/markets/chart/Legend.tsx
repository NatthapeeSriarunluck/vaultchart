// What stands over the chart in words: the bar under the pointer, or else the latest one, and the values of the indicators on it.
import * as E from '../../../candle/engine.js';
import type { Inst, LegendItem } from '../../../candle/engine.js';
import { shortName } from '../../../data/names';
import { Logo } from '../../../ds/Logo';
import { useEngine, useFrame } from './engine';

const PLACE = 'absolute left-3 right-[82px] [&>div]:w-fit [&>div]:max-w-full [&>div]:bg-bg/85';      // the prices of the axis are to the right of it; on a ground of its own, as a line of the chart may run through it
const Small = ({ title, name, does, children }: { title: string; name: string; does: () => void; children: string }) =>
  <button title={title} aria-label={name} onClick={does} className="pointer-events-auto grid h-6 min-w-6 place-items-center rounded-control px-1 text-[12px] text-dim hover:bg-raised hover:text-ink max-md:hidden">{children}</button>;

/** The colour of a line is that of the dot; the figure itself can be read on any of them. On a phone an indicator is changed from the window of the indicators. */
const Row = ({ item: { inst, label, values }, edit }: { item: LegendItem; edit: (inst: Inst) => void }) => (
  <div className="flex min-h-6 flex-wrap items-center gap-x-2 whitespace-nowrap text-[12px]"><span className="text-dim">{label}</span>
    {values.map((v, k) => <span key={k} className="flex items-center gap-1 text-ink"><i aria-hidden="true" style={{ background: v.color }} className="h-2 w-2 flex-none rounded-full" />{v.text}</span>)}
    <span className="flex"><Small title="Settings" name={`Edit ${label}`} does={() => edit(inst)}>Edit</Small><Small title="Remove" name={`Remove ${label}`} does={() => E.removeInd(inst.uid)}>✕</Small></span>
  </div>);

export function Legend({ edit }: { edit: (inst: Inst) => void }) {
  useEngine(); useFrame();
  const L = E.legend();
  if (!L) return null;
  const prices = <span className="flex gap-x-2 text-text">{L.ohlc.map(([k, v]) => <span key={k}><span className="text-dim">{k}</span> {v}</span>)}</span>;
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className={PLACE} style={{ top: (L.panes[0]?.y ?? 0) + 6 }}>
        <div className="flex h-6 items-center gap-2 whitespace-nowrap text-[13px]">
          <Logo symbol={L.symbol} size={18} /><b className="text-[14px] font-semibold text-ink">{shortName(L.symbol)}</b>
          <span className="min-w-0 truncate text-dim">{L.name}</span><span className="text-dim">{L.interval}</span>
          {!L.narrow && prices}<span className="text-ink">{L.change}</span>
        </div>
        {L.narrow && <div className="flex min-h-6 items-center text-[12px]">{prices}</div>}
        {L.items.filter(it => it.overlay).map(it => <Row key={it.inst.uid} item={it} edit={edit} />)}
        {L.trades.map((t, k) => <div key={k} className="h-5 text-[12px] text-ink">{t}</div>)}
      </div>
      {L.items.filter(it => !it.overlay).map((it, k) => L.panes[k + 1] && <div key={it.inst.uid} className={PLACE} style={{ top: L.panes[k + 1].y + 4 }}><Row item={it} edit={edit} /></div>)}
    </div>
  );
}
