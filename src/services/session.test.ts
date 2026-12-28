/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import {
  Context,
  DateTime,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
  Redacted,
  Schema,
  type Scope,
  Stream,
} from 'effect';
import type { HttpClientRequest } from 'effect/http';
import { KeyValueStore } from 'effect/persistence';
import { TestClock } from 'effect/testing';
import { AccountId, readAccountWith } from '../client/account';
import { Credential, RefusedCredential } from '../client/credential';
import { parameters } from '../client/parameters';
import { Server } from '../client/server';
import type { DeviceSignals } from '../client/signals';
import { fakeSignals } from '../client/test-signals';
import {
  type Answer,
  appClientLayer,
  json,
  testServerUrl,
  transportFailure,
} from '../client/test-transport';
import { readWorkspaces } from '../client/workspaces';
import * as Environments from './environment/environments';
import { type ImageFiles, layerMemory as imagesInMemory } from './environment/image-files';
import { EnvironmentKey } from './environment/record';
import { SecretFailure, SecretStore, layerMemory as secretsInMemory } from './environment/secrets';
import { chooseServer } from './server-choice';
import { Session, type SessionView, type Stored, layer as sessionLayer, viewOf } from './session';
import { signInHere } from './test-sign-in';

const alice = { id: AccountId.make('account-alice'), name: 'Alice', email: 'alice@example.test' };
const bob = { id: AccountId.make('account-bob'), name: 'Bob', email: 'bob@example.test' };
const pasted = 'mul_0123456789abcdef';

type Route = (request: HttpClientRequest.HttpClientRequest) => ReturnType<Answer>;

/** A server answering each `METHOD /path` with its route, and every other request as unreachable. */
const serverWith = (routes: Record<string, Route>) => {
  const sent: Array<HttpClientRequest.HttpClientRequest> = [];
  const answer: Answer = (request) => {
    sent.push(request);
    const route = routes[`${request.method} ${new URL(request.url).pathname}`];
    return route === undefined ? transportFailure(request) : route(request);
  };
  return { answer, sent };
};

/**
 * Starts the app over the phone's stores: a second start on the same stores is a restart. `signals`, when given,
 * replaces the device signals that never fire.
 */
const start = (answer: Answer, signals?: Layer.Layer<DeviceSignals>) =>
  Effect.gen(function* () {
    const client = appClientLayer(answer);
    const services = yield* Layer.build(
      sessionLayer.pipe(
        Layer.provideMerge(Environments.layer),
        Layer.provideMerge(signals === undefined ? client : Layer.merge(client, signals)),
      ),
    );
    return {
      session: Context.get(services, Session),
      environments: Context.get(services, Environments.Environments),
      services,
    };
  });

type App = Effect.Success<ReturnType<typeof start>>;

/** A started app with the test server remembered and `account` signed in by the given kind. */
const signedIn = (
  answer: Answer,
  kind: Environments.SignInKind,
  account = alice,
  secret = pasted,
  signals?: Layer.Layer<DeviceSignals>,
) =>
  Effect.gen(function* () {
    const app = yield* start(answer, signals);
    yield* app.environments.stage(testServerUrl);
    yield* app.environments.commit;
    expect(yield* signInHere(app.services, secret, kind, account)).toBe('signed-in');
    return app;
  });

/** The view with no server; `mayWork` is the address of the one whose token may still work. */
const gone = (mayWork?: string): SessionView => ({
  status: 'none',
  tokenMayWork: Option.fromUndefinedOr(mayWork),
});

const view = (app: App) => Effect.map(Stream.runHead(app.session.view), Option.getOrThrow);

const currentSecret = (app: App) =>
  Effect.map(
    Context.get(app.services, Credential).current,
    Option.map(({ secret }) => Redacted.value(secret)),
  );

/** The credential a request would be sent under now. */
const issued = (app: App) =>
  Effect.map(Context.get(app.services, Credential).current, Option.getOrThrow);

/** Replaces the active server, as setup's Continue does. */
const replaceServer = (app: App, url: string) =>
  Effect.andThen(app.environments.stage(url), app.environments.commit);

/**
 * Restarts the app signed in to the test server, with nothing read from the protected store yet. The next read of a
 * secret takes its value, completes `reading` and waits for `resume`; the reads after it do not wait.
 */
const restartedWithPausedRead = (answer: Answer, kind: Environments.SignInKind, secret = pasted) =>
  Effect.gen(function* () {
    // Its own scope ends the first run, so nothing it started sends anything later.
    yield* Effect.scoped(signedIn(answer, kind, alice, secret));
    const store = yield* SecretStore;
    const reading = yield* Deferred.make<void>();
    const resume = yield* Deferred.make<void>();
    // The start reads twice, to show the session and to renew it: both fail, which keeps the sign-in and caches none.
    const startReads = 2;
    const started = yield* Deferred.make<void>();
    let reads = 0;
    const app = yield* start(answer).pipe(
      Effect.provideService(SecretStore, {
        ...store,
        get: (name) => {
          reads += 1;
          if (reads <= startReads)
            return Effect.andThen(
              reads === startReads ? Deferred.succeed(started, undefined) : Effect.void,
              Effect.fail({ _tag: 'SecretFailure', cause: 'locked' } as unknown as SecretFailure),
            );
          if (reads !== startReads + 1) return store.get(name);
          return Effect.tap(store.get(name), () =>
            Effect.andThen(Deferred.succeed(reading, undefined), Deferred.await(resume)),
          );
        },
      }),
    );
    yield* Deferred.await(started);
    return { app, reading, resume };
  });

/** What was sent carrying the secret, in any header. */
const carrying = (sent: ReadonlyArray<HttpClientRequest.HttpClientRequest>, secret: string) =>
  sent.filter(({ headers }) =>
    Object.values({ ...headers }).some((value) => value.includes(secret)),
  );

/** A copy stored for the account, as a screen would keep one (adr-014 decision 10). */
const copyOf = (app: App, account: AccountId) =>
  Effect.gen(function* () {
    const environment = Option.getOrThrow(yield* app.environments.active).key;
    // None once signed out, when the copy is only read.
    const generation = Option.getOrElse(
      yield* app.environments.generation({ environment, account }),
      () => 0,
    );
    return app.environments.records(
      { environment, account: { id: account, generation } },
      Schema.String,
    );
  });

/** The keys in app storage that belong to the server. */
const holdingOf = (environment: EnvironmentKey) =>
  Effect.flatMap(KeyValueStore.KeyValueStore, (store) =>
    Effect.map(store.keys, (keys) => keys.filter((key) => key.includes(environment))),
  );

/** Waits until a sign-out has left the phone with no server. */
const settled = (app: App) =>
  Stream.runHead(Stream.filter(app.session.view, ({ status }) => status === 'none')).pipe(
    // The view shows it at the write that removes the server, just before what was stored under it goes.
    Effect.andThen(TestClock.adjust('1 second')),
  );

const promptOpen = (app: App) => Effect.map(Stream.runHead(app.session.prompt), Option.getOrThrow);

const run = <A, E>(
  effect: Effect.Effect<A, E, KeyValueStore.KeyValueStore | SecretStore | ImageFiles | Scope.Scope>,
) =>
  effect.pipe(
    Effect.scoped,
    Effect.provide(Layer.mergeAll(KeyValueStore.layerMemory, secretsInMemory, imagesInMemory)),
  );

const locked = Effect.fail(new SecretFailure({ cause: 'locked' }));

/** The phone's stores, whose operations a test fails or holds by replacing them; `restore` puts them back. */
const faultyPhone = Effect.gen(function* () {
  const secrets = yield* SecretStore;
  const store = yield* KeyValueStore.KeyValueStore;
  const faults: {
    secrets: Partial<SecretStore['Service']>;
    /** App storage fails to read a key that ends so. */
    unreadable: string | undefined;
    /** App storage refuses to write a key that ends so. */
    unwritable: string | undefined;
    /** App storage refuses to remove a key that ends so. */
    unremovable: string | undefined;
  } = { secrets: {}, unreadable: undefined, unwritable: undefined, unremovable: undefined };
  const layer = Layer.merge(
    Layer.succeed(SecretStore, {
      get: (id) => (faults.secrets.get ?? secrets.get)(id),
      set: (id, secret) => (faults.secrets.set ?? secrets.set)(id, secret),
      remove: (id) => (faults.secrets.remove ?? secrets.remove)(id),
      ids: Effect.suspend(() => faults.secrets.ids ?? secrets.ids),
      relist: secrets.relist,
    }),
    Layer.succeed(KeyValueStore.KeyValueStore, {
      ...store,
      get: (key) =>
        faults.unreadable !== undefined && key.endsWith(faults.unreadable)
          ? Effect.fail(
              new KeyValueStore.KeyValueStoreError({ method: 'get', key, message: 'busy' }),
            )
          : store.get(key),
      set: (key, value) =>
        faults.unwritable !== undefined && key.endsWith(faults.unwritable)
          ? Effect.fail(
              new KeyValueStore.KeyValueStoreError({ method: 'set', key, message: 'disk full' }),
            )
          : store.set(key, value),
      remove: (key) =>
        faults.unremovable !== undefined && key.endsWith(faults.unremovable)
          ? Effect.fail(
              new KeyValueStore.KeyValueStoreError({ method: 'remove', key, message: 'disk full' }),
            )
          : store.remove(key),
    }),
  );
  return {
    faults,
    layer,
    secrets,
    restore: Effect.sync(() => {
      faults.secrets = {};
      faults.unreadable = undefined;
      faults.unwritable = undefined;
      faults.unremovable = undefined;
    }),
  };
});

