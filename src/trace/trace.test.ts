import { afterEach, describe, expect, it } from '@effect/vitest';
import { Context, Deferred, Effect, Fiber, Layer, Redacted, Schema, Stream } from 'effect';
import { HttpClientRequest } from 'effect/http';
import { KeyValueStore } from 'effect/persistence';
import { TestClock } from 'effect/testing';
import { vi } from 'vitest';
import { check } from '../app/setup/check';
import { AccountId, renewSession } from '../client/account';
import { read, readSignedIn } from '../client/call';
import { LiveConnection, layer as liveLayer } from '../client/live';
import { parameters } from '../client/parameters';
import * as Server from '../client/server';
import { verifyCode } from '../client/sign-in';
import { noSignals } from '../client/test-signals';
import { type FakeSocket, fakeSockets } from '../client/test-socket';
import {
  type Answer,
  clientLayer,
  fixedCredential,
  json,
  testServerUrl,
  testToken,
  transportFailure,
} from '../client/test-transport';
import { ClientIdentity } from '../client/transport';
import * as Environments from '../services/environment/environments';
import { records } from '../services/environment/record';
import { layerMemory as secretsInMemory } from '../services/environment/secrets';
import { layer, writeTo } from './trace';

// Collects what the app records while `effect` runs, with the app's recording layer, then gives the records back as parsed objects and raw lines.
const recorded = <A, E>(effect: Effect.Effect<A, E>) =>
  Effect.gen(function* () {
    const lines: Array<string> = [];
    const previous = writeTo((line) => lines.push(line));
    yield* Effect.exit(Effect.provide(effect, layer)).pipe(
      Effect.ensuring(Effect.sync(() => writeTo(previous))),
    );
    return { lines, parsed: lines.map((line) => JSON.parse(line) as Record<string, unknown>) };
  });

const Thing = Schema.Struct({ name: Schema.String });

describe('a client call', () => {
  it.effect('is one span named by what it asks for, with its duration', () =>
    Effect.gen(function* () {
      //* Given
      const call = read('load workspaces', HttpClientRequest.get('/api/thing'), Thing).pipe(
        Effect.provide(clientLayer(() => json(200, { name: 'x' }))),
      );

      //* When
      const { parsed } = yield* recorded(call);

      //* Then
      const span = parsed.find((record) => record.name === 'client GET /api/thing');
      expect(span).toMatchObject({ type: 'span', outcome: 'ok' });
      expect(span?.durationMs).toBeTypeOf('number');
    }),
  );

  it.effect('that fails carries the failure kind the user is told', () =>
    Effect.gen(function* () {
      //* Given
      const call = read('load workspaces', HttpClientRequest.get('/api/thing'), Thing).pipe(
        Effect.provide(clientLayer(() => json(404, { error: 'no such thing' }))),
      );

      //* When
      const { parsed } = yield* recorded(call);

      //* Then
      expect(parsed.find((record) => record.name === 'client GET /api/thing')).toMatchObject({
        outcome: 'failed',
        failure: 'not-found',
      });
    }),
  );

  it.effect('records no credential, emailed code or reply body', () =>
    Effect.gen(function* () {
      //* Given
      const token = 'mul_secret_token_4f1c';
      const sessionToken = 'session_secret_9a2e';
      const code = '731904';
      const replyMarker = 'reply_body_marker_5d3b';
      const signedInRead = readSignedIn(
        'load workspaces',
        HttpClientRequest.get('/api/thing'),
        Thing,
      ).pipe(
        Effect.provide(
          clientLayer(() => json(422, { error: replyMarker }), {
            credential: fixedCredential(token),
          }),
        ),
      );
      const codeCheck = verifyCode('person@example.test', code).pipe(
        Effect.provide(
          clientLayer(() =>
            json(200, {
              token: sessionToken,
              user: { id: replyMarker, name: replyMarker, email: replyMarker },
            }),
          ),
        ),
      );

      //* When
      const { lines } = yield* recorded(Effect.andThen(Effect.exit(signedInRead), codeCheck));

      //* Then
      const everything = lines.join('\n');
      expect(lines.length).toBeGreaterThan(0);
      for (const secret of [token, sessionToken, code, replyMarker])
        expect(everything).not.toContain(secret);
    }),
  );
});

