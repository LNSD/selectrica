import { Context, type DateTime, Effect, Layer, Option, Ref } from 'effect';
import type { Failure } from './failure';

/**
 * The last failure, for diagnostics (adr-004 decision 14, FR-054): its kind, the time, the server's address and
 * the status the server answered, or none. It never holds the credential or reply content.
 */
export interface FailureRecord {
  readonly kind: Failure['kind'];
  readonly at: DateTime.Utc;
  readonly server: string;
  readonly status: Option.Option<number>;
}

export class LastFailure extends Context.Service<
  LastFailure,
  {
    readonly get: Effect.Effect<Option.Option<FailureRecord>>;
    readonly record: (record: FailureRecord) => Effect.Effect<void>;
  }
>()('client/LastFailure') {}

export const layer = Layer.effect(
  LastFailure,
  Effect.map(Ref.make(Option.none<FailureRecord>()), (ref) =>
    LastFailure.of({
      get: Ref.get(ref),
      record: (record) => Ref.set(ref, Option.some(record)),
    }),
  ),
);