const refused = () => json(401, { error: 'invalid token' });
const workspaces = () => json(200, []);

describe('what the screens show', () => {
  const server = { key: EnvironmentKey.make('server-one'), url: testServerUrl };
  const at = { environment: server.key, url: server.url };
  const kept = Option.some(alice);
  /** Nothing stored on a remembered server, but what the case is about. */
  const stored = (over: Partial<Extract<Stored, { signingOut: false }>> = {}): Stored => ({
    server,
    signingOut: false,
    account: Option.none(),
    signIn: Option.none(),
    connected: false,
    ...over,
  });
  const signedOut = {
    status: 'signed-out',
    ...at,
    account: Option.none(),
    connected: false,
  } as const;

  it.each<[string, Stored, SessionView]>([
    [
      'nothing with no server',
      { server: undefined, tokenMayWork: Option.none() },
      { status: 'none', tokenMayWork: Option.none() },
    ],
    [
      'a token that may still work once its server is gone',
      { server: undefined, tokenMayWork: Option.some(testServerUrl) },
      { status: 'none', tokenMayWork: Option.some(testServerUrl) },
    ],
    [
      'a running sign-out',
      { server, signingOut: true, stopped: false },
      { status: 'signing-out', url: server.url, stopped: false },
    ],
    [
      'a sign-out the phone stopped',
      { server, signingOut: true, stopped: true },
      { status: 'signing-out', url: server.url, stopped: true },
    ],
    [
      'the account as signed in with its sign-in',
      stored({ account: kept, signIn: Option.some({ account: alice.id, kind: 'token' }) }),
      { status: 'signed-in', ...at, account: alice, kind: Option.some('token'), unreadable: false },
    ],
    [
      'the account as signed in when its sign-in cannot be read',
      stored({ account: kept, signIn: 'unreadable' }),
      { status: 'signed-in', ...at, account: alice, kind: Option.none(), unreadable: true },
    ],
    [
      'signed out when the sign-in cannot be read and no account is kept',
      stored({ signIn: 'unreadable' }),
      signedOut,
    ],
    [
      'signed out when the sign-in is of another account',
      stored({ account: kept, signIn: Option.some({ account: bob.id, kind: 'token' }) }),
      { ...signedOut, account: kept },
    ],
    [
      'signed out when a sign-in has no account',
      stored({ signIn: Option.some({ account: alice.id, kind: 'token' }) }),
      signedOut,
    ],
    ['signed out before a first connection', stored(), signedOut],
    [
      'signed out after a first connection',
      stored({ connected: true }),
      { ...signedOut, connected: true },
    ],
    [
      'signed out with the account kept',
      stored({ account: kept, connected: true }),
      { ...signedOut, account: kept, connected: true },
    ],
  ])('is %s', (_name, held, shown) => {
    //* When
    const view = viewOf(held);

    //* Then
    expect(view).toEqual(shown);
  });
});

describe('a sign-in', () => {
  it.effect('survives a restart', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({});
        yield* signedIn(server.answer, 'token');

        //* When
        const restarted = yield* start(server.answer);

        //* Then
        expect(yield* currentSecret(restarted)).toEqual(Option.some(pasted));
        expect(yield* view(restarted)).toMatchObject({ status: 'signed-in', account: alice });
      }),
    ),
  );

  it.effect('survives a request that cannot reach the server', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({});
        const app = yield* signedIn(server.answer, 'token');

        //* When
        const fiber = yield* Effect.forkChild(
          Effect.flip(Effect.provide(readWorkspaces, app.services)),
        );
        yield* TestClock.adjust(parameters.waitLimit);
        const failure = yield* Fiber.join(fiber);

        //* Then
        expect(failure.failure.kind).toBe('unreachable');
        expect(yield* currentSecret(app)).toEqual(Option.some(pasted));
        expect(yield* promptOpen(app)).toBe(false);
      }),
    ),
  );

  it.effect(
    'withholds requests and keeps the sign-in when the protected store cannot be read',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          const server = serverWith({ 'GET /api/workspaces': workspaces });
          yield* signedIn(server.answer, 'token');
          const store = yield* SecretStore;
          const failing = Layer.succeed(SecretStore, { ...store, get: () => locked });

          //* When
          const restarted = yield* start(server.answer).pipe(Effect.provide(failing));
          const failure = yield* Effect.flip(Effect.provide(readWorkspaces, restarted.services));

          //* Then
          expect(failure.failure.kind).toBe('sign-in-unreadable');
          expect(server.sent).toHaveLength(0);
          expect(yield* view(restarted)).toMatchObject({ status: 'signed-in', unreadable: true });
          expect(yield* promptOpen(restarted)).toBe(false);
        }),
      ),
  );
});

describe('a sign-in when a flag of a signed-out view cannot be read', () => {
  it.effect('is still shown', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({});
        const phone = yield* faultyPhone;
        yield* signedIn(server.answer, 'token').pipe(Effect.provide(phone.layer));
        phone.faults.unreadable = 'first-connection';

        //* When
        const restarted = yield* start(server.answer).pipe(Effect.provide(phone.layer));

        //* Then
        expect(yield* view(restarted)).toMatchObject({
          status: 'signed-in',
          account: alice,
          unreadable: false,
        });
      }),
    ),
  );
});

