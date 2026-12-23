import {
  Clock,
  Context,
  Data,
  DateTime,
  Deferred,
  Duration,
  Effect,
  Exit,
  FiberHandle,
  Layer,
  Option,
  PubSub,
  Random,
  Redacted,
  Ref,
  Semaphore,
  Stream,
  SubscriptionRef,
} from 'effect';
import { Socket } from 'effect/socket';
import type { Activity, Entry } from './activity';
import { CallRecord } from './call';
import { Credential, RefusedCredential } from './credential';
import { accessNotAllowedCode, accountDeletedCode, type Failure } from './failure';
import { decideFrame, type Frame, type FrameDecision } from './live-frame';
import { parameters } from './parameters';
import { runOn, Server, type ServerSession } from './server';
import type { ClientServices } from './services';
import { appMoves, DeviceSignals } from './signals';
import { ClientIdentity } from './transport';
import { readWorkspaces, type WorkspaceId } from './workspaces';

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

/**
 * What the server's last error frame says of an end (decision 20): a reason that stops live updates, or
 * `token-refused`, which is not yet signed out. A request settles that, and its own entry in the record says so.
 */
type ErrorFrameReason = Exclude<StopReason, 'signed-out'> | 'token-refused';

/**
 * Why a connection ended, for its span and the record (decision 14): what the server said, how the connection was
 * lost, or `closed-by-app` when the client closed it itself.
 */
export type LiveEndReason =
  | ErrorFrameReason
  | 'error-frame'
  | 'took-too-long'
  | 'no-pong'
  | 'send-failed'
  | 'closed'
  | 'unreachable'
  | 'closed-by-app';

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

/**
 * What the connection should do: the workspace to hold it for, the stop that keeps it closed, and whether the
 * client closed it in the background, which only a return to the foreground reopens (decision 23). With it, what has
 * happened since that workspace was opened.
 */
interface Control {
  readonly workspace: Option.Option<WorkspaceId>;
  readonly stop: Option.Option<StopReason>;
  readonly closedInBackground: boolean;
  /** The workspace was dialled before, so the next acceptance follows a gap. */
  readonly dialled: boolean;
  /**
   * The record already holds the end that began the current outage. Until a dial is accepted, the ends and requests
   * that follow are counted on that entry, so a server that stays away cannot push the rest out (decision 14).
   */
  readonly outageRecorded: boolean;
}

/** A connection the server accepted, as the rest of the client may touch it. */
interface Link {
  /** Stops the regular pings (decision 23). */
  readonly pause: Effect.Effect<void>;
  /**
   * Pings at once (decision 21): true on the `pong`, after which the regular pings resume; false when none arrives
   * within PAR-007 or the ping cannot be sent, which drops the connection. Either one on a return to the foreground
   * ends the connection with `redialAtOnce` (decision 23).
   */
  readonly probe: (onReturn: boolean) => Effect.Effect<boolean>;
}

/** @server since Multica v0.1.28 */
const invalidTokenFrame = 'invalid token';
/** @server since Multica v0.1.28 */
const invalidClaimsFrame = 'invalid claims';
/** @server since Multica v0.1.28 */
const notMemberFrame = 'not a member of this workspace';
/** @server since Multica v0.4.27 */
const accountDisabledFrame = 'account disabled';

/**
 * Decision 20: what the last error frame says, or none when the end pauses and reconnects. A frame with a `code`
 * is recognised by its code before its sentence; `membership lookup failed` (since Multica v0.6.3),
 * `failed to verify account access` (since Multica v0.14.0), `auth timeout or read error` and
 * `expected auth message as first frame` (since Multica v0.1.28) reconnect like any reason the app does not know.
 */
