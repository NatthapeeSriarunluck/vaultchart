// An answer that a page asked for and did not get, or that is older than it should be.
import { createContext, useContext } from 'react';
import { moment } from '../app/Controls';
import { SLOW, retry } from '../data/client';
import { told } from '../figures/format';
import { BTN } from '../ds/Button';
import { cx } from '../ds/cx';

const Retry = () => <button className={cx(BTN, 'max-md:min-h-11')} onClick={retry}>Retry</button>;
export const Failed = ({ error }: { error: string }) => <div role="alert" className="grid justify-items-start gap-4 text-body text-text">{told(error)}<Retry /></div>;
/** The bar over the page says already that newer figures could not be read, so a part of the page does not say it again. */
export const LateAbove = createContext(false);
/** Over the last good answer, when a newer one could not be read. */
export const Late = ({ error, at }: { error: string; at: number }) => useContext(LateAbove) ? null : <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control border border-due/40 bg-due/10 px-3 py-2 text-note text-ink">
  <span className="min-w-0 flex-1">{error === SLOW ? 'A newer answer is not here yet.' : `This could not be read again (${told(error).replace(/\.$/, '')}).`} It is from {moment(at)}.</span><Retry /></div>;
