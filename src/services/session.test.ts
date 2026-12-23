import { describe, expect, it } from '@effect/vitest';
import {
  Context,
  Deferred,
  Effect,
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
import { AccountId } from '../client/account';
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
import {
  type SecretFailure,
  SecretStore,
  layerMemory as secretsInMemory,
} from './environment/secrets';
import { Session, layer as sessionLayer } from './session';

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
    expect(yield* app.session.complete(Redacted.make(secret), kind, account)).toBe('signed-in');
    return app;
  });

const view = (app: App) => Effect.map(Stream.runHead(app.session.view), Option.getOrThrow);

const currentSecret = (app: App) =>
  Effect.map(
    Context.get(app.services, Credential).current,
    Option.map((secret) => Redacted.value(secret)),
  );

/** A copy stored for the account, as a screen would keep one (adr-014 decision 10). */
const copyOf = (app: App, account: AccountId) =>
  Effect.gen(function* () {
    const environment = Option.getOrThrow(yield* app.environments.active).key;
    return app.environments.records({ environment, account: { id: account } }, Schema.String);
  });

const promptOpen = (app: App) => Effect.map(Stream.runHead(app.session.prompt), Option.getOrThrow);

const run = <A, E>(
  effect: Effect.Effect<A, E, KeyValueStore.KeyValueStore | SecretStore | Scope.Scope>,
) =>
  effect.pipe(
    Effect.scoped,
    Effect.provide(Layer.merge(KeyValueStore.layerMemory, secretsInMemory)),
  );

