/** @module-tag integration */
import { afterEach, describe, expect, it } from '@effect/vitest';
import { Context, Deferred, Effect, Fiber, Layer, Redacted, Schema, Stream } from 'effect';
import { HttpClientRequest } from 'effect/http';
import { KeyValueStore } from 'effect/persistence';
import { TestClock } from 'effect/testing';
import { vi } from 'vitest';
import { AccountId, renewSession } from '../client/account';
import { read, readSignedIn } from '../client/call';
import { LiveConnection, layer as liveLayer } from '../client/live';
import { parameters } from '../client/parameters';
import * as Server from '../client/server';
import { check } from '../client/server-check';
import { verifyCode } from '../client/sign-in';
import { noSignals } from '../client/test-signals';
import { type FakeSocket, fakeSockets } from '../client/test-socket';
import {
  type Answer,
  appClientLayer,
  clientLayer,
  credentialHere,
  fixedCredential,
  json,
  onServerHere,
  testServerUrl,
  testToken,
  transportFailure,
} from '../client/test-transport';
import { deleteToken, TokenId } from '../client/tokens';
import { ClientIdentity } from '../client/transport';
import { readWorkspaces, WorkspaceId } from '../client/workspaces';
import { layer as agentsLayer } from '../services/agents';
import * as Environments from '../services/environment/environments';
import { layerMemory as imagesInMemory } from '../services/environment/image-files';
import { records } from '../services/environment/record';
import { layerMemory as secretsInMemory } from '../services/environment/secrets';
import { layer as imagesLayer } from '../services/images';
import { layer as liveEventsLayer } from '../services/live-events';
import { Session, layer as sessionLayer } from '../services/session';
import { signInHere } from '../services/test-sign-in';
import { layer as choiceLayer } from '../services/workspace';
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
      const codeCheck = onServerHere((here) => verifyCode(here, 'person@example.test', code)).pipe(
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

describe('a reply the app cannot fully read', () => {
  const marker = 'private_marker_7d2c';

  it.effect('names where it differs from what is expected, never what it held', () =>
    Effect.gen(function* () {
      //* Given
      const reply = { token: 7, user: { id: marker, name: { [marker]: marker } } };
      const call = onServerHere((here) => verifyCode(here, 'person@example.test', '731904')).pipe(
        Effect.provide(clientLayer(() => json(200, reply))),
      );

      //* When
      const { parsed, lines } = yield* recorded(call);

      //* Then
      expect(parsed.find(({ name }) => name === 'client POST /auth/verify-code')).toMatchObject({
        outcome: 'failed',
        failure: 'unreadable',
        attributes: {
          rejection: 'SchemaError',
          'rejection.places': '$.token:InvalidType $.user.name:InvalidType $.user.email:MissingKey',
          'rejection.count': 3,
        },
      });
      expect(lines.join('\n')).not.toContain(marker);
    }),
  );

  it.effect('is told apart from one that is not JSON, whose text is not recorded', () =>
    Effect.gen(function* () {
      //* Given
      const call = readWorkspaces.pipe(
        Effect.provide(clientLayer(() => new Response(`<p>${marker}</p>`, { status: 200 }))),
      );

      //* When
      const { parsed, lines } = yield* recorded(call);

      //* Then
      expect(parsed.find(({ name }) => name === 'client GET /api/workspaces')).toMatchObject({
        outcome: 'failed',
        failure: 'unreadable',
        attributes: { rejection: 'DecodeError' },
      });
      expect(lines.join('\n')).not.toContain(marker);
    }),
  );

  it.effect('names five places at most and counts them all', () =>
    Effect.gen(function* () {
      //* Given
      const call = read(
        'load workspaces',
        HttpClientRequest.get('/api/thing'),
        Schema.Array(Thing),
      ).pipe(
        Effect.provide(
          clientLayer(() =>
            json(
              200,
              Array.from({ length: 8 }, () => ({})),
            ),
          ),
        ),
      );

      //* When
      const { parsed } = yield* recorded(call);

      //* Then
      expect(parsed.find(({ name }) => name === 'client GET /api/thing')).toMatchObject({
        attributes: {
          'rejection.places': [0, 1, 2, 3, 4].map((i) => `$.${i}.name:MissingKey`).join(' '),
          'rejection.count': 8,
        },
      });
    }),
  );

  it.effect('is an ok list that counts the entries it left out', () =>
    Effect.gen(function* () {
      //* Given
      const readable = { id: marker, name: marker, slug: marker };
      const call = readWorkspaces.pipe(
        Effect.provide(clientLayer(() => json(200, [readable, { id: marker }, marker]))),
      );

      //* When
      const { parsed, lines } = yield* recorded(call);

      //* Then
      expect(parsed.find(({ name }) => name === 'client GET /api/workspaces')).toMatchObject({
        outcome: 'ok',
        attributes: { 'client.entries': 3, 'client.unreadable-entries': 2 },
      });
      expect(lines.join('\n')).not.toContain(marker);
    }),
  );
});

describe('a call the user stops', () => {
  it.effect('is interrupted, with no failure and no log', () =>
    Effect.gen(function* () {
      //* Given
      const sent = yield* Deferred.make<void>();
      const answer = () => Effect.andThen(Deferred.succeed(sent, undefined), Effect.never);
      const running = yield* Effect.forkChild(
        recorded(
          Effect.gen(function* () {
            const call = yield* Effect.forkChild(readWorkspaces);
            yield* Deferred.await(sent);
            yield* Fiber.interrupt(call);
          }).pipe(Effect.provide(clientLayer(answer))),
        ),
      );

      //* When
      const { parsed } = yield* Fiber.join(running);

      //* Then
      const call = parsed.find(({ name }) => name === 'client GET /api/workspaces');
      expect(call).toMatchObject({ outcome: 'interrupted' });
      expect(call?.attributes).not.toHaveProperty('rejection');
      expect(parsed.filter((record) => record.type === 'log' || 'failure' in record)).toEqual([]);
    }),
  );
});

describe('a request naming something by its ID', () => {
  it.effect('records its route, without the ID or the address of the server', () =>
    Effect.gen(function* () {
      //* Given
      const id = 'token_id_marker_4b8e';
      const call = Effect.flatMap(credentialHere(testToken), (credential) =>
        deleteToken(credential, TokenId.make(id)),
      ).pipe(Effect.provide(clientLayer(() => new Response(null, { status: 204 }))));

      //* When
      const { parsed, lines } = yield* recorded(call);

      //* Then
      expect(parsed).toContainEqual(
        expect.objectContaining({ name: 'client DELETE /api/tokens/*', outcome: 'ok' }),
      );
      expect(lines.join('\n')).not.toContain(id);
      expect(lines.join('\n')).not.toContain(new URL(testServerUrl).host);
    }),
  );
});

describe('a list the phone refuses to store', () => {
  const account = {
    id: AccountId.make('account_marker_9f3a'),
    name: 'name_marker_1c5d',
    email: 'email_marker_8e2f@example.test',
  };
  const id = 'workspace_marker_6a4b';
  const agent = {
    id: 'agent_marker_7b1e',
    name: 'agent_marker',
    status: 'idle',
    runtime_bound: true,
  };
  // The one workspace is chosen at once, so its agents load too.
  const answer: Answer = (request) =>
    json(200, request.url.endsWith('/api/agents') ? [agent] : [{ id, name: id, slug: id }]);

  const lists: ReadonlyArray<[string, string, string]> = [
    ['workspaces', 'workspace list not stored', 'workspaces.store'],
    ['agents', 'agent list not stored', 'agents.store'],
  ];

  for (const [refusedKey, message, operation] of lists) {
    it.live(`leaves a log naming ${operation} and the failure, never whose list it was`, () =>
      Effect.gen(function* () {
        //* Given
        const refused = yield* Deferred.make<void>();
        const memory = yield* KeyValueStore.KeyValueStore;
        const full = KeyValueStore.make({
          ...memory,
          set: (key, value) =>
            key.endsWith(`/${refusedKey}`)
              ? Effect.andThen(
                  Deferred.succeed(refused, undefined),
                  Effect.fail(
                    new KeyValueStore.KeyValueStoreError({
                      method: 'set',
                      message: `no room for ${String(value)}`,
                      cause: new Error(String(value)),
                    }),
                  ),
                )
              : memory.set(key, value),
        });
        const load = Effect.gen(function* () {
          const services = yield* Layer.build(
            agentsLayer.pipe(
              Layer.provideMerge(choiceLayer),
              Layer.provideMerge(liveEventsLayer),
              Layer.provideMerge(imagesLayer),
              Layer.provideMerge(sessionLayer),
              Layer.provideMerge(Environments.layer),
              Layer.provideMerge(appClientLayer(answer)),
            ),
          );
          const environments = Context.get(services, Environments.Environments);
          yield* environments.stage(testServerUrl);
          yield* environments.commit;
          yield* signInHere(services, 'mul_secret_marker_2d7c', 'token', account);
          yield* Deferred.await(refused);
          // The refused write fails right after it says so: lets the fiber that logs it run on.
          for (let i = 0; i < 50; i++) yield* Effect.yieldNow;
        }).pipe(
          Effect.scoped,
          Effect.provide(
            Layer.mergeAll(
              Layer.succeed(KeyValueStore.KeyValueStore, full),
              secretsInMemory,
              imagesInMemory,
            ),
          ),
        );

        //* When
        const { parsed, lines } = yield* recorded(load);

        //* Then
        expect(parsed).toContainEqual(
          expect.objectContaining({
            type: 'log',
            level: 'Error',
            message,
            outcome: 'failed',
            failure: 'StorageFailure',
            cause: 'KeyValueStoreError',
            attributes: { operation },
          }),
        );
        expect(parsed).toContainEqual(
          expect.objectContaining({
            type: 'span',
            name: 'storage.set',
            outcome: 'failed',
            failure: 'StorageFailure',
            attributes: { 'storage.key': refusedKey },
          }),
        );
        expect(lines.join('\n')).not.toContain('_marker');
      }).pipe(Effect.provide(KeyValueStore.layerMemory)),
    );
  }
});

describe('a session renewal', () => {
  const session = 'renewal_secret_6b2d';
  const reply = 'renewal_reply_7c3e';
  const renewal = (answer: Answer) =>
    recorded(
      Effect.flatMap(credentialHere(session), renewSession).pipe(
        Effect.provide(clientLayer(answer)),
      ),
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
        yield* live.open(WorkspaceId.make('ws-1'));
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
      { accepted: false, end: 'token-refused' },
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

describe('a stored record the app cannot read', () => {
  const marker = 'stored_marker_5e1b';
  const stored = (value: unknown) => JSON.stringify({ version: 1, value });
  const Kept = Schema.Struct({
    counts: Schema.optionalKey(Schema.Record(Schema.String, Schema.Number)),
    last: Schema.optionalKey(Schema.NullOr(Thing)),
  });
  const damages: ReadonlyArray<[string, string, string]> = [
    ['that is not JSON names the whole record', `${marker} is not JSON`, '$:InvalidValue'],
    [
      'names the place without a key the schema does not declare',
      stored({ counts: { [marker]: marker } }),
      '$.value.counts.*:InvalidType',
    ],
    [
      'names a field inside a value that may be null',
      stored({ last: { name: { [marker]: marker } } }),
      '$.value.last.name:InvalidType',
    ],
  ];

  for (const [name, raw, place] of damages) {
    it.effect(name, () =>
      Effect.gen(function* () {
        //* Given
        const store = yield* KeyValueStore.KeyValueStore;
        yield* store.set('kept', raw);

        //* When
        const { parsed, lines } = yield* recorded(records(store, Kept).get('kept'));

        //* Then
        const attributes = parsed.find((record) => record.name === 'storage.get')?.attributes;
        expect(attributes).toMatchObject({ 'storage.found': false, rejection: 'SchemaError' });
        expect(attributes).toHaveProperty(['rejection.places'], expect.stringContaining(place));
        expect(lines.join('\n')).not.toContain(marker);
      }).pipe(Effect.provide(KeyValueStore.layerMemory)),
    );
  }

  it.effect('fails the start for the server list, leaving the operation and kind and no text', () =>
    Effect.gen(function* () {
      //* Given
      const store = yield* KeyValueStore.KeyValueStore;
      yield* store.set('environments', JSON.stringify({ version: 99, [marker]: marker }));

      //* When
      const { parsed, lines } = yield* recorded(
        Effect.flip(
          Effect.scoped(
            Layer.build(Environments.layer.pipe(Layer.provideMerge(Server.layer()))),
          ).pipe(
            Effect.provide(Layer.merge(secretsInMemory, imagesInMemory)),
            Effect.provideService(KeyValueStore.KeyValueStore, store),
          ),
        ),
      );

      //* Then
      expect(parsed).toContainEqual(
        expect.objectContaining({
          name: 'storage.get',
          attributes: expect.objectContaining({
            'storage.key': 'environments',
            rejection: 'SchemaError',
          }),
        }),
      );
      expect(parsed).toContainEqual(
        expect.objectContaining({ type: 'log', level: 'Warn', message: 'unreadable record kept' }),
      );
      expect(lines.join('\n')).not.toContain(marker);
    }).pipe(Effect.provide(KeyValueStore.layerMemory)),
  );
});

describe('the removal of stored data', () => {
  const account = AccountId.make('account_marker_3c9d');
  const workspace = WorkspaceId.make('workspace_marker_8f2a');
  type Removal = (
    environments: Environments.Environments['Service'],
    environment: Environments.AccountOwner['environment'],
  ) => Effect.Effect<void, unknown>;
  const removals: ReadonlyArray<[string, Removal, RegExp]> = [
    [
      'an account',
      (environments, environment) => environments.clearAccount({ environment, account }),
      /^environment\/[^/*]+\/account\/\*\/$/,
    ],
    [
      'a workspace',
      (environments, environment) =>
        environments.clearWorkspace({ environment, account, workspace }),
      /^environment\/[^/*]+\/account\/\*\/workspace\/\*\/$/,
    ],
  ];

  for (const [owner, remove, label] of removals) {
    it.effect(`of ${owner} is a span that does not say whose it was`, () =>
      Effect.gen(function* () {
        //* Given
        const store = yield* Effect.context<KeyValueStore.KeyValueStore>();
        const clear = Effect.gen(function* () {
          const environments = Context.get(
            yield* Layer.build(Environments.layer.pipe(Layer.provideMerge(Server.layer()))),
            Environments.Environments,
          );
          const { key } = yield* environments.stage(testServerUrl);
          yield* remove(environments, key);
        }).pipe(
          Effect.scoped,
          Effect.provide(Layer.merge(secretsInMemory, imagesInMemory)),
          Effect.provide(store),
        );

        //* When
        const { parsed, lines } = yield* recorded(clear);

        //* Then
        const cleared = parsed.find(({ name }) => name === 'storage.clear');
        expect(cleared?.attributes).toEqual({ 'storage.key': expect.stringMatching(label) });
        expect(lines.join('\n')).not.toContain('_marker');
      }).pipe(Effect.provide(KeyValueStore.layerMemory)),
    );
  }
});

describe('a sign-out that withdraws a token', () => {
  it.effect('records its requests without the token, its prefix or a reply body', () =>
    Effect.gen(function* () {
      //* Given
      const prefix = 'mul_withdraw';
      const secret = `${prefix}_secret_8c4e`;
      const replyMarker = 'reply_body_marker_1b7f';
      const answer: Answer = ({ method, url }) => {
        if (method === 'DELETE') return json(500, { error: replyMarker });
        if (new URL(url).pathname === '/api/tokens')
          return json(200, [{ id: 'token-1', token_prefix: prefix, name: replyMarker }]);
        return json(401, { error: replyMarker });
      };
      const signOut = Effect.gen(function* () {
        const services = yield* Layer.build(
          sessionLayer.pipe(
            Layer.provideMerge(Environments.layer),
            Layer.provideMerge(appClientLayer(answer)),
          ),
        );
        const environments = Context.get(services, Environments.Environments);
        yield* environments.stage(testServerUrl);
        yield* environments.commit;
        yield* signInHere(services, secret, 'token', {
          id: AccountId.make('account-1'),
          name: 'Alice',
          email: 'alice@example.test',
        });
        yield* Context.get(services, Session).signOut;
      }).pipe(
        Effect.scoped,
        Effect.provide(Layer.mergeAll(KeyValueStore.layerMemory, secretsInMemory, imagesInMemory)),
      );

      //* When
      const { parsed, lines } = yield* recorded(signOut);

      //* Then
      const everything = lines.join('\n');
      expect(parsed.map(({ name }) => name)).toContain('session.sign-out');
      expect(everything).toContain('client DELETE /api/tokens/');
      for (const text of [prefix, replyMarker]) expect(everything).not.toContain(text);
    }),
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
        yield* environments.stage(testServerUrl);
        const active = yield* environments.commit;
        yield* environments.signIn(active.key, Redacted.make(secret), {
          kind: 'token',
          account: AccountId.make('account-1'),
        });
      }).pipe(
        Effect.scoped,
        Effect.provide(Layer.mergeAll(KeyValueStore.layerMemory, secretsInMemory, imagesInMemory)),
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

  it.effect('of a server that answers in another shape names where it differs', () =>
    Effect.gen(function* () {
      //* Given
      const marker = 'config_marker_2b6f';
      const other = check({ scheme: 'https', host: 'multica.test' }).pipe(
        Stream.runDrain,
        Effect.provide(
          clientLayer(() =>
            json(200, { server_version: { [marker]: marker }, issue_blockers_supported: marker }),
          ),
        ),
      );

      //* When
      const { parsed, lines } = yield* recorded(other);

      //* Then
      expect(parsed.find(({ name }) => name === 'setup.check')).toMatchObject({
        outcome: 'failed',
        attributes: {
          'setup.reason': 'not-multica',
          'rejection.places': '$.server_version:InvalidType $.issue_blockers_supported:InvalidType',
        },
      });
      expect(lines.join('\n')).not.toContain(marker);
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
