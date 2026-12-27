import { Context, Layer, Schema } from 'effect';
import { readSkills, type Skill, SkillId } from '../client/skills';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import type { Copy as AgentsCopy, Kept as KeptAgent, KeptAgentSkill } from './agents';
import { byName } from './by-name';
import { type ListView, makeWorkspaceList, type WorkspaceList } from './workspace-list';

/** A skill as the phone keeps it (adr-014 decision 15): only what the screens show. A value is absent when the server gave none. */
const KeptSkill = Schema.Struct({
  id: SkillId,
  name: Schema.String,
  description: Schema.optionalKey(Schema.String),
  /** When it was last changed, as sent. */
  updated: Schema.optionalKey(Schema.String),
  /** The server's word for where it was imported from; never an address. */
  origin: Schema.optionalKey(Schema.String),
});
export type KeptSkill = typeof KeptSkill.Type;

/** The last successful skill list of one workspace, in the server's order, and when it loaded, as the agents' `Copy` is. */
const Copy = Schema.Struct({
  skills: Schema.Array(KeptSkill),
  unreadable: Schema.Number,
  loadedAt: Schema.Number,
});
export type SkillsCopy = typeof Copy.Type;

const keep = ({ id, name, description, updated_at, config }: Skill): KeptSkill => ({
  id,
  name,
  ...(description ? { description } : {}),
  ...(updated_at ? { updated: updated_at } : {}),
  ...(config?.origin ? { origin: config.origin.type } : {}),
});

/** The skills of a successful list, each once, and how many entries could not be read. */
export const toCopy = (
  entries: ReadonlyArray<Skill | UnreadableItem>,
  loadedAt: number,
): SkillsCopy => {
  const skills = new Map<SkillId, KeptSkill>();
  for (const entry of entries)
    if (!isUnreadable(entry) && !skills.has(entry.id)) skills.set(entry.id, keep(entry));
  return {
    skills: [...skills.values()],
    unreadable: entries.filter(isUnreadable).length,
    loadedAt,
  };
};

/** The agents that have a skill, in name order. */
export interface SkillUse {
  readonly on: ReadonlyArray<KeptAgent>;
  /** Those that have it turned off, so do not use it. */
  readonly off: ReadonlyArray<KeptAgent>;
  /** Whether the list tells the skills of every agent, so that one it does not name has none of them. */
  readonly isWhole: boolean;
}

/**
 * Whether one of an agent's skills is `skill` of the workspace. A copy an earlier build saved names an agent's skills
 * without their IDs; the names are matched then, as the server keeps them unique in a workspace. A skill renamed since
 * is missed.
 */
export const isSameSkill = (
  its: Pick<KeptAgentSkill, 'id' | 'name'>,
  skill: Pick<KeptSkill, 'id' | 'name'>,
): boolean => (its.id === undefined ? its.name === skill.name : its.id === skill.id);

/** Which agents of a list have `skill`. A copy that names a skill without its ID may miss one, so it is not whole. */
export const agentsWith = (
  skill: KeptSkill,
  { agents, unreadable }: Pick<AgentsCopy, 'agents' | 'unreadable'>,
): SkillUse => {
  const having = (enabled: boolean) =>
    agents
      .filter(({ skills = [] }) =>
        skills.some((its) => its.enabled === enabled && isSameSkill(its, skill)),
      )
      .sort(
        byName(
          ({ name }) => name,
          ({ id }) => id,
        ),
      );
  return {
    on: having(true),
    off: having(false),
    isWhole:
      unreadable === 0 && agents.every(({ skills }) => skills?.every(({ id }) => id !== undefined)),
  };
};

/** What the screens show of the chosen workspace's skills. */
export type SkillsView = ListView<SkillsCopy>;

export class SkillList extends Context.Service<
  SkillList,
  Pick<WorkspaceList<SkillsCopy>, 'view' | 'refresh'>
>()('skills/SkillList') {}

/**
 * The kind of live event after which the skills may differ.
 *
 * @server since Multica v0.1.8
 */
const reloadKinds = ['skill'];

/** The skills of the chosen workspace, kept and kept current as every such list is. */
export const layer = Layer.effect(
  SkillList,
  makeWorkspaceList({
    name: 'skill',
    record: { key: 'skills', schema: Copy },
    read: readSkills,
    toCopy,
    reloadKinds,
    retriesFirstLoad: true,
  }),
);
