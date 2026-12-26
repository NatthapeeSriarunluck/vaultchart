// The look of the drawing that is selected. What is chosen here is also how the next one of its kind begins.
import { useEffect, useRef } from 'react';
import * as E from '../../../candle/engine.js';
import { Btn } from '../../../ds/Button';
import { cx } from '../../../ds/cx';
import { FIELD, useEngine } from './engine';

const DASHES = [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']];

export function DrawBar() {
  useEngine();
  const d = E.selected(), text = useRef<HTMLInputElement>(null);
  useEffect(() => { if (E.ui.focusText && text.current) { text.current.focus(); text.current.select(); } }, [E.ui.focusText, d?.id]);
  if (!d) return null;
  const t = E.TOOLS[d.type], s = d.style;
  return (
    <div role="group" aria-label={`${t.name}, selected`} className="absolute inset-x-2 bottom-10 z-10 mx-auto flex w-fit flex-wrap items-center gap-2 whitespace-nowrap rounded-card border border-line bg-panel px-2.5 py-2 text-[13px] shadow-float">
      <b className="px-1 font-semibold text-ink">{t.name}</b>
      <input type="color" value={s.color} title="Colour" aria-label="Colour" onChange={e => E.setStyle('color', e.target.value)} className="h-8 w-9 cursor-pointer rounded-control border border-line bg-bg max-md:h-11 max-md:w-11" />
      {!t.text && <>
        <select value={s.width} title="Line thickness" aria-label="Line thickness" onChange={e => E.setStyle('width', +e.target.value)} className={FIELD}>{[1, 2, 3, 4, 6].map(w => <option key={w} value={w}>{w} px</option>)}</select>
        <select value={s.dash} title="Line style" aria-label="Line style" onChange={e => E.setStyle('dash', e.target.value)} className={FIELD}>{DASHES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      </>}
      {t.fill && <label className="flex items-center gap-1.5 max-md:min-h-11 max-md:min-w-11"><input type="checkbox" checked={!!s.fill} onChange={e => E.setStyle('fill', e.target.checked)} className="m-0 h-4 w-4 accent-acc" /> Fill</label>}
      {t.text && <>
        <input ref={text} value={s.text} placeholder="Text" aria-label="Text" autoComplete="off" onChange={e => E.setStyle('text', e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); }} className={cx(FIELD, 'w-44')} />
        <select value={s.size} title="Text size" aria-label="Text size" onChange={e => E.setStyle('size', +e.target.value)} className={FIELD}>{[11, 12, 14, 16, 20, 28, 40].map(n => <option key={n}>{n}</option>)}</select>
      </>}
      <Btn onClick={() => E.duplicateSelected()} title="Make a copy">Duplicate</Btn>
      <Btn onClick={() => E.removeDrawing(d.id)} title="Delete (Del)">Delete</Btn>
    </div>
  );
}
