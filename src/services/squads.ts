import { Context, Effect, Layer, Option, Schema } from 'effect';
import { AccountId } from '../client/account';
import { AgentId } from '../client/agents';
import { emojiOf } from '../client/emoji';
import type { Failure } from '../client/failure';
import { canTryAgain } from '../client/retry';
import {
  readSquadMembers,
  readSquads,
  type Squad,
  SquadId,
  type SquadMember,
} from '../client/squads';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import type { WorkspaceId } from '../client/workspaces';
import { fits, LeftOut, pictureOwner, withoutInstructions } from './agents';
import { SquadPictures } from './pictures';
import { type ListView, makeWorkspaceList, type WorkspaceList } from './workspace-list';

/** A member as the phone keeps it: an agent or a person by ID, and the role somebody wrote for it, empty for none. */
const KeptMember = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('agent'), id: AgentId, role: Schema.String }),
  Schema.Struct({ kind: Schema.Literal('person'), id: AccountId, role: Schema.String }),
]);
export type KeptMember = typeof KeptMember.Type;

/**
 * Who is in a squad, in the order they joined, and when that loaded. `unreadable` counts the entries the app could not
 * read.
 */
const Roster = Schema.Struct({
  members: Schema.Array(KeptMember),
  unreadable: Schema.Number,
  loadedAt: Schema.Number,
});

/** An issue as a squad's recent work shows it, and no more of it (adr-014 decision 15). */
const KeptIssue = Schema.Struct({
  /** Its key, such as "ACM-412". */
  key: Schema.String,
  title: Schema.String,
  /** What the workspace calls a status of its own, or the server's key of a built-in one. */
  status: Schema.Union([
    Schema.Struct({ name: Schema.String }),
    Schema.Struct({ builtIn: Schema.String }),
  ]),
  /** When it last changed, in milliseconds; absent when the server did not say. */
  changedAt: Schema.optionalKey(Schema.Number),
});
export type KeptIssue = typeof KeptIssue.Type;

/** A squad's latest issues, the last changed first. `unreadable` counts the entries the app could not read. */
const Work = Schema.Struct({ issues: Schema.Array(KeptIssue), unreadable: Schema.Number });
export type Work = typeof Work.Type;

/**
 * A squad as the phone keeps it. Its emoji is here and a picture is a file of its own, never an address (adr-020
 * decision 9). `roster` is the last one that could be read, so it can be older than the list, and is absent when none
 * ever was. `work` is what its page last read, and is absent until one did.
 */
const KeptSquad = Schema.Struct({
  id: SquadId,
  name: Schema.String,
  leader: AgentId,
  /** How many members the list said it has. */
  size: Schema.Number,
  description: Schema.optionalKey(Schema.String),
  instructions: Schema.optionalKey(Schema.Union([Schema.String, LeftOut])),
  /** How work moves, as sent. */
  handoff: Schema.optionalKey(Schema.String),
  emoji: Schema.optionalKey(Schema.String),
  roster: Schema.optionalKey(Roster),
  work: Schema.optionalKey(Work),
});
export type KeptSquad = typeof KeptSquad.Type;

/** The last successful squad list of one workspace with the rosters read along with it (adr-014 decision 15). */
const Copy = Schema.Struct({
  squads: Schema.Array(KeptSquad),
  unreadable: Schema.Number,
  loadedAt: Schema.Number,
});
export type SquadCopy = typeof Copy.Type;

/** A squad's roster when it was read along with the list; undefined for an earlier one, or none. */
export const currentRoster = ({ roster }: KeptSquad, { loadedAt }: Pick<SquadCopy, 'loadedAt'>) =>
  roster?.loadedAt === loadedAt ? roster : undefined;

/** The members of a current roster that was read whole, so that something can be said of all of them. */
export const wholeRoster = (squad: KeptSquad, copy: Pick<SquadCopy, 'loadedAt'>) => {
  const roster = currentRoster(squad, copy);
  return roster?.unreadable === 0 ? roster.members : undefined;
};

type Entries<A> = ReadonlyArray<A | UnreadableItem>;

/** The two reads together: the list, and the roster of each squad whose own could be read. */
export interface SquadsRead {
  readonly squads: Entries<Squad>;
  readonly rosters: ReadonlyMap<SquadId, Entries<SquadMember>>;
}

/** How many rosters load at once. */
const rostersAtOnce = 4;

/**
 * Whether a failed roster ends the whole read: one that may pass, as only a failed read is tried again, or a
 * refused sign-in, which refuses the others too.
 */
const endsRead = (failure: Failure) => canTryAgain(failure) || failure.kind === 'signed-out';

/**
 * Reads the squads and then each one's roster, so that every squad opens offline. A roster the server refuses, as it
 * does that of a squad just removed, costs its own squad alone. Any failure that may pass ends the read as it would the
 * list's, so the earlier copy stays whole and the read is tried again.
 */