const classifyEnd = (lastErrorFrame: Option.Option<Frame>): Option.Option<ErrorFrameReason> =>
  Option.flatMap(lastErrorFrame, (frame): Option.Option<ErrorFrameReason> => {
    if (frame.code === accountDeletedCode) return Option.some('account-deleted');
    if (frame.code === accessNotAllowedCode) return Option.some('not-allowed-on-server');
    switch (frame.error) {
      case invalidTokenFrame:
      case invalidClaimsFrame:
        return Option.some('token-refused');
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
 * The app supplies the consumer; without one, frames are dropped.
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
    /**
     * One element each time the server accepts a connection for the open workspace after an earlier dial for it, so
     * events may have been missed. The first dial for a newly opened workspace gives none.
     */
    readonly resumed: Stream.Stream<void>;
    /** The user chose a workspace, the same one included: close any connection and dial for it. */
    readonly open: (workspaceId: WorkspaceId) => Effect.Effect<void>;
    /** No workspace is open: close the connection. */
    readonly close: Effect.Effect<void>;
    /** The user signed in again. */
    readonly signedIn: Effect.Effect<void>;
    /** "Reconnect now" (FR-053): dials at once while paused and waiting; does nothing otherwise. */
    readonly reconnectNow: Effect.Effect<void>;
  }
>()('client/LiveConnection') {}

/** The client gave up on a connection: no `auth_ack` within the connect limit, or no `pong`. */
class Dropped extends Data.TaggedError('Dropped')<{
  readonly why: 'took-too-long' | 'no-pong';
}> {}

/** What the supervisor reads from a connection that ended. */
interface End {
  readonly acked: boolean;
  readonly lastError: Option.Option<Frame>;
  readonly reason: LiveEndReason;
  /** The ping on a return got no `pong` or could not be sent: dial at once and stay connecting (decision 23). */
  readonly redialAtOnce: boolean;
}

/** Fails the `live.connection` span, so a trace shows the end as a failure; the supervisor gets its `end`. */
class ConnectionEnded extends Data.TaggedError('ConnectionEnded')<{ readonly end: End }> {}

/**
 * Why a connection ended, for its span and the record; decision 20 classifies by the error frame alone. The server's
 * sentence is never recorded: a frame the app does not know is `error-frame`.
 */
const endReason = (
  error: Dropped | Socket.SocketError,
  lastError: Option.Option<Frame>,
): LiveEndReason => {
  if (Option.isSome(lastError))
    return Option.getOrElse(classifyEnd(lastError), () => 'error-frame' as const);
  if (error._tag === 'Dropped') return error.why;
  if (error.reason._tag === 'SocketWriteError') return 'send-failed';
  if (error.reason._tag !== 'SocketOpenError') return 'closed';
  return error.reason.kind === 'Timeout' ? 'took-too-long' : 'unreachable';
};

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

const dialUrl = (
  serverUrl: string,
  workspaceId: WorkspaceId,
  identity: ClientIdentity['Service'],
) => {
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

/** One dial, to its end: whether the server accepted it, and the last error frame received before the end. */
const connectOnce = (options: {
  readonly url: string;
  readonly token: Redacted.Redacted<string>;
  readonly consumer: (typeof LiveUpdates)['Service'];
  /** Runs once, when `auth_ack` arrives. */
  readonly onAccepted: Effect.Effect<void>;
  /** Holds the connection while the server accepts it. */
  readonly link: Ref.Ref<Option.Option<Link>>;
  /** Whether the app is in the foreground, where the regular pings run (decision 22). */
  readonly inForeground: Effect.Effect<boolean>;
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

    const apply = (decision: FrameDecision): Effect.Effect<void> => {
      switch (decision._tag) {
        case 'Accepted':
          return Ref.set(acked, true);
        case 'Pong':
          return Effect.flatMap(Ref.getAndSet(pong, Option.none()), (waiting) =>
            Option.isSome(waiting)
              ? Effect.asVoid(Deferred.succeed(waiting.value, undefined))
              : Effect.void,
          );
        case 'Error':
          return Ref.set(lastError, Option.some(decision.frame));
        case 'Forward':
          return options.consumer.receive(decision.value);
        case 'Ignore':
          return Effect.void;
      }
    };
    // Every frame of a batch, in order.
    const handle = (texts: ReadonlyArray<string>) =>
      Effect.forEach(texts, (text) => apply(decideFrame(text)));

    const handshake = Effect.gen(function* () {
      const pull = yield* Socket.readerString(socket);
      yield* writer.write(authFrame(options.token));
      while (!(yield* Ref.get(acked))) yield* Effect.flatMap(pull, handle);
      return pull;
    }).pipe(
      Effect.timeoutOrElse({
        duration: parameters.connectLimit,
        orElse: () => Effect.fail(new Dropped({ why: 'took-too-long' })),
      }),
    );

    // A ping that fails drops the connection, whichever ping it was, and says whether it was sent.
    const dead = yield* Deferred.make<never, Dropped | Socket.SocketError>();
    const failedOnReturn = yield* Ref.make(false);
    const probe = (onReturn: boolean) =>
      Effect.gen(function* () {
        const answered = yield* Deferred.make<void>();
        yield* Ref.set(pong, Option.some(answered));
        yield* writer.write(pingFrame);
        yield* Deferred.await(answered).pipe(
          Effect.timeoutOrElse({
            duration: parameters.pongLimit,
            orElse: () => Effect.fail(new Dropped({ why: 'no-pong' })),
          }),
        );
      }).pipe(
        Effect.as(true),
        Effect.catch((error) =>
          Ref.set(failedOnReturn, onReturn).pipe(
            Effect.andThen(Deferred.fail(dead, error)),
            Effect.as(false),
          ),
        ),
      );

    const pings = yield* FiberHandle.make<void, never>();
    const pingRegularly = FiberHandle.run(
      pings,
      Effect.forever(
        Effect.andThen(
          Effect.sleep(parameters.pingInterval),
          // A failed ping has already failed `dead`, which ends the run, so the loop only has to stop.
          Effect.flatMap(probe(false), (answered) => (answered ? Effect.void : Effect.never)),
        ),
      ),
    );
    const link: Link = {
      pause: FiberHandle.clear(pings),
      probe: (onReturn) =>
        Effect.gen(function* () {
          yield* FiberHandle.clear(pings);
          const answered = yield* probe(onReturn);
          if (answered) yield* pingRegularly;
          return answered;
        }),
    };

    const run = Effect.gen(function* () {
      const pull = yield* handshake;
      if (yield* options.inForeground) yield* pingRegularly;
      yield* Ref.set(options.link, Option.some(link));
      yield* options.onAccepted;
      return yield* Effect.raceFirst(
        Effect.forever(Effect.flatMap(pull, handle)),
        Deferred.await(dead),
      );
    });

    // Decision 20 classifies an end by its last error frame only, so every way the run fails (a close, a socket
    // error, the connect limit, a failed ping) counts as the same drop.
    const error = yield* Effect.flip(run).pipe(
      Effect.ensuring(Ref.set(options.link, Option.none())),
    );
    const lastFrame = yield* Ref.get(lastError);
    const end: End = {
      acked: yield* Ref.get(acked),
      lastError: lastFrame,
      reason: endReason(error, lastFrame),
      redialAtOnce: yield* Ref.get(failedOnReturn),
    };
    yield* Effect.annotateCurrentSpan({
      'live.accepted': end.acked,
      'live.end': end.reason,
      'live.redial-at-once': end.redialAtOnce,
    });
    return end;
  }).pipe(
    Effect.scoped,
    Effect.flatMap((end) => Effect.fail(new ConnectionEnded({ end }))),
    Effect.withSpan('live.connection'),
    Effect.catch(({ end }) => Effect.succeed(end)),
  );

export const layer = Layer.effect(
  LiveConnection,
  Effect.gen(function* () {
    const server = yield* Server;
    const credential = yield* Credential;
    const refused = yield* RefusedCredential;
    const identity = yield* ClientIdentity;
    const consumer = yield* LiveUpdates;
    const makeSocket = yield* Socket.WebSocketConstructor;
    const signals = yield* DeviceSignals;
    const services = yield* Effect.context<ClientServices>();

    const shown = yield* SubscriptionRef.make(Option.none<LiveState>());
    const show = (state: LiveState) => SubscriptionRef.set(shown, Option.some(state));
    const control = yield* Ref.make<Control>({
      workspace: Option.none(),
      stop: Option.none(),
      closedInBackground: false,
      dialled: false,
      outageRecorded: false,
    });
    const runner = yield* FiberHandle.make<void, never>();
    const pauseTimer = yield* FiberHandle.make<void, never>();
    const wake = yield* Ref.make(Option.none<Deferred.Deferred<void>>());
    const lock = yield* Semaphore.make(1);
    const link = yield* Ref.make(Option.none<Link>());
    const foreground = yield* Ref.make(true);
    const backgroundAt = yield* Ref.make(0);
    const graceTimer = yield* FiberHandle.make<void, never>();
    const probing = yield* FiberHandle.make<void, never>();
    const resumed = yield* PubSub.unbounded<void>();

    const add = (activity: Activity, reason: LiveEndReason) =>
      Effect.flatMap(DateTime.now, (at) =>
        activity.add({ _tag: 'LiveConnectionEnded', at, reason, redials: 0, checks: 0 }),
      );

    const ended = (activity: Activity, reason: LiveEndReason) =>
      Effect.flatMap(
        Ref.getAndUpdate(control, (c) => ({ ...c, outageRecorded: true })),
        ({ outageRecorded }) => (outageRecorded ? activity.countRedial : add(activity, reason)),
      );

    // A dial the app cuts short during an outage tells nothing new.
    const closedByApp = (activity: Activity) =>
      Effect.flatMap(Ref.get(control), ({ outageRecorded }) =>
        outageRecorded ? Effect.void : add(activity, 'closed-by-app'),
      );

    // Called only from the runner fiber, as its last step. It needs no lock: `transition` takes the lock and
    // interrupts the runner, and awaits it, before it reads or writes `control`, so the two never interleave.
    const stop = (reason: StopReason) =>
      Effect.gen(function* () {
        yield* Effect.logInfo('live updates stopped:', reason);
        yield* Ref.update(control, (c) => ({
          ...c,
          stop: Option.some(reason),
          outageRecorded: false,
        }));
        yield* FiberHandle.clear(pauseTimer);
        yield* show({ state: 'stopped', reason });
      });

    // Decision 19: a drop shows "paused" only once the pause delay passes with no `auth_ack`.
    const dropped = FiberHandle.run(
      pauseTimer,
      Effect.andThen(Effect.sleep(parameters.pauseDelay), show({ state: 'paused' })),
      { onlyIfMissing: true },
    );

    const accepted = Effect.gen(function* () {
      yield* Ref.update(control, (c) => ({ ...c, outageRecorded: false }));
      yield* FiberHandle.clear(pauseTimer);
      yield* show({ state: 'running' });
    });

    // Asks why the connection keeps failing. The request is counted on the outage's entry, unless its answer stops
    // live updates: then it is what the person needs to see, and has its own.
    const classifyingRequest = (session: ServerSession) =>
      Effect.gen(function* () {
        const asked = yield* Ref.make(Option.none<Entry>());
        return yield* readWorkspaces.pipe(
          Effect.provideService(CallRecord, () => ({
            add: (entry) => Ref.set(asked, Option.some(entry)),
          })),
          Effect.provideContext(services),
          Effect.match({
            onSuccess: () => Option.none<StopReason>(),
            onFailure: (error) => stopFromFailure(error.failure),
          }),
          Effect.onExit((exit) =>
            Effect.flatMap(
              Ref.get(asked),
              Option.match({
                onNone: () => Effect.void,
                onSome: (entry) =>
                  Exit.isSuccess(exit) && Option.isSome(exit.value)
                    ? session.activity.add(entry)
                    : session.activity.countCheck(entry),
              }),
            ),
          ),
        );
      });

    // Ends the back-off wait at once, if the client is waiting; a dial in flight is left alone (decision 21).
    const wakeNow = Effect.flatMap(Ref.get(wake), (waiting) =>
      Option.isSome(waiting) ? Deferred.succeed(waiting.value, undefined) : Effect.void,
    );

    // Waits out the back-off, or less when the user asks to reconnect now.
    const waitToReconnect = (delay: Duration.Duration) =>
      Effect.gen(function* () {
        const now = yield* Deferred.make<void>();
        yield* Ref.set(wake, Option.some(now));
        yield* Effect.raceFirst(Effect.sleep(delay), Deferred.await(now));
      }).pipe(Effect.ensuring(Ref.set(wake, Option.none())));

    const supervise = (workspaceId: WorkspaceId) =>
      Effect.gen(function* () {
        let attempt = 0;
        let endsBeforeAck = 0;
        while (true) {
          const read = yield* Effect.option(credential.current);
          // A credential the phone cannot read is kept; the connection waits and reads it again (adr-014 decision 1).
          if (Option.isNone(read)) {
            yield* Effect.sleep(parameters.backoff.first);
            continue;
          }
          const sentUnder = read.value;
          if (Option.isNone(sentUnder)) {
            // Signalled before the stop, so an interruption after the stop cannot lose the prompt.
            yield* refused.signal(sentUnder);
            return yield* stop('signed-out');
          }
          // Dialled on the session the credential belongs to; a change of server closes the connection with it.
          const { secret, server: session } = sentUnder.value;
          const { dialled } = yield* Ref.getAndUpdate(control, (c) => ({ ...c, dialled: true }));
          const connection = connectOnce({
            url: dialUrl(session.url, workspaceId, identity),
            token: secret,
            consumer,
            onAccepted: dialled
              ? Effect.andThen(accepted, PubSub.publish(resumed, undefined))
              : accepted,
            link,
            inForeground: Ref.get(foreground),
          }).pipe(
            Effect.provideService(Socket.WebSocketConstructor, makeSocket),
            Effect.onInterrupt(() => closedByApp(session.activity)),
          );
          const end = yield* runOn(session, connection);
          if (end.acked) {
            attempt = 0;
            endsBeforeAck = 0;
          } else endsBeforeAck += 1;
          const reason = classifyEnd(end.lastError);
          if (Option.isSome(reason) && reason.value !== 'token-refused') {
            // It comes once and says why, so it has its own entry even during an outage.
            yield* add(session.activity, reason.value);
            return yield* stop(reason.value);
          }
          yield* ended(session.activity, end.reason);
          if (end.redialAtOnce) continue;
          yield* dropped;
          // A server that cannot look a token up, as when its database is down, refuses it in the words of an invalid
          // one. A request gets a 503 then, so it settles whether the person is signed out (decision 20).
          const tokenRefused = Option.isSome(reason);
          if (
            tokenRefused ||
            (endsBeforeAck > 0 && endsBeforeAck % parameters.classifyEvery === 0)
          ) {
            // The workspace list signals a refused credential itself.
            const found = yield* classifyingRequest(session);
            if (Option.isSome(found)) return yield* stop(found.value);
          }
          const jitter = yield* Random.nextBetween(parameters.jitter.min, parameters.jitter.max);
          yield* waitToReconnect(backoffDelay(attempt, jitter)).pipe(
            Effect.withSpan('live.back-off', { attributes: { 'live.attempt': attempt } }),
          );
          attempt += 1;
        }
      });

    // Every change of what the connection should do: the old connection is closed, and awaited, before the next
    // dial, so two sockets are never open and no frame from the old one reaches the consumer (FR-052).
    // Runs only under the lock.
    const change = (update: (c: Control) => Control) =>
      Effect.gen(function* () {
        yield* FiberHandle.clear(probing);
        yield* FiberHandle.clear(runner);
        yield* FiberHandle.clear(pauseTimer);
        const next = yield* Ref.updateAndGet(control, update);
        if (Option.isNone(next.workspace)) return yield* SubscriptionRef.set(shown, Option.none());
        if (Option.isSome(next.stop))
          return yield* show({ state: 'stopped', reason: next.stop.value });
        // Closed in the background: the return to the foreground dials.
        if (next.closedInBackground) return;
        yield* show({ state: 'connecting' });
        yield* FiberHandle.run(runner, supervise(next.workspace.value));
      });

    const transition = (name: string, update: (c: Control) => Control) =>
      lock.withPermit(change(update)).pipe(Effect.withSpan(`live.${name}`));

    // Whether a signal may act: a workspace is open, live updates are not stopped, and the connection was not
    // closed in the background (decision 21).
    const live = Effect.map(
      Ref.get(control),
      (c) => Option.isSome(c.workspace) && Option.isNone(c.stop) && !c.closedInBackground,
    );

    // Decision 21: a network change pings a connection that looks open, and dials one that is down. The pings
    // stop in the background (decision 23), so a change there waits for the return.
    const networkChanged = lock.withPermit(
      Effect.gen(function* () {
        if (!(yield* Ref.get(foreground)) || !(yield* live)) return;
        const open = yield* Ref.get(link);
        if (Option.isNone(open)) return yield* wakeNow;
        // A burst of changes sends one ping.
        yield* FiberHandle.run(probing, Effect.asVoid(open.value.probe(false)), {
          onlyIfMissing: true,
        });
      }),
    );

    // Decision 23: record the time, stop the pings and start the grace timer.
    const wentToBackground = lock.withPermit(
      Effect.gen(function* () {
        yield* Ref.set(foreground, false);
        yield* Ref.set(backgroundAt, yield* Clock.currentTimeMillis);
        yield* FiberHandle.clear(probing);
        const open = yield* Ref.get(link);
        if (Option.isSome(open)) yield* open.value.pause;
        yield* FiberHandle.run(
          graceTimer,
          Effect.andThen(
            Effect.sleep(parameters.gracePeriod),
            transition('closed-in-background', (c) => ({ ...c, closedInBackground: true })),
          ),
        );
      }),
    );

    // Decision 23: on a return the wall clock decides, not the timer, and the state is connecting until the
    // server accepts the connection, by `auth_ack` or by the `pong` to the immediate ping.
    const returned = lock.withPermit(
      Effect.gen(function* () {
        yield* Ref.set(foreground, true);
        yield* FiberHandle.clear(graceTimer);
        const timeAway = Duration.millis(
          (yield* Clock.currentTimeMillis) - (yield* Ref.get(backgroundAt)),
        );
        const c = yield* Ref.get(control);
        // A stop outlives the background (SC-010): `change` dials nothing while stopped. Otherwise the old socket
        // is closed, and awaited, before the dial, so none of its frames reaches the consumer.
        if (
          Option.isNone(c.workspace) ||
          Option.isSome(c.stop) ||
          c.closedInBackground ||
          Duration.isGreaterThanOrEqualTo(timeAway, parameters.gracePeriod)
        )
          return yield* change((previous) => ({ ...previous, closedInBackground: false }));
        yield* FiberHandle.clear(pauseTimer);
        yield* show({ state: 'connecting' });
        const open = yield* Ref.get(link);
        if (Option.isNone(open)) return yield* wakeNow;
        const probe = open.value.probe(true);
        yield* FiberHandle.run(
          probing,
          Effect.flatMap(probe, (answered) => (answered ? accepted : Effect.void)),
        );
      }),
    );

    yield* Effect.forkScoped(
      Stream.runForEach(signals.networkChanges, () =>
        Effect.withSpan(networkChanged, 'live.network-changed'),
      ),
    );
    yield* Effect.forkScoped(
      Stream.runForEach(appMoves(signals.appPhases), (move) =>
        move === 'return'
          ? Effect.withSpan(returned, 'live.return')
          : Effect.withSpan(wentToBackground, 'live.background'),
      ),
    );

    const endStop =
      (event: StopEnd) =>
      (stopped: Option.Option<StopReason>): Option.Option<StopReason> =>
        Option.filter(stopped, (reason) => !stopEndsOn[reason].has(event));

    // A change of server closes the connection and ends every stop; it dials again once a workspace of the new
    // server is chosen (FR-082).
    yield* Effect.forkScoped(
      Stream.runForEach(Stream.drop(server.sessions, 1), () =>
        transition('server-changed', (c) => ({
          ...c,
          workspace: Option.none(),
          stop: Option.none(),
        })),
      ),
    );

    return LiveConnection.of({
      shown: SubscriptionRef.get(shown),
      changes: SubscriptionRef.changes(shown),
      resumed: Stream.fromPubSub(resumed),
      open: (workspaceId) =>
        transition('open', (c) => ({
          ...c,
          workspace: Option.some(workspaceId),
          stop: endStop('workspace-chosen')(c.stop),
          // Opened again for the same workspace, the next acceptance still follows a gap.
          dialled: c.dialled && Option.contains(c.workspace, workspaceId),
          outageRecorded: false,
        })),
      close: transition('close', (c) => ({ ...c, workspace: Option.none() })),
      signedIn: transition('signed-in', (c) => ({ ...c, stop: endStop('sign-in')(c.stop) })),
      reconnectNow: Effect.gen(function* () {
        const state = yield* SubscriptionRef.get(shown);
        if (!Option.exists(state, (s) => s.state === 'paused')) return;
        yield* wakeNow;
      }),
    });
  }),
);
