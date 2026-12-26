// What was received and what is projected, told apart on the whole page: received is whole, projected is hatched or dashed, and both are named.
import type { CSSProperties } from 'react';

export const RECEIVED: CSSProperties = { background: 'var(--color-c1)' };
export const PROJECTED: CSSProperties = { background: 'repeating-linear-gradient(135deg, var(--color-c1) 0 1.5px, transparent 1.5px 5px)', border: '1px solid var(--color-c1)' };
/** A piece of a bar beside its name. */
export const Key = ({ is }: { is: 'received' | 'projected' }) => <><i aria-hidden="true" className="mr-1.5 inline-block h-2.5 w-4 rounded-[2px] align-[-1px]" style={is === 'received' ? RECEIVED : PROJECTED} />{is === 'received' ? 'Received' : 'Projected, est.'}</>;