describe('a session renewal', () => {
  const session = 'renewal_secret_6b2d';
  const reply = 'renewal_reply_7c3e';
  const renewal = (answer: Answer) =>
    recorded(
      renewSession(testServerUrl, Redacted.make(session)).pipe(Effect.provide(clientLayer(answer))),
    );
  const failures: ReadonlyArray<[string, Answer, string]> = [
    ['the server refuses', () => json(401, { error: reply }), 'signed-out'],
    [
      'finds the account deleted',
      () => json(401, { error: reply, code: 'account_deleted' }),
      'not-allowed',
    ],
    ['the server fails', () => json(500, { error: reply }), 'server-problem'],
    ['cannot reach the server', transportFailure, 'unreachable'],
  ];

  for (const [name, answer, failure] of failures) {
    it.effect(`that ${name} is a failed span with the kind ${failure}`, () =>
      Effect.gen(function* () {
        //* When
        const { parsed, lines } = yield* renewal(answer);

        //* Then
        expect(parsed.find((record) => record.name === 'client GET /api/me')).toMatchObject({
          outcome: 'failed',
          failure,
        });
        expect(lines.join('\n')).not.toContain(session);
        expect(lines.join('\n')).not.toContain(reply);
      }),
    );
  }

  it.effect('that gets no answer is a failed span with the kind took-too-long', () =>
    Effect.gen(function* () {
      //* Given
      const running = yield* Effect.forkChild(renewal(() => Effect.never));

      //* When
      yield* TestClock.adjust(parameters.waitLimit);
      const { parsed } = yield* Fiber.join(running);

      //* Then
      expect(parsed.find((record) => record.name === 'client GET /api/me')).toMatchObject({
        outcome: 'failed',
        failure: 'took-too-long',
      });
    }),
  );

  // Returns to the app renew one at a time, so a renewal that never ended would block every later one.
  it.effect('that is refused with a body that never ends gives up as took-too-long', () =>
    Effect.gen(function* () {
      //* Given
      const reading = yield* Deferred.make<void>();
      // With no buffer, the stream is pulled only once the client reads the body.
      const endless = new ReadableStream(
        { pull: () => Effect.runSync(Effect.asVoid(Deferred.succeed(reading, undefined))) },
        { highWaterMark: 0 },
      );
      const running = yield* Effect.forkChild(
        renewal(() => new Response(endless, { status: 401 })),
      );
      yield* Deferred.await(reading);

      //* When
      yield* TestClock.adjust(parameters.waitLimit);
      const { parsed } = yield* Fiber.join(running);

      //* Then
      expect(parsed.find((record) => record.name === 'client GET /api/me')).toMatchObject({
        outcome: 'failed',
        failure: 'took-too-long',
      });
    }),
  );

  it.effect('that succeeds is an ok span without either session', () =>
    Effect.gen(function* () {
      //* Given
      const renewed = 'renewed_secret_1f8a';

      //* When
      const { parsed, lines } = yield* renewal(() =>
        json(200, {}, { 'set-cookie': `multica_auth=${renewed}; Path=/` }),
      );

      //* Then
      expect(parsed.find((record) => record.name === 'client GET /api/me')).toMatchObject({
        outcome: 'ok',
      });
      expect(lines.join('\n')).not.toContain(session);
      expect(lines.join('\n')).not.toContain(renewed);
    }),
  );
});

