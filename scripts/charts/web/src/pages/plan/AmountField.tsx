// A field for an amount of money. While amounts are hidden it shows dots, and is not to be changed, which it says under itself.
import { useId } from 'react';
import { useHidden } from '../../app/settings';
import { DOTS } from '../../figures/format';
import { NumberField, type NumberProps } from './NumberField';

export function AmountField({ value, step, onChange, ...rest }: Omit<NumberProps, 'onChange'> & { onChange: (value: number) => void }) {
  const [hidden] = useHidden(), why = useId();
  // The words stand inside the label of the field. They describe it and are no part of its name.
  return hidden ? <><input {...rest} readOnly value={DOTS} aria-describedby={why} /><span id={why} aria-hidden="true" className="order-1 col-span-full w-0 min-w-full text-right text-[12px]/4 text-dim">Show amounts to change this</span></> : <NumberField {...rest} step={step} value={value} onChange={v => onChange(v ?? 0)} />;
}
