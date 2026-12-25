import type { DateTime } from 'effect';
import { Effect, Stream } from 'effect';
import type { Entry } from '../../client/activity';
import { Server } from '../../client/server';
import { appRuntime } from '../../runtime/runtime';

/** What the client did on the current server, and since when. */
export interface ActivityRecord {
  readonly since: DateTime.Utc;
  /** The one that ended last first. */
  readonly entries: ReadonlyArray<Entry>;
}

/** The record as it grows, for what sums it up or copies it. */
export const liveRecord = appRuntime.atom(
  Stream.unwrap(
    Effect.map(Server, ({ sessions }) =>
      Stream.switchMap(sessions, ({ activity: { since, changes } }) =>
        Stream.map(changes, (entries): ActivityRecord => ({ since, entries })),
      ),
    ),
  ),
);

/**
 * The record as it was when the Diagnostics screen opened or was last pulled down, so nothing moves while it is read. An
 * entry's detail reads the same one, and its place in it names the entry.
 */
export const openedRecord = appRuntime.atom(
  Effect.gen(function* () {
    const { activity } = yield* (yield* Server).current;
    const record: ActivityRecord = { since: activity.since, entries: yield* activity.entries };
    return record;
  }),
);
