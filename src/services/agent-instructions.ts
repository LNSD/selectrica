import { Clock, type DateTime, Effect, Option, Schema, Stream, SubscriptionRef } from 'effect';
import { type AgentId, readAgent } from '../client/agents';
import type { Failure } from '../client/failure';
import type { WorkspaceId } from '../client/workspaces';
import { AgentList, withInstructions } from './agents';
import { type LiveEvent, LiveEvents } from './live-events';
import { openPart } from './page-part';

/** Whose instructions a page shows: an agent, in the place `placeKey` names. */
export interface InstructionsOf {
  readonly place: string;
  readonly workspace: WorkspaceId;
  readonly agent: AgentId;
}

/** How the read of an agent's instructions stands. What it brought is in the agent list's copy. */
export interface InstructionsRead {
  readonly loading: boolean;
  readonly failure: Option.Option<Failure>;
  /** The time a refusal stated, after a tap that it held back. */
  readonly heldUntil: Option.Option<DateTime.Utc>;
  readonly tryAgain: () => void;
}

/** Which agent an event is about. @server present by Multica v0.15.0, unconfirmed (upstream `server/internal/handler/agent.go` at `2e230d5e` and `88c2c27d`) */
const AgentEvent = Schema.Struct({
  payload: Schema.Struct({ agent: Schema.Struct({ id: Schema.String }) }),
});
const decodeAgentEvent = Schema.decodeUnknownOption(AgentEvent, { errors: 'all' });

/** Whether an event says that this agent changed; one that does not say whose may be this one's. */
const isAbout =
  (agent: AgentId) =>
  ({ frame }: LiveEvent) =>
    Option.match(decodeAgentEvent(frame), {
      onNone: () => true,
      onSome: ({ payload }) => payload.agent.id === agent,
    });

/**
 * Reads the instructions of one agent, for a list that does not give them, and keeps them in the list's copy, on screen
 * and on the phone (adr-018 decision 1). They are kept current as every part of a page is while the scope is open.
 */
export const openInstructions = ({ place, workspace, agent }: InstructionsOf) =>
  Effect.gen(function* () {
    const list = yield* AgentList;
    const live = yield* LiveEvents;
    const { state, askNow, tapped } = yield* openPart({
      place,
      list: list.view,
      events: Stream.filter(live.events('agent'), isAbout(agent)),
      read: Effect.gen(function* () {
        const { instructions } = yield* readAgent(workspace, agent);
        const readAt = yield* Clock.currentTimeMillis;
        yield* list.amend(place, (copy) => withInstructions(copy, { agent, instructions, readAt }));
      }),
    });
    const tryAgain = tapped(askNow);
    return Stream.map(
      SubscriptionRef.changes(state),
      ({ loading, failure, heldUntil }): InstructionsRead => ({
        loading,
        failure,
        heldUntil,
        tryAgain,
      }),
    );
  });
