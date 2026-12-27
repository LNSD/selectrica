import { type DateTime, Effect, Option, Queue, Schema, Stream, SubscriptionRef } from 'effect';
import type { AgentId } from '../client/agents';
import type { Failure } from '../client/failure';
import { type Run, readRuns } from '../client/runs';
import { type EndedState, isEnded, type TaskId } from '../client/tasks';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import type { WorkspaceId } from '../client/workspaces';
import { AgentList } from './agents';
import { type LiveEvent, LiveEvents } from './live-events';
import { keepLoaded, type PageLoad, pageOpens } from './page-load';

/** A run that is over, as an agent's page shows it. It is held in memory alone (adr-014 decision 15). */
export interface EndedRun {
  readonly id: TaskId;
  readonly outcome: EndedState;
  /** When it ended, in milliseconds; undefined when the server did not say. */
  readonly ended: number | undefined;
  /** How long it took, in milliseconds; undefined for one that never started. */
  readonly took: number | undefined;
  readonly issue: string | undefined;
  /** The start of the text that asked for it, as sent. */
  readonly asked: string | undefined;
  readonly kind: string | undefined;
  /** The server's word for why it failed. */
  readonly reason: string | undefined;
  readonly restricted: boolean;
}

/** What an agent's page shows of its recent work. */
export interface RecentRuns {
  /** The runs to show, the last to end first; none until a load succeeded. */
  readonly runs: Option.Option<ReadonlyArray<EndedRun>>;
  /** Whether older ones can be asked for. */
  readonly hasMore: boolean;
  readonly loading: boolean;
  /** Whether the load that runs, or failed, is for more runs than are held. */
  readonly wantsMore: boolean;
  readonly failure: Option.Option<Failure>;
  /** The time a refusal stated, after a tap that it held back. */
  readonly heldUntil: Option.Option<DateTime.Utc>;
  readonly showMore: () => void;
  readonly tryAgain: () => void;
}

/** How many runs show at first, and how many more each time. */
const firstShown = 3;
const moreShown = 10;
/** The entries of the first page, enough for most agents with some still to end, and of each page after it. */
const firstPage = 20;
const nextPage = 100;

/**
 * The live events that say a run ended. An agent's own `agent:status` tells no more.
 *
 * @server present by Multica v0.1.13, unconfirmed (adr-004 decision 34)
 */
const endTypes = ['task:completed', 'task:failed', 'task:cancelled'];

/** Whose run an event is about. @server present by Multica v0.15.0, unconfirmed (adr-004 decision 35) */
const RunEvent = Schema.Struct({ payload: Schema.Struct({ agent_id: Schema.String }) });
const decodeRunEvent = Schema.decodeUnknownOption(RunEvent, { errors: 'all' });

/** Whether an event says that a run of `agent` ended; one that does not say whose may be this agent's. */
const isEndOf =
  (agent: AgentId) =>
  ({ type, frame }: LiveEvent) =>
    endTypes.includes(type) &&
    Option.match(decodeRunEvent(frame), {
      onNone: () => true,
      onSome: ({ payload }) => payload.agent_id === agent,
    });

const timeOf = (at: string | null | undefined) => {
  const time = at ? Date.parse(at) : Number.NaN;
  return Number.isNaN(time) ? undefined : time;
};

/** The runs of `entries` that are over, each once, the last to end first. */
export const endedRuns = (
  entries: ReadonlyArray<Run | UnreadableItem>,
): ReadonlyArray<EndedRun> => {
  const runs = new Map<TaskId, { readonly run: EndedRun; readonly at: number }>();
  for (const entry of entries) {
    if (isUnreadable(entry) || runs.has(entry.id)) continue;
    const { status: outcome } = entry;
    if (typeof outcome !== 'string' || !isEnded(outcome)) continue;
    const started = timeOf(entry.started_at);
    const ended = timeOf(entry.completed_at);
    const took = started === undefined || ended === undefined ? 0 : ended - started;
    runs.set(entry.id, {
      at: ended ?? timeOf(entry.created_at) ?? 0,
      run: {
        id: entry.id,
        outcome,
        ended,
        took: took > 0 ? took : undefined,
        issue: entry.issue_id || undefined,
        asked: entry.trigger_summary || undefined,
        kind: entry.kind || undefined,
        reason: entry.failure_reason || undefined,
        restricted: entry.restricted === true,
      },
    });
  }
  return [...runs.values()].sort((a, b) => b.at - a.at).map(({ run }) => run);
};

