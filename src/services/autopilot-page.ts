import { Clock, type DateTime, Effect, Option, Schema, Stream, SubscriptionRef } from 'effect';
import {
  type AutopilotId,
  type AutopilotRun,
  mostRuns,
  readAutopilot,
  readAutopilotRuns,
} from '../client/autopilots';
import { readCapabilities } from '../client/capabilities';
import type { ClientFailure, Failure } from '../client/failure';
import { type IssueId, readIssue } from '../client/issues';
import { type ProjectId, readProject } from '../client/projects';
import type { ClientServices } from '../client/services';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import { AutopilotTriggers, type TriggerCopy, toTriggers } from './autopilot-triggers';
import { AutopilotList, timeOf } from './autopilots';
import { type LiveEvent, LiveEvents } from './live-events';
import { openPart } from './page-part';
import { type PlaceId, placeKey } from './workspace-list';

// What the page of one autopilot reads beside the list it was opened from: each part loads, fails and is tried again by
// itself, for as long as the page is open.

/** How a part of the page stands, beside what it holds. */
interface PartView {
  readonly loading: boolean;
  readonly failure: Option.Option<Failure>;
  /** The time a refusal stated, after a tap that it held back. */
  readonly heldUntil: Option.Option<DateTime.Utc>;
  readonly tryAgain: () => void;
}

/** Whose event it is: a change names its autopilot whole, a run by its ID. */
const AutopilotEvent = Schema.Struct({
  payload: Schema.Union([
    Schema.Struct({ autopilot_id: Schema.String }),
    Schema.Struct({ autopilot: Schema.Struct({ id: Schema.String }) }),
  ]),
});
const decodeEvent = Schema.decodeUnknownOption(AutopilotEvent, { errors: 'all' });

/**
 * Whether an event is about the autopilot `id`; one that does not say whose may be its own.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
const isAbout =
  (id: AutopilotId) =>
  ({ frame }: LiveEvent) =>
    Option.match(decodeEvent(frame), {
      onNone: () => true,
      onSome: ({ payload }) =>
        ('autopilot_id' in payload ? payload.autopilot_id : payload.autopilot.id) === id,
    });

const eventsOf = (id: AutopilotId) =>
  Effect.map(LiveEvents, (live) => Stream.filter(live.events('autopilot'), isAbout(id)));

/** The prompt and the triggers of an autopilot. */
export interface Detail extends PartView {
  /** None until it loads: it is never on the phone (adr-014 decision 15). */
  readonly prompt: Option.Option<string>;
  /** As last loaded, or else as the phone kept them. */
  readonly triggers: Option.Option<TriggerCopy>;
}

/** The prompt and the triggers of an autopilot. The triggers alone are kept on the phone. */
export const openDetail = (place: PlaceId, id: AutopilotId) =>
  Effect.gen(function* () {
    const list = yield* AutopilotList;
    const store = yield* AutopilotTriggers;
    const kept = yield* store.kept(place, id);
    const read = Effect.gen(function* () {
      const { autopilot, triggers } = yield* readAutopilot(place.workspace, id);
      const copy = toTriggers(id, triggers, yield* Clock.currentTimeMillis);
      const shown = yield* Stream.runHead(list.view);
      const listed = Option.flatMap(shown, (view) =>
        view.status === 'ready' && placeKey(view) === placeKey(place) ? view.copy : Option.none(),
      );
      yield* store.keep(place, copy, (other) =>
        // A list with entries the app could not read cannot say that one is gone.
        Option.match(listed, {
          onNone: () => true,
          onSome: ({ autopilots, unreadable }) =>
            unreadable > 0 || autopilots.some((entry) => entry.id === other),
        }),
      );
      return { prompt: autopilot.description ?? '', triggers: copy };
    });
    const { state, askNow, tapped } = yield* openPart({
      place: placeKey(place),
      list: list.view,
      read,
      events: yield* eventsOf(id),
    });
    const tryAgain = tapped(askNow);
    return Stream.map(
      SubscriptionRef.changes(state),
      ({ value, ...part }): Detail => ({
        ...part,
        tryAgain,
        prompt: Option.map(value, ({ prompt }) => prompt),
        triggers: Option.orElse(
          Option.map(value, ({ triggers }) => triggers),
          () => kept,
        ),
      }),
    );
  });

/** A run as the page shows it, held in memory alone (adr-014 decision 15). Its open values are as sent. */
export interface KeptRun {
  readonly id: string;
  readonly status: string;
  readonly source: string | undefined;
  readonly at: number | undefined;
  readonly issue: IssueId | undefined;
  readonly code: string | undefined;
  /** Why it failed or was skipped, in the server's words. */
  readonly said: string | undefined;
}

