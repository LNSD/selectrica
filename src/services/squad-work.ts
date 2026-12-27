import { type DateTime, Effect, Option, Queue, Schema, Stream, SubscriptionRef } from 'effect';
import type { Failure } from '../client/failure';
import { type Issue, readSquadIssues } from '../client/issues';
import type { SquadId } from '../client/squads';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import type { WorkspaceId } from '../client/workspaces';
import { type LiveEvent, LiveEvents } from './live-events';
import { keepLoaded, type PageLoad, pageOpens } from './page-load';
import { type KeptIssue, SquadList, type Work } from './squads';

/** How many of a squad's issues its page shows. */
export const workShown = 5;

/** How the read of a squad's recent work goes. What it read is in the squad's own copy. */
export interface SquadWork {
  readonly loading: boolean;
  readonly failure: Option.Option<Failure>;
  /** The time a refusal stated, after a tap that it held back. */
  readonly heldUntil: Option.Option<DateTime.Utc>;
  /** Whether the server is too old to give a squad's issues: it gave anyone's, or refused what was asked. */
  readonly isUnsupported: boolean;
  readonly tryAgain: () => void;
}

/** Whose work a page shows: a squad, in the place `placeKey` names. */
export interface WorkOf {
  readonly place: string;
  readonly workspace: WorkspaceId;
  readonly squad: SquadId;
}

/**
 * Whose issue an event is about, and whose it was before.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
const IssueEvent = Schema.Struct({
  payload: Schema.Struct({
    issue: Schema.Struct({ assignee_id: Schema.NullOr(Schema.String) }),
    prev_assignee_id: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
});
const decodeIssueEvent = Schema.decodeUnknownOption(IssueEvent, { errors: 'all' });

/** Whether an event may change the squad's issues; one that does not say whose it is about, as a removal, may. */
const isAbout =
  (squad: SquadId) =>
  ({ frame }: LiveEvent) =>
    Option.match(decodeIssueEvent(frame), {
      onNone: () => true,
      onSome: ({ payload: { issue, prev_assignee_id } }) =>
        issue.assignee_id === squad || prev_assignee_id === squad,
    });

const keepIssue = (issue: Issue): KeptIssue => {
  const changedAt = Date.parse(issue.updated_at ?? '');
  const name = (issue.status_name ?? '').trim();
  return {
    key: issue.identifier,
    title: issue.title,
    status: name === '' ? { builtIn: issue.status } : { name },
    ...(Number.isNaN(changedAt) ? {} : { changedAt }),
  };
};

const toWork = (entries: ReadonlyArray<Issue | UnreadableItem>): Work => ({
  issues: entries.flatMap((entry) => (isUnreadable(entry) ? [] : [keepIssue(entry)])),
  unreadable: entries.filter(isUnreadable).length,
});

/** What is held for the page. The issues themselves are kept with their squad. */
interface Held extends PageLoad {
  /** Whether the server can tell a squad's issues, none until it answered. */
  readonly isSupported: Option.Option<boolean>;
}

/**
 * The recent work of one squad in one place, kept current as every part of a page is while its scope is open, again when
 * one of its issues changes, and along with the squads when the person asks for those. What it reads is kept with the
 * squad.
 */
export const openSquadWork = ({ place, workspace, squad }: WorkOf) =>
  Effect.gen(function* () {
    const squads = yield* SquadList;
    const live = yield* LiveEvents;

    const held = yield* SubscriptionRef.make<Held>({ ...pageOpens, isSupported: Option.none() });
    // One that comes while the work itself loads asks for nothing more.
    const refreshes = squads.view.pipe(
      Stream.map((shown) => shown.status === 'ready' && shown.refreshing),
      Stream.changes,
      Stream.filter((refreshing) => refreshing),
      Stream.filterEffect(() => Effect.map(SubscriptionRef.get(held), ({ loading }) => !loading)),
    );
    const tryNow = yield* keepLoaded({
      place,
      list: squads.view,
      held,
      isMissing: ({ isSupported }) => Option.isNone(isSupported),
      events: Stream.merge(Stream.filter(live.events('issue'), isAbout(squad)), refreshes),
      read: Effect.gen(function* () {
        const entries = yield* readSquadIssues(workspace, squad, workShown);
        if (Option.isNone(entries)) return { isSupported: Option.some(false) };
        const work = toWork(entries.value);
        yield* squads.amend(place, (copy) => ({
          ...copy,
          squads: copy.squads.map((kept) => (kept.id === squad ? { ...kept, work } : kept)),
        }));
        return { isSupported: Option.some(true) };
      }),
    });

    const taps = yield* Queue.unbounded<void>();
    yield* Effect.forkScoped(Effect.forever(Effect.flatMap(Queue.take(taps), () => tryNow)));
    const tryAgain = () => {
      Queue.offerUnsafe(taps, undefined);
    };

    return Stream.map(
      SubscriptionRef.changes(held),
      ({ isSupported, loading, failure, heldUntil }): SquadWork => ({
        loading,
        failure,
        heldUntil,
        isUnsupported:
          Option.contains(isSupported, false) ||
          Option.exists(failure, ({ kind }) => kind === 'not-accepted'),
        tryAgain,
      }),
    );
  });
