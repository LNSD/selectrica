import { Context, Effect, Layer, Option, Schema, SchemaTransformation } from 'effect';
import { AccountId } from '../client/account';
import { type Agent, AgentId, readAgents } from '../client/agents';
import { RuntimeId } from '../client/computers';
import { emojiOf } from '../client/emoji';
import { SkillId } from '../client/skills';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import { AgentPictures } from './pictures';
import { type ListView, makeWorkspaceList, type Place, type WorkspaceList } from './workspace-list';

/**
 * Who may use an agent: the mode, and the kinds of target it names, both as sent. `targets` is absent when the server
 * did not say them all, so who may use it is not known.
 */
const Access = Schema.Struct({
  mode: Schema.String,
  targets: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type Access = typeof Access.Type;

/** In place of a text the server gave and a copy could not hold, as an agent's or a squad's instructions, or a skill's file. */
export const LeftOut = Schema.TaggedStruct('LeftOut', {});

/** One of an agent's skills. `id` is absent when the server gave none and in a copy an earlier build saved. */
const AgentSkill = Schema.Struct({
  id: Schema.optionalKey(SkillId),
  name: Schema.String,
  /** Whether the agent uses it. */
  enabled: Schema.Boolean,
  /** Whether this person may not open it. */
  restricted: Schema.Boolean,
});

/** The same as earlier builds saved it: the name alone, of an enabled skill. It is only ever read. */
const SkillName = Schema.String.pipe(
  Schema.decodeTo(
    AgentSkill,
    SchemaTransformation.transform({
      decode: (name): typeof AgentSkill.Encoded => ({ name, enabled: true, restricted: false }),
      encode: ({ name }) => name,
    }),
  ),
);

/**
 * An agent as the phone keeps it: what the server sent for its state, as it sent it, so the word it shows is decided
 * when it is drawn (`agentWord`). `availability` is absent when the server sent none.
 *
 * Its details follow (adr-018 decisions 2 and 3): each is absent when the server did not give it, or when an earlier
 * build saved the copy, and empty when the server says that nothing is set. Of the
 * other IDs only the runtime's, the skills' and the owner's are kept, and never the picture's address.
 */
const Kept = Schema.Struct({
  id: AgentId,
  name: Schema.String,
  status: Schema.String,
  availability: Schema.optionalKey(Schema.String),
  bound: Schema.Boolean,
  /** The runtime it is on, absent with none and in a copy an earlier build saved (adr-014 decision 15). */
  runtime: Schema.optionalKey(RuntimeId),
  description: Schema.optionalKey(Schema.String),
  /** The avatar when it is a character; a picture is a file of its own (adr-020 decision 9). */
  emoji: Schema.optionalKey(Schema.String),
  created: Schema.optionalKey(Schema.String),
  model: Schema.optionalKey(Schema.String),
  thinking: Schema.optionalKey(Schema.String),
  access: Schema.optionalKey(Access),
  /** In the server's order, those turned off included. */
  skills: Schema.optionalKey(Schema.Array(Schema.Union([AgentSkill, SkillName]))),
  instructions: Schema.optionalKey(Schema.Union([Schema.String, LeftOut])),
  /**
   * When the instructions were read, if not with the list: a server from Multica v0.17.3 leaves them out of it. It is a
   * field beside them, only ever set with them, because an earlier build must still read the copy (adr-018 decision 10).
   */
  instructionsReadAt: Schema.optionalKey(Schema.Number),
  owner: Schema.optionalKey(AccountId),
  /** How many tasks it may run at once. */
  limit: Schema.optionalKey(Schema.Number),
});
export type Kept = typeof Kept.Type;
export type KeptAgentSkill = typeof AgentSkill.Type;

/**
 * The last successful agent list of one workspace and when it loaded: one copy per workspace, with no age expiry
 * (adr-014 decision 15). `unreadable` counts the entries the app could not read.
 */
const Copy = Schema.Struct({
  agents: Schema.Array(Kept),
  unreadable: Schema.Number,
  loadedAt: Schema.Number,
});
export type Copy = typeof Copy.Type;

/**
 * The largest copy, in bytes, that is stored with its agents' instructions (adr-018 decision 4). Android reads a stored
 * value through a window of 2 MB, and the whole store holds 6 MB: this leaves room for the copies of several other
 * workspaces and for every other save.
 */
export const storedCopyLimit = 512 * 1024;

/** Whose pictures a place's agents and squads have. */
export const pictureOwner = ({ owner, workspace, generation }: Place) => ({
  environment: owner.environment,
  account: owner.account,
  workspace,
  generation,
});

/** What the screen shows of the chosen workspace's agents. */
export type AgentsView = ListView<Copy>;

export class AgentList extends Context.Service<AgentList, WorkspaceList<Copy>>()(
  'agents/AgentList',
) {}

/**
 * The kinds of live event after which an agent's state, or the list itself, may differ.
 *
 * @server since Multica v0.1.8
 */
const reloadKinds = ['agent', 'daemon'];

/** Who may use an agent, absent when the server did not say. */
const accessOf = ({
  permission_mode: mode,
  invocation_targets: targets,
}: Agent): Access | undefined => {
  if (typeof mode !== 'string') return undefined;
  // Without all of its targets the agent could look less widely shared than it is, so none is kept (adr-018 decision 3).
  if (targets === undefined || targets === null || targets.some(isUnreadable)) return { mode };
  const kinds = targets.flatMap((to) => (isUnreadable(to) ? [] : [to.target_type]));
  return { mode, targets: [...new Set(kinds)] };
};

/** The details of an entry that the phone keeps; none of a guest's reduced entry, whose blanks say nothing. */
const detailsOf = (agent: Agent): Partial<Kept> => {
  if (agent.created_at === '') return {};
  const { description, created_at, model, thinking_level, instructions } = agent;
  const access = accessOf(agent);
  return {
    ...(typeof description === 'string' ? { description } : {}),
    ...(typeof created_at === 'string' ? { created: created_at } : {}),
    ...(typeof model === 'string' ? { model } : {}),
    ...(typeof thinking_level === 'string' ? { thinking: thinking_level } : {}),
    ...(access === undefined ? {} : { access }),
    ...(agent.skills === undefined || agent.skills === null
      ? {}
      : {
          skills: agent.skills.flatMap((skill) =>
            isUnreadable(skill)
              ? []
              : [
                  {
                    ...(skill.id ? { id: skill.id } : {}),
                    name: skill.name,
                    enabled: skill.enabled !== false,
                    restricted: skill.restricted === true,
                  },
                ],
          ),
        }),
    ...(typeof instructions === 'string' ? { instructions } : {}),
    ...(agent.owner_id ? { owner: agent.owner_id } : {}),
    ...(typeof agent.max_concurrent_tasks === 'number'
      ? { limit: agent.max_concurrent_tasks }
      : {}),
  };
};

/** Keeps an entry as the phone stores it: an unknown value as the string the server sent. */
const keep = (agent: Agent): Kept => {
  const text = (value: Agent['status'] | NonNullable<Agent['runtime_availability']>) =>
    typeof value === 'string' ? value : value.value;
  const emoji = emojiOf(agent.avatar_url ?? '');
  return {
    id: agent.id,
    name: agent.name,
    status: text(agent.status),
    ...(agent.runtime_availability === undefined
      ? {}
      : { availability: text(agent.runtime_availability) }),
    bound: agent.runtime_bound,
    ...(agent.runtime_id ? { runtime: agent.runtime_id } : {}),
    ...(Option.isSome(emoji) ? { emoji: emoji.value } : {}),
    ...detailsOf(agent),
  };
};

/** Whether an agent's instructions have to be read by themselves: the list did not give them, and may (adr-018 decision 8). */
export const readsInstructions = ({ status, instructions, instructionsReadAt }: Kept) =>
  // A guest's entry, which has no status, says nothing, and the server gives a guest no more.
  status !== '' && (instructions === undefined || instructionsReadAt !== undefined);

/**
 * The instructions the phone holds of an agent whose entry came without them, dated by when they were read. A guest's
 * reduced entry takes them away (adr-018 decision 6).
 */
const heldInstructions = (
  { created_at, instructions }: Agent,
  had: { readonly agent: Kept; readonly loadedAt: number } | undefined,
): Partial<Kept> => {
  if (created_at === '' || typeof instructions === 'string') return {};
  if (had?.agent.instructions === undefined) return {};
  return {
    instructions: had.agent.instructions,
    instructionsReadAt: had.agent.instructionsReadAt ?? had.loadedAt,
  };
};

/** Puts what was read of one agent in its place in the list; nothing for one that has left it. */
export const withInstructions = (
  copy: Copy,
  { agent, instructions, readAt }: { agent: AgentId; instructions: string; readAt: number },
): Copy => ({
  ...copy,
  agents: copy.agents.map((kept) =>
    kept.id === agent ? { ...kept, instructions, instructionsReadAt: readAt } : kept,
  ),
});

/** Whether a list's copy is small enough to be stored whole and read back. */
export const fits = (copy: unknown) =>
  new TextEncoder().encode(JSON.stringify(copy)).length <= storedCopyLimit;

/** An item of a copy without its instructions, which it says were left out where there were some. */
export const withoutInstructions = <
  A extends { readonly instructions?: string | typeof LeftOut.Type | undefined },
>(
  item: A,
): A =>
  item.instructions === undefined || item.instructions === ''
    ? item
    : { ...item, instructions: LeftOut.make({}) };

/** The entries of a list that could be read, each agent once. */
const readable = (entries: ReadonlyArray<Agent | UnreadableItem>): ReadonlyArray<Agent> => {
  const seen = new Set<AgentId>();
  const agents: Array<Agent> = [];
  for (const entry of entries) {
    if (isUnreadable(entry) || seen.has(entry.id)) continue;
    seen.add(entry.id);
    agents.push(entry);
  }
  return agents;
};

/** The agents of a successful list that could be read, each once. */
export const toAgents = (entries: ReadonlyArray<Agent | UnreadableItem>): ReadonlyArray<Kept> =>
  readable(entries).map(keep);

/**
 * The rows of a successful list, and how many entries could not be read. What the list does not say of an agent's
 * instructions stays as the `earlier` copy has it.
 */
export const toCopy = (
  entries: ReadonlyArray<Agent | UnreadableItem>,
  loadedAt: number,
  earlier: Option.Option<Copy>,
): Copy => {
  const had = new Map(
    Option.match(earlier, {
      onNone: () => [],
      onSome: (copy) =>
        copy.agents.map((agent) => [agent.id, { agent, loadedAt: copy.loadedAt }] as const),
    }),
  );
  return {
    agents: readable(entries).map((entry) => ({
      ...keep(entry),
      ...heldInstructions(entry, had.get(entry.id)),
    })),
    unreadable: entries.filter(isUnreadable).length,
    loadedAt,
  };
};

/**
 * The agents of the chosen workspace (prd-007, "Choose a workspace and read its agents"), kept and kept current as every
 * such list is. A live event never supplies one, since it carries the agent as the server stores it and not as this
 * person may see it. Their pictures go along with them, and the list never waits for one.
 */
export const layer = Layer.effect(
  AgentList,
  Effect.gen(function* () {
    const pictures = yield* AgentPictures;
    return AgentList.of(
      yield* makeWorkspaceList({
        name: 'agent',
        record: {
          key: 'agents',
          schema: Copy,
          // Instructions that are too long, or that make the save fail, never cost the list (adr-018 decision 4).
          forms: (copy) => {
            const smaller = { ...copy, agents: copy.agents.map(withoutInstructions) };
            return fits(copy) ? [copy, smaller] : [smaller];
          },
        },
        read: readAgents,
        toCopy,
        reloadKinds,
        follows: {
          shown: (place) => pictures.show(Option.map(place, pictureOwner)),
          left: pictures.leave,
          // Until the list is stored the phone still holds the earlier one, whose pictures stay with it (adr-020
          // decision 10).
          loaded: (place, entries, { copy, isStored }) =>
            pictures.listed(pictureOwner(place), {
              items: entries.flatMap((entry) =>
                isUnreadable(entry) ? [] : [{ id: entry.id, address: entry.avatar_url ?? '' }],
              ),
              complete: copy.unreadable === 0,
              removes: isStored,
            }),
          // A picture that failed may load now, so its wait ends with each reason to expect that (adr-020 decision 5).
          mayWorkAgain: pictures.endWaits,
        },
      }),
    );
  }),
);
