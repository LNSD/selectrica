/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import {
  Clock,
  Context,
  Duration,
  Effect,
  Fiber,
  Layer,
  Option,
  Random,
  Redacted,
  Ref,
  Stream,
} from 'effect';
import { TestClock } from 'effect/testing';
import {
  backoffDelay,
  LiveConnection,
  type LiveState,
  LiveUpdates,
  layer as liveLayer,
} from './live';
import type { StopReason } from './live-end';
import { parameters } from './parameters';
import { Server } from './server';
import { fakeSignals } from './test-signals';
import { fakeSockets } from './test-socket';
import {
  type Answer,
  clientLayer,
  credentialFrom,
  json,
  recordedRefusals,
  testServerUrl,
  testToken,
  transportFailure,
} from './test-transport';
import { ClientIdentity } from './transport';
import { readWorkspaces, WorkspaceId } from './workspaces';

// Lets every fiber that is ready run, with no time passing.
const settle = Effect.gen(function* () {
  for (let i = 0; i < 50; i++) yield* Effect.yieldNow;
});

const advance = (duration: Duration.Input) => Effect.andThen(TestClock.adjust(duration), settle);

// Jitter at its lowest (0.8) or highest (1.2) end, for timing tests that need an exact delay.
const jitterAt = (end: 'low' | 'high') =>
  Effect.provideService(Random.Random, {
    nextIntUnsafe: () => 0,
    nextDoubleUnsafe: () => (end === 'low' ? 0 : 0.999999999),
  });

type StoredToken = Effect.Effect<Option.Option<Redacted.Redacted<string>>>;

/** The server refusing the credential, as it answers a request sent under one it does not accept. */
const refusing: Answer = () => json(401, { error: 'invalid token' });

/** The live connection over fake sockets, with a test server answering the classifying request. */
const setup = (
  answer: Answer = () => json(200, []),
  {
    url = testServerUrl,
    readToken = (stored) => stored,
  }: {
    readonly url?: string;
    /** How the phone reads the stored token; a test may hold the read. */
    readonly readToken?: (stored: StoredToken) => StoredToken;
  } = {},
) =>
  Effect.gen(function* () {
    // The credential the client reads; a test may take it away.
    const token = yield* Ref.make(Option.some(Redacted.make(testToken)));
    const sockets = fakeSockets();
    const signals = yield* fakeSignals;
    const received: Array<unknown> = [];
    const refusals = yield* Ref.make<ReadonlyArray<Option.Option<string>>>([]);
    const requests = yield* Ref.make(0);
    const client = clientLayer(
      (request) => {
        Effect.runSync(Ref.update(requests, (n) => n + 1));
        return answer(request);
      },
      {
        url,
        refused: recordedRefusals(refusals),
        credential: credentialFrom(readToken(Ref.get(token))),
      },
    );
    const services = Layer.mergeAll(
      client,
      sockets.layer,
      signals.layer,
      Layer.succeed(ClientIdentity, { version: '1.2.3', os: 'android' }),
      Layer.succeed(LiveUpdates, {
        receive: (frame) => Effect.sync(() => received.push(frame)),
      }),
    );
    // The wall clock runs ahead of the test clock by `suspended`: time that passes while no timer runs, as when
    // the system suspends the app in the background (HYP-010).
    const testClock = yield* Clock.Clock;
    let suspended = 0;
    const wallClock: Clock.Clock = {
      currentTimeMillisUnsafe: () => testClock.currentTimeMillisUnsafe() + suspended,
      currentTimeMillis: Effect.map(testClock.currentTimeMillis, (ms) => ms + suspended),
      currentTimeNanosUnsafe: () =>
        testClock.currentTimeNanosUnsafe() + BigInt(suspended) * 1_000_000n,
      currentTimeNanos: Effect.map(
        testClock.currentTimeNanos,
        (ns) => ns + BigInt(suspended) * 1_000_000n,
      ),
      monotonicTimeNanosUnsafe: () => testClock.monotonicTimeNanosUnsafe(),
      monotonicTimeNanos: testClock.monotonicTimeNanos,
      sleep: (duration) => testClock.sleep(duration),
    };
    const context = yield* Layer.build(Layer.provideMerge(liveLayer, services)).pipe(
      Effect.provideService(Clock.Clock, wallClock),
    );
    const connection = Context.get(context, LiveConnection);
    // Run in the client's services, as the app runs them, so what they do is recorded for a failing test.
    const live = {
      ...connection,
      open: (workspaceId: string) =>
        Effect.provideContext(connection.open(WorkspaceId.make(workspaceId)), context),
      close: Effect.provideContext(connection.close, context),
      signedIn: Effect.provideContext(connection.signedIn, context),
    };
    const server = Context.get(context, Server);
    const seen: Array<Option.Option<LiveState>> = [];
    yield* Effect.forkScoped(
      Stream.runForEach(live.changes, (s) => Effect.sync(() => seen.push(s))),
    );
    const state = Effect.map(live.shown, Option.getOrUndefined);
    // Opens the workspace and lets the server accept the upgrade.
    const dial = (workspaceId = 'ws-1') =>
      Effect.gen(function* () {
        yield* live.open(workspaceId);
        yield* settle;
        sockets.last().open();
        yield* settle;
      });
    const accept = Effect.gen(function* () {
      sockets.last().receive({ type: 'auth_ack' });
      yield* settle;
    });
    const endWith = (frame?: unknown) =>
      Effect.gen(function* () {
        const socket = sockets.last();
        if (frame !== undefined) socket.receive(frame);
        socket.drop();
        yield* settle;
      });
    return {
      live,
      server,
      sockets,
      signals,
      received,
      seen,
      state,
      dial,
      accept,
      endWith,
      refusals: Effect.map(Ref.get(refusals), (all) => all.length),
      signOut: Ref.set(token, Option.none()),
      /** Lets wall-clock time pass with no timer firing. */
      suspend: (duration: Duration.Input) =>
        Effect.sync(() => {
          suspended += Duration.toMillis(Duration.fromInputUnsafe(duration));
        }),
      requests: Ref.get(requests),
      context,
    };
  });

