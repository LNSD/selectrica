/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Context, Deferred, Effect, Layer, Option, type Scope, Stream } from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { AccountId } from '../client/account';
import { imageReply } from '../client/test-images';
import { fakeSignals } from '../client/test-signals';
import { type Answer, appClientLayer, json, testServerUrl } from '../client/test-transport';
import * as Environments from './environment/environments';
import { ImageFiles, layerMemory as imagesInMemory } from './environment/image-files';
import { type SecretStore, layerMemory as secretsInMemory } from './environment/secrets';
import { layer as imagesLayer } from './images';
import { layer as liveEventsLayer } from './live-events';
import { layer as personLayer } from './person';
import { PersonPicture } from './person-picture';
import { type AccountRecord, Session, type SessionView, layer as sessionLayer } from './session';
import { signInHere } from './test-sign-in';
import { layer as choiceLayer } from './workspace';

const alice = { id: AccountId.make('account-alice'), name: 'Alice', email: 'alice@example.test' };
const bob = { id: AccountId.make('account-bob'), name: 'Bob', email: 'bob@example.test' };
const details = {
  github_login: 'alice-hub',
  created_at: '2026-03-14T10:00:00Z',
  profile_description: 'Reviews from a phone.',
};
const pictureAt = (name: string) => `${testServerUrl}/pictures/${name}.png`;

/** A server whose answer to a read of the account a test changes, and which serves every picture. */
const aServer = () => {
  const server = {
    account: (() => json(200, alice)) as Answer,
    picture: (() => imageReply()) as Answer,
    reads: 0,
    cacheControl: [] as Array<string | undefined>,
    pictures: [] as Array<string>,
  };
  const answer: Answer = (request) => {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/pictures/')) {
      server.pictures.push(pathname.replace('/pictures', ''));
      return server.picture(request);
    }
    if (pathname !== '/api/me') return json(200, []);
    server.reads += 1;
    server.cacheControl.push(request.headers['cache-control']);
    return server.account(request);
  };
  return { server, answer };
};

/** Starts the app's services over the phone's stores; a second call on the same stores is a restart. */
const start = (answer: Answer) =>
  Effect.gen(function* () {
    const signals = yield* fakeSignals;
    const services = yield* Layer.build(
      personLayer.pipe(
        Layer.provideMerge(choiceLayer),
        Layer.provideMerge(liveEventsLayer),
        Layer.provideMerge(imagesLayer),
        Layer.provideMerge(sessionLayer),
        Layer.provideMerge(Environments.layer),
        Layer.provideMerge(Layer.merge(appClientLayer(answer), signals.layer)),
      ),
    );
    const environments = Context.get(services, Environments.Environments);
    if (Option.isNone(yield* environments.active)) {
      yield* environments.stage(testServerUrl);
      yield* environments.commit;
    }
    return {
      environments,
      services,
      session: Context.get(services, Session),
      picture: Context.get(services, PersonPicture),
      leave: signals.app('background'),
      comeBack: Effect.andThen(signals.app('background'), signals.app('active')),
    };
  });

type App = Effect.Success<ReturnType<typeof start>>;

const accountIn = (view: SessionView): AccountRecord | undefined => {
  if (view.status === 'signed-in') return view.account;
  return view.status === 'signed-out' ? Option.getOrUndefined(view.account) : undefined;
};
const shownAccount = (app: App) =>
  Effect.map(Stream.runHead(app.session.view), (view) => accountIn(Option.getOrThrow(view)));
/** Waits until the session shows an account that `matches`. */
const accountShown = (app: App, matches: (account: AccountRecord) => boolean) =>
  app.session.view.pipe(
    Stream.map(accountIn),
    Stream.filter((account) => account !== undefined && matches(account)),
    Stream.runHead,
    Effect.map(Option.getOrThrow),
  );
const pictures = (app: App) =>
  Effect.map(Stream.runHead(app.picture.view), (held) => [...Option.getOrThrow(held).keys()]);
const pictureShown = (app: App, of: AccountId) =>
  Stream.runHead(Stream.filter(app.picture.view, (held) => held.has(of)));

/** Lets replies, whose bodies the platform's own promises read, land in real time. */
const settle = Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
const filesHeld = Effect.flatMap(ImageFiles, (files) => files.folders(''));

const run = <A, E>(
  effect: Effect.Effect<A, E, KeyValueStore.KeyValueStore | SecretStore | ImageFiles | Scope.Scope>,
) =>
  effect.pipe(
    Effect.scoped,
    Effect.provide(Layer.mergeAll(KeyValueStore.layerMemory, secretsInMemory, imagesInMemory)),
  );

