import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import type { Progress } from '../../client/server-check';

/**
 * Where a run of the check stands. The check tells every expected failure as progress, so a run that itself fails is a
 * defect of the app, told at the step it had reached; the check's own span records it. Interruption is not told apart:
 * a run is interrupted by no longer being read, so its end never comes here.
 */
export const progressOf = (result: AsyncResult.AsyncResult<Progress, unknown>): Progress => {
  if (AsyncResult.isSuccess(result)) return result.value;
  if (AsyncResult.isFailure(result)) {
    const last = Option.getOrUndefined(AsyncResult.value(result));
    const step = last?._tag === 'At' ? last.step : 'reach';
    return { _tag: 'Failed', problem: { step, reason: 'app-error' } };
  }
  return { _tag: 'At', step: 'reach' };
};
