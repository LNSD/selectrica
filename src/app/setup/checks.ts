import type { ApiRoot } from '../../client/api-root';
import { type Progress, type StepId, stepIds } from '../../client/server-check';
import type { CheckStep } from '../../design/status';
import { failedFact, passedFacts, stepNames } from './messages';

/** How a step that is behind the check reads, on a server at `root`. */
const passed = (step: StepId, { scheme }: ApiRoot) =>
  step === 'secure' && scheme === 'http' ? 'not-encrypted' : 'passed';

/** The three steps of a server's check as the stepper draws them, wherever the check stands. */
export const checksOf = (progress: Progress): ReadonlyArray<CheckStep> => {
  if (progress._tag === 'Passed') {
    const facts = passedFacts(progress.checked);
    return stepIds.map((step) => ({
      name: stepNames[step],
      state: passed(step, progress.checked.root),
      fact: facts[step],
    }));
  }
  const failed = progress._tag === 'Failed';
  const place = failed ? progress.problem : progress;
  const reached = stepIds.indexOf(place.step);
  return stepIds.map((step, index) => {
    const name = stepNames[step];
    if (index < reached)
      return { name, state: place.step === 'identify' ? passed(step, place.root) : 'passed' };
    if (index > reached) return { name, state: failed ? 'not-run' : 'waiting' };
    return failed
      ? { name, state: 'failed', fact: failedFact(progress.problem) }
      : { name, state: 'running' };
  });
};
