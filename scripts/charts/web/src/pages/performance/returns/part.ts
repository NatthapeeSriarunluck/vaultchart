import type { Method, Period } from '../../../data/api';
import type { Portfolio } from '../../../data/scope';
import type { Indexes } from '../Benchmarks';

/** What each part of the page Returns is given. `main`: the main answer. `D`: the same, with the benchmarks that were added (Benchmarks.tsx): the parts that show benchmarks take it, for the ids in `I.named`. */
export type ReturnsPart = { main: Portfolio; D: Portfolio; I: Indexes; period: Period; method: Method };
