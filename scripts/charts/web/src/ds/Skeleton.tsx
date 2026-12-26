// What stands in the place of something that is on its way (docs/vaultchart/spec.md, 7.6): a still block of its exact size, which the caller gives.
import { useEffect, useState } from 'react';
import { cx } from './cx';

export const Skeleton = ({ className }: { className?: string }) => <span aria-hidden="true" className={cx('block rounded-control bg-raised', className)} />;

const LONG = 4000;      // ms
/** Says that the answer is still on its way, once that takes long. It keeps its line from the start, so that nothing moves then. */
export function StillReading() {
  const [late, setLate] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setLate(true), LONG); return () => clearTimeout(timer); }, []);
  return <p role="status" className="m-0 min-h-5 text-note text-dim">{late && 'Still reading the Sheet'}</p>;
}