describe('a change of server', () => {
  it.effect('never sends the previous server sign-in to the new one', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({ 'GET /api/workspaces': workspaces });
        const app = yield* signedIn(server.answer, 'token');

        //* When
        const before = server.sent.length;
        yield* app.environments.stage('https://other.test');
        yield* app.environments.commit;
        const fiber = yield* Effect.forkChild(
          Effect.exit(Effect.provide(readWorkspaces, app.services)),
        );
        yield* TestClock.adjust(parameters.waitLimit);
        yield* Fiber.join(fiber);

        //* Then
        expect(
          server.sent
            .slice(before)
            .filter(({ headers }) => headers.authorization === `Bearer ${pasted}`),
        ).toEqual([]);
        expect(yield* currentSecret(app)).toEqual(Option.none());
      }),
    ),
  );

  const replacements = [
    ['another address', 'https://other.test'],
    ['the same address', testServerUrl],
  ] as const;

  it.effect.each(replacements)(
    'to %s sends nothing for a request whose secret was still being read',
    ([, url]) =>
      run(
        Effect.gen(function* () {
          //* Given
          const server = serverWith({ 'GET /api/workspaces': workspaces });
          const { app, reading, resume } = yield* restartedWithPausedRead(server.answer, 'token');
          const request = yield* Effect.forkChild(Effect.provide(readWorkspaces, app.services));
          yield* Deferred.await(reading);

          //* When
          yield* replaceServer(app, url);
          yield* signInHere(app.services, 'mul_replacement', 'token', bob);
          yield* Deferred.succeed(resume, undefined);
          const exit = yield* Fiber.await(request);

          //* Then
          expect(carrying(server.sent, pasted)).toEqual([]);
          expect(Exit.hasInterrupts(exit)).toBe(true);
          expect(yield* currentSecret(app)).toEqual(Option.some('mul_replacement'));
        }),
      ),
  );

  it.effect('sends no session to renew when its secret was still being read', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({ 'GET /api/me': () => json(200, alice) });
        const { app, reading, resume } = yield* restartedWithPausedRead(
          server.answer,
          'session',
          'session-one',
        );
        const before = server.sent.length;
        const renewal = yield* Effect.forkChild(app.session.renew);
        yield* Deferred.await(reading);

        //* When
        yield* replaceServer(app, testServerUrl);
        yield* Deferred.succeed(resume, undefined);
        yield* Fiber.join(renewal);

        //* Then
        expect(carrying(server.sent.slice(before), 'session-one')).toEqual([]);
      }),
    ),
  );

  it.effect('stops a renewal in flight and keeps the new sign-in', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const asked = yield* Deferred.make<void>();
        const stopped = yield* Deferred.make<void>();
        const server = serverWith({
          'GET /api/me': () =>
            Effect.andThen(Deferred.succeed(asked, undefined), Effect.never).pipe(
              Effect.onInterrupt(() => Deferred.succeed(stopped, undefined)),
            ),
        });
        const app = yield* signedIn(server.answer, 'session', alice, 'session-one');
        const renewal = yield* Effect.forkChild(app.session.renew);
        yield* Deferred.await(asked);

        //* When
        yield* replaceServer(app, testServerUrl);
        yield* signInHere(app.services, 'session-new', 'session', alice);
        yield* Deferred.await(stopped);
        const exit = yield* Fiber.await(renewal);

        //* Then
        expect(exit).toStrictEqual(Exit.void);
        expect(yield* currentSecret(app)).toEqual(Option.some('session-new'));
      }),
    ),
  );

  it.effect('sends no token to withdraw when its secret was still being read', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({
          'GET /api/tokens': () => json(200, []),
          'GET /api/me': () => json(200, alice),
        });
        const { app, reading, resume } = yield* restartedWithPausedRead(server.answer, 'token');
        const signingOut = yield* Effect.forkChild(app.session.signOut);
        yield* Deferred.await(reading);

        //* When
        yield* replaceServer(app, testServerUrl);
        yield* Deferred.succeed(resume, undefined);
        yield* Fiber.await(signingOut);

        //* Then
        expect(carrying(server.sent, pasted)).toEqual([]);
      }),
    ),
  );

  it.effect('ends a sign-out without an error when the server is forgotten as it starts', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const store = yield* KeyValueStore.KeyValueStore;
        const reading = yield* Deferred.make<void>();
        const resume = yield* Deferred.make<void>();
        let afterRead = (_key: string): Effect.Effect<void> => Effect.void;
        const server = serverWith({ 'GET /api/tokens': () => json(200, []) });
        const app = yield* signedIn(server.answer, 'token').pipe(
          Effect.provideService(KeyValueStore.KeyValueStore, {
            ...store,
            get: (key) => Effect.tap(store.get(key), () => afterRead(key)),
          }),
        );
        // The sign-out has read whose it is, and has recorded and shown nothing yet.
        afterRead = (key) => {
          if (!key.endsWith('/account')) return Effect.void;
          afterRead = () => Effect.void;
          return Effect.andThen(Deferred.succeed(reading, undefined), Deferred.await(resume));
        };
        const { key } = Option.getOrThrow(yield* app.environments.active);
        const signingOut = yield* Effect.forkChild(app.session.signOut);
        yield* Deferred.await(reading);

        //* When
        yield* app.environments.forget(key);
        yield* Deferred.succeed(resume, undefined);
        const exit = yield* Fiber.await(signingOut);

        //* Then
        expect(exit).toStrictEqual(Exit.void);
        expect(yield* view(app)).toEqual(gone());
        expect(yield* currentSecret(app)).toEqual(Option.none());
        expect(carrying(server.sent, pasted)).toEqual([]);
      }),
    ),
  );

  it.effect('stops a request in flight, whose late refusal leaves the new sign-in', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const asked = yield* Deferred.make<void>();
        const answered = yield* Deferred.make<void>();
        const server = serverWith({
          'GET /api/workspaces': () =>
            Effect.andThen(Deferred.succeed(asked, undefined), Deferred.await(answered)).pipe(
              Effect.as(refused()),
            ),
        });
        const app = yield* signedIn(server.answer, 'token');
        const request = yield* Effect.forkChild(Effect.provide(readWorkspaces, app.services));
        yield* Deferred.await(asked);

        //* When
        yield* replaceServer(app, testServerUrl);
        yield* signInHere(app.services, pasted, 'token', alice);
        yield* Deferred.succeed(answered, undefined);
        const exit = yield* Fiber.await(request);

        //* Then
        expect(Exit.hasInterrupts(exit)).toBe(true);
        expect(yield* view(app)).toMatchObject({ status: 'signed-in', account: alice });
        expect(yield* promptOpen(app)).toBe(false);
      }),
    ),
  );

  it.effect('keeps a new sign-in with the same token when the old refusal is told late', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* signedIn(serverWith({}).answer, 'token');
        const old = yield* issued(app);
        yield* replaceServer(app, testServerUrl);
        yield* signInHere(app.services, pasted, 'token', alice);

        //* When
        yield* Context.get(app.services, RefusedCredential).signal(Option.some(old));

        //* Then
        expect(yield* currentSecret(app)).toEqual(Option.some(pasted));
        expect(yield* view(app)).toMatchObject({ status: 'signed-in', account: alice });
        expect(yield* promptOpen(app)).toBe(false);
      }),
    ),
  );

  it.effect.each(replacements)(
    'to %s opens no prompt for a refusal still being handled',
    ([, url]) =>
      run(
        Effect.gen(function* () {
          //* Given
          const { app, reading, resume } = yield* restartedWithPausedRead(
            serverWith({}).answer,
            'token',
          );
          const server = yield* Context.get(app.services, Server).current;
          const handling = yield* Effect.forkChild(
            Context.get(app.services, RefusedCredential).signal(
              Option.some({ secret: Redacted.make(pasted), server }),
            ),
          );
          yield* Deferred.await(reading);

          //* When
          yield* replaceServer(app, url);
          yield* Deferred.succeed(resume, undefined);
          yield* Fiber.join(handling);
          yield* signInHere(app.services, 'mul_replacement', 'token', bob);

          //* Then
          expect(yield* promptOpen(app)).toBe(false);
          expect(yield* currentSecret(app)).toEqual(Option.some('mul_replacement'));
          expect(yield* view(app)).toMatchObject({ status: 'signed-in', account: bob });
        }),
      ),
  );

  it.effect('saves no sign-in the previous server accepted', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* signedIn(serverWith({}).answer, 'token');
        const { server: previous } = yield* issued(app);
        yield* replaceServer(app, testServerUrl);

        //* When
        const completion = yield* app.session.complete(
          Redacted.make('mul_late'),
          'token',
          alice,
          previous,
        );

        //* Then
        expect(completion).toBe('stale');
        expect(yield* currentSecret(app)).toEqual(Option.none());
      }),
    ),
  );
});