/** Alice signed in with her details and picture on the phone. */
const withAlice = Effect.gen(function* () {
  const { server, answer } = aServer();
  server.account = () => json(200, { ...alice, ...details, avatar_url: pictureAt('alice') });
  const app = yield* start(answer);
  yield* signInHere(app.services, 'mul_alice', 'token', alice);
  yield* pictureShown(app, alice.id);
  return { server, answer, app };
});

const saved = {
  ...alice,
  github: 'alice-hub',
  created: details.created_at,
  about: details.profile_description,
};

describe('the signed-in person', () => {
  it.live('is read after signing in, and shown whole after a restart that reaches nothing', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { app } = yield* withAlice;
        expect(yield* shownAccount(app)).toEqual(saved);

        //* When
        const again = yield* start(() => json(503, {}));

        //* Then
        expect(yield* shownAccount(again)).toEqual(saved);
        yield* pictureShown(again, alice.id);
      }),
    ),
  );

  it.live('is asked for outside the platform’s HTTP cache, which sign-out does not reach', () =>
    run(
      Effect.gen(function* () {
        const { server } = yield* withAlice;
        expect(server.cacheControl.length).toBeGreaterThan(0);
        expect(new Set(server.cacheControl)).toEqual(new Set(['no-store']));
      }),
    ),
  );

  it.live('is read when the app comes back, not when it is left', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { app, server } = yield* withAlice;
        yield* settle;
        const before = server.reads;

        //* When
        yield* app.leave;
        yield* settle;
        const away = server.reads;
        yield* app.comeBack;
        yield* settle;

        //* Then
        expect(away).toBe(before);
        expect(server.reads).toBe(before + 1);
      }),
    ),
  );

  it.live('is not asked for again before the time a refusal for too many requests states', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { app, server } = yield* withAlice;
        yield* settle;
        const before = server.reads;
        server.account = () => json(429, {}, { 'retry-after': '60' });

        //* When
        yield* app.comeBack;
        yield* settle;
        yield* app.comeBack;
        yield* settle;

        //* Then
        expect(server.reads).toBe(before + 1);
        expect(yield* shownAccount(app)).toEqual(saved);
      }),
    ),
  );

  it.live('is read again on each return to the app, however short the absence', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { app, server } = yield* withAlice;
        server.account = () =>
          json(200, { ...alice, name: 'Alice Moreno', avatar_url: pictureAt('newer') });

        //* When
        yield* app.comeBack;
        const shown = yield* accountShown(app, ({ name }) => name === 'Alice Moreno');
        yield* settle;

        //* Then
        expect(shown).toEqual({ ...alice, name: 'Alice Moreno' });
        expect(server.pictures).toEqual(['/alice.png', '/newer.png']);
      }),
    ),
  );

  it.live(
    'opens from an account saved by a build that kept no details, which a read fills in',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          const { app } = yield* withAlice;
          const { key } = Option.getOrThrow(yield* app.environments.active);
          const store = yield* KeyValueStore.KeyValueStore;
          yield* store.set(
            `environment/${key}/account`,
            JSON.stringify({ version: 1, value: alice }),
          );
          const { server, answer } = aServer();
          const reply = yield* Deferred.make<Response>();
          server.account = () => Deferred.await(reply);

          //* When
          const updated = yield* start(answer);

          //* Then
          expect(yield* shownAccount(updated)).toEqual(alice);
          yield* Deferred.succeed(reply, json(200, { ...alice, ...details }));
          expect(yield* accountShown(updated, ({ github }) => github !== undefined)).toEqual(saved);
        }),
      ),
  );

  it.live.each([
    ['a server problem', () => json(500, {})],
    ['a reply it cannot read', () => json(200, { id: alice.id })],
    ['another account', () => json(200, { ...bob, avatar_url: pictureAt('bob') })],
  ] satisfies ReadonlyArray<[string, Answer]>)(
    'keeps what is saved when a read brings %s',
    ([, answer]) =>
      run(
        Effect.gen(function* () {
          //* Given
          const { app, server } = yield* withAlice;
          const before = server.reads;
          server.account = answer;

          //* When
          yield* app.comeBack;
          yield* settle;

          //* Then
          expect(server.reads).toBeGreaterThan(before);
          expect(yield* shownAccount(app)).toEqual(saved);
          expect(yield* pictures(app)).toEqual([alice.id]);
          expect(server.pictures).toEqual(['/alice.png']);
        }),
      ),
  );

  it.live('keeps the details and the picture when the read ends the sign-in', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { app, server } = yield* withAlice;
        server.account = () => json(401, { error: 'invalid token' });

        //* When
        yield* app.comeBack;
        yield* Stream.runHead(
          Stream.filter(app.session.view, ({ status }) => status === 'signed-out'),
        );

        //* Then
        expect(yield* shownAccount(app)).toEqual(saved);
        expect(yield* pictures(app)).toEqual([alice.id]);
      }),
    ),
  );

  it.live('loses the picture once the server says there is none', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { app, server } = yield* withAlice;
        server.account = () => json(200, { ...alice, avatar_url: null });

        //* When
        yield* app.comeBack;
        yield* accountShown(app, ({ github }) => github === undefined);
        yield* settle;

        //* Then
        expect(yield* pictures(app)).toEqual([]);
      }),
    ),
  );
});

