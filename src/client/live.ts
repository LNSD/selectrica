import {
  Context,
  Data,
  Deferred,
  Duration,
  Effect,
  FiberHandle,
  Layer,
  Option,
  Random,
  Redacted,
  Ref,
  Schema,
  Semaphore,
  Stream,
  SubscriptionRef,
} from 'effect';
import { Socket } from 'effect/socket';
import { Credential, RefusedCredential } from './credential';
import { accessNotAllowedCode, accountDeletedCode, type Failure } from './failure';
import { parameters } from './parameters';
import type { ClientServices } from './runtime';
import { Server } from './server';
import { ClientIdentity } from './transport';
import { readWorkspaces } from './workspaces';

/** Why live updates stopped (adr-004 decision 20). Each has its own wording and next step on screen. */
export type StopReason =
  | 'signed-out'
  | 'not-available-in-workspace'
  | 'account-disabled'
  | 'account-deleted'
  | 'not-allowed-on-server';

/** The four states of the live connection, as shown (decision 19). */
export type LiveState =
  | { readonly state: 'connecting' | 'running' | 'paused' }
  | { readonly state: 'stopped'; readonly reason: StopReason };

/** An event that can end a stop (decision 20, "Ends on"). App start ends every stop by building a new client. */
type StopEnd = 'sign-in' | 'workspace-chosen' | 'server-change';

/** What ends each stop, row for row as decision 20's table states it. */
const stopEndsOn: Readonly<Record<StopReason, ReadonlySet<StopEnd>>> = {
  'signed-out': new Set(['sign-in', 'server-change']),
  'not-available-in-workspace': new Set(['workspace-chosen', 'server-change']),
  'account-disabled': new Set(['sign-in', 'server-change']),
  'account-deleted': new Set(['sign-in', 'server-change']),
  'not-allowed-on-server': new Set(['sign-in', 'server-change']),
};

/** What the connection should do: the workspace to hold it for, and the stop that keeps it closed. */
interface Control {
  readonly workspace: Option.Option<string>;
  readonly stop: Option.Option<StopReason>;
}

/**
 * Every frame of the live connection, read only as far as the app needs: its `type`, and the `error` sentence and
 * `code` of an error frame.
 *
 * @server since Multica v0.1.28
 */
const Frame = Schema.Struct({
  type: Schema.optionalKey(Schema.String),
  error: Schema.optionalKey(Schema.String),
  /** @server since Multica v0.14.0 */
  code: Schema.optionalKey(Schema.String),
});
type Frame = typeof Frame.Type;

const decodeFrame = Schema.decodeUnknownOption(Frame);

/** @server since Multica v0.1.28 */
const authAckType = 'auth_ack';
/** @server since Multica v0.2.16 */
const pongType = 'pong';
/** @server since Multica v0.1.28 */
const invalidTokenFrame = 'invalid token';
/** @server since Multica v0.1.28 */
const invalidClaimsFrame = 'invalid claims';
/** @server since Multica v0.1.28 */
const notMemberFrame = 'not a member of this workspace';
/** @server since Multica v0.4.27 */
const accountDisabledFrame = 'account disabled';

/**
 * Decision 20: the reason an end stops live updates, or none when it pauses and reconnects. A frame with a `code`
 * is recognised by its code before its sentence; `membership lookup failed` (since Multica v0.6.3),
 * `failed to verify account access` (since Multica v0.14.0), `auth timeout or read error` and
 * `expected auth message as first frame` (since Multica v0.1.28) reconnect like any reason the app does not know.
 */
const classifyEnd = (lastErrorFrame: Option.Option<Frame>): Option.Option<StopReason> =>
  Option.flatMap(lastErrorFrame, (frame): Option.Option<StopReason> => {
    if (frame.code === accountDeletedCode) return Option.some('account-deleted');
    if (frame.code === accessNotAllowedCode) return Option.some('not-allowed-on-server');
    switch (frame.error) {
      case invalidTokenFrame:
      case invalidClaimsFrame:
        return Option.some('signed-out');
      case notMemberFrame:
        return Option.some('not-available-in-workspace');
      case accountDisabledFrame:
        return Option.some('account-disabled');
      default:
        return Option.none();
    }
  });