describe('the live connection', () => {
  // Lets every fiber that is ready run, with no time passing.
  const settle = Effect.gen(function* () {
    for (let i = 0; i < 50; i++) yield* Effect.yieldNow;
  });

  // Opens a workspace, lets `drive` act on the dialled socket, then closes it, all recorded.
  const session = (drive: (socket: FakeSocket) => Effect.Effect<void>) =>
    recorded(
      Effect.gen(function* () {
        const sockets = fakeSockets();
        const services = Layer.mergeAll(
          clientLayer(() => json(200, [])),
          sockets.layer,
          noSignals,
          Layer.succeed(ClientIdentity, { version: '1.2.3', os: 'android' }),
        );
        const context = yield* Layer.build(Layer.provideMerge(liveLayer, services));
        const live = Context.get(context, LiveConnection);
        yield* live.open('ws-1');
        yield* settle;
        yield* drive(sockets.last());
        yield* settle;
        yield* live.close;
      }).pipe(Effect.scoped),
    );
  const accept = (socket: FakeSocket) => {
    socket.open();
    socket.receive({ type: 'auth_ack' });
  };

  const ends: ReadonlyArray<
    [string, (socket: FakeSocket) => Effect.Effect<void>, { accepted: boolean; end: string }]
  > = [
    [
      'the server never answers',
      () => TestClock.adjust(parameters.connectLimit),
      { accepted: false, end: 'took-too-long' },
    ],
    [
      'the server drops before accepting it',
      (socket) =>
        Effect.gen(function* () {
          socket.open();
          yield* settle;
          socket.drop();
        }),
      { accepted: false, end: 'closed' },
    ],
    [
      'the server refuses with a frame the app knows',
      (socket) =>
        Effect.gen(function* () {
          socket.open();
          yield* settle;
          socket.receive({ error: 'invalid token' });
          socket.drop();
        }),
      { accepted: false, end: 'signed-out' },
    ],
    [
      'the server drops after accepting it',
      (socket) =>
        Effect.gen(function* () {
          accept(socket);
          yield* settle;
          socket.drop();
        }),
      { accepted: true, end: 'closed' },
    ],
    [
      'answers no ping',
      (socket) =>
        Effect.gen(function* () {
          accept(socket);
          yield* settle;
          yield* TestClock.adjust(parameters.pingInterval);
          yield* settle;
          yield* TestClock.adjust(parameters.pongLimit);
        }),
      { accepted: true, end: 'no-pong' },
    ],
  ];

  for (const [name, drive, { accepted, end }] of ends) {
    it.effect(`that ${name} is a failed span with the reason ${end}`, () =>
      Effect.gen(function* () {
        //* When
        const { parsed } = yield* session(drive);

        //* Then
        expect(parsed.find((record) => record.name === 'live.connection')).toMatchObject({
          outcome: 'failed',
          failure: 'ConnectionEnded',
          attributes: { 'live.accepted': accepted, 'live.end': end },
        });
      }),
    );
  }

  it.effect('that the server ends with an unknown error frame does not record its sentence', () =>
    Effect.gen(function* () {
      //* Given
      const sentence = 'frame_sentence_marker_2e9b';

      //* When
      const { parsed, lines } = yield* session((socket) =>
        Effect.gen(function* () {
          socket.open();
          yield* settle;
          socket.receive({ error: sentence });
          socket.drop();
        }),
      );

      //* Then
      expect(parsed.find((record) => record.name === 'live.connection')).toMatchObject({
        attributes: { 'live.end': 'error-frame' },
      });
      expect(lines.join('\n')).not.toContain(sentence);
      expect(lines.join('\n')).not.toContain(testToken);
    }),
  );

  it.effect('records its open, the back-off after a drop and its close', () =>
    Effect.gen(function* () {
      //* When
      const { parsed } = yield* session((socket) =>
        Effect.gen(function* () {
          accept(socket);
          yield* settle;
          socket.drop();
        }),
      );

      //* Then
      expect(parsed).toContainEqual(expect.objectContaining({ name: 'live.open', outcome: 'ok' }));
      expect(parsed).toContainEqual(
        expect.objectContaining({
          name: 'live.back-off',
          outcome: 'interrupted',
          attributes: { 'live.attempt': 0 },
        }),
      );
      expect(parsed).toContainEqual(expect.objectContaining({ name: 'live.close', outcome: 'ok' }));
    }),
  );

  it.effect('that the user closes is interrupted, not failed', () =>
    Effect.gen(function* () {
      //* When
      const { parsed } = yield* session((socket) => Effect.sync(() => accept(socket)));

      //* Then
      expect(parsed.find((record) => record.name === 'live.connection')).toMatchObject({
        outcome: 'interrupted',
      });
    }),
  );
});

