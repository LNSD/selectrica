import {
  Context,
  DateTime,
  Duration,
  Effect,
  Layer,
  Option,
  Stream,
  SubscriptionRef,
} from 'effect';
import { type AgentId, readAgentsWithArchived } from '../client/agents';
import { canTryAgain, heldAt } from '../client/retry';
import type { ClientServices } from '../client/services';
import type { WorkspaceId } from '../client/workspaces';
import { AgentList, type AgentsView, type Kept, toAgents } from './agents';
import { type ChatCopy, ChatList } from './chats';
import { loadPolicy } from './load-policy';
import { type ListView, type PlaceId, placeKey } from './workspace-list';

/** The agents a workspace's conversations can name. */
export interface NamedAgents {
  readonly workspace: WorkspaceId;
  readonly agents: ReadonlyArray<Kept>;
}

/** The agents read apart, for the place `placeKey` names. */
interface Apart {
  readonly key: string;
  readonly agents: ReadonlyArray<Kept>;
}

/** Whose conversations are with agents that the list of agents leaves out, and with which. */
interface Missing {
  readonly place: PlaceId;
  readonly isSignedIn: boolean;
  readonly ids: ReadonlyArray<AgentId>;
}

const missingOf = (agents: AgentsView, chats: ListView<ChatCopy>): Missing | undefined => {
  if (agents.status === 'none' || chats.status === 'none') return undefined;
  // A list from an earlier start may lack one made since, which its load is about to bring.
  if (agents.restored || placeKey(agents) !== placeKey(chats)) return undefined;
  if (Option.isNone(agents.copy) || Option.isNone(chats.copy)) return undefined;
  const known = new Set(agents.copy.value.agents.map(({ id }) => id));
  const ids = chats.copy.value.chats.flatMap(({ agent }) =>
    agent === undefined || known.has(agent) ? [] : [agent],
  );
  if (ids.length === 0) return undefined;
  return { place: agents, isSignedIn: agents.owner.signedIn, ids: [...new Set(ids)].sort() };
};

const sameMissing = (a: Missing | undefined, b: Missing | undefined) =>
  a === undefined || b === undefined
    ? a === b
    : placeKey(a.place) === placeKey(b.place) &&
      a.isSignedIn === b.isSignedIn &&
      a.ids.join() === b.ids.join();

export class ChatAgents extends Context.Service<
  ChatAgents,
  {
    /** Those of the workspace shown, archived ones among them where a conversation is with one; none with no list yet. */
    readonly view: Stream.Stream<NamedAgents | undefined>;
  }
>()('chats/ChatAgents') {}

/**
 * Who the conversations are with. The agents of a workspace leave out the archived ones, which are read apart, once for
 * each set of them that the conversations need. A read that failed goes again where that can help, as nothing else would
 * bring the name; one the server refuses does not.
 */
export const layer = Layer.effect(
  ChatAgents,
  Effect.gen(function* () {
    const agents = yield* AgentList;
    const chats = yield* ChatList;
    const client = yield* Effect.context<ClientServices>();
    const apart = yield* SubscriptionRef.make<Apart | undefined>(undefined);

    const load = (
      { place }: Pick<Missing, 'place'>,
      wait: Duration.Duration = loadPolicy.retry.first,
    ): Effect.Effect<void> =>
      readAgentsWithArchived(place.workspace).pipe(
        Effect.provide(client),
        Effect.matchEffect({
          onSuccess: (entries) =>
            SubscriptionRef.set(apart, { key: placeKey(place), agents: toAgents(entries) }),
          onFailure: ({ failure }) =>
            Effect.gen(function* () {
              if (!canTryAgain(failure)) return;
              const now = yield* DateTime.now;
              const held = Option.match(heldAt(failure, now), {
                onNone: () => Duration.zero,
                onSome: (until) => DateTime.distance(now, until),
              });
              yield* Effect.sleep(Duration.max(wait, held));
              yield* load({ place }, Duration.min(Duration.times(wait, 2), loadPolicy.retry.cap));
            }),
        }),
      );
    yield* Stream.zipLatestWith(agents.view, chats.view, missingOf).pipe(
      Stream.changesWith(sameMissing),
      Stream.switchMap((missing) =>
        missing?.isSignedIn ? Stream.fromEffect(load(missing)) : Stream.empty,
      ),
      Stream.runDrain,
      Effect.forkScoped,
    );

    return ChatAgents.of({
      view: Stream.zipLatestWith(agents.view, SubscriptionRef.changes(apart), (list, others) => {
        if (list.status === 'none') return undefined;
        const listed = Option.match(list.copy, {
          onNone: () => [],
          onSome: ({ agents }) => agents,
        });
        const known = new Set(listed.map(({ id }) => id));
        const added =
          others?.key === placeKey(list) ? others.agents.filter(({ id }) => !known.has(id)) : [];
        return { workspace: list.workspace, agents: [...listed, ...added] };
      }),
    });
  }),
);
