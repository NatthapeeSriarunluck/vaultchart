// Two windows: the indicators that are on the chart and those that can be added, and the settings of one of them.
import { useEffect, useState, type FormEvent } from 'react';
import * as E from '../../../candle/engine.js';
import type { Inst, Param } from '../../../candle/engine.js';
import { Btn } from '../../../ds/Button';
import { Dialog } from '../../../ds/Dialog';
import { cx } from '../../../ds/cx';
import { FIELD, useEngine } from './engine';

const GROUPS = [['On the price chart', true], ['In a separate pane', false]] as const;
const Head = ({ children, className }: { children: string; className?: string }) => <h3 className={cx('m-0 text-[12px] font-medium text-dim', className)}>{children}</h3>;

export function IndicatorPicker({ open, onClose, edit }: { open: boolean; onClose: () => void; edit: (inst: Inst) => void }) {
  useEngine();
  const [filter, setFilter] = useState(''), words = filter.trim().toLowerCase();
  useEffect(() => { if (open) setFilter(''); }, [open]);
  const fits = Object.entries(E.INDICATORS).filter(([, d]) => `${d.name} ${d.short}`.toLowerCase().includes(words));
  return (
    <Dialog open={open} onClose={onClose} title="Indicators">
      <input autoFocus value={filter} onChange={e => setFilter(e.target.value)} placeholder="Filter" aria-label="Filter the indicators" className={cx(FIELD, 'w-full')} />
      <div className="mt-2 max-h-[56vh] overflow-y-auto">
        {!words && E.state.inds.length > 0 && <><Head className="mb-1 mt-2 px-2">Shown now</Head>
          <ul className="m-0 mb-2 list-none p-0">{E.state.inds.map(inst => <li key={inst.uid} className="flex min-h-9 items-center gap-2 px-2 text-[13px] text-ink max-md:min-h-12">
            <span className="min-w-0 flex-1 truncate">{E.INDICATORS[inst.id].name}</span>
            <Btn onClick={() => edit(inst)} aria-label={`Settings of ${E.INDICATORS[inst.id].name}`}>Edit</Btn><Btn onClick={() => E.removeInd(inst.uid)} aria-label={`Remove ${E.INDICATORS[inst.id].name}`}>Remove</Btn></li>)}</ul></>}
        {GROUPS.map(([title, overlay]) => {
          const items = fits.filter(([, d]) => !!d.overlay === overlay);
          return items.length > 0 && <div key={title}><Head className="mb-1 mt-3 px-2">{title}</Head>
            {items.map(([id, d]) => <button key={id} onClick={() => { E.addInd(id); onClose(); }} className="block min-h-8 w-full rounded-control px-2 text-left text-[13px] text-text hover:bg-raised hover:text-ink max-md:min-h-11">{d.name}</button>)}</div>;
        })}
        {!fits.length && <p className="m-0 px-2 py-3 text-[13px] text-dim">No indicator fits “{filter.trim()}”.</p>}
      </div>
    </Dialog>
  );
}

/** What was typed: a number of 0 or less changes nothing, as no indicator has a use for it; what is on or off is 1 or 0. */
const typed = (data: FormData, params: Param[]) => Object.fromEntries(params.flatMap(([key, , , , onOff]) => {
  const v = onOff ? Number(data.has('p.' + key)) : Number(data.get('p.' + key));
  return onOff || (Number.isFinite(v) && v > 0) ? [[key, v]] : [];
}));
export function IndicatorSettings({ inst, onClose }: { inst: Inst | null; onClose: () => void }) {
  const def = inst && E.INDICATORS[inst.id];
  const apply = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    E.updateInst(inst!, typed(data, def!.params), def!.colors.map((_, k) => String(data.get('c.' + k))));
    onClose();
  };
  return (
    <Dialog open={!!inst} onClose={onClose} title={def ? def.name : ''}>
      {def && <form className="grid grid-cols-[1fr_110px] items-center gap-x-3 gap-y-2 text-[13px]" onSubmit={apply}>
        {def.params.length > 0 && <Head className="col-span-2">Inputs</Head>}
        {def.params.map(([key, label, usual, step, onOff]) => { const now = inst.params[key] ?? usual; return <label key={key} className="contents"><span>{label}</span>
          {onOff ? <span className="flex h-8 items-center max-md:h-11"><input name={'p.' + key} type="checkbox" defaultChecked={now >= 1} className="m-0 h-5 w-5 accent-acc" /></span>
            : <input name={'p.' + key} type="number" step={step} min={step} defaultValue={now} required className={FIELD} />}</label>; })}
        <Head className="col-span-2 mt-1">Colours</Head>
        {def.colors.map(([label], k) => <label key={k} className="contents"><span>{label}</span><input name={'c.' + k} type="color" defaultValue={inst.colors[k]} className="h-8 w-full rounded-control border border-line bg-bg max-md:h-11" /></label>)}
        <div className="col-span-2 mt-2 flex justify-end gap-2"><Btn type="button" onClick={onClose}>Cancel</Btn><Btn on>Apply</Btn></div>
      </form>}
    </Dialog>
  );
}
