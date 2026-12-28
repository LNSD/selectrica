import { Cause, Clock, DateTime, Effect, Exit, Option, Ref } from 'effect';
import * as HttpClient from 'effect/http/HttpClient';
import type * as HttpClientError from 'effect/http/HttpClientError';
import type * as HttpClientRequest from 'effect/http/HttpClientRequest';
import type * as HttpClientResponse from 'effect/http/HttpClientResponse';
import {
  type Activity,
  elapsedSince,
  type RequestEnd,
  type RequestName,
  type Try,
  timed,
} from './activity';
import { ClientFailure, classify, type RequestContext } from './failure';
import { requestIdOf } from './transport';

/**
 * Notes each try a client sends, changing nothing of what it answers. Apply it where a failure status is already an
 * error, and before the repeats.
 */
export type NoteTries = <R>(
  client: HttpClient.HttpClient.With<HttpClientError.HttpClientError, R>,
) => HttpClient.HttpClient.With<HttpClientError.HttpClientError, R>;

interface Running {
  readonly at: DateTime.Utc;
  readonly started: bigint;
  readonly requestId: string;
  readonly status: Option.Option<number>;
}

const statusOf = (error: HttpClientError.HttpClientError): Option.Option<number> =>
  Option.map(Option.fromUndefinedOr(error.response), ({ status }) => status);

const endOf = (exit: Exit.Exit<unknown, unknown>, context: RequestContext) => {
  if (Exit.isSuccess(exit)) return Effect.succeed<RequestEnd>('succeeded');
  if (Cause.hasInterruptsOnly(exit.cause)) return Effect.succeed<RequestEnd>('stopped');
  // Classifying a failed try's error again reads nothing: its reply keeps the body once read. A defect is told as a
  // reply not read, as `failureOf` does.
  const error = Option.getOrUndefined(Cause.findErrorOption(exit.cause));
  return error instanceof ClientFailure
    ? Effect.succeed<RequestEnd>(error.failure.kind)
    : Effect.map(classify(error, context), (failure): RequestEnd => failure.kind);
};

/**
 * Runs a request and adds one entry for it to the record, whatever its end. `request` builds it on a client passed
 * through the given `NoteTries`.
 *
 * A try ends when it fails. One that was answered, or was running when the request ended, ends with the request: the
 * reply's body may still be to read, and only the request knows why it was cut short.
 */
export const recordRequest = <A, E, R>(
  record: Pick<Activity, 'add'>,
  name: RequestName,
  context: RequestContext,
  request: (noteTries: NoteTries) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.gen(function* () {
    const tries = yield* Ref.make<ReadonlyArray<Try>>([]);
    const running = yield* Ref.make(Option.none<Running>());

    const endRunning = (end: RequestEnd) =>
      Effect.gen(function* () {
        const ended = yield* Ref.getAndSet(running, Option.none());
        if (Option.isNone(ended)) return;
        const { started, ...sent } = ended.value;
        const duration = yield* elapsedSince(started);
        yield* Ref.update(tries, (all) => [...all, { ...sent, duration, end }]);
      });
    const answered = (status: Option.Option<number>) =>
      Ref.update(
        running,
        Option.map((sent) => ({ ...sent, status })),
      );

    const noteTry = <R1>(
      sent: HttpClientRequest.HttpClientRequest,
      response: Effect.Effect<
        HttpClientResponse.HttpClientResponse,
        HttpClientError.HttpClientError,
        R1
      >,
    ) =>
      Effect.gen(function* () {
        const at = yield* DateTime.now;
        const started = yield* Clock.monotonicTimeNanos;
        const requestId = requestIdOf(sent);
        yield* Ref.set(running, Option.some({ at, started, requestId, status: Option.none() }));
        return yield* response.pipe(
          Effect.tap(({ status }) => answered(Option.some(status))),
          Effect.tapError((error) =>
            Effect.gen(function* () {
              yield* answered(statusOf(error));
              const failure = yield* classify(error, context);
              yield* endRunning(failure.kind);
            }),
          ),
        );
      });
    const noteTries: NoteTries = HttpClient.transform((response, sent) => noteTry(sent, response));

    return yield* request(noteTries).pipe(
      timed((exit, times) =>
        Effect.gen(function* () {
          const end = yield* endOf(exit, context);
          yield* endRunning(end);
          yield* record.add({
            _tag: 'Request',
            name,
            ...times,
            end,
            tries: yield* Ref.get(tries),
          });
        }),
      ),
    );
  });
