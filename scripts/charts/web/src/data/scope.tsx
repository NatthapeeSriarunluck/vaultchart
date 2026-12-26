// What the portfolio pages are showing: which portfolio, in which currency, under which cost basis. Every request and figure reads it here.
import { createContext, useContext } from 'react';
import type { Answers, Basis, Currency } from './api';
import { useAnswer, type Query, type Route } from './client';

export type Scope = { base: Currency; basis: Basis; p: string };
export const ScopeContext = createContext<Scope>({ base: 'THB', basis: 'average', p: 'Total' });
export const useScope = () => useContext(ScopeContext);
/** An answer for what the page is showing. The last one stays while the next is on its way only when it is for the same portfolio, currency and cost basis. */
export function useScoped<R extends Exclude<Route, '/api/health' | '/api/memos' | '/api/attention' | '/api/journal' | '/api/reviews' | '/api/decisions'>>(route: R, q: Query | null = {}) {
  const scope = useScope(), answer = useAnswer<R>(route, q && { ...scope, ...q });
  const { base, basis, portfolio } = answer.data ?? {};
  return base === scope.base && basis === scope.basis && portfolio === scope.p ? answer : { ...answer, data: undefined };
}
export type Portfolio = Answers['/api/portfolio'];