describe('signing in to a replacement server', () => {
  const otherUrl = 'https://other.test';

  /** Stages a replacement, and signs in to it as its form does once that server accepted the secret. */
  const staging = (app: App) =>
    Effect.gen(function* () {
      yield* app.environments.stage(otherUrl);
      const { server } = Option.getOrThrow(yield* app.environments.staged);
      return {
        server,
        complete: app.session.complete(Redacted.make('mul_replacement'), 'token', bob, server),
      };
    });

  it.effect('sends each server only its own credential while both are open', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({
          'GET /api/workspaces': workspaces,
          'GET /api/me': () => json(200, bob),
        });
        const app = yield* signedIn(server.answer, 'token');
        const { server: replacement } = yield* staging(app);

        //* When
        yield* readAccountWith({
          secret: Redacted.make('mul_replacement'),
          server: replacement,
        }).pipe(Effect.provide(app.services));
        yield* Effect.provide(readWorkspaces, app.services);

        //* Then
        const originsOf = (secret: string) =>
          carrying(server.sent, secret).map(({ url }) => new URL(url).origin);
        expect(originsOf('mul_replacement')).toEqual([otherUrl]);
        expect(originsOf(pasted)).toEqual([testServerUrl]);
      }),
    ),
  );

  // The two writes a switch makes in app storage: the new server's account, then the index that makes it active.
  for (const { name, unwritable } of [
    {
      name: 'leaves the server in use signed in when the phone cannot save it, until its retry',
      unwritable: 'environments',
    },
    {
      name: "keeps the server in use when the phone refuses the replacement's account",
      unwritable: '/account',
    },
  ])
    it.effect(name, () =>
      run(
        Effect.gen(function* () {
          //* Given
          const phone = yield* faultyPhone;
          const app = yield* signedIn(serverWith({}).answer, 'token').pipe(
            Effect.provide(phone.layer),
          );
          const { complete } = yield* staging(app);
          phone.faults.unwritable = unwritable;

          //* When
          const failure = yield* Effect.flip(complete);
          const meanwhile = { secret: yield* currentSecret(app), view: yield* view(app) };
          yield* phone.restore;
          const retried = yield* failure.retry;

          //* Then
          expect(meanwhile.secret).toEqual(Option.some(pasted));
          expect(meanwhile.view).toMatchObject({
            status: 'signed-in',
            url: testServerUrl,
            account: alice,
          });
          expect(retried).toBe('signed-in');
          expect(yield* currentSecret(app)).toEqual(Option.some('mul_replacement'));
          expect(yield* view(app)).toMatchObject({ url: otherUrl, account: bob });
          expect(yield* phone.secrets.ids).toHaveLength(1);
        }),
      ),
    );

  it.effect('ends whole on the replacement when it is given up during the switch', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const store = yield* KeyValueStore.KeyValueStore;
        let beforeWrite = (_key: string): Effect.Effect<void> => Effect.void;
        const app = yield* signedIn(serverWith({}).answer, 'token').pipe(
          Effect.provideService(KeyValueStore.KeyValueStore, {
            ...store,
            set: (key, value) => Effect.andThen(beforeWrite(key), store.set(key, value)),
          }),
        );
        const { complete } = yield* staging(app);
        const replacement = Option.getOrThrow(yield* app.environments.pending);
        const switching = yield* Deferred.make<void>();
        const written = yield* Deferred.make<void>();
        beforeWrite = (key) =>
          key === 'environments'
            ? Effect.andThen(Deferred.succeed(switching, undefined), Deferred.await(written))
            : Effect.void;

        //* When
        const completing = yield* Effect.forkChild(complete);
        yield* Deferred.await(switching);
        const givingUp = yield* Effect.forkChild(app.environments.discard(replacement.key));
        yield* Effect.yieldNow;
        yield* Deferred.succeed(written, undefined);
        const completion = yield* Fiber.join(completing);
        yield* Fiber.join(givingUp);

        //* Then
        expect(completion).toBe('signed-in');
        expect(yield* app.environments.active).toEqual(Option.some(replacement));
        expect(yield* currentSecret(app)).toEqual(Option.some('mul_replacement'));
        expect(yield* view(app)).toMatchObject({
          status: 'signed-in',
          url: otherUrl,
          account: bob,
        });
      }),
    ),
  );

  it.effect('saves nothing once the replacement was given up', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* signedIn(serverWith({}).answer, 'token');
        const { complete } = yield* staging(app);
        const { key } = Option.getOrThrow(yield* app.environments.pending);
        yield* app.environments.discard(key);

        //* When
        const completion = yield* complete;

        //* Then
        expect(completion).toBe('stale');
        expect(yield* currentSecret(app)).toEqual(Option.some(pasted));
        expect(yield* (yield* SecretStore).ids).toHaveLength(1);
      }),
    ),
  );

  it.effect('saves nothing when another server is chosen during the save', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const thirdUrl = 'https://third.test';
        const store = yield* KeyValueStore.KeyValueStore;
        let beforeWrite = (_key: string): Effect.Effect<void> => Effect.void;
        const app = yield* signedIn(serverWith({}).answer, 'token').pipe(
          Effect.provideService(KeyValueStore.KeyValueStore, {
            ...store,
            set: (key, value) => Effect.andThen(beforeWrite(key), store.set(key, value)),
          }),
        );
        const { complete } = yield* staging(app);
        const saving = yield* Deferred.make<void>();
        const written = yield* Deferred.make<void>();
        beforeWrite = (key) =>
          key.endsWith('/account')
            ? Effect.andThen(Deferred.succeed(saving, undefined), Deferred.await(written))
            : Effect.void;

        //* When
        const completing = yield* Effect.forkChild(complete);
        yield* Deferred.await(saving);
        // The write holds the lock, so this choice is next in line for it, ahead of the switch.
        const choosing = yield* Effect.forkChild(app.environments.stage(thirdUrl));
        yield* Effect.yieldNow;
        yield* Deferred.succeed(written, undefined);
        const completion = yield* Fiber.join(completing);
        const third = yield* Fiber.join(choosing);

        //* Then
        expect(completion).toBe('stale');
        expect(yield* app.environments.pending).toEqual(Option.some(third));
        expect(yield* currentSecret(app)).toEqual(Option.some(pasted));
        expect(yield* view(app)).toMatchObject({
          status: 'signed-in',
          url: testServerUrl,
          account: alice,
        });
        expect(yield* (yield* SecretStore).ids).toHaveLength(1);
      }),
    ),
  );

  it.effect('does not wait for a sign-out the old server never answers', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const asked = yield* Deferred.make<void>();
        const server = serverWith({
          'GET /api/tokens': () => Effect.andThen(Deferred.succeed(asked, undefined), Effect.never),
        });
        const app = yield* signedIn(server.answer, 'token');
        yield* Effect.forkChild(app.session.signOut);
        yield* Deferred.await(asked);
        const { complete } = yield* staging(app);

        //* When
        const completion = yield* complete;

        //* Then
        expect(completion).toBe('signed-in');
        expect(yield* view(app)).toMatchObject({ status: 'signed-in', account: bob });
      }),
    ),
  );

  it.effect('drops a reply of the old server that ends after the switch', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* signedIn(serverWith({}).answer, 'token');
        const old = yield* issued(app);
        const copy = yield* copyOf(app, alice.id);
        const { complete } = yield* staging(app);
        yield* complete;

        //* When
        yield* copy.set('agents', 'late agents of the old server');
        yield* Context.get(app.services, RefusedCredential).signal(Option.some(old));

        //* Then
        const store = yield* KeyValueStore.KeyValueStore;
        for (const key of yield* store.keys)
          expect(yield* store.get(key)).not.toContain('late agents');
        expect(yield* view(app)).toMatchObject({ status: 'signed-in', account: bob });
        expect(yield* promptOpen(app)).toBe(false);
      }),
    ),
  );
});

describe('a refused credential', () => {
  it.effect('ends the sign-in, keeps its copy readable and offers the prompt', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({ 'GET /api/workspaces': refused });
        const app = yield* signedIn(server.answer, 'token');
        yield* (yield* copyOf(app, alice.id)).set('agents', 'agents of Alice');

        //* When
        const failure = yield* Effect.flip(Effect.provide(readWorkspaces, app.services));

        //* Then
        expect(failure.failure.kind).toBe('signed-out');
        expect(yield* currentSecret(app)).toEqual(Option.none());
        expect(yield* view(app)).toMatchObject({
          status: 'signed-out',
          account: Option.some(alice),
        });
        expect(yield* (yield* copyOf(app, alice.id)).get('agents')).toEqual(
          Option.some('agents of Alice'),
        );
        expect(yield* promptOpen(app)).toBe(true);
      }),
    ),
  );

  it.effect('offers the prompt once, not again for a request sent after it', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({ 'GET /api/workspaces': refused });
        const app = yield* signedIn(server.answer, 'token');
        yield* Effect.flip(Effect.provide(readWorkspaces, app.services));
        yield* app.session.closePrompt;

        //* When
        const failure = yield* Effect.flip(Effect.provide(readWorkspaces, app.services));

        //* Then
        expect(failure.failure.kind).toBe('signed-out');
        expect(yield* promptOpen(app)).toBe(false);
      }),
    ),
  );

  it.effect('changes nothing when it was sent under a secret no longer current', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({});
        const app = yield* signedIn(server.answer, 'token');

        //* When
        const { server: on } = yield* issued(app);
        yield* Context.get(app.services, RefusedCredential).signal(
          Option.some({ secret: Redacted.make('mul_older'), server: on }),
        );

        //* Then
        expect(yield* currentSecret(app)).toEqual(Option.some(pasted));
        expect(yield* promptOpen(app)).toBe(false);
      }),
    ),
  );

  it.effect('of a deleted account explains it and offers no prompt', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({
          'GET /api/workspaces': () =>
            json(401, { error: 'account deleted', code: 'account_deleted' }),
        });
        const app = yield* signedIn(server.answer, 'token');

        //* When
        const failure = yield* Effect.flip(Effect.provide(readWorkspaces, app.services));

        //* Then
        expect(failure.failure).toMatchObject({ kind: 'not-allowed', reason: 'account-deleted' });
        expect(yield* promptOpen(app)).toBe(false);
      }),
    ),
  );
});

describe('signing in again', () => {
  it.effect('as the same account restores its copy', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({ 'GET /api/workspaces': refused });
        const app = yield* signedIn(server.answer, 'token');
        yield* (yield* copyOf(app, alice.id)).set('agents', 'agents of Alice');
        yield* Effect.flip(Effect.provide(readWorkspaces, app.services));

        //* When
        yield* signInHere(app.services, 'mul_renewedpaste', 'token', alice);

        //* Then
        expect(yield* (yield* copyOf(app, alice.id)).get('agents')).toEqual(
          Option.some('agents of Alice'),
        );
        expect(yield* currentSecret(app)).toEqual(Option.some('mul_renewedpaste'));
      }),
    ),
  );

  it.effect('as a different account removes the previous account data first', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({ 'GET /api/workspaces': refused });
        const app = yield* signedIn(server.answer, 'token');
        yield* (yield* copyOf(app, alice.id)).set('agents', 'agents of Alice');
        yield* Effect.flip(Effect.provide(readWorkspaces, app.services));

        //* When
        yield* signInHere(app.services, 'mul_bobspasted', 'token', bob);

        //* Then
        expect(yield* (yield* copyOf(app, alice.id)).get('agents')).toEqual(Option.none());
        expect(yield* view(app)).toMatchObject({ status: 'signed-in', account: bob });
      }),
    ),
  );
});

