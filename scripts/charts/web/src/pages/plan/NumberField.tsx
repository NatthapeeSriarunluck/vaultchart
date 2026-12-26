// A field for a number. While one types it holds exactly what is typed; when it is left it shows the number that was kept.
// The wheel leaves it as well: Chrome would otherwise count the number up or down in place of moving the page.
import { useState, type InputHTMLAttributes } from 'react';

export const FIELD = 'h-8 rounded-control border border-line bg-bg px-2.5 text-right text-[13px] text-ink placeholder:text-dim max-md:h-11 max-md:text-[16px]';
export type NumberProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'min' | 'max'> & { value: number | string; most?: number; /** Nothing when the field is empty. */ onChange: (value?: number) => void };
export function NumberField({ value, most = 1e12, onChange, ...rest }: NumberProps) {
  const [draft, setDraft] = useState<string>();
  return <input {...rest} type="number" inputMode="decimal" min={0} max={most} value={draft ?? value} onFocus={e => e.target.select()} onBlur={() => setDraft(undefined)} onWheel={e => e.currentTarget.blur()}
    onChange={e => { const text = e.target.value; setDraft(text); onChange(text === '' ? undefined : Math.min(most, Math.max(0, +text))); }} />;
}