describe('a read of the account that ends late', () => {
  /** Alice signed in, with the reply of her next read held. */
  const withHeldRead = Effect.gen(function* () {
    const { app, server } = yield* withAlice;
    const asked = yield* Deferred.make<void>();
    const reply = yield* Deferred.make<Response>();
    server.account = () =>
      Effect.andThen(Deferred.succeed(asked, undefined), Deferred.await(reply));
    yield* app.comeBack;
    yield* Deferred.await(asked);
    const release = Effect.andThen(
      Deferred.succeed(
        reply,
        json(200, { ...alice, name: 'Late Alice', avatar_url: pictureAt('late') }),
      ),
      settle,
    );
    return { app, server, release };
  });

  it.live('brings nothing back after signing out, which leaves no file or record', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { app, server, release } = yield* withHeldRead;

        //* When
        // Signing out asks whether the token was withdrawn, which this answers.
        server.account = () => json(401, { error: 'invalid token' });
        yield* app.session.signOut;
        yield* release;

        //* Then
        expect(yield* shownAccount(app)).toBeUndefined();
        expect(yield* pictures(app)).toEqual([]);
        expect(server.pictures).toEqual(['/alice.png']);
        expect(yield* filesHeld).toEqual([]);
        const keys = yield* (yield* KeyValueStore.KeyValueStore).keys;
        expect(keys.filter((key) => key.startsWith('environment/'))).toEqual([]);
      }),
    ),
  );

  it.live('changes nothing of another account signed in since', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { app, server, release } = yield* withHeldRead;
        const files = yield* ImageFiles;
        const { key } = Option.getOrThrow(yield* app.environments.active);

        //* When
        server.account = () => json(200, bob);
        yield* signInHere(app.services, 'mul_bob', 'token', bob);
        yield* release;

        //* Then
        expect(yield* shownAccount(app)).toEqual(bob);
        expect(yield* pictures(app)).toEqual([]);
        expect(yield* files.folders(key)).toEqual([]);
      }),
    ),
  );

  it.live('changes nothing on another server, which holds nothing of the first', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { app, server, release } = yield* withHeldRead;

        //* When
        server.account = () => json(200, { ...alice, name: 'Alice elsewhere' });
        yield* app.environments.stage('https://other.test');
        yield* app.environments.commit;
        yield* signInHere(app.services, 'mul_other', 'token', {
          ...alice,
          name: 'Alice elsewhere',
        });
        yield* release;

        //* Then
        expect(yield* shownAccount(app)).toEqual({ ...alice, name: 'Alice elsewhere' });
        expect(yield* pictures(app)).toEqual([]);
        expect(yield* filesHeld).toEqual([]);
      }),
    ),
  );
});

describe('an account read before a change', () => {
  /** What a late reply says of Alice, which would show at once if it were saved. */
  const late = { ...alice, name: 'Late Alice' };

  it.live.each([
    ['signing out', ({ session }: App) => session.signOut, undefined],
    [
      'the same account signed in anew after its data was cleared',
      ({ environments, services }: App, owner: Environments.AccountOwner) =>
        Effect.andThen(
          environments.clearAccount(owner),
          signInHere(services, 'mul_again', 'token', alice),
        ),
      alice,
    ],
    [
      'another account signed in',
      ({ services }: App) => signInHere(services, 'mul_bob', 'token', bob),
      bob,
    ],
    [
      'the same account signed in on another server',
      ({ environments, services }: App) =>
        Effect.gen(function* () {
          yield* environments.stage('https://other.test');
          yield* environments.commit;
          yield* signInHere(services, 'mul_other', 'token', alice);
        }),
      alice,
    ],
  ] as const)('is not saved after %s', ([, change, left]) =>
    run(
      Effect.gen(function* () {
        //* Given
        const { app, server } = yield* withAlice;
        const { key: environment } = Option.getOrThrow(yield* app.environments.active);
        const owner = { environment, account: alice.id, generation: 0 };
        server.account = () => json(401, { error: 'invalid token' });
        yield* change(app, owner);

        //* When
        const isSaved = yield* app.session.saveAccount(owner, late);

        //* Then
        expect(isSaved).toBe(false);
        expect(yield* shownAccount(app)).toEqual(left);
      }),
    ),
  );
});