describe('renewing a session', () => {
  const renewing = (reply: () => Response) => serverWith({ 'GET /api/me': reply });

  it.effect(
    'sends the session as the cookie and keeps the renewed one under the same sign-in',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          const server = renewing(() =>
            json(200, alice, { 'set-cookie': 'multica_auth=session-two; Path=/; HttpOnly' }),
          );
          const app = yield* signedIn(server.answer, 'session', alice, 'session-one');

          //* When
          yield* app.session.renew;

          //* Then
          const [renewal] = server.sent;
          expect(renewal?.headers.cookie).toBe('multica_auth=session-one');
          expect(renewal?.headers.authorization).toBeUndefined();
          // The reply carries the person's details, and sign-out does not reach the platform's HTTP cache.
          expect(renewal?.headers['cache-control']).toBe('no-store');
          expect(yield* currentSecret(app)).toEqual(Option.some('session-two'));
        }),
      ),
  );

  it.effect('renews on a return to the app (adr-014 decision 3)', () =>
    run(
      Effect.gen(function* () {
        //* Given
        // The renewal on start renews nothing; only the one on return sends a new session.
        let returned = false;
        const server = renewing(() =>
          returned
            ? json(200, alice, { 'set-cookie': 'multica_auth=session-two; Path=/; HttpOnly' })
            : json(200, alice),
        );
        const signals = yield* fakeSignals;
        const app = yield* signedIn(server.answer, 'session', alice, 'session-one', signals.layer);
        yield* TestClock.adjust(parameters.waitLimit);
        const before = server.sent.length;
        returned = true;

        //* When
        yield* signals.app('background');
        yield* TestClock.adjust(parameters.waitLimit);
        const sentWhileAway = server.sent.slice(before);
        yield* signals.app('active');
        yield* TestClock.adjust(parameters.waitLimit);

        //* Then
        expect(sentWhileAway).toEqual([]);
        const renewals = server.sent
          .slice(before)
          .filter(({ method, url }) => method === 'GET' && new URL(url).pathname === '/api/me');
        expect(renewals).toHaveLength(1);
        expect(renewals[0]?.headers.cookie).toBe('multica_auth=session-one');
        expect(yield* currentSecret(app)).toEqual(Option.some('session-two'));
      }),
    ),
  );

  it.effect.each([
    { reply: 'sets only another cookie', setCookie: 'other=x; Path=/', kept: 'session-one' },
    { reply: 'clears the cookie', setCookie: 'multica_auth=; Max-Age=0', kept: 'session-one' },
    {
      reply: 'sets it after a cookie with an Expires date',
      setCookie:
        'other=x; Expires=Wed, 06 Jan 2027 10:00:00 GMT; Path=/, multica_auth=session-two; Path=/',
      kept: 'session-two',
    },
  ])('holds $kept when the reply $reply', ({ setCookie, kept }) =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = renewing(() => json(200, alice, { 'set-cookie': setCookie }));
        const app = yield* signedIn(server.answer, 'session', alice, 'session-one');

        //* When
        yield* app.session.renew;

        //* Then
        expect(yield* currentSecret(app)).toEqual(Option.some(kept));
      }),
    ),
  );

  it.effect('keeps the session when the server refuses it', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = renewing(refused);
        const app = yield* signedIn(server.answer, 'session', alice, 'session-one');

        //* When
        yield* app.session.renew;

        //* Then
        expect(yield* currentSecret(app)).toEqual(Option.some('session-one'));
        expect(yield* promptOpen(app)).toBe(false);
      }),
    ),
  );

  it.effect('never renews a pasted token', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = renewing(() => json(200, alice));
        const app = yield* signedIn(server.answer, 'token');

        //* When
        yield* app.session.renew;

        //* Then
        expect(server.sent).toHaveLength(0);
      }),
    ),
  );
});

describe('a start with a sign-out left unfinished', () => {
  /** A phone whose app was closed during a sign-out, while the server did not answer. */
  const cutShort = (answer: Answer) =>
    Effect.scoped(
      Effect.gen(function* () {
        const app = yield* signedIn(answer, 'token');
        yield* Effect.forkChild(app.session.signOut);
        yield* TestClock.adjust('1 second');
      }),
    );

  const stalled = () => serverWith({ 'GET /api/tokens': () => Effect.never });

  it.effect('opens at once, uses the sign-in no more and finishes behind it', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = stalled();
        yield* cutShort(server.answer);

        //* When
        // The test clock stands still, so a start that waited for the server would never end.
        const restarted = yield* start(server.answer);

        //* Then
        expect(yield* view(restarted)).toEqual({
          status: 'signing-out',
          url: testServerUrl,
          stopped: false,
        });
        expect(yield* currentSecret(restarted)).toEqual(Option.none());
        const secrets = yield* SecretStore;
        expect(yield* secrets.ids).toHaveLength(1);
        yield* TestClock.adjust(parameters.waitLimit);
        expect(yield* secrets.ids).toEqual([]);
        expect(yield* view(restarted)).toEqual(gone(testServerUrl));
        const store = yield* KeyValueStore.KeyValueStore;
        expect((yield* store.keys).filter((key) => key.endsWith('/sign-out'))).toEqual([]);
      }),
    ),
  );

  it.effect('never sends the token to a server chosen meanwhile', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = stalled();
        yield* cutShort(server.answer);
        const restarted = yield* start(server.answer);
        yield* TestClock.adjust('1 second');

        //* When
        yield* restarted.environments.stage('https://other.test');
        yield* restarted.environments.commit;
        yield* TestClock.adjust(parameters.waitLimit);

        //* Then
        expect(server.sent.filter(({ url }) => url.startsWith('https://other.test'))).toEqual([]);
        expect(yield* view(restarted)).toMatchObject({ url: 'https://other.test' });
      }),
    ),
  );

  it.effect('never sends a token read before the change of server to the server chosen', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = stalled();
        yield* cutShort(server.answer);
        const before = server.sent.length;
        const secrets = yield* SecretStore;
        const reached = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();
        // The secret is read, and held before the withdrawal can send its first request.
        const holding = Layer.succeed(SecretStore, {
          ...secrets,
          get: (id) =>
            secrets
              .get(id)
              .pipe(
                Effect.tap(() =>
                  Effect.andThen(Deferred.succeed(reached, undefined), Deferred.await(release)),
                ),
              ),
        });
        const restarted = yield* start(server.answer).pipe(Effect.provide(holding));
        yield* Deferred.await(reached);

        //* When
        yield* restarted.environments.stage('https://other.test');
        yield* restarted.environments.commit;
        yield* Deferred.succeed(release, undefined);
        yield* TestClock.adjust(parameters.waitLimit);

        //* Then
        expect(server.sent.slice(before)).toEqual([]);
      }),
    ),
  );

  it.effect('shows nothing of the account while the phone refuses to remove it', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({});
        const app = yield* signedIn(server.answer, 'token');
        const environment = Option.getOrThrow(yield* app.environments.active).key;
        const store = yield* KeyValueStore.KeyValueStore;
        yield* store.set(
          `environment/${environment}/sign-out`,
          JSON.stringify({ version: 1, value: { account: alice.id } }),
        );
        const refuse = Effect.fail(
          new KeyValueStore.KeyValueStoreError({ method: 'remove', message: 'refused' }),
        );
        const refusing = Layer.succeed(
          KeyValueStore.KeyValueStore,
          KeyValueStore.make({ ...store, remove: () => refuse, clearPrefix: () => refuse }),
        );

        //* When
        const restarted = yield* start(server.answer).pipe(Effect.provide(refusing));

        //* Then
        expect(yield* view(restarted)).toEqual({
          status: 'signing-out',
          url: testServerUrl,
          stopped: true,
        });
        expect(yield* currentSecret(restarted)).toEqual(Option.none());
      }),
    ),
  );

  it.effect('saves no sign-in made before it finishes, as its server goes', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = stalled();
        yield* cutShort(server.answer);
        const restarted = yield* start(server.answer);

        //* When
        const completing = yield* Effect.forkChild(
          signInHere(restarted.services, 'mul_newsignin00', 'token', alice),
        );
        yield* TestClock.adjust(parameters.waitLimit);
        yield* TestClock.adjust(parameters.waitLimit);

        //* Then
        expect(yield* Fiber.join(completing)).toBe('stale');
        expect(yield* view(restarted)).toEqual(gone(testServerUrl));
        expect(yield* (yield* SecretStore).ids).toEqual([]);
      }),
    ),
  );
});