const read = (workspace: WorkspaceId) =>
  Effect.gen(function* () {
    const squads = yield* readSquads(workspace);
    const rosters = new Map<SquadId, Entries<SquadMember>>();
    yield* Effect.forEach(
      new Set(squads.flatMap((squad) => (isUnreadable(squad) ? [] : [squad.id]))),
      (id) =>
        readSquadMembers(workspace, id).pipe(
          Effect.tap((roster) => Effect.sync(() => rosters.set(id, roster))),
          Effect.catch((failed) => (endsRead(failed.failure) ? Effect.fail(failed) : Effect.void)),
        ),
      { concurrency: rostersAtOnce, discard: true },
    );
    return { squads, rosters } satisfies SquadsRead;
  });

const keepMember = (member: SquadMember): KeptMember => {
  const role = (member.role ?? '').trim();
  return member.member_type === 'agent'
    ? { kind: 'agent', id: member.member_id, role }
    : { kind: 'person', id: member.member_id, role };
};

const keep = (squad: Squad, { roster, work }: Pick<KeptSquad, 'roster' | 'work'>): KeptSquad => {
  const emoji = emojiOf(squad.avatar_url ?? '');
  return {
    id: squad.id,
    name: squad.name,
    leader: squad.leader_id,
    size: squad.member_count,
    ...(typeof squad.description === 'string' ? { description: squad.description } : {}),
    ...(typeof squad.instructions === 'string' ? { instructions: squad.instructions } : {}),
    ...(typeof squad.handoff_mode === 'string' ? { handoff: squad.handoff_mode } : {}),
    ...(Option.isSome(emoji) ? { emoji: emoji.value } : {}),
    ...(roster === undefined ? {} : { roster }),
    ...(work === undefined ? {} : { work }),
  };
};

/**
 * The squads of a successful list in the server's order, each once. One whose roster could not be read keeps the roster
 * it had, with that one's own date. Its recent work, which no list tells, stays as it was.
 */
export const toCopy = (
  { squads: entries, rosters }: SquadsRead,
  loadedAt: number,
  earlier: Option.Option<SquadCopy>,
): SquadCopy => {
  const had = new Map(
    Option.match(earlier, { onNone: () => [], onSome: ({ squads }) => squads }).map((squad) => [
      squad.id,
      squad,
    ]),
  );
  const squads = new Map<SquadId, KeptSquad>();
  for (const entry of entries) {
    if (isUnreadable(entry) || squads.has(entry.id)) continue;
    const earlierOne = had.get(entry.id);
    const roster = rosters.get(entry.id);
    squads.set(
      entry.id,
      keep(entry, {
        work: earlierOne?.work,
        roster:
          roster === undefined
            ? earlierOne?.roster
            : {
                members: roster.flatMap((member) =>
                  isUnreadable(member) ? [] : [keepMember(member)],
                ),
                unreadable: roster.filter(isUnreadable).length,
                loadedAt,
              },
      }),
    );
  }
  return {
    squads: [...squads.values()],
    unreadable: entries.filter(isUnreadable).length,
    loadedAt,
  };
};

export type SquadsView = ListView<SquadCopy>;

export class SquadList extends Context.Service<
  SquadList,
  Pick<WorkspaceList<SquadCopy>, 'view' | 'refresh' | 'opened' | 'amend'>
>()('squads/SquadList') {}

/**
 * The kind of live event after which the squads or a roster may differ: a member added, removed or given another role
 * sends one too. What a member is doing is no part of either, so no event of an agent is among them.
 *
 * @server present by Multica v0.3.0, unconfirmed (adr-004 decision 37)
 */
const reloadKinds = ['squad'];

/**
 * The squads of the chosen workspace with who is in each (prd-007, "See which squad needs you"), kept and kept current
 * as every such list is. Their pictures go along with them, as the agents' do.
 */
export const layer = Layer.effect(
  SquadList,
  Effect.gen(function* () {
    const pictures = yield* SquadPictures;
    return SquadList.of(
      yield* makeWorkspaceList({
        name: 'squad',
        record: {
          key: 'squads',
          schema: Copy,
          forms: (copy) => {
            const smaller = { ...copy, squads: copy.squads.map(withoutInstructions) };
            return fits(copy) ? [copy, smaller] : [smaller];
          },
        },
        read,
        toCopy,
        reloadKinds,
        // The Autopilots list names squads without telling that they are missing.
        retriesFirstLoad: true,
        follows: {
          shown: (place) => pictures.show(Option.map(place, pictureOwner)),
          left: pictures.leave,
          loaded: (place, { squads }, { copy, isStored }) =>
            pictures.listed(pictureOwner(place), {
              items: squads.flatMap((squad) =>
                isUnreadable(squad) ? [] : [{ id: squad.id, address: squad.avatar_url ?? '' }],
              ),
              complete: copy.unreadable === 0,
              removes: isStored,
            }),
          mayWorkAgain: pictures.endWaits,
        },
      }),
    );
  }),
);
