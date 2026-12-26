import { Duration, Option, Result } from 'effect';
import { agentsWith, type KeptSkill, type SkillUse } from '../../services/skills';
import { agentsFailedText, agentsNotLoadedText, loadingAgentsText } from '../computers/messages';
import type { WorkspaceAgents } from '../computers/view';
import { usersNotKnownText } from './messages';

/** The two lists load side by side, so agents loaded this much before the skills are still of the same time. */
const sameLoad = Duration.toMillis('1 minute');

/**
 * Which agents use a skill of a list loaded at `skillsLoadedAt`, or why the phone cannot tell. With none found, agents
 * that are a copy older than the skills, or that do not tell all their skills, cannot tell that there are none.
 */
export const usageOf = (
  skill: KeptSkill,
  skillsLoadedAt: number,
  { copy, failure, refreshing, behind, savedCopy }: Omit<WorkspaceAgents, 'ready'>,
): Result.Result<SkillUse, string> => {
  if (Option.isNone(copy)) {
    if (refreshing) return Result.fail(loadingAgentsText);
    return Result.fail(Option.isSome(failure) ? agentsFailedText : agentsNotLoadedText);
  }
  const use = agentsWith(skill, copy.value);
  const age = skillsLoadedAt - copy.value.loadedAt;
  // A copy known to be behind tells nothing of what came after it, however short the time between.
  const isOlder = behind ? age > 0 : (savedCopy || refreshing) && age > sameLoad;
  return use.on.length === 0 && (isOlder || !use.isWhole)
    ? Result.fail(usersNotKnownText)
    : Result.succeed(use);
};