describe('signing out', () => {
  const tokenList = (prefixes: ReadonlyArray<string>) => () =>
    json(
      200,
      prefixes.map((token_prefix, index) => ({
        id: `token-${index}`,
        token_prefix,
        name: 'phone',
      })),
    );

  it.effect('warns when the server forbids the withdrawal and the token still works', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({
          'GET /api/tokens': () => json(403, { error: 'forbidden' }),
          'GET /api/me': () => json(200, alice),
        });
        const app = yield* signedIn(server.answer, 'token');

        //* When
        yield* app.session.signOut;

        //* Then
        expect(yield* view(app)).toEqual(gone(testServerUrl));
      }),
    ),
  );

  it.effect('deletes nothing and warns when an entry of the list cannot be read', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({
          'GET /api/tokens': () =>
            json(200, [{ id: 'token-0', token_prefix: pasted.slice(0, 12) }, { id: 'token-1' }]),
          'DELETE /api/tokens/token-0': () => new Response(null, { status: 204 }),
          'GET /api/me': () => json(200, alice),
        });
        const app = yield* signedIn(server.answer, 'token');

        //* When
        yield* app.session.signOut;

        //* Then
        expect(server.sent.filter(({ method }) => method === 'DELETE')).toEqual([]);
        expect(yield* view(app)).toEqual(gone(testServerUrl));
      }),
    ),
  );

  it.effect('withdraws a pasted token, removes the account data and the server', () =>
    run(
      Effect.gen(function* () {
        //* Given
        let withdrawn = false;
        const server = serverWith({
          'GET /api/tokens': tokenList([pasted.slice(0, 12), 'mul_other000']),
          'DELETE /api/tokens/token-0': () => {
            withdrawn = true;
            return new Response(null, { status: 204 });
          },
          'GET /api/me': () => (withdrawn ? refused() : json(200, alice)),
        });
        const app = yield* signedIn(server.answer, 'token');
        yield* (yield* copyOf(app, alice.id)).set('agents', 'agents of Alice');
        yield* app.session.saveDraft('active', {
          email: alice.email,
          requestedAt: yield* DateTime.now,
        });
        const { key } = Option.getOrThrow(yield* app.environments.active);
        const before = yield* holdingOf(key);

        //* When
        yield* app.session.signOut;

        //* Then
        expect(yield* view(app)).toEqual(gone());
        expect(yield* currentSecret(app)).toEqual(Option.none());
        expect(yield* app.environments.active).toEqual(Option.none());
        expect(before).not.toEqual([]);
        expect(yield* holdingOf(key)).toEqual([]);
        expect(yield* (yield* SecretStore).ids).toEqual([]);
      }),
    ),
  );

  it.effect(
    'asks the server to withdraw the token before removing its secret, then the server',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          const secrets = yield* SecretStore;
          const store = yield* KeyValueStore.KeyValueStore;
          const order: Array<string> = [];
          const server = serverWith({
            'GET /api/tokens': tokenList([pasted.slice(0, 12)]),
            'DELETE /api/tokens/token-0': () => {
              order.push('withdrawal');
              return new Response(null, { status: 204 });
            },
            'GET /api/me': () => {
              order.push('check');
              return refused();
            },
          });
          const recording = Layer.succeed(SecretStore, {
            ...secrets,
            remove: (id) =>
              Effect.andThen(
                Effect.sync(() => order.push('secret removed')),
                secrets.remove(id),
              ),
          });
          const app = yield* signedIn(server.answer, 'token').pipe(
            Effect.provide(recording),
            Effect.provideService(KeyValueStore.KeyValueStore, {
              ...store,
              // The one write that leaves the phone with no server.
              set: (key, value) =>
                Effect.andThen(
                  Effect.sync(() => {
                    if (key === 'environments' && !String(value).includes(testServerUrl))
                      order.push('server removed');
                  }),
                  store.set(key, value),
                ),
            }),
          );

          //* When
          yield* app.session.signOut;

          //* Then
          expect([...new Set(order)]).toEqual([
            'withdrawal',
            'check',
            'secret removed',
            'server removed',
          ]);
        }),
      ),
  );

  it.effect('empties the record of what the client did', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* signedIn(serverWith({}).answer, 'token');
        const entries = Effect.flatMap(
          Context.get(app.services, Server).current,
          ({ activity }) => activity.entries,
        );
        const signingOut = yield* Effect.forkChild(app.session.signOut);
        // The first request of the withdrawal has failed by then.
        yield* TestClock.adjust(1);
        yield* TestClock.adjust('2 seconds');
        const during = yield* entries;

        //* When
        yield* TestClock.adjust(parameters.waitLimit);
        yield* Fiber.join(signingOut);

        //* Then
        expect(during.length).toBeGreaterThan(0);
        expect(yield* entries).toEqual([]);
      }),
    ),
  );

  it.effect('deletes nothing and warns when two tokens match the prefix', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({
          'GET /api/tokens': tokenList([pasted.slice(0, 12), pasted.slice(0, 12)]),
          'GET /api/me': () => json(200, alice),
        });
        const app = yield* signedIn(server.answer, 'token');

        //* When
        yield* app.session.signOut;

        //* Then
        expect(yield* view(app)).toEqual(gone(testServerUrl));
        expect(server.sent.map(({ method }) => method)).not.toContain('DELETE');
        expect(yield* currentSecret(app)).toEqual(Option.none());
      }),
    ),
  );

  it.effect('warns when the deletion fails and the token still works', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({
          'GET /api/tokens': tokenList([pasted.slice(0, 12)]),
          'DELETE /api/tokens/token-0': () => json(500, { error: 'internal' }),
          'GET /api/me': () => json(200, alice),
        });
        const app = yield* signedIn(server.answer, 'token');

        //* When
        yield* app.session.signOut;

        //* Then
        expect(yield* view(app)).toEqual(gone(testServerUrl));
        expect(yield* currentSecret(app)).toEqual(Option.none());
      }),
    ),
  );

  it.effect('warns when the server never answers', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({
          'GET /api/tokens': () => Effect.never,
          'GET /api/me': () => Effect.never,
        });
        const app = yield* signedIn(server.answer, 'token');

        //* When
        const fiber = yield* Effect.forkChild(app.session.signOut);
        yield* TestClock.adjust(parameters.waitLimit);
        yield* Fiber.join(fiber);

        //* Then
        expect(yield* view(app)).toEqual(gone(testServerUrl));
        expect(yield* currentSecret(app)).toEqual(Option.none());
      }),
    ),
  );

  it.effect('waits one limit in all when the list and the deletion are slow', () =>
    run(
      Effect.gen(function* () {
        //* Given
        // Just under the limit of one attempt, so each succeeds.
        const delay = Duration.subtract(parameters.attemptLimit, Duration.seconds(1));
        const slow = (reply: () => Response) => () => Effect.delay(Effect.sync(reply), delay);
        const server = serverWith({
          'GET /api/tokens': slow(tokenList([pasted.slice(0, 12)])),
          'DELETE /api/tokens/token-0': slow(() => new Response(null, { status: 204 })),
          'GET /api/me': () => Effect.never,
        });
        const app = yield* signedIn(server.answer, 'token');

        //* When
        const fiber = yield* Effect.forkChild(app.session.signOut);
        // Each step lets the request that follows be sent; together they make the wait limit.
        yield* TestClock.adjust(delay);
        yield* TestClock.adjust(delay);
        yield* TestClock.adjust(Duration.subtract(parameters.waitLimit, Duration.times(delay, 2)));
        yield* Fiber.join(fiber);

        //* Then
        expect(server.sent.map(({ method }) => method).slice(0, 3)).toEqual([
          'GET',
          'DELETE',
          'GET',
        ]);
        expect(yield* view(app)).toEqual(gone(testServerUrl));
        expect(yield* currentSecret(app)).toEqual(Option.none());
      }),
    ),
  );

  it.effect('finishes offline and warns that the token may still work', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({});
        const app = yield* signedIn(server.answer, 'token');

        //* When
        const fiber = yield* Effect.forkChild(app.session.signOut);
        yield* TestClock.adjust(parameters.waitLimit);
        yield* Fiber.join(fiber);

        //* Then
        expect(yield* view(app)).toEqual(gone(testServerUrl));
        expect(yield* currentSecret(app)).toEqual(Option.none());
      }),
    ),
  );

  it.effect('of a code session sends nothing and needs no withdrawal', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({ 'GET /api/me': () => json(200, alice) });
        const app = yield* signedIn(server.answer, 'session', alice, 'session-one');
        // The renewal of the start is over, so what is sent next is the sign-out's.
        yield* TestClock.adjust(parameters.waitLimit);
        const sentBefore = server.sent.length;

        //* When
        yield* app.session.signOut;

        //* Then
        expect(yield* view(app)).toEqual(gone());
        expect(server.sent).toHaveLength(sentBefore);
        expect(yield* currentSecret(app)).toEqual(Option.none());
      }),
    ),
  );

  it.effect('does nothing when no server is set up', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* start(serverWith({}).answer);

        //* When
        const exit = yield* Effect.exit(app.session.signOut);

        //* Then
        expect(exit).toStrictEqual(Exit.void);
        expect(yield* view(app)).toEqual(gone());
      }),
    ),
  );

  it.effect('does nothing when already signed out', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* signedIn(serverWith({}).answer, 'session');
        yield* app.session.signOut;
        const signedOut = yield* view(app);

        //* When
        const exit = yield* Effect.exit(app.session.signOut);

        //* Then
        expect(exit).toStrictEqual(Exit.void);
        expect(signedOut).toEqual(gone());
        expect(yield* view(app)).toEqual(signedOut);
      }),
    ),
  );

  it.effect('interrupted, is finished on the next start', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({ 'GET /api/me': () => json(200, alice) });
        const app = yield* signedIn(server.answer, 'session', alice, 'session-one');
        yield* (yield* copyOf(app, alice.id)).set('agents', 'agents of Alice');
        const environment = Option.getOrThrow(yield* app.environments.active).key;
        // The marker a sign-out writes first, as if the app ended right after it.
        yield* app.environments
          .records({ environment }, Schema.Struct({ account: Schema.String }))
          .set('sign-out', { account: alice.id });

        //* When
        const restarted = yield* start(server.answer);

        //* Then
        expect(yield* currentSecret(restarted)).toEqual(Option.none());
        yield* settled(restarted);
        expect(yield* view(restarted)).toEqual(gone());
        expect(yield* holdingOf(environment)).toEqual([]);
      }),
    ),
  );
});

