import { describe, expect, it } from '@effect/vitest';
import { Context, Duration, Effect, Layer, Option, Random, Redacted, Ref, Stream } from 'effect';
import { TestClock } from 'effect/testing';
import { Credential, SignInPrompt } from './credential';
import {
  backoffDelay,
  LiveConnection,
  type LiveState,
  LiveUpdates,
  layer as liveLayer,
  type StopReason,
} from './live';
import { parameters } from './parameters';
import { Server } from './server';
import { fakeSockets } from './test-socket';
import {
  type Answer,
  clientLayer,
  json,
  testServerUrl,
  testToken,
  transportFailure,
} from './test-transport';
import { ClientIdentity } from './transport';
import { readWorkspaces } from './workspaces';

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

/** The live connection over fake sockets, with a test server answering the classifying request. */
const setup = (
  answer: Answer = () => json(200, []),
  { url = testServerUrl }: { readonly url?: string } = {},
) =>
  Effect.gen(function* () {
    // The credential the client reads; a test may take it away.
    const token = yield* Ref.make(Option.some(Redacted.make(testToken)));
    const sockets = fakeSockets();
    const received: Array<unknown> = [];
    const prompts = yield* Ref.make(0);
    const prompt = Layer.succeed(SignInPrompt, { open: Ref.update(prompts, (n) => n + 1) });
    const requests = yield* Ref.make(0);
    const client = clientLayer(
      (request) => {
        Effect.runSync(Ref.update(requests, (n) => n + 1));
        return answer(request);
      },
      {
        url,
        prompt,
        credential: Layer.succeed(Credential, { current: Ref.get(token) }),
      },
    );
    const services = Layer.mergeAll(
      client,
      sockets.layer,
      Layer.succeed(ClientIdentity, { version: '1.2.3', os: 'android' }),
      Layer.succeed(LiveUpdates, {
        receive: (frame) => Effect.sync(() => received.push(frame)),
      }),
    );
    const context = yield* Layer.build(Layer.provideMerge(liveLayer, services));
    const live = Context.get(context, LiveConnection);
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
      received,
      seen,
      state,
      dial,
      accept,
      endWith,
      prompts: Ref.get(prompts),
      signOut: Ref.set(token, Option.none()),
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
    const stops: ReadonlyArray<[string, unknown, StopReason]> = [
      ['invalid token', { error: 'invalid token' }, 'signed-out'],
      ['invalid claims', { error: 'invalid claims' }, 'signed-out'],
      [
        'not a member of this workspace',
        { error: 'not a member of this workspace' },
        'not-available-in-workspace',
      ],
      ['account disabled', { error: 'account disabled' }, 'account-disabled'],
      ['account_deleted', { error: 'account deleted', code: 'account_deleted' }, 'account-deleted'],
      [
        'access_not_allowed',
        {
          error: 'this account is not allowed to access this instance',
          code: 'access_not_allowed',
        },
        'not-allowed-on-server',
      ],
    ];

    for (const [name, frame, reason] of stops) {
      it.effect(`${name}: stopped, and no reconnect`, () =>
        Effect.gen(function* () {
          const t = yield* setup();
          yield* t.dial();
          yield* t.endWith(frame);
          expect(yield* t.state).toEqual(stopped(reason));
          yield* advance(Duration.minutes(5));
          expect(t.sockets.all.length).toBe(1);
          expect(yield* t.state).toEqual(stopped(reason));
          // Only a refused credential asks the user to sign in again.
          expect(yield* t.prompts).toBe(reason === 'signed-out' ? 1 : 0);
        }).pipe(Effect.scoped),
      );
    }

    const reconnects: ReadonlyArray<[string, unknown]> = [
      ['membership lookup failed', { error: 'membership lookup failed' }],
      ['failed to verify account access', { error: 'failed to verify account access' }],
      ['auth timeout or read error', { error: 'auth timeout or read error' }],
      ['expected auth message as first frame', { error: 'expected auth message as first frame' }],
      ['an unrecognised reason', { error: 'something new' }],
      ['a code the app does not know', { error: 'x', code: 'new_code' }],
      ['no frame', undefined],
    ];

    for (const [name, frame] of reconnects) {
      it.effect(`${name}: paused, and it reconnects`, () =>
        Effect.gen(function* () {
          const t = yield* setup();
          yield* t.dial();
          yield* t.accept;
          yield* t.endWith(frame);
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
    }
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
            const t = yield* setup();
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
        const t = yield* setup();
        yield* t.dial();
        yield* t.endWith({ error: 'invalid token' });
        expect(yield* t.state).toEqual(stopped('signed-out'));
        expect(yield* t.prompts).toBe(1);
        yield* t.live.reconnectNow;
        yield* t.live.open('ws-2');
        yield* advance(Duration.minutes(5));
        expect(t.sockets.all.length).toBe(1);
        expect(yield* t.prompts).toBe(1);
        yield* t.live.signedIn;
        yield* settle;
        expect(t.sockets.all.length).toBe(2);
        expect(new URL(t.sockets.last().url).searchParams.get('workspace_id')).toBe('ws-2');
      }).pipe(Effect.scoped),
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

    it.effect(
      'is made after three consecutive ends before auth_ack, and at every third after',
      () =>
        Effect.gen(function* () {
          const t = yield* setup(() => json(200, []));
          yield* t.live.open('ws-1');
          yield* settle;
          const counts: Array<number> = [];
          yield* failDials(t, 1);
          for (let i = 2; i <= 7; i++) {
            counts.push(yield* t.requests);
            yield* nextDial(t);
            yield* failDials(t, 1);
          }
          counts.push(yield* t.requests);
          // After ends 1 to 7.
          expect(counts).toEqual([0, 0, 1, 1, 1, 2, 2]);
          expect(yield* t.state).toEqual({ state: 'paused' });
        }).pipe(jitterAt('high'), Effect.scoped),
    );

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
            expect(yield* t.prompts).toBe(1);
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
      const t = yield* setup(undefined, { url: 'http://self.test:8080' });
      yield* t.dial();
      const url = new URL(t.sockets.last().url);
      expect(`${url.protocol}//${url.host}${url.pathname}`).toBe('ws://self.test:8080/ws');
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

  it.effect('a redial with no credential stops as signed out, with one prompt and no dial', () =>
    Effect.gen(function* () {
      const t = yield* setup();
      yield* t.dial();
      yield* t.accept;
      yield* t.signOut;
      yield* t.endWith();
      yield* advance(Duration.seconds(1.2));
      expect(yield* t.state).toEqual(stopped('signed-out'));
      expect(yield* t.prompts).toBe(1);
      yield* advance(Duration.minutes(2));
      expect(t.sockets.all.length).toBe(1);
    }).pipe(jitterAt('high'), Effect.scoped),
  );
});