/** Whose runs a page shows: an agent, in the place `placeKey` names. */
export interface RunsOf {
  readonly place: string;
  readonly workspace: WorkspaceId;
  readonly agent: AgentId;
}

/** What is held for the page. */
interface Held extends PageLoad {
  readonly runs: Option.Option<ReadonlyArray<EndedRun>>;
  /** Whether every run the server has was read. */
  readonly isAll: boolean;
  readonly wanted: number;
}

/** Whether more runs are wanted than are held, and the server may have them. */
const wantsMore = ({ runs, isAll, wanted }: Held) =>
  Option.exists(runs, ({ length }) => length < wanted) && !isAll;

/**
 * Reads parts from the newest until more ended runs are known than are wanted, which tells that there are more, or none
 * is left. `wanted` is asked after each part, as a tap can raise it meanwhile. It never goes on from an earlier read: a
 * run that went on then may have ended since (adr-004 decision 35).
 */
const readEnded = (
  { workspace, agent }: Pick<RunsOf, 'workspace' | 'agent'>,
  wanted: Effect.Effect<number>,
) =>
  Effect.gen(function* () {
    const entries: Array<Run | UnreadableItem> = [];
    const cursors = new Set<string>();
    let before = Option.none<string>();
    while (true) {
      const part = yield* readRuns(workspace, agent, {
        limit: cursors.size === 0 ? firstPage : nextPage,
        before,
      });
      entries.push(...part.items);
      const runs = endedRuns(entries);
      // A cursor given twice would read the same parts for ever.
      if (Option.isNone(part.next) || cursors.has(part.next.value)) return { runs, isAll: true };
      if (runs.length > (yield* wanted)) return { runs, isAll: false };
      cursors.add(part.next.value);
      before = part.next;
    }
  });

/**
 * The recent work of one agent in one place, kept current as every part of a page is while its scope is open, and again
 * when a run of this agent ends. Nothing is stored.
 */
export const openRuns = ({ place, workspace, agent }: RunsOf) =>
  Effect.gen(function* () {
    const agents = yield* AgentList;
    const live = yield* LiveEvents;

    const held = yield* SubscriptionRef.make<Held>({
      ...pageOpens,
      runs: Option.none(),
      isAll: false,
      wanted: firstShown,
    });
    const update = (change: Partial<Held>) =>
      SubscriptionRef.update(held, (now) => ({ ...now, ...change }));
    const taps = yield* Queue.unbounded<'show more' | 'try again'>();

    const tryNow = yield* keepLoaded({
      place,
      list: agents.view,
      held,
      isMissing: ({ runs }) => Option.isNone(runs),
      events: Stream.filter(live.events('task'), isEndOf(agent)),
      read: Effect.map(
        readEnded(
          { workspace, agent },
          Effect.map(SubscriptionRef.get(held), ({ wanted }) => wanted),
        ),
        ({ runs, isAll }) => ({ runs: Option.some(runs), isAll }),
      ),
    });

    // The person asks, which dials for live updates too, as every try again does.
    yield* Effect.forkScoped(
      Effect.gen(function* () {
        while (true) {
          const tap = yield* Queue.take(taps);
          const now = yield* SubscriptionRef.get(held);
          // After a load that brought too few, the same ones are asked for again.
          if (tap === 'show more' && !wantsMore(now)) {
            const more = { ...now, wanted: now.wanted + moreShown };
            yield* update({ wanted: more.wanted });
            if (!wantsMore(more)) continue;
          }
          yield* tryNow;
        }
      }),
    );

    const tapped = (tap: 'show more' | 'try again') => () => {
      Queue.offerUnsafe(taps, tap);
    };
    const [showMore, tryAgain] = [tapped('show more'), tapped('try again')];

    return Stream.map(
      SubscriptionRef.changes(held),
      (now): RecentRuns => ({
        runs: Option.map(now.runs, (runs) => runs.slice(0, now.wanted)),
        hasMore: Option.exists(now.runs, ({ length }) => length > now.wanted) || !now.isAll,
        loading: now.loading,
        wantsMore: wantsMore(now),
        failure: now.failure,
        heldUntil: now.heldUntil,
        showMore,
        tryAgain,
      }),
    );
  });
