// Where there is nothing to show: one sentence, and one thing to do about it (docs/vaultchart/spec.md, 7.6).
import type { ReactNode } from 'react';

export const EmptyState = ({ children, action }: { children: ReactNode; action?: ReactNode }) => <div className="grid justify-items-start gap-4 py-6">
  <p className="m-0 max-w-[60ch] text-body text-text">{children}</p>{action}</div>;