describe('a read of phone storage', () => {
  it.effect(
    'is a span naming the key, never the value, and an unreadable record leaves a log',
    () =>
      Effect.gen(function* () {
        //* Given
        const store = yield* KeyValueStore.KeyValueStore;
        yield* store.set('broken', 'not json');
        const stored = records(store, Schema.String);

        //* When
        const { parsed, lines } = yield* recorded(
          Effect.andThen(stored.set('kept', 'stored_value_8c1d'), stored.get('broken')).pipe(
            Effect.provide(layer),
          ),
        );

        //* Then
        expect(parsed).toContainEqual(
          expect.objectContaining({ type: 'span', name: 'storage.get', outcome: 'ok' }),
        );
        expect(parsed).toContainEqual(
          expect.objectContaining({
            type: 'span',
            name: 'storage.set',
            outcome: 'ok',
            attributes: { 'storage.key': 'kept' },
          }),
        );
        expect(parsed).toContainEqual(
          expect.objectContaining({
            type: 'log',
            level: 'Warn',
            message: 'unreadable record set aside',
          }),
        );
        expect(lines.join('\n')).not.toContain('stored_value_8c1d');
      }).pipe(Effect.provide(KeyValueStore.layerMemory)),
  );
});

describe('a write to the protected store', () => {
  it.effect('is a span that names neither the ID nor the secret', () =>
    Effect.gen(function* () {
      //* Given
      const secret = 'protected_secret_3e7a';
      const signIn = Effect.gen(function* () {
        const services = yield* Layer.build(
          Environments.layer.pipe(Layer.provideMerge(Server.layer())),
        );
        const environments = Context.get(services, Environments.Environments);
        const staged = yield* environments.stage(testServerUrl);
        yield* environments.signIn(staged.key, Redacted.make(secret), {
          kind: 'token',
          account: AccountId.make('account-1'),
        });
      }).pipe(
        Effect.scoped,
        Effect.provide(Layer.merge(KeyValueStore.layerMemory, secretsInMemory)),
      );

      //* When
      const { parsed, lines } = yield* recorded(signIn);

      //* Then
      expect(parsed).toContainEqual(
        expect.objectContaining({ type: 'span', name: 'secrets.set', outcome: 'ok' }),
      );
      expect(lines.join('\n')).not.toContain(secret);
    }),
  );
});

describe('a server check', () => {
  it.effect('that cannot reach the server is a failed span naming the step and the reason', () =>
    Effect.gen(function* () {
      //* Given
      const unreachable = check({ scheme: 'https', host: 'multica.test' }).pipe(
        Stream.runDrain,
        Effect.provide(clientLayer(transportFailure)),
      );

      //* When
      const { parsed } = yield* recorded(unreachable);

      //* Then
      expect(parsed).toContainEqual(
        expect.objectContaining({
          type: 'span',
          name: 'setup.check',
          outcome: 'failed',
          failure: 'SetupFailed',
          attributes: { 'setup.step': 'reach', 'setup.reason': 'unreachable' },
        }),
      );
    }),
  );
});

// What a build writes to the device's log, by build: a release build without the flag writes nothing at all.
const deviceOutput = async ({ dev, flag }: { dev: boolean; flag?: string }) => {
  vi.stubGlobal('__DEV__', dev);
  vi.stubEnv('EXPO_PUBLIC_TRACE', flag);
  vi.resetModules();
  const Trace = await import('./trace');
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  await Effect.runPromise(
    Effect.logInfo('something happened').pipe(
      Effect.withSpan('something'),
      Effect.provide(Trace.layer),
    ),
  );
  const lines = log.mock.calls.map((call) => String(call[0]));
  log.mockRestore();
  return lines;
};

describe('the device log', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('gets no record and no log from a release build without the flag', async () => {
    expect(await deviceOutput({ dev: false })).toEqual([]);
  });

  it('gets nothing from a release build bundled with the flag turned off', async () => {
    expect(await deviceOutput({ dev: false, flag: '0' })).toEqual([]);
  });

  it('gets every span and log of a release build bundled with the flag', async () => {
    const lines = await deviceOutput({ dev: false, flag: '1' });
    expect(lines).toHaveLength(2);
    expect(lines.every((line) => line.startsWith('selectrica-trace {'))).toBe(true);
  });

  it('gets every span and log of a development build', async () => {
    expect(await deviceOutput({ dev: true })).toHaveLength(2);
  });
});
