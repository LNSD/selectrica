import { Option } from 'effect';
import type { KeptAgentSkill } from '../../services/agents';
import { isSameSkill, type KeptSkill, type SkillsCopy } from '../../services/skills';
import type { ReadyList } from '../../services/workspace-list';
import { isOlder } from '../skills/usage';

/** What the phone can say of one of an agent's skills. */
export type SkillStanding =
  | { readonly kind: 'opens'; readonly skill: KeptSkill }
  | { readonly kind: 'restricted' }
  /** The workspace no longer has it. */
  | { readonly kind: 'gone' }
  /** The skills the phone holds cannot tell. */
  | { readonly kind: 'unknown' };

/** The workspace's skills as their hook reads them. */
export interface SkillsRead {
  readonly ready: Pick<ReadyList<SkillsCopy>, 'copy' | 'behind' | 'refreshing'> | undefined;
  readonly savedCopy: boolean;
}

/**
 * What one skill of an agent is, by the workspace's skills. One with no ID that is not found may only have been renamed. An agent loaded at `agentLoadedAt` may have a skill
 * that an older list of skills lacks, and so may a list with entries the app could not read: neither says that the
 * skill is gone.
 */
export const standingOfSkill = (
  its: KeptAgentSkill,
  agentLoadedAt: number,
  { ready, savedCopy }: SkillsRead,
): SkillStanding => {
  if (its.restricted) return { kind: 'restricted' };
  if (ready === undefined || Option.isNone(ready.copy)) return { kind: 'unknown' };
  const { skills, unreadable, loadedAt } = ready.copy.value;
  const skill = skills.find((listed) => isSameSkill(its, listed));
  if (skill !== undefined) return { kind: 'opens', skill };
  const { behind, refreshing } = ready;
  const mayLackIt =
    its.id === undefined ||
    unreadable > 0 ||
    isOlder({ loadedAt, behind, savedCopy, refreshing }, agentLoadedAt);
  return { kind: mayLackIt ? 'unknown' : 'gone' };
};