const refused = () => json(401, { error: 'invalid token' });
const workspaces = () => json(200, []);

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
          const failing = Layer.succeed(SecretStore, {
            ...store,
            get: () =>
              Effect.fail({ _tag: 'SecretFailure', cause: 'locked' } as unknown as SecretFailure),
          });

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
        yield* Context.get(app.services, RefusedCredential).signal(
          Option.some(Redacted.make('mul_older')),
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
        yield* app.session.complete(Redacted.make('mul_renewedpaste'), 'token', alice);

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
        yield* app.session.complete(Redacted.make('mul_bobspasted'), 'token', bob);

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
        yield* signals.app('active');
        yield* TestClock.adjust(parameters.waitLimit);

        //* Then
        const renewals = server.sent
          .slice(before)
          .filter(({ method, url }) => method === 'GET' && new URL(url).pathname === '/api/me');
        expect(renewals).toHaveLength(1);
        expect(renewals[0]?.headers.cookie).toBe('multica_auth=session-one');
        expect(yield* currentSecret(app)).toEqual(Option.some('session-two'));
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
  /** A phone whose sign-out was cut short while the server did not answer. */
  const cutShort = (answer: Answer) =>
    Effect.gen(function* () {
      const app = yield* signedIn(answer, 'token');
      const signingOut = yield* Effect.forkChild(app.session.signOut);
      yield* TestClock.adjust('1 second');
      yield* Fiber.interrupt(signingOut);
    });

  const stalled = () => serverWith({ 'GET /api/tokens': () => Effect.never });

  it.effect('shows it signed out at once, uses the sign-in no more and finishes behind it', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = stalled();
        yield* cutShort(server.answer);

        //* When
        // The test clock stands still, so a start that waited for the server would never end.
        const restarted = yield* start(server.answer);

        //* Then
        expect(yield* view(restarted)).toMatchObject({
          status: 'signed-out',
          account: Option.none(),
          connected: true,
        });
        expect(yield* currentSecret(restarted)).toEqual(Option.none());
        const secrets = yield* SecretStore;
        expect(yield* secrets.ids).toHaveLength(1);
        yield* TestClock.adjust(parameters.waitLimit);
        expect(yield* secrets.ids).toEqual([]);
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
        expect(yield* view(restarted)).toMatchObject({
          status: 'signed-out',
          account: Option.none(),
        });
        expect(yield* currentSecret(restarted)).toEqual(Option.none());
      }),
    ),
  );

  it.effect('keeps a sign-in made before it finishes', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = stalled();
        yield* cutShort(server.answer);
        const restarted = yield* start(server.answer);

        //* When
        const completing = yield* Effect.forkChild(
          restarted.session.complete(Redacted.make('mul_newsignin00'), 'token', alice),
        );
        yield* TestClock.adjust(parameters.waitLimit);
        yield* TestClock.adjust(parameters.waitLimit);

        //* Then
        expect(yield* Fiber.join(completing)).toBe('signed-in');
        expect(yield* currentSecret(restarted)).toEqual(Option.some('mul_newsignin00'));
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

  it.effect('withdraws a pasted token, removes the account data and keeps the server', () =>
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

        //* When
        const withdrawal = yield* app.session.signOut;

        //* Then
        expect(withdrawal).toBe('withdrawn');
        expect(yield* currentSecret(app)).toEqual(Option.none());
        expect(yield* (yield* copyOf(app, alice.id)).get('agents')).toEqual(Option.none());
        expect(yield* view(app)).toMatchObject({ status: 'signed-out', account: Option.none() });
        expect(Option.map(yield* app.environments.active, ({ url }) => url)).toEqual(
          Option.some(testServerUrl),
        );
      }),
    ),
  );

  it.effect('keeps the record of what the client did, which forgetting the server empties', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* signedIn(serverWith({}).answer, 'token');
        const entries = Effect.flatMap(
          Context.get(app.services, Server).current,
          ({ activity }) => activity.entries,
        );
        const signingOut = yield* Effect.forkChild(app.session.signOut);
        yield* TestClock.adjust(parameters.waitLimit);
        yield* Fiber.join(signingOut);

        //* When
        const afterSignOut = yield* entries;
        yield* app.environments.forget;
        const afterForget = yield* entries;

        //* Then
        expect(afterSignOut.length).toBeGreaterThan(0);
        expect(afterForget).toEqual([]);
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
        const withdrawal = yield* app.session.signOut;

        //* Then
        expect(withdrawal).toBe('unconfirmed');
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
        const withdrawal = yield* app.session.signOut;

        //* Then
        expect(withdrawal).toBe('unconfirmed');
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
        yield* TestClock.adjust(parameters.waitLimit);
        const withdrawal = yield* Fiber.join(fiber);

        //* Then
        expect(withdrawal).toBe('unconfirmed');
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
        const withdrawal = yield* Fiber.join(fiber);

        //* Then
        expect(withdrawal).toBe('unconfirmed');
        expect(yield* currentSecret(app)).toEqual(Option.none());
        expect(yield* view(app)).toMatchObject({ status: 'signed-out', connected: true });
      }),
    ),
  );

  it.effect('of a code session sends nothing and needs no withdrawal', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const server = serverWith({ 'GET /api/me': () => json(200, alice) });
        const app = yield* signedIn(server.answer, 'session', alice, 'session-one');
        const sentBefore = server.sent.length;

        //* When
        const withdrawal = yield* app.session.signOut;

        //* Then
        expect(withdrawal).toBe('not-needed');
        expect(server.sent).toHaveLength(sentBefore);
        expect(yield* currentSecret(app)).toEqual(Option.none());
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
        expect(yield* (yield* copyOf(restarted, alice.id)).get('agents')).toEqual(Option.none());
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
        yield* app.session.saveDraft({ email: alice.email, requestedAt: 1000 });

        //* When
        const restarted = yield* start(server.answer);
        const kept = yield* restarted.session.draft;
        yield* restarted.session.complete(Redacted.make('session-one'), 'session', alice);

        //* Then
        expect(kept).toEqual(Option.some({ email: alice.email, requestedAt: 1000 }));
        expect(yield* restarted.session.draft).toEqual(Option.none());
      }),
    ),
  );
});
