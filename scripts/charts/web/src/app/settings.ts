// How the owner likes the app shown. These are kept in this browser and never in an address.
import type { Basis, Currency } from '../data/api';
import { store, useSaved } from '../data/store';

export const useCurrency = () => useSaved<Currency>('currency', 'THB', ['THB', 'USD']);
export const useBasis = () => useSaved<Basis>('costBasis', 'average', ['average', 'fifo']);
export const useHidden = () => useSaved<boolean>('hideAmounts', false, [true, false]);
export const turnAmounts = () => store.set('hideAmounts', !store.get('hideAmounts', false));
export const useKeys = () => useSaved<boolean>('shortcuts', true, [true, false]);
