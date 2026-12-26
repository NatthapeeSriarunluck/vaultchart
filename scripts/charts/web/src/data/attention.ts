// What needs attention, asked for by the navbar on every page and by Home. It always covers every holding of every portfolio.
import { useAnswer } from './client';

export const useAttention = () => useAnswer('/api/attention', {});