/** The classifying request's result (decision 20): only these failures stop live updates. */
const stopFromFailure = (failure: Failure): Option.Option<StopReason> => {
  if (failure.kind === 'signed-out') return Option.some('signed-out');
  if (failure.kind !== 'not-allowed') return Option.none();
  switch (failure.reason) {
    case 'account-deleted':
      return Option.some('account-deleted');
    case 'not-allowed-on-server':
      return Option.some('not-allowed-on-server');
    case 'role':
      return Option.none();
  }
};

/** PAR-005: the delay before reconnect `attempt` (from 0), with a jitter factor drawn in PAR-003's range. */
export const backoffDelay = (attempt: number, jitter: number): Duration.Duration => {
  const { first, factor, cap } = parameters.backoff;
  // The base doubles without jitter; the cap applies after it. The exponent stops growing once past the cap.
  const base = Duration.times(first, factor ** Math.min(attempt, 10));
  return Duration.min(Duration.times(base, jitter), cap);
};

/**
 * Where frames for live updates go: every frame other than `auth_ack`, `pong` and an error frame (decision 18).
 * The data kept on the phone (SEL-42) supplies the consumer; until then frames are dropped.
 */
export const LiveUpdates = Context.Reference<{
  readonly receive: (frame: unknown) => Effect.Effect<void>;
}>('selectrica/client/LiveUpdates', { defaultValue: () => ({ receive: () => Effect.void }) });

export class LiveConnection extends Context.Service<
  LiveConnection,
  {
    /** The state shown, or none while no workspace is open. */
    readonly shown: Effect.Effect<Option.Option<LiveState>>;
    readonly changes: Stream.Stream<Option.Option<LiveState>>;
    /** The user chose a workspace, the same one included: close any connection and dial for it. */
    readonly open: (workspaceId: string) => Effect.Effect<void>;
    /** No workspace is open: close the connection. */
    readonly close: Effect.Effect<void>;
    /** The user signed in again. */
    readonly signedIn: Effect.Effect<void>;
    /** "Reconnect now" (FR-053): dials at once while paused and waiting; does nothing otherwise. */
    readonly reconnectNow: Effect.Effect<void>;
  }
>()('client/LiveConnection') {}

class Dropped extends Data.TaggedError('Dropped') {}

/** @server since Multica v0.1.8 */
const livePath = '/ws';
/** @server since Multica v0.1.8 */
const workspaceIdParameter = 'workspace_id';
/** @server since Multica v0.2.14 */
const clientPlatformParameter = 'client_platform';
/** @server since Multica v0.2.14 */
const clientVersionParameter = 'client_version';
/** @server since Multica v0.2.14 */
const clientOsParameter = 'client_os';

const dialUrl = (serverUrl: string, workspaceId: string, identity: ClientIdentity['Service']) => {
  const url = new URL(livePath, serverUrl);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set(workspaceIdParameter, workspaceId);
  url.searchParams.set(clientPlatformParameter, 'mobile');
  url.searchParams.set(clientVersionParameter, identity.version);
  url.searchParams.set(clientOsParameter, identity.os);
  return url.toString();
};

/** @server since Multica v0.1.28 */
const authFrame = (token: Redacted.Redacted<string>) =>
  JSON.stringify({ type: 'auth', payload: { token: Redacted.value(token) } });

/** @server since Multica v0.2.16 */
const pingFrame = JSON.stringify({ type: 'ping' });

const parse = (text: string): Option.Option<unknown> => {
  try {
    return Option.some(JSON.parse(text) as unknown);
  } catch {
    return Option.none();
  }
};

