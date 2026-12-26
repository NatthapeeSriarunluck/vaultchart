// A page before it has any figures (docs/vaultchart/spec.md, 7.6): still blocks where its parts will be, and after a while a word that it takes long.
import type { ReactNode } from 'react';
import { Skeleton, StillReading } from '../ds/Skeleton';

const Blocks = ({ sizes, className }: { sizes: string[]; className: string }) => <div className={className}>{sizes.map((size, i) => <Skeleton key={i} className={size} />)}</div>;
const Around = ({ children }: { children: ReactNode }) => <><p role="status" className="sr-only">Loading your portfolio…</p><div className="absolute inset-x-0 top-0 text-center"><StillReading /></div><div aria-busy="true">{children}</div></>;

/** Most pages are a wide card over two smaller ones and a table. */
export const Waiting = () => <Around><Blocks className="grid gap-4 md:grid-cols-2" sizes={['h-48 md:col-span-2', 'h-80', 'h-80', 'h-80 md:col-span-2']} /></Around>;
/** Home, with every part at the place where it will stand. */
export const HomeWaiting = () => <Around><div className="mx-auto grid max-w-[1120px] gap-12 pt-8 max-md:gap-9 max-md:pt-4">
  <Blocks className="grid gap-3" sizes={['h-4 w-36', 'h-16 w-80 max-w-full max-md:h-12', 'h-4 w-56', 'mt-4 h-8 w-[46ch] max-w-full max-md:h-20']} />
  <Blocks className="grid grid-cols-4 gap-x-8 gap-y-7 border-y border-line py-7 max-md:grid-cols-2 max-md:gap-x-5" sizes={Array(4).fill('h-22 max-md:h-28')} />
  <Skeleton className="h-60" />
  <Skeleton className="h-[400px] max-md:h-80" />
  <Skeleton className="h-80" />
</div></Around>;
