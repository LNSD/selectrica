import { Cause, Context, Effect, Layer, Option, Schema, Semaphore } from 'effect';
import { AutopilotId, type Trigger } from '../client/autopilots';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import { timeOf } from './autopilots';
import { Environments } from './environment/environments';
import type { PlaceId } from './workspace-list';

/** What starts an autopilot, as the phone keeps it. A webhook's address, token and secret never get this far. */
const KeptTrigger = Schema.Struct({
  id: Schema.String,
  /** As sent, unknown kinds included. */
  kind: Schema.String,
  on: Schema.Boolean,
  /** The schedule and the zone it is read in, as sent. */
  cron: Schema.optionalKey(Schema.String),
  zone: Schema.optionalKey(Schema.String),
  nextRunAt: Schema.optionalKey(Schema.Number),
  lastFiredAt: Schema.optionalKey(Schema.Number),
});
export type KeptTrigger = typeof KeptTrigger.Type;

/** The triggers of one autopilot, and when they loaded. */
const Copy = Schema.Struct({
  autopilot: AutopilotId,
  triggers: Schema.Array(KeptTrigger),
  unreadable: Schema.Number,
  loadedAt: Schema.Number,
});
export type TriggerCopy = typeof Copy.Type;

export const toTriggers = (
  autopilot: AutopilotId,
  sent: ReadonlyArray<Trigger | UnreadableItem>,
  loadedAt: number,
): TriggerCopy => {
  const readable = sent.flatMap((entry) => (isUnreadable(entry) ? [] : [entry]));
  return {
    autopilot,
    triggers: readable.map(({ id, kind, enabled, cron_expression, timezone, ...times }) => {
      const nextRunAt = timeOf(times.next_run_at);
      const lastFiredAt = timeOf(times.last_fired_at);
      return {
        id,
        kind,
        on: enabled,
        ...(cron_expression ? { cron: cron_expression } : {}),
        ...(timezone ? { zone: timezone } : {}),
        ...(nextRunAt === undefined ? {} : { nextRunAt }),
        ...(lastFiredAt === undefined ? {} : { lastFiredAt }),
      };
    }),
    unreadable: sent.length - readable.length,
    loadedAt,
  };
};

/** One record for all of a workspace's, as a record's key must hold no ID of the server's. */
const recordKey = 'autopilot-triggers';

export class AutopilotTriggers extends Context.Service<
  AutopilotTriggers,
  {
    /** The triggers of an autopilot opened before, as the phone keeps them. */
    readonly kept: (place: PlaceId, id: AutopilotId) => Effect.Effect<Option.Option<TriggerCopy>>;
    /** Keeps the triggers of an autopilot, and lets go of those of any that `isListed` no longer names. */
    readonly keep: (
      place: PlaceId,
      copy: TriggerCopy,
      isListed: (id: AutopilotId) => boolean,
    ) => Effect.Effect<void>;
  }
>()('autopilots/AutopilotTriggers') {}

/** The triggers of each autopilot the person opened (adr-014 decision 15). */
export const layer = Layer.effect(
  AutopilotTriggers,
  Effect.gen(function* () {
    const environments = yield* Environments;
    // Each save writes the record whole, so two never run at once.
    const saving = yield* Semaphore.make(1);
    const recordsOf = ({ owner, workspace, generation }: PlaceId) =>
      environments.records(
        { environment: owner.environment, account: { id: owner.account, workspace, generation } },
        Schema.Struct({ opened: Schema.Array(Copy) }),
      );
    const read = (place: PlaceId) =>
      recordsOf(place)
        .get(recordKey)
        .pipe(
          Effect.map(
            (stored): ReadonlyArray<TriggerCopy> =>
              Option.isSome(stored) ? stored.value.opened : [],
          ),
          Effect.orElseSucceed((): ReadonlyArray<TriggerCopy> => []),
        );
    return AutopilotTriggers.of({
      kept: (place, id) =>
        Effect.map(read(place), (opened) =>
          Option.fromUndefinedOr(opened.find(({ autopilot }) => autopilot === id)),
        ),
      keep: (place, copy, isListed) =>
        Effect.gen(function* () {
          const others = (yield* read(place)).filter(
            ({ autopilot }) => autopilot !== copy.autopilot && isListed(autopilot),
          );
          const records = recordsOf(place);
          yield* records.set(recordKey, { opened: [...others, copy] });
          yield* records.removeSetAside(recordKey);
        }).pipe(
          Effect.catch((failure) =>
            Effect.logError('autopilot triggers not stored', Cause.fail(failure)).pipe(
              Effect.annotateLogs('operation', `${recordKey}.store`),
            ),
          ),
          saving.withPermit,
        ),
    });
  }),
);