/** One dial, to its end: whether the server accepted it, and the last error frame received before the end. */
const connectOnce = (options: {
  readonly url: string;
  readonly token: Redacted.Redacted<string>;
  readonly consumer: (typeof LiveUpdates)['Service'];
  /** Runs once, when `auth_ack` arrives. */
  readonly onAccepted: Effect.Effect<void>;
}) =>
  Effect.gen(function* () {
    const socket = yield* Socket.makeWebSocket(options.url, {
      openTimeout: parameters.connectLimit,
      highWaterMark: parameters.liveHighWaterMark,
    });
    const writer = yield* socket.writer;
    const acked = yield* Ref.make(false);
    const lastError = yield* Ref.make(Option.none<Frame>());
    const pong = yield* Ref.make(Option.none<Deferred.Deferred<void>>());

    // Every frame of a batch, in order.
    const handle = (texts: ReadonlyArray<string>) =>
      Effect.forEach(texts, (text) => {
        const value = parse(text);
        const frame = Option.flatMap(value, decodeFrame);
        const type = Option.flatMap(frame, (f) => Option.fromUndefinedOr(f.type));
        if (Option.contains(type, authAckType)) return Ref.set(acked, true);
        if (Option.contains(type, pongType))
          return Effect.flatMap(Ref.getAndSet(pong, Option.none()), (waiting) =>
            Option.isSome(waiting) ? Deferred.succeed(waiting.value, undefined) : Effect.void,
          );
        if (Option.isSome(frame) && frame.value.error !== undefined)
          return Ref.set(lastError, frame);
        return Option.isSome(value) ? options.consumer.receive(value.value) : Effect.void;
      });

    const handshake = Effect.gen(function* () {
      const pull = yield* Socket.readerString(socket);
      yield* writer.write(authFrame(options.token));
      while (!(yield* Ref.get(acked))) yield* Effect.flatMap(pull, handle);
      return pull;
    }).pipe(
      Effect.timeoutOrElse({
        duration: parameters.connectLimit,
        orElse: () => Effect.fail(new Dropped()),
      }),
    );

    const pinger = Effect.forever(
      Effect.gen(function* () {
        yield* Effect.sleep(parameters.pingInterval);
        const answered = yield* Deferred.make<void>();
        yield* Ref.set(pong, Option.some(answered));
        yield* writer.write(pingFrame);
        yield* Deferred.await(answered).pipe(
          Effect.timeoutOrElse({
            duration: parameters.pongLimit,
            orElse: () => Effect.fail(new Dropped()),
          }),
        );
      }),
    );

    const run = Effect.gen(function* () {
      const pull = yield* handshake;
      yield* options.onAccepted;
      yield* Effect.raceFirst(Effect.forever(Effect.flatMap(pull, handle)), pinger);
    });

    // Decision 20 classifies an end by its last error frame only, so every way the run fails (a close, a socket
    // error, the connect limit, a missing pong) counts as the same drop.
    yield* Effect.ignore(run);
    return { acked: yield* Ref.get(acked), lastError: yield* Ref.get(lastError) };
  }).pipe(Effect.scoped);