describe('signing out when the app is closed part-way', () => {
  /** The phone's stores once armed: they take `last` changes and nothing after, as when the system ends the app. */
  const closingAfter = (last: number) =>
    Effect.gen(function* () {
      const secrets = yield* SecretStore;
      const store = yield* KeyValueStore.KeyValueStore;
      const app = { armed: false, changes: 0, closed: false };
      const alive = <A, E>(work: Effect.Effect<A, E>) =>
        Effect.suspend(() => {
          if (app.armed && app.changes === last) app.closed = true;
          return app.closed ? Effect.die('the app is closed') : work;
        });
      const change = <A, E>(work: Effect.Effect<A, E>) =>
        Effect.tap(alive(work), () =>
          Effect.sync(() => {
            if (app.armed) app.changes += 1;
          }),
        );
      const layer = Layer.merge(
        Layer.succeed(SecretStore, {
          get: (id) => alive(secrets.get(id)),
          set: (id, secret) => change(secrets.set(id, secret)),
          remove: (id) => change(secrets.remove(id)),
          ids: alive(secrets.ids),
          relist: (inUse) => alive(secrets.relist(inUse)),
        }),
        Layer.succeed(KeyValueStore.KeyValueStore, {
          ...store,
          get: (key) => alive(store.get(key)),
          set: (key, value) => change(store.set(key, value)),
          remove: (key) => change(store.remove(key)),
          clearPrefix: (prefix) => change(store.clearPrefix(prefix)),
        }),
      );
      return { app, layer };
    });

  it.effect('ends on the next start with no server, after whichever change it was closed', () =>
    run(
      Effect.gen(function* () {
        const server = serverWith({
          'GET /api/tokens': () => json(403, { error: 'forbidden' }),
          'GET /api/me': () => json(200, alice),
        });
        const secrets = yield* SecretStore;
        let closed = true;
        let changes = 0;
        while (closed) {
          //* Given
          changes += 1;
          const phone = yield* closingAfter(changes);
          const key = yield* Effect.gen(function* () {
            const app = yield* signedIn(server.answer, 'token');
            yield* (yield* copyOf(app, alice.id)).set('agents', 'agents of Alice');
            const environment = Option.getOrThrow(yield* app.environments.active).key;
            phone.app.armed = true;
            yield* Effect.exit(app.session.signOut);
            return environment;
          }).pipe(Effect.scoped, Effect.provide(phone.layer));
          closed = phone.app.closed;

          //* When
          const left = yield* Effect.gen(function* () {
            const restarted = yield* start(server.answer);
            yield* settled(restarted);
            return {
              view: yield* view(restarted),
              keys: yield* holdingOf(key),
              secrets: yield* secrets.ids,
            };
          }).pipe(Effect.scoped);

          //* Then
          expect(left, `closed after change ${changes}`).toEqual({
            view: gone(testServerUrl),
            keys: [],
            secrets: [],
          });
        }
        // The marker, the account, the warning, the secret and the server at least.
        expect(changes).toBeGreaterThan(5);
      }),
    ),
  );
});

describe('what a sign-out leaves for the next server', () => {
  const signedOutUnconfirmed = Effect.gen(function* () {
    const server = serverWith({
      'GET /api/tokens': () => json(403, { error: 'forbidden' }),
      'GET /api/me': () => json(200, alice),
    });
    const app = yield* signedIn(server.answer, 'token');
    yield* app.session.signOut;
    return { app, server };
  });

  it.effect('is its warning, which a restart keeps until it is dismissed', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { server } = yield* signedOutUnconfirmed;
        const restarted = yield* start(server.answer);
        const kept = yield* view(restarted);

        //* When
        yield* restarted.session.forgetTokenWarning;

        //* Then
        expect(kept).toEqual(gone(testServerUrl));
        expect(yield* view(restarted)).toEqual(gone());
        expect(yield* view(yield* start(server.answer))).toEqual(gone());
      }),
    ),
  );

  it.effect('is nothing once a server is chosen, which is then a first connection', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { app } = yield* signedOutUnconfirmed;

        //* When
        yield* chooseServer(testServerUrl).pipe(Effect.provide(app.services));

        //* Then
        const chosen = yield* Stream.runHead(
          Stream.filter(app.session.view, ({ status }) => status === 'signed-out'),
        );
        expect(Option.getOrThrow(chosen)).toMatchObject({
          account: Option.none(),
          connected: false,
        });
        const store = yield* KeyValueStore.KeyValueStore;
        expect((yield* store.keys).filter((key) => key.endsWith('token-may-work'))).toEqual([]);
      }),
    ),
  );
});