// Waits, in steps, until the client dials again.
const nextDial = (t: { readonly sockets: ReturnType<typeof fakeSockets> }) =>
  Effect.gen(function* () {
    const before = t.sockets.all.length;
    while (t.sockets.all.length === before) yield* advance(Duration.millis(100));
  });

const stopped = (reason: StopReason): LiveState => ({ state: 'stopped', reason });

describe('a saved server address the app may not send to', () => {
  it.effect('gets no dial and no token, and live updates say why they stopped', () =>
    Effect.gen(function* () {
      const t = yield* setup(undefined, { url: 'http://010.0.0.1' });

      yield* t.live.open('ws-1');
      yield* advance('1 minute');

      expect(yield* t.state).toEqual(stopped('address-not-allowed'));
      expect(t.sockets.all).toHaveLength(0);
      expect(yield* t.requests).toBe(0);
    }),
  );
});

describe('the live connection', () => {
  it.effect('dials /ws by workspace identifier and authenticates with the first frame', () =>
    Effect.gen(function* () {
      const t = yield* setup();
      yield* t.dial('ws-1');
      const url = new URL(t.sockets.last().url);
      expect(`${url.protocol}//${url.host}${url.pathname}`).toBe(
        `${testServerUrl.replace('https', 'wss')}/ws`,
      );
      expect(Object.fromEntries(url.searchParams)).toEqual({
        workspace_id: 'ws-1',
        client_platform: 'mobile',
        client_version: '1.2.3',
        client_os: 'android',
      });
      expect(t.sockets.last().sent.map((s) => JSON.parse(s))).toEqual([
        { type: 'auth', payload: { token: testToken } },
      ]);
    }).pipe(Effect.scoped),
  );

  it.effect('is running only after auth_ack', () =>
    Effect.gen(function* () {
      const t = yield* setup();
      yield* t.dial();
      expect(yield* t.state).toEqual({ state: 'connecting' });
      yield* t.accept;
      expect(yield* t.state).toEqual({ state: 'running' });
    }).pipe(Effect.scoped),
  );

  it.effect('counts a dial that never completes as a drop at the connect limit', () =>
    Effect.gen(function* () {
      const t = yield* setup();
      yield* t.live.open('ws-1');
      yield* settle;
      yield* advance(Duration.subtract(parameters.connectLimit, Duration.millis(1)));
      expect(t.sockets.all.length).toBe(1);
      expect(t.sockets.last().readyState).toBe(0);
      yield* advance(Duration.millis(1));
      expect(t.sockets.last().readyState).toBe(3);
      yield* advance(parameters.pauseDelay);
      expect(yield* t.state).toEqual({ state: 'paused' });
    }).pipe(jitterAt('low'), Effect.scoped),
  );

  it.effect('counts an upgrade with no auth_ack as a drop at the connect limit', () =>
    Effect.gen(function* () {
      const t = yield* setup();
      yield* t.dial();
      yield* advance(parameters.connectLimit);
      expect(t.sockets.last().readyState).toBe(3);
    }).pipe(jitterAt('low'), Effect.scoped),
  );

  describe('classifies an end by the last error frame (decision 20)', () => {
    it.effect('a frame that says why: stopped, and no reconnect', () =>
      Effect.gen(function* () {
        const t = yield* setup();
        yield* t.dial();
        yield* t.endWith({ error: 'account disabled' });
        expect(yield* t.state).toEqual(stopped('account-disabled'));
        yield* advance(Duration.minutes(5));
        expect(t.sockets.all.length).toBe(1);
        expect(yield* t.state).toEqual(stopped('account-disabled'));
        // Only a refused credential asks the user to sign in again.
        expect(yield* t.refusals).toBe(0);
      }).pipe(Effect.scoped),
    );

    it.effect('an unrecognised reason: paused, and it reconnects', () =>
      Effect.gen(function* () {
        const t = yield* setup();
        yield* t.dial();
        yield* t.accept;
        yield* t.endWith({ error: 'something new' });
        yield* advance(parameters.pauseDelay);
        expect(yield* t.state).toEqual({ state: 'paused' });
        yield* advance(Duration.seconds(1.2));
        expect(t.sockets.all.length).toBe(2);
        t.sockets.last().open();
        yield* settle;
        yield* t.accept;
        expect(yield* t.state).toEqual({ state: 'running' });
      }).pipe(jitterAt('high'), Effect.scoped),
    );
  });

  it.effect('adds each end to the record with its reason, and never the server’s sentence', () =>
    Effect.gen(function* () {
      //* Given
      const t = yield* setup();
      yield* t.dial();
      yield* t.accept;

      //* When
      yield* t.endWith({ error: 'a sentence of the server' });
      for (const end of [t.endWith(), t.live.close]) {
        yield* nextDial(t);
        t.sockets.last().open();
        yield* settle;
        yield* t.accept;
        yield* end;
      }

      //* Then
      const { activity } = yield* t.server.current;
      const entries = yield* activity.entries;
      expect(entries).toMatchObject([
        { _tag: 'LiveConnectionEnded', reason: 'closed-by-app' },
        { _tag: 'LiveConnectionEnded', reason: 'closed' },
        { _tag: 'LiveConnectionEnded', reason: 'error-frame' },
      ]);
      expect(JSON.stringify(entries)).not.toContain('a sentence of the server');
    }).pipe(jitterAt('low'), Effect.scoped),
  );

  describe('the record of an outage (decision 14)', () => {
    const recordOf = (t: Effect.Success<ReturnType<typeof setup>>) =>
      Effect.flatMap(t.server.current, ({ activity }) => activity.entries);

    it.effect(
      'keeps the request that first failed while the server is away for thirty minutes',
      () =>
        Effect.gen(function* () {
          //* Given
          let away = false;
          const t = yield* setup((request) => (away ? transportFailure(request) : json(200, [])));
          yield* t.dial();
          yield* t.accept;
          away = true;
          const failing = yield* Effect.forkChild(
            Effect.exit(readWorkspaces.pipe(Effect.provide(t.context))),
          );
          // Its repeats run out before the first ping is due.
          yield* advance(Duration.seconds(10));
          yield* Fiber.join(failing);

          //* When
          yield* t.endWith();
          const until = (yield* Clock.currentTimeMillis) + Duration.toMillis(Duration.minutes(30));
          while ((yield* Clock.currentTimeMillis) < until) {
            const before = t.sockets.all.length;
            while (t.sockets.all.length === before) yield* advance(Duration.seconds(1));
            t.sockets.last().drop();
            yield* settle;
          }

          //* Then
          const dials = t.sockets.all.length - 1;
          // The last check's repeats run out.
          yield* advance(Duration.seconds(10));
          expect(dials).toBeGreaterThan(50);
          expect(yield* recordOf(t)).toMatchObject([
            {
              _tag: 'LiveConnectionEnded',
              reason: 'closed',
              redials: dials,
              checks: Math.floor(dials / parameters.classifyEvery),
            },
            { _tag: 'Request', name: 'load workspaces', end: 'unreachable' },
          ]);
        }).pipe(jitterAt('high'), Effect.scoped),
    );

    it.effect('starts a new entry once a dial was accepted in between', () =>
      Effect.gen(function* () {
        //* Given
        const t = yield* setup();
        yield* t.dial();
        yield* t.accept;
        yield* t.endWith();
        yield* nextDial(t);
        t.sockets.last().drop();
        yield* nextDial(t);
        t.sockets.last().open();
        yield* settle;
        yield* t.accept;

        //* When
        yield* t.endWith();

        //* Then
        expect(yield* recordOf(t)).toMatchObject([{ redials: 0 }, { redials: 1 }]);
      }).pipe(jitterAt('high'), Effect.scoped),
    );

    it.effect('belongs to one workspace: another one starts its own, with no gap to make up', () =>
      Effect.gen(function* () {
        //* Given
        const t = yield* setup();
        let resumed = 0;
        let accepted = 0;
        yield* Effect.forkScoped(
          Stream.runForEach(t.live.accepted, () => Effect.sync(() => (accepted += 1))),
        );
        yield* Effect.forkScoped(
          Stream.runForEach(t.live.resumed, () => Effect.sync(() => (resumed += 1))),
        );
        yield* t.dial('ws-1');
        yield* t.accept;
        yield* t.endWith();

        //* When
        yield* t.dial('ws-2');
        yield* t.endWith();
        yield* t.dial('ws-3');
        yield* t.accept;

        //* Then
        expect(yield* recordOf(t)).toMatchObject([{ redials: 0 }, { redials: 0 }]);
        expect(resumed).toBe(0);
        // `ws-2` was never accepted.
        expect(accepted).toBe(2);
      }).pipe(jitterAt('high'), Effect.scoped),
    );

    it.effect('shows the refused request that signed the person out, not only a count', () =>
      Effect.gen(function* () {
        //* Given
        const t = yield* setup(refusing);
        yield* t.dial();

        //* When
        yield* t.endWith({ error: 'invalid token' });

        //* Then
        expect(yield* recordOf(t)).toMatchObject([
          { _tag: 'Request', end: 'signed-out' },
          { _tag: 'LiveConnectionEnded', reason: 'token-refused', checks: 0 },
        ]);
      }).pipe(Effect.scoped),
    );

    it.effect('shows why live updates stopped when a redial is told', () =>
      Effect.gen(function* () {
        //* Given
        const t = yield* setup();
        yield* t.dial();
        yield* t.accept;
        yield* t.endWith();
        yield* nextDial(t);
        t.sockets.last().open();
        yield* settle;

        //* When
        yield* t.endWith({ error: 'not a member of this workspace' });

        //* Then
        expect(yield* recordOf(t)).toMatchObject([
          { reason: 'not-available-in-workspace' },
          { reason: 'closed', redials: 0 },
        ]);
      }).pipe(jitterAt('high'), Effect.scoped),
    );
  });

  describe('what ends each stop', () => {
    const events = ['sign-in', 'same workspace', 'other workspace', 'server change'] as const;
    type Event = (typeof events)[number];
    const rows: ReadonlyArray<[unknown, StopReason, ReadonlyArray<Event>]> = [
      [{ error: 'invalid token' }, 'signed-out', ['sign-in', 'server change']],
      [
        { error: 'not a member of this workspace' },
        'not-available-in-workspace',
        ['same workspace', 'other workspace', 'server change'],
      ],
      [{ error: 'account disabled' }, 'account-disabled', ['sign-in', 'server change']],
      [{ error: 'x', code: 'account_deleted' }, 'account-deleted', ['sign-in', 'server change']],
      [
        { error: 'x', code: 'access_not_allowed' },
        'not-allowed-on-server',
        ['sign-in', 'server change'],
      ],
    ];

    for (const [frame, reason, endsOn] of rows) {
      for (const event of events) {
        const ends = endsOn.includes(event);
        it.effect(`${reason}: ${event} ${ends ? 'ends it' : 'does not end it'}`, () =>
          Effect.gen(function* () {
            const t = yield* setup(reason === 'signed-out' ? refusing : undefined);
            yield* t.dial('ws-1');
            yield* t.endWith(frame);
            if (event === 'sign-in') yield* t.live.signedIn;
            if (event === 'same workspace') yield* t.live.open('ws-1');
            if (event === 'other workspace') yield* t.live.open('ws-2');
            if (event === 'server change') {
              yield* t.server.change('https://other.test');
              yield* settle;
              // A change of server dials once a workspace of the new server is chosen.
              expect(yield* t.state).toBeUndefined();
              yield* t.live.open('ws-9');
            }
            yield* settle;
            if (ends) {
              expect(yield* t.state).toEqual({ state: 'connecting' });
              expect(t.sockets.all.length).toBe(2);
            } else {
              expect(yield* t.state).toEqual(stopped(reason));
              expect(t.sockets.all.length).toBe(1);
            }
          }).pipe(Effect.scoped),
        );
      }
    }
  });

  it.effect(
    'a refused credential: stopped, one signal, no attempt until signing in again (SC-009)',
    () =>
      Effect.gen(function* () {
        const t = yield* setup(refusing);
        yield* t.dial();
        yield* t.endWith({ error: 'invalid token' });
        expect(yield* t.state).toEqual(stopped('signed-out'));
        expect(yield* t.refusals).toBe(1);
        yield* t.live.reconnectNow;
        yield* t.live.open('ws-2');
        yield* advance(Duration.minutes(5));
        expect(t.sockets.all.length).toBe(1);
        expect(yield* t.refusals).toBe(1);
        yield* t.live.signedIn;
        yield* settle;
        expect(t.sockets.all.length).toBe(2);
        expect(new URL(t.sockets.last().url).searchParams.get('workspace_id')).toBe('ws-2');
      }).pipe(Effect.scoped),
  );

  it.effect('a token refused only because the server cannot look it up signs nobody out', () =>
    Effect.gen(function* () {
      const t = yield* setup(() => json(503, {}));
      yield* t.dial();
      yield* t.accept;
      yield* t.endWith();
      yield* nextDial(t);
      t.sockets.last().open();
      yield* settle;
      yield* t.endWith({ error: 'invalid token' });
      yield* nextDial(t);
      expect(t.sockets.all.length).toBe(3);
      expect(yield* t.refusals).toBe(0);
      t.sockets.last().open();
      yield* settle;
      yield* t.accept;
      expect(yield* t.state).toEqual({ state: 'running' });
    }).pipe(jitterAt('high'), Effect.scoped),
  );

  it.effect(
    'not available in this workspace: stopped, requests work, chosen again it dials (SC-010)',
    () =>
      Effect.gen(function* () {
        const t = yield* setup(() => json(200, []));
        yield* t.dial('ws-1');
        yield* t.endWith({ error: 'not a member of this workspace' });
        expect(yield* t.state).toEqual(stopped('not-available-in-workspace'));
        expect(yield* readWorkspaces.pipe(Effect.provide(t.context))).toEqual([]);
        yield* t.live.open('ws-1');
        yield* settle;
        expect(t.sockets.all.length).toBe(2);
      }).pipe(Effect.scoped),
  );

  describe('the classifying request (PAR-013)', () => {
    // Ends `count` dials before auth_ack, each with no frame, each after the back-off that precedes it.
    const failDials = (t: Effect.Success<ReturnType<typeof setup>>, count: number) =>
      Effect.gen(function* () {
        for (let i = 0; i < count; i++) {
          if (i > 0) yield* nextDial(t);
          t.sockets.last().open();
          yield* settle;
          yield* t.endWith();
        }
      });

    it.effect('is not made when a connection was accepted in between', () =>
      Effect.gen(function* () {
        const t = yield* setup(() => json(200, []));
        yield* t.live.open('ws-1');
        yield* settle;
        yield* failDials(t, 2);
        yield* nextDial(t);
        t.sockets.last().open();
        yield* settle;
        yield* t.accept;
        yield* t.endWith();
        yield* nextDial(t);
        yield* failDials(t, 2);
        expect(yield* t.requests).toBe(0);
      }).pipe(jitterAt('high'), Effect.scoped),
    );

    it.effect('does not hold back paused while it waits for its answer', () =>
      Effect.gen(function* () {
        //* Given
        const t = yield* setup(() => Effect.never);
        yield* t.dial();

        //* When
        yield* t.endWith({ error: 'invalid token' });
        yield* advance(parameters.pauseDelay);

        //* Then
        expect(yield* t.requests).toBe(1);
        expect(yield* t.state).toEqual({ state: 'paused' });
      }).pipe(Effect.scoped),
    );

    const outcomes: ReadonlyArray<[string, Answer, LiveState]> = [
      ['a 500 leaves them paused', () => json(500, {}), { state: 'paused' }],
      ['a 503 leaves them paused', () => json(503, {}), { state: 'paused' }],
      ['a transport failure leaves them paused', transportFailure, { state: 'paused' }],
      [
        'a 401 stops live updates as signed out',
        () => json(401, { error: 'invalid token' }),
        stopped('signed-out'),
      ],
      [
        'a 401 with account_deleted stops them as account deleted',
        () => json(401, { error: 'account deleted', code: 'account_deleted' }),
        stopped('account-deleted'),
      ],
      [
        'a 403 with access_not_allowed stops them as not allowed on the server',
        () => json(403, { error: 'no', code: 'access_not_allowed' }),
        stopped('not-allowed-on-server'),
      ],
      [
        'a 403 account disabled leaves them paused',
        () => json(403, { error: 'account disabled' }),
        { state: 'paused' },
      ],
      ['a success leaves them paused', () => json(200, []), { state: 'paused' }],
    ];

    for (const [name, answer, expected] of outcomes) {
      it.effect(name, () =>
        Effect.gen(function* () {
          const t = yield* setup(answer);
          yield* t.live.open('ws-1');
          yield* settle;
          yield* failDials(t, 3);
          yield* advance(parameters.pauseDelay);
          expect(yield* t.state).toEqual(expected);
          if (expected.state === 'stopped') {
            yield* advance(Duration.minutes(5));
            expect(t.sockets.all.length).toBe(3);
          } else {
            yield* nextDial(t);
            expect(t.sockets.all.length).toBe(4);
          }
          if (expected.state === 'stopped' && expected.reason === 'signed-out')
            expect(yield* t.refusals).toBe(1);
        }).pipe(jitterAt('high'), Effect.scoped),
      );
    }
  });

  describe('the back-off (PAR-005)', () => {
    it('doubles to the cap at both ends of the jitter, and never exceeds 30 s', () => {
      const seconds = (attempt: number, jitter: number) =>
        Duration.toSeconds(backoffDelay(attempt, jitter));
      expect([0, 1, 2, 3, 4, 5, 6, 20].map((n) => seconds(n, 0.8))).toEqual([
        0.8, 1.6, 3.2, 6.4, 12.8, 25.6, 30, 30,
      ]);
      expect([0, 1, 2, 3, 4, 5, 20].map((n) => seconds(n, 1.2))).toEqual([
        1.2, 2.4, 4.8, 9.6, 19.2, 30, 30,
      ]);
    });

    for (const end of ['low', 'high'] as const) {
      const factor = end === 'low' ? 0.8 : 1.2;
      it.effect(`waits the jittered delay before each redial (${end} end), reset by auth_ack`, () =>
        Effect.gen(function* () {
          const t = yield* setup();
          yield* t.dial();
          yield* t.accept;
          const waitFor = (base: number) =>
            Effect.gen(function* () {
              const before = t.sockets.all.length;
              yield* advance(Duration.millis(base * factor * 1000 - 1));
              expect(t.sockets.all.length).toBe(before);
              yield* advance(Duration.millis(1));
              expect(t.sockets.all.length).toBe(before + 1);
            });
          yield* t.endWith();
          yield* waitFor(1);
          yield* t.endWith();
          yield* waitFor(2);
          t.sockets.last().open();
          yield* settle;
          yield* t.accept;
          yield* t.endWith();
          yield* waitFor(1);
        }).pipe(jitterAt(end), Effect.scoped),
      );
    }
  });

  it.effect('a drop accepted again within the pause delay shows no change (FR-068)', () =>
    Effect.gen(function* () {
      const t = yield* setup();
      yield* t.dial();
      yield* t.accept;
      const before = t.seen.length;
      yield* t.endWith();
      yield* advance(Duration.seconds(0.8));
      t.sockets.last().open();
      yield* settle;
      yield* t.accept;
      yield* advance(Duration.seconds(5));
      expect(t.seen.slice(before).every((s) => Option.getOrUndefined(s)?.state === 'running')).toBe(
        true,
      );
    }).pipe(jitterAt('low'), Effect.scoped),
  );

  it.effect(
    'pings every 15 s while running and drops a silent connection after the pong limit',
    () =>
      Effect.gen(function* () {
        const t = yield* setup();
        yield* t.dial();
        yield* t.accept;
        const pings = () =>
          t.sockets.last().sent.filter((s) => JSON.parse(s).type === 'ping').length;
        yield* advance(parameters.pingInterval);
        expect(pings()).toBe(1);
        t.sockets.last().receive({ type: 'pong' });
        yield* advance(parameters.pongLimit);
        expect(t.sockets.last().isOpen).toBe(true);
        yield* advance(Duration.subtract(parameters.pingInterval, parameters.pongLimit));
        expect(pings()).toBe(2);
        yield* advance(Duration.subtract(parameters.pongLimit, Duration.millis(1)));
        expect(t.sockets.last().isOpen).toBe(true);
        yield* advance(Duration.millis(1));
        expect(t.sockets.last().isOpen).toBe(false);
      }).pipe(Effect.scoped),
  );

  it.effect('records a ping that cannot be sent apart from a missing pong, and dials again', () =>
    Effect.gen(function* () {
      //* Given
      const t = yield* setup();
      yield* t.dial();
      yield* t.accept;
      const socket = t.sockets.last();
      socket.sendFails = true;

      //* When
      yield* advance(parameters.pingInterval);

      //* Then
      // At once: no pong is waited for when no ping left the phone.
      expect(socket.isOpen).toBe(false);
      const { activity } = yield* t.server.current;
      expect(yield* activity.entries).toMatchObject([
        { _tag: 'LiveConnectionEnded', reason: 'send-failed' },
      ]);
      yield* nextDial(t);
      expect(t.sockets.all).toHaveLength(2);
    }).pipe(jitterAt('low'), Effect.scoped),
  );

  it.effect('passes live-update frames to the consumer, and keeps protocol frames from it', () =>
    Effect.gen(function* () {
      const t = yield* setup();
      yield* t.dial();
      yield* t.accept;
      t.sockets.last().receive({ type: 'issue:updated', payload: { id: '1' } });
      t.sockets.last().receive({ type: 'pong' });
      yield* settle;
      expect(t.received).toEqual([{ type: 'issue:updated', payload: { id: '1' } }]);
    }).pipe(Effect.scoped),
  );

  it.effect(
    'passes a frame that does not decode to the consumer as it came, and stays running',
    () =>
      Effect.gen(function* () {
        //* Given
        const t = yield* setup();
        yield* t.dial();
        yield* t.accept;
        const frame = { type: 7, error: { text: 'invalid token' }, payload: { id: '1' } };

        //* When
        t.sockets.last().receive(frame);
        yield* settle;

        //* Then
        expect(t.received).toEqual([frame]);
        expect(yield* t.state).toEqual({ state: 'running' });
      }).pipe(Effect.scoped),
  );

  it.effect('applies a batch that mixes protocol frames and live updates in order', () =>
    Effect.gen(function* () {
      //* Given
      // A request refuses the token too, which is what makes `invalid token` sign the person out.
      const t = yield* setup(refusing);
      yield* t.dial();
      const socket = t.sockets.last();

      //* When
      socket.receive({ type: 'issue:updated', payload: { id: '1' } });
      socket.receive({ type: 'auth_ack' });
      socket.receive({ error: 'account disabled' });
      socket.receive({ type: 'later:release', payload: { id: '2' } });
      socket.receive({ type: 'pong' });
      socket.receive({ error: 'invalid token' });
      socket.receive({ type: 'issue:updated', payload: { id: '3' } });
      yield* settle;
      const running = yield* t.state;
      yield* t.endWith();

      //* Then
      expect(running).toEqual({ state: 'running' });
      expect(t.received).toEqual([
        { type: 'issue:updated', payload: { id: '1' } },
        { type: 'later:release', payload: { id: '2' } },
        { type: 'issue:updated', payload: { id: '3' } },
      ]);
      expect(yield* t.state).toEqual(stopped('signed-out'));
    }).pipe(Effect.scoped),
  );

  it.effect(
    'after a workspace switch no old frame reaches the consumer, and two sockets are never open (FR-052)',
    () =>
      Effect.gen(function* () {
        const t = yield* setup();
        yield* t.dial('ws-1');
        yield* t.accept;
        const old = t.sockets.last();
        yield* t.live.open('ws-2');
        yield* settle;
        expect(old.isOpen).toBe(false);
        old.receive({ type: 'late', from: 'ws-1' });
        t.sockets.last().open();
        yield* settle;
        yield* t.accept;
        t.sockets.last().receive({ type: 'fresh' });
        yield* settle;
        expect(t.received).toEqual([{ type: 'fresh' }]);
        expect(t.sockets.all.filter((s) => s.isOpen).length).toBe(1);
        expect(new URL(t.sockets.last().url).searchParams.get('workspace_id')).toBe('ws-2');
      }).pipe(Effect.scoped),
  );

  it.effect('offers reconnect now while paused, and never while stopped (FR-053)', () =>
    Effect.gen(function* () {
      const t = yield* setup();
      yield* t.dial();
      yield* t.accept;
      yield* t.endWith();
      yield* advance(parameters.pauseDelay);
      yield* advance(Duration.seconds(1.2));
      yield* t.endWith();
      expect(yield* t.state).toEqual({ state: 'paused' });
      yield* t.live.reconnectNow;
      yield* settle;
      expect(t.sockets.all.length).toBe(3);
      t.sockets.last().open();
      yield* settle;
      yield* t.endWith({ error: 'account disabled' });
      yield* t.live.reconnectNow;
      yield* advance(Duration.minutes(5));
      expect(t.sockets.all.length).toBe(3);
    }).pipe(jitterAt('high'), Effect.scoped),
  );

  it.effect('dials ws: for an http server', () =>
    Effect.gen(function* () {
      const t = yield* setup(undefined, { url: 'http://localhost:8080' });
      yield* t.dial();
      const url = new URL(t.sockets.last().url);
      expect(`${url.protocol}//${url.host}${url.pathname}`).toBe('ws://localhost:8080/ws');
    }).pipe(Effect.scoped),
  );

  it.effect('close while running closes the socket and never redials', () =>
    Effect.gen(function* () {
      const t = yield* setup();
      yield* t.dial();
      yield* t.accept;
      yield* t.live.close;
      yield* settle;
      expect(t.sockets.last().isOpen).toBe(false);
      expect(yield* t.state).toBeUndefined();
      yield* advance(Duration.minutes(2));
      expect(t.sockets.all.length).toBe(1);
    }).pipe(jitterAt('low'), Effect.scoped),
  );

  it.effect('a server change while running closes the socket and never redials', () =>
    Effect.gen(function* () {
      const t = yield* setup();
      yield* t.dial();
      yield* t.accept;
      yield* t.server.change('https://other.test');
      yield* settle;
      expect(t.sockets.last().isOpen).toBe(false);
      expect(yield* t.state).toBeUndefined();
      yield* advance(Duration.minutes(2));
      expect(t.sockets.all.length).toBe(1);
    }).pipe(jitterAt('low'), Effect.scoped),
  );

  it.effect('sends no token when the server changes while the token is being read', () =>
    Effect.gen(function* () {
      //* Given
      let changeServer: Effect.Effect<void> = Effect.void;
      const t = yield* setup(undefined, {
        // The server changes as the read ends, before the connection can use the token.
        readToken: (stored) => Effect.tap(stored, () => Effect.suspend(() => changeServer)),
      });
      yield* settle;
      changeServer = t.server.change(testServerUrl);

      //* When
      yield* t.live.open('ws-1');
      yield* settle;

      //* Then
      expect(t.sockets.all).toHaveLength(0);
      expect(yield* t.state).toBeUndefined();
    }).pipe(Effect.scoped),
  );

  it.effect('a redial with no credential stops as signed out, with one prompt and no dial', () =>
    Effect.gen(function* () {
      const t = yield* setup();
      yield* t.dial();
      yield* t.accept;
      yield* t.signOut;
      yield* t.endWith();
      yield* advance(Duration.seconds(1.2));
      expect(yield* t.state).toEqual(stopped('signed-out'));
      expect(yield* t.refusals).toBe(1);
      yield* advance(Duration.minutes(2));
      expect(t.sockets.all.length).toBe(1);
    }).pipe(jitterAt('high'), Effect.scoped),
  );

  describe('follows the phone (decisions 21 and 23)', () => {
    const pingsSent = (socket: { readonly sent: ReadonlyArray<string> }) =>
      socket.sent.filter((frame) => JSON.parse(frame).type === 'ping').length;

    const running = Effect.gen(function* () {
      const t = yield* setup();
      yield* t.dial();
      yield* t.accept;
      return t;
    });

    const pausedSeen = (seen: ReadonlyArray<Option.Option<LiveState>>) =>
      seen.some((s) => Option.exists(s, (state) => state.state === 'paused'));

    it.effect('a network change pings a running connection once, and a pong keeps it', () =>
      Effect.gen(function* () {
        const t = yield* running;
        yield* t.signals.networkChange;
        yield* settle;
        expect(pingsSent(t.sockets.last())).toBe(1);
        t.sockets.last().receive({ type: 'pong' });
        yield* advance(parameters.pongLimit);
        expect(t.sockets.all.length).toBe(1);
        expect(t.sockets.last().isOpen).toBe(true);
        expect(yield* t.state).toEqual({ state: 'running' });
      }).pipe(Effect.scoped),
    );

    it.effect('a network change with no pong within the pong limit dials', () =>
      Effect.gen(function* () {
        const t = yield* running;
        yield* t.signals.networkChange;
        yield* advance(Duration.subtract(parameters.pongLimit, Duration.millis(1)));
        expect(t.sockets.last().isOpen).toBe(true);
        yield* advance(Duration.millis(1));
        expect(t.sockets.last().isOpen).toBe(false);
        yield* nextDial(t);
        expect(t.sockets.all.length).toBe(2);
      }).pipe(jitterAt('low'), Effect.scoped),
    );

    it.effect('stops the pings in the background', () =>
      Effect.gen(function* () {
        const t = yield* running;
        yield* t.signals.app('background');
        yield* advance(Duration.subtract(parameters.gracePeriod, Duration.millis(1)));
        expect(pingsSent(t.sockets.last())).toBe(0);
        expect(t.sockets.last().isOpen).toBe(true);
      }).pipe(Effect.scoped),
    );

    it.effect('a return within the grace period shows connecting, then running on the pong', () =>
      Effect.gen(function* () {
        const t = yield* running;
        yield* t.signals.app('background');
        yield* advance(Duration.subtract(parameters.gracePeriod, Duration.millis(1)));
        yield* t.signals.app('active');
        yield* settle;
        expect(yield* t.state).toEqual({ state: 'connecting' });
        expect(pingsSent(t.sockets.last())).toBe(1);
        t.sockets.last().receive({ type: 'pong' });
        yield* settle;
        expect(yield* t.state).toEqual({ state: 'running' });
        expect(t.sockets.all.length).toBe(1);
        expect(pausedSeen(t.seen)).toBe(false);
      }).pipe(Effect.scoped),
    );

    it.effect(
      'a return within the grace period with no pong dials at once and stays connecting',
      () =>
        Effect.gen(function* () {
          const t = yield* running;
          yield* t.signals.app('background');
          yield* advance(Duration.seconds(1));
          yield* t.signals.app('active');
          yield* advance(parameters.pongLimit);
          expect(t.sockets.all.length).toBe(2);
          expect(t.sockets.openAtDial[1]).toBe(0);
          yield* advance(parameters.pauseDelay);
          expect(yield* t.state).toEqual({ state: 'connecting' });
          t.sockets.last().open();
          yield* t.accept;
          expect(yield* t.state).toEqual({ state: 'running' });
          expect(pausedSeen(t.seen)).toBe(false);
        }).pipe(Effect.scoped),
    );

    it.effect(
      'a redial on a return that fails too backs off from the start, not from an old outage',
      () =>
        Effect.gen(function* () {
          //* Given
          const t = yield* setup();
          yield* t.live.open('ws-1');
          yield* settle;
          for (let i = 0; i < 5; i++) {
            yield* t.endWith();
            yield* nextDial(t);
          }
          t.sockets.last().open();
          yield* settle;
          yield* t.accept;
          yield* t.signals.app('background');
          yield* advance(Duration.seconds(1));
          yield* t.signals.app('active');
          yield* advance(parameters.pongLimit);
          const dials = t.sockets.all.length;
          const requests = yield* t.requests;

          //* When
          yield* t.endWith();

          //* Then
          // The six dials of the outage, and the redial on the return.
          expect(dials).toBe(7);
          yield* advance(Duration.millis(1199));
          expect(t.sockets.all).toHaveLength(dials);
          yield* advance(Duration.millis(1));
          expect(t.sockets.all).toHaveLength(dials + 1);
          expect(yield* t.requests).toBe(requests);
        }).pipe(jitterAt('high'), Effect.scoped),
    );

    it.effect('a return whose ping cannot be sent dials at once and stays connecting', () =>
      Effect.gen(function* () {
        //* Given
        const t = yield* running;
        yield* t.signals.app('background');
        yield* advance(Duration.seconds(1));
        t.sockets.last().sendFails = true;

        //* When
        yield* t.signals.app('active');
        yield* settle;

        //* Then
        expect(t.sockets.all).toHaveLength(2);
        expect(yield* t.state).toEqual({ state: 'connecting' });
        expect(pausedSeen(t.seen)).toBe(false);
      }).pipe(Effect.scoped),
    );

    it.effect.each([
      ['the grace timer fired', 'fired'],
      ['the grace timer did not run', 'suspended'],
    ] as const)(
      'a return after the grace period closes the old socket, then dials, when %s',
      ([_, timer]) =>
        Effect.gen(function* () {
          const t = yield* running;
          const old = t.sockets.last();
          yield* t.signals.app('background');
          yield* settle;
          if (timer === 'fired') {
            yield* advance(parameters.gracePeriod);
            expect(old.isOpen).toBe(false);
          } else {
            yield* t.suspend(parameters.gracePeriod);
            expect(old.isOpen).toBe(true);
          }
          yield* t.signals.app('active');
          yield* settle;
          expect(t.sockets.all.length).toBe(2);
          expect(t.sockets.openAtDial[1]).toBe(0);
          expect(yield* t.state).toEqual({ state: 'connecting' });
          old.receive({ type: 'issue:updated' });
          t.sockets.last().open();
          yield* t.accept;
          expect(yield* t.state).toEqual({ state: 'running' });
          expect(t.received).toEqual([]);
        }).pipe(Effect.scoped),
    );

    // Lets time pass in 1 s steps, answering every ping the client sends on the last socket.
    const answeringPings = (
      t: { readonly sockets: ReturnType<typeof fakeSockets> },
      duration: Duration.Input,
    ) =>
      Effect.gen(function* () {
        const steps = Duration.toSeconds(Duration.fromInputUnsafe(duration));
        let answered = 0;
        for (let i = 0; i < steps; i++) {
          yield* advance(Duration.seconds(1));
          const socket = t.sockets.last();
          for (; answered < pingsSent(socket); answered++) socket.receive({ type: 'pong' });
          yield* settle;
        }
      });

    it.effect('a probe that gets its pong resumes the regular pings', () =>
      Effect.gen(function* () {
        const t = yield* running;
        yield* t.signals.networkChange;
        yield* settle;
        t.sockets.last().receive({ type: 'pong' });
        yield* advance(parameters.pingInterval);
        expect(pingsSent(t.sockets.last())).toBe(2);
      }).pipe(Effect.scoped),
    );

    it.effect('a return within the grace period cancels the grace timer', () =>
      Effect.gen(function* () {
        const t = yield* running;
        yield* t.signals.app('background');
        yield* advance(Duration.seconds(1));
        yield* t.signals.app('active');
        yield* settle;
        t.sockets.last().receive({ type: 'pong' });
        yield* settle;
        yield* answeringPings(t, Duration.seconds(60));
        expect(t.sockets.all.length).toBe(1);
        expect(t.sockets.last().isOpen).toBe(true);
        expect(yield* t.state).toEqual({ state: 'running' });
      }).pipe(Effect.scoped),
    );

    it.effect('measures the time away from the moment the app went to the background', () =>
      Effect.gen(function* () {
        const t = yield* running;
        // Well past the grace period since the clock's start, so a time not recorded reads as a long stay.
        yield* answeringPings(t, Duration.seconds(60));
        yield* t.signals.app('background');
        yield* advance(Duration.seconds(1));
        yield* t.signals.app('active');
        yield* settle;
        expect(t.sockets.all.length).toBe(1);
        expect(t.sockets.last().isOpen).toBe(true);
      }).pipe(Effect.scoped),
    );

    it.effect('a return while the back-off waits dials at once', () =>
      Effect.gen(function* () {
        const t = yield* running;
        yield* t.endWith();
        yield* t.signals.app('background');
        yield* t.signals.app('active');
        yield* settle;
        expect(t.sockets.all.length).toBe(2);
      }).pipe(jitterAt('high'), Effect.scoped),
    );

    it.effect('a network change after a return pings again', () =>
      Effect.gen(function* () {
        //* Given
        const t = yield* running;
        yield* t.signals.app('background');
        yield* advance(Duration.seconds(1));
        yield* t.signals.app('active');
        yield* settle;
        expect(pingsSent(t.sockets.last())).toBe(1);
        t.sockets.last().receive({ type: 'pong' });
        yield* settle;

        //* When
        yield* t.signals.networkChange;
        yield* settle;

        //* Then
        expect(pingsSent(t.sockets.last())).toBe(2);
      }).pipe(Effect.scoped),
    );

    it.effect('a network change in the background sends no ping and dials nothing', () =>
      Effect.gen(function* () {
        //* Given
        const t = yield* running;
        yield* t.signals.app('background');
        yield* settle;

        //* When
        yield* t.signals.networkChange;
        yield* advance(Duration.subtract(parameters.gracePeriod, Duration.millis(1)));

        //* Then
        expect(pingsSent(t.sockets.last())).toBe(0);
        expect(t.sockets.all).toHaveLength(1);
      }).pipe(Effect.scoped),
    );

    it.effect('a network change in the background leaves a waiting back-off to run out', () =>
      Effect.gen(function* () {
        //* Given
        const t = yield* running;
        yield* t.endWith();
        yield* t.signals.app('background');
        yield* settle;

        //* When
        yield* t.signals.networkChange;
        yield* settle;

        //* Then
        // The first wait is 1.2 s at the highest jitter.
        yield* advance(Duration.millis(1199));
        expect(t.sockets.all).toHaveLength(1);
        yield* advance(Duration.millis(1));
        expect(t.sockets.all).toHaveLength(2);
      }).pipe(jitterAt('high'), Effect.scoped),
    );

    it.effect('while stopped, neither a return nor a network change dials (SC-010)', () =>
      Effect.gen(function* () {
        const t = yield* setup(refusing);
        yield* t.dial();
        yield* t.endWith({ error: 'invalid token' });
        yield* t.signals.app('background');
        yield* advance(parameters.gracePeriod);
        yield* t.signals.app('active');
        yield* t.signals.networkChange;
        yield* advance(parameters.backoff.cap);
        expect(t.sockets.all.length).toBe(1);
        expect(yield* t.state).toEqual(stopped('signed-out'));
      }).pipe(Effect.scoped),
    );

    it.effect('a burst of five signals starts one dial and keeps the back-off', () =>
      Effect.gen(function* () {
        const t = yield* setup();
        yield* t.dial();
        // The first drop waits the back-off of attempt 0.
        yield* t.endWith();
        for (let i = 0; i < 5; i++) yield* t.signals.networkChange;
        yield* settle;
        expect(t.sockets.all.length).toBe(2);
        yield* advance(parameters.connectLimit);
        expect(t.sockets.all.length).toBe(2);
        // The next wait is attempt 1's, 2 s at the lowest jitter, not attempt 0's.
        yield* advance(Duration.millis(1500));
        expect(t.sockets.all.length).toBe(2);
        yield* advance(Duration.millis(100));
        expect(t.sockets.all.length).toBe(3);
      }).pipe(jitterAt('low'), Effect.scoped),
    );

    it.effect('inactive followed by active does nothing', () =>
      Effect.gen(function* () {
        const t = yield* running;
        yield* t.signals.app('inactive');
        yield* t.signals.app('active');
        yield* settle;
        expect(yield* t.state).toEqual({ state: 'running' });
        expect(pingsSent(t.sockets.last())).toBe(0);
        // No grace timer started: the regular ping still comes on time and keeps the connection.
        yield* advance(parameters.pingInterval);
        expect(pingsSent(t.sockets.last())).toBe(1);
        t.sockets.last().receive({ type: 'pong' });
        yield* advance(Duration.subtract(parameters.gracePeriod, parameters.pingInterval));
        expect(t.sockets.all.length).toBe(1);
        expect(t.sockets.last().isOpen).toBe(true);
      }).pipe(Effect.scoped),
    );

    it.effect('with no signal, a silent connection is running again within PAR-010 (SC-005)', () =>
      Effect.gen(function* () {
        const t = yield* running;
        // The path dies at once: the pings go unanswered.
        const start = yield* Clock.currentTimeMillis;
        yield* nextDial(t);
        // The first dial succeeds at the very end of the connect limit.
        yield* advance(Duration.subtract(parameters.connectLimit, Duration.millis(1)));
        t.sockets.last().open();
        yield* t.accept;
        expect(yield* t.state).toEqual({ state: 'running' });
        const resumedAfter = Duration.millis((yield* Clock.currentTimeMillis) - start);
        expect(Duration.isLessThanOrEqualTo(resumedAfter, parameters.liveResumeBound)).toBe(true);
      }).pipe(jitterAt('high'), Effect.scoped),
    );
  });
});
