import { DateTime, Option } from 'effect';
import type { Failure } from './failure';

/** Whether a failure's next step is to send the same request again. */
export const canTryAgain = ({ nextStep }: Failure) =>
  nextStep === 'try-again' || nextStep === 'wait';

/**
 * The time a try again must still wait for at `now`: a refusal for too many requests holds it until the server's
 * stated time, and from that exact moment on it may be sent (FR-083). None when nothing holds it.
 */
export const heldAt = (
  failure: Failure | undefined,
  now: DateTime.Utc,
): Option.Option<DateTime.Utc> =>
  failure?.kind === 'too-many-requests'
    ? Option.filter(failure.retryAt, (at) => DateTime.isGreaterThan(at, now))
    : Option.none();