/** The runs read of an autopilot, the last created first. */
export interface ReadRuns {
  readonly runs: ReadonlyArray<KeptRun>;
  /** How many entries were read, any the app could not read and any sent twice among them. */
  readonly seen: number;
  /** How many of them the app could not read. */
  readonly unreadable: number;
  /** How many there are on the server. */
  readonly total: number;
  /** Whether every one of them was read. */
  readonly isAll: boolean;
  readonly loadedAt: number;
}

export interface Runs extends PartView {
  readonly read: Option.Option<ReadRuns>;
  /** Whether the load that runs, or failed, is for more runs than are held. */
  readonly wantsMore: boolean;
  readonly showMore: () => void;
}

/** How many runs are read at first, and how many more each time. */
export const runsAtOnce = 20;

const keepRun = (run: AutopilotRun): KeptRun => ({
  id: run.id,
  status: run.status,
  source: run.source || undefined,
  at: timeOf(run.triggered_at),
  issue: run.issue_id || undefined,
  code: run.reason_code || undefined,
  said: run.failure_reason?.trim() || undefined,
});

/**
 * Reads the newest `wanted` runs, or all there are. It never goes on from an earlier read: a run since then moves every
 * later one along, and one that went on may have ended.
 */
const readNewest = (place: PlaceId, id: AutopilotId, wanted: number) =>
  Effect.gen(function* () {
    const entries: Array<AutopilotRun | UnreadableItem> = [];
    while (true) {
      const limit = Math.min(mostRuns, wanted - entries.length);
      const part = yield* readAutopilotRuns(place.workspace, id, {
        limit,
        offset: entries.length,
      });
      entries.push(...part.runs);
      const isAll = part.runs.length === 0 || entries.length >= part.total;
      if (!isAll && entries.length < wanted) continue;
      const readable = entries.flatMap((entry) => (isUnreadable(entry) ? [] : [entry]));
      return {
        // A run that began between two parts puts the last of one at the head of the next.
        runs: [...new Map(readable.map((run) => [run.id, keepRun(run)])).values()],
        seen: entries.length,
        unreadable: entries.length - readable.length,
        total: part.total,
        isAll,
        loadedAt: yield* Clock.currentTimeMillis,
      } satisfies ReadRuns;
    }
  });

/** The runs of an autopilot, twenty at a time. Nothing of them is stored. */
export const openAutopilotRuns = (place: PlaceId, id: AutopilotId) =>
  Effect.gen(function* () {
    const list = yield* AutopilotList;
    const wanted = yield* SubscriptionRef.make(runsAtOnce);
    const { state, askNow, tapped } = yield* openPart({
      place: placeKey(place),
      list: list.view,
      read: Effect.flatMap(SubscriptionRef.get(wanted), (count) => readNewest(place, id, count)),
      events: yield* eventsOf(id),
    });
    const isShort = (read: Option.Option<ReadRuns>, count: number) =>
      Option.exists(read, ({ seen, isAll }) => !isAll && seen < count);
    const more = Effect.gen(function* () {
      const { value } = yield* SubscriptionRef.get(state);
      // After a load that brought too few, the same ones are asked for again.
      if (!isShort(value, yield* SubscriptionRef.get(wanted)))
        yield* SubscriptionRef.update(wanted, (count) => count + runsAtOnce);
      yield* askNow;
    });
    const [showMore, tryAgain] = [tapped(more), tapped(askNow)];
    return Stream.zipLatestWith(
      SubscriptionRef.changes(state),
      SubscriptionRef.changes(wanted),
      ({ value, ...part }, count): Runs => ({
        ...part,
        read: value,
        wantsMore: isShort(value, count),
        showMore,
        tryAgain,
      }),
    );
  });

/** Something the page only names, read once for as long as it is on screen. */
const openOnce = <A>(place: PlaceId, read: Effect.Effect<A, ClientFailure, ClientServices>) =>
  Effect.gen(function* () {
    const list = yield* AutopilotList;
    const { state } = yield* openPart({
      place: placeKey(place),
      list: list.view,
      read,
      events: Stream.empty,
      readsOnce: true,
    });
    return SubscriptionRef.changes(state);
  });

/** The key and title of the issue a run made. */
export const openIssue = (place: PlaceId, issue: IssueId) =>
  openOnce(place, readIssue(place.workspace, issue));

/** The title of an autopilot's project. */
export const openProject = (place: PlaceId, project: ProjectId) =>
  openOnce(place, readProject(place.workspace, project));

/** Where the server's web app is, as sent. */
export const openWebApp = (place: PlaceId) =>
  openOnce(
    place,
    Effect.map(readCapabilities, ({ webApp }) => webApp),
  );