export const layer = Layer.effect(
  LiveConnection,
  Effect.gen(function* () {
    const server = yield* Server;
    const credential = yield* Credential;
    const refused = yield* RefusedCredential;
    const identity = yield* ClientIdentity;
    const consumer = yield* LiveUpdates;
    const makeSocket = yield* Socket.WebSocketConstructor;
    const services = yield* Effect.context<ClientServices>();

    const shown = yield* SubscriptionRef.make(Option.none<LiveState>());
    const show = (state: LiveState) => SubscriptionRef.set(shown, Option.some(state));
    const control = yield* Ref.make<Control>({ workspace: Option.none(), stop: Option.none() });
    const runner = yield* FiberHandle.make<void, never>();
    const pauseTimer = yield* FiberHandle.make<void, never>();
    const wake = yield* Ref.make(Option.none<Deferred.Deferred<void>>());
    const lock = yield* Semaphore.make(1);

    // Called only from the runner fiber, as its last step. It needs no lock: `transition` takes the lock and
    // interrupts the runner, and awaits it, before it reads or writes `control`, so the two never interleave.
    const stop = (reason: StopReason) =>
      Effect.gen(function* () {
        yield* Ref.update(control, (c) => ({ ...c, stop: Option.some(reason) }));
        yield* FiberHandle.clear(pauseTimer);
        yield* show({ state: 'stopped', reason });
      });

    // Decision 19: a drop shows "paused" only once the pause delay passes with no `auth_ack`.
    const dropped = FiberHandle.run(
      pauseTimer,
      Effect.andThen(Effect.sleep(parameters.pauseDelay), show({ state: 'paused' })),
      { onlyIfMissing: true },
    );

    const accepted = Effect.andThen(FiberHandle.clear(pauseTimer), show({ state: 'running' }));

    const classifyingRequest = readWorkspaces.pipe(
      Effect.provideContext(services),
      Effect.match({
        onSuccess: () => Option.none<StopReason>(),
        onFailure: (error) => stopFromFailure(error.failure),
      }),
    );

    // Waits out the back-off, or less when the user asks to reconnect now.
    const waitToReconnect = (delay: Duration.Duration) =>
      Effect.gen(function* () {
        const now = yield* Deferred.make<void>();
        yield* Ref.set(wake, Option.some(now));
        yield* Effect.raceFirst(Effect.sleep(delay), Deferred.await(now));
      }).pipe(Effect.ensuring(Ref.set(wake, Option.none())));

    const supervise = (workspaceId: string) =>
      Effect.gen(function* () {
        let attempt = 0;
        let endsBeforeAck = 0;
        while (true) {
          const sentUnder = yield* credential.current;
          if (Option.isNone(sentUnder)) {
            // Signalled before the stop, so an interruption after the stop cannot lose the prompt.
            yield* refused.signal(sentUnder);
            return yield* stop('signed-out');
          }
          const session = yield* server.current;
          const end = yield* connectOnce({
            url: dialUrl(session.url, workspaceId, identity),
            token: sentUnder.value,
            consumer,
            onAccepted: accepted,
          }).pipe(Effect.provideService(Socket.WebSocketConstructor, makeSocket));
          if (end.acked) {
            attempt = 0;
            endsBeforeAck = 0;
          } else endsBeforeAck += 1;
          const reason = classifyEnd(end.lastError);
          if (Option.isSome(reason)) {
            if (reason.value === 'signed-out') yield* refused.signal(sentUnder);
            return yield* stop(reason.value);
          }
          yield* dropped;
          if (endsBeforeAck > 0 && endsBeforeAck % parameters.classifyEvery === 0) {
            // The workspace list signals a refused credential itself.
            const found = yield* classifyingRequest;
            if (Option.isSome(found)) return yield* stop(found.value);
          }
          const jitter = yield* Random.nextBetween(parameters.jitter.min, parameters.jitter.max);
          yield* waitToReconnect(backoffDelay(attempt, jitter));
          attempt += 1;
        }
      });

    // Every change of what the connection should do: the old connection is closed, and awaited, before the next
    // dial, so two sockets are never open and no frame from the old one reaches the consumer (FR-052).
    const transition = (update: (c: Control) => Control) =>
      lock.withPermit(
        Effect.gen(function* () {
          yield* FiberHandle.clear(runner);
          yield* FiberHandle.clear(pauseTimer);
          const next = yield* Ref.updateAndGet(control, update);
          if (Option.isNone(next.workspace))
            return yield* SubscriptionRef.set(shown, Option.none());
          if (Option.isSome(next.stop))
            return yield* show({ state: 'stopped', reason: next.stop.value });
          yield* show({ state: 'connecting' });
          yield* FiberHandle.run(runner, supervise(next.workspace.value));
        }),
      );

    const endStop =
      (event: StopEnd) =>
      (stopped: Option.Option<StopReason>): Option.Option<StopReason> =>
        Option.filter(stopped, (reason) => !stopEndsOn[reason].has(event));

    // A change of server closes the connection and ends every stop; it dials again once a workspace of the new
    // server is chosen (FR-082).
    yield* Effect.forkScoped(
      Stream.runForEach(Stream.drop(server.sessions, 1), () =>
        transition(() => ({ workspace: Option.none(), stop: Option.none() })),
      ),
    );

    return LiveConnection.of({
      shown: SubscriptionRef.get(shown),
      changes: SubscriptionRef.changes(shown),
      open: (workspaceId) =>
        transition((c) => ({
          workspace: Option.some(workspaceId),
          stop: endStop('workspace-chosen')(c.stop),
        })),
      close: transition((c) => ({ ...c, workspace: Option.none() })),
      signedIn: transition((c) => ({ ...c, stop: endStop('sign-in')(c.stop) })),
      reconnectNow: Effect.gen(function* () {
        const state = yield* SubscriptionRef.get(shown);
        if (!Option.exists(state, (s) => s.state === 'paused')) return;
        const waiting = yield* Ref.get(wake);
        if (Option.isSome(waiting)) yield* Deferred.succeed(waiting.value, undefined);
      }),
    });
  }),
);