describe('signing out on a phone that fails', () => {
  /** The app started again after its saved sign-in was damaged: by its reference, or by the loss of its secret. */
  const restartedDamaged = (damage: 'reference' | 'secret', kind: Environments.SignInKind) =>
    Effect.gen(function* () {
      const server = serverWith({ 'GET /api/me': () => json(200, alice) });
      const store = yield* KeyValueStore.KeyValueStore;
      const secrets = yield* SecretStore;
      const environment = yield* Effect.scoped(
        Effect.gen(function* () {
          const app = yield* signedIn(server.answer, kind);
          return Option.getOrThrow(yield* app.environments.active).key;
        }),
      );
      const reference = `environment/${environment}/sign-in`;
      if (damage === 'reference') yield* store.set(reference, '{"version":99}');
      else for (const id of yield* secrets.ids) yield* secrets.remove(id);
      const app = yield* start(server.answer);
      return { app, reference, secrets, server, store };
    });

  for (const [name, damage] of [
    ['its reference cannot be decoded', 'reference'],
    ['its secret is missing', 'secret'],
  ] as const) {
    it.effect(`removes the sign-in and warns of a token when ${name}`, () =>
      run(
        Effect.gen(function* () {
          //* Given
          const { app, reference, secrets, server, store } = yield* restartedDamaged(
            damage,
            'token',
          );

          //* When
          yield* app.session.signOut;

          //* Then
          expect(yield* secrets.ids).toEqual([]);
          expect(yield* store.has(reference)).toBe(false);
          expect(yield* view(app)).toEqual(gone(testServerUrl));
          expect(yield* view(yield* start(server.answer))).toEqual(gone(testServerUrl));
        }),
      ),
    );
  }

  it.effect('warns of no token when the secret of a code session is missing', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { app } = yield* restartedDamaged('secret', 'session');

        //* When
        yield* app.session.signOut;

        //* Then
        expect(yield* view(app)).toEqual(gone());
      }),
    ),
  );

  it.effect('keeps the warning of an unreadable sign-in when a restart finishes it', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const phone = yield* faultyPhone;
        const { app, server } = yield* restartedDamaged('reference', 'token').pipe(
          Effect.provide(phone.layer),
        );
        // The reference is removed before the secret, so the next start finds no sign-in to warn of.
        phone.faults.secrets = { remove: () => locked };
        const failure = yield* Effect.flip(app.session.signOut);
        yield* phone.restore;

        //* When
        const restarted = yield* start(server.answer);
        yield* settled(restarted);

        //* Then
        expect(failure._tag).toBe('SignOutUnfinished');
        expect(yield* view(restarted)).toEqual(gone(testServerUrl));
        expect(yield* phone.secrets.ids).toEqual([]);
      }),
    ),
  );

  it.effect('warns of no token when a code sign-out was closed after removing the sign-in', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const phone = yield* faultyPhone;
        const { answer } = serverWith({ 'GET /api/me': () => json(200, alice) });
        const app = yield* signedIn(answer, 'session', alice, 'session-one').pipe(
          Effect.provide(phone.layer),
        );
        phone.faults.secrets = { remove: () => locked };
        const failure = yield* Effect.flip(app.session.signOut);
        yield* phone.restore;

        //* When
        const restarted = yield* start(answer);
        yield* settled(restarted);

        //* Then
        expect(failure._tag).toBe('SignOutUnfinished');
        expect(yield* view(restarted)).toEqual(gone());
      }),
    ),
  );

  it.effect('changes nothing when the sign-out cannot be recorded', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const phone = yield* faultyPhone;
        const app = yield* signedIn(serverWith({}).answer, 'token').pipe(
          Effect.provide(phone.layer),
        );
        phone.faults.unwritable = '/sign-out';

        //* When
        const failure = yield* Effect.flip(app.session.signOut);

        //* Then
        expect(failure._tag).toBe('SignOutNotStarted');
        expect(yield* view(app)).toMatchObject({ status: 'signed-in', account: alice });
        expect(yield* currentSecret(app)).toEqual(Option.some(pasted));
      }),
    ),
  );

  it.effect('is unfinished and stops using the token when the token cannot be read', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const phone = yield* faultyPhone;
        const app = yield* signedIn(serverWith({}).answer, 'token').pipe(
          Effect.provide(phone.layer),
        );
        phone.faults.secrets = { get: () => locked };

        //* When
        const failure = yield* Effect.flip(app.session.signOut);
        yield* phone.restore;

        //* Then
        expect(failure._tag).toBe('SignOutUnfinished');
        expect(yield* view(app)).toMatchObject({ status: 'signing-out' });
        expect(yield* phone.secrets.ids).toHaveLength(1);
        expect(yield* currentSecret(app)).toEqual(Option.none());
      }),
    ),
  );

  it.effect('stops using the token when the account cannot be removed', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const phone = yield* faultyPhone;
        const app = yield* signedIn(serverWith({}).answer, 'token').pipe(
          Effect.provide(phone.layer),
        );
        phone.faults.unremovable = '/account';

        //* When
        const failure = yield* Effect.flip(app.session.signOut);

        //* Then
        expect(failure._tag).toBe('SignOutUnfinished');
        expect(yield* currentSecret(app)).toEqual(Option.none());
      }),
    ),
  );

  it.effect('stays unfinished after a restart while the phone is still locked', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const phone = yield* faultyPhone;
        const server = serverWith({});
        const app = yield* signedIn(server.answer, 'token').pipe(Effect.provide(phone.layer));
        phone.faults.secrets = { get: () => locked };
        yield* Effect.flip(app.session.signOut);

        //* When
        const restarted = yield* start(server.answer).pipe(Effect.provide(phone.layer));
        yield* TestClock.adjust('1 second');

        //* Then
        expect(yield* view(restarted)).toMatchObject({ status: 'signing-out', stopped: true });
        expect(yield* phone.secrets.ids).toHaveLength(1);
      }),
    ),
  );

  it.effect('is finished by the next start, which still warns of an unconfirmed withdrawal', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const phone = yield* faultyPhone;
        const server = serverWith({});
        const app = yield* signedIn(server.answer, 'token').pipe(Effect.provide(phone.layer));
        phone.faults.secrets = { get: () => locked };
        yield* Effect.flip(app.session.signOut);
        yield* phone.restore;

        //* When
        const starting = yield* Effect.forkChild(start(server.answer));
        yield* TestClock.adjust(parameters.waitLimit);
        const restarted = yield* Fiber.join(starting);

        //* Then
        expect(yield* view(restarted)).toEqual(gone(testServerUrl));
        expect(yield* phone.secrets.ids).toEqual([]);
      }),
    ),
  );

  it.effect('is finished by a return to the app', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const phone = yield* faultyPhone;
        const signals = yield* fakeSignals;
        const app = yield* signedIn(
          serverWith({}).answer,
          'session',
          alice,
          'session-one',
          signals.layer,
        ).pipe(Effect.provide(phone.layer));
        yield* TestClock.adjust(parameters.waitLimit);
        phone.faults.secrets = { get: () => locked };
        yield* Effect.flip(app.session.signOut);
        yield* phone.restore;

        //* When
        yield* signals.app('background');
        yield* signals.app('active');
        yield* TestClock.adjust(parameters.waitLimit);

        //* Then
        expect(yield* view(app)).toEqual(gone());
        expect(yield* phone.secrets.ids).toEqual([]);
      }),
    ),
  );

  it.effect('keeps its warning when the token is removed only on a second try', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const phone = yield* faultyPhone;
        const app = yield* signedIn(serverWith({}).answer, 'token').pipe(
          Effect.provide(phone.layer),
        );
        phone.faults.secrets = { remove: () => locked };
        const first = yield* Effect.forkChild(Effect.flip(app.session.signOut));
        yield* TestClock.adjust(parameters.waitLimit);
        expect((yield* Fiber.join(first))._tag).toBe('SignOutUnfinished');
        const stillLocked = yield* Effect.flip(app.session.signOut);
        yield* phone.restore;

        //* When
        yield* app.session.signOut;

        //* Then
        expect(stillLocked._tag).toBe('SignOutUnfinished');
        expect(yield* view(app)).toEqual(gone(testServerUrl));
        expect(yield* phone.secrets.ids).toEqual([]);
      }),
    ),
  );
});

describe('a read of the sign-in that ends after signing out', () => {
  /** An app back from the background, whose next read of the secret is held with what it read before the sign-out. */
  const withHeldRead = (answer: Answer, kind: Environments.SignInKind) =>
    Effect.gen(function* () {
      const phone = yield* faultyPhone;
      const signals = yield* fakeSignals;
      const app = yield* signedIn(answer, kind, alice, pasted, signals.layer).pipe(
        Effect.provide(phone.layer),
      );
      yield* TestClock.adjust(parameters.waitLimit);
      const reading = yield* Deferred.make<void>();
      const release = yield* Deferred.make<void>();
      phone.faults.secrets = {
        get: (id) =>
          Effect.gen(function* () {
            phone.faults.secrets = {};
            const secret = yield* phone.secrets.get(id);
            yield* Deferred.succeed(reading, undefined);
            yield* Deferred.await(release);
            return secret;
          }),
      };
      yield* signals.app('background');
      yield* signals.app('active');
      yield* Deferred.await(reading);
      return { app, release };
    });

  it.effect('brings back neither the account nor its credential', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { app, release } = yield* withHeldRead(serverWith({}).answer, 'session');
        yield* app.session.signOut;

        //* When
        yield* Deferred.succeed(release, undefined);
        yield* TestClock.adjust(parameters.waitLimit);

        //* Then
        expect(yield* view(app)).toEqual(gone());
        expect(yield* currentSecret(app)).toEqual(Option.none());
      }),
    ),
  );

  it.effect('brings back nothing while signing out still waits for the server', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const silent = serverWith({ 'GET /api/tokens': () => Effect.never });
        const { app, release } = yield* withHeldRead(silent.answer, 'token');
        yield* Effect.forkChild(app.session.signOut);
        yield* TestClock.adjust('1 second');

        //* When
        yield* Deferred.succeed(release, undefined);
        yield* TestClock.adjust('1 second');

        //* Then
        expect(yield* view(app)).toMatchObject({ status: 'signing-out', stopped: false });
        expect(yield* currentSecret(app)).toEqual(Option.none());
      }),
    ),
  );
});

describe('a sign-in the phone cannot save', () => {
  it.effect('leaves nothing signed in, and is saved by its retry', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const phone = yield* faultyPhone;
        const app = yield* start(serverWith({}).answer).pipe(Effect.provide(phone.layer));
        yield* app.environments.stage(testServerUrl);
        yield* app.environments.commit;
        phone.faults.unwritable = '/account';

        //* When
        const failure = yield* Effect.flip(signInHere(app.services, pasted, 'token', alice));
        const before = { view: yield* view(app), secret: yield* currentSecret(app) };
        yield* phone.restore;
        const retried = yield* failure.retry;

        //* Then
        expect(before.view).toMatchObject({ status: 'signed-out' });
        expect(before.secret).toEqual(Option.none());
        expect(retried).toBe('signed-in');
        expect(yield* currentSecret(app)).toEqual(Option.some(pasted));
      }),
    ),
  );

  it.effect('is not saved on another server by its retry', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const phone = yield* faultyPhone;
        const app = yield* start(serverWith({}).answer).pipe(Effect.provide(phone.layer));
        yield* app.environments.stage(testServerUrl);
        yield* app.environments.commit;
        phone.faults.secrets = { set: () => locked };
        const failure = yield* Effect.flip(signInHere(app.services, pasted, 'token', alice));
        yield* phone.restore;
        yield* app.environments.stage('https://other.test');
        yield* app.environments.commit;

        //* When
        const retried = yield* failure.retry;

        //* Then
        expect(retried).toBe('stale');
        expect(yield* currentSecret(app)).toEqual(Option.none());
      }),
    ),
  );
});

describe('the sign-in draft', () => {
  it.effect('keeps the email and request time across a restart until sign-in succeeds', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({});
        const app = yield* start(server.answer);
        yield* app.environments.stage(testServerUrl);
        yield* app.environments.commit;
        const requestedAt = DateTime.makeUnsafe(1000);
        yield* app.session.saveDraft('active', { email: alice.email, requestedAt });

        //* When
        const restarted = yield* start(server.answer);
        const kept = yield* restarted.session.draft('active');
        yield* signInHere(restarted.services, 'session-one', 'session', alice);

        //* Then
        expect(kept).toEqual(Option.some({ email: alice.email, requestedAt }));
        expect(yield* restarted.session.draft('active')).toEqual(Option.none());
      }),
    ),
  );
});
