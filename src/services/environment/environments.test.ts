/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import {
  Context,
  Deferred,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
  Redacted,
  Schema,
  type Scope,
} from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { AccountId } from '../../client/account';
import { AgentId } from '../../client/agents';
import * as Server from '../../client/server';
import { SquadId } from '../../client/squads';
import { testRecording } from '../../client/test-transport';
import { WorkspaceId } from '../../client/workspaces';
import { Environments, layer, type Stamp, startOver } from './environments';
import { folderName, ImageFiles, layerMemory as imagesInMemory } from './image-files';
import { EnvironmentKey, environmentPrefix, StorageFailure } from './record';
import { SecretFailure, SecretStore, layerMemory as secretsInMemory } from './secrets';

// Two servers whose only workspace has the same ID, as two self-hosted servers set up alike would.
const serverA = 'https://a.example.test';
const serverB = 'https://b.example.test';
const sharedWorkspace = WorkspaceId.make('workspace-1');
const firstUser = AccountId.make('user-1');
/** How each test sign-in was made: a pasted token for one account. */
const details = { kind: 'token', account: AccountId.make('account-a') } as const;

/**
 * Starts the app against the phone's store: a second call on the same store is a restart. Returns the
 * environments and the client's server the app would read.
 */
const start = Effect.gen(function* () {
  const services = yield* Layer.build(layer.pipe(Layer.provideMerge(Server.layer())));
  return {
    environments: Context.get(services, Environments),
    server: Context.get(services, Server.Server),
  };
});

const listCopy = (environments: Environments['Service'], stamp: Stamp) =>
  Effect.map(environments.records(stamp, Schema.String).get('agents'), Option.getOrUndefined);

const saveCopy = (environments: Environments['Service'], stamp: Stamp, value: string) =>
  environments.records(stamp, Schema.String).set('agents', value);

const secretOf = (environments: Environments['Service'], environment: EnvironmentKey) =>
  Effect.map(environments.signedIn(environment), (signIn) =>
    Option.getOrUndefined(Option.map(signIn, ({ secret }) => Redacted.value(secret))),
  );

const inSharedWorkspace = (environment: EnvironmentKey, id = firstUser): Stamp => ({
  environment,
  account: { id, workspace: sharedWorkspace, generation: 0 },
});

/** A started app with A active and a copy of A's shared workspace stored. */
const withA = Effect.gen(function* () {
  const app = yield* start;
  const a = yield* app.environments.stage(serverA);
  yield* app.environments.commit;
  const stampA = inSharedWorkspace(a.key);
  yield* saveCopy(app.environments, stampA, 'agents of A');
  return { ...app, a, stampA };
});

/** `store`, except that nothing stored under a prefix can be removed. */
const refusingToClear = (store: KeyValueStore.KeyValueStore) =>
  KeyValueStore.make({
    ...store,
    clearPrefix: () =>
      Effect.fail(
        new KeyValueStore.KeyValueStoreError({ method: 'clearPrefix', message: 'refused' }),
      ),
  });

/** What is stored for a server. */
const keysOf = (store: KeyValueStore.KeyValueStore, environment: EnvironmentKey) =>
  Effect.map(store.keys, (keys) =>
    keys.filter((key) => key.startsWith(environmentPrefix(environment))),
  );

const run = <A, E>(
  effect: Effect.Effect<A, E, KeyValueStore.KeyValueStore | SecretStore | ImageFiles | Scope.Scope>,
) =>
  effect.pipe(
    Effect.scoped,
    Effect.provide(
      Layer.mergeAll(KeyValueStore.layerMemory, secretsInMemory, imagesInMemory, testRecording()),
    ),
  );

describe('the active environment', () => {
  it.effect('is the same server, with its copy, after a restart', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { stampA } = yield* withA;

        //* When
        const restarted = yield* start;

        //* Then
        expect(Option.map(yield* restarted.environments.active, ({ url }) => url)).toEqual(
          Option.some(serverA),
        );
        expect((yield* restarted.server.current).url).toBe(serverA);
        expect(yield* listCopy(restarted.environments, stampA)).toBe('agents of A');
      }),
    ),
  );

  it.effect('keeps a staged replacement through a restart so its sign-in can resume', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments } = yield* withA;
        const b = yield* environments.stage(serverB);

        //* When
        const restarted = yield* start;

        //* Then
        expect(yield* restarted.environments.pending).toEqual(Option.some(b));
        expect((yield* restarted.server.current).url).toBe(serverA);
      }),
    ),
  );

  it.effect('keeps A and its copy when the replacement fails validation or is cancelled', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, server, a, stampA } = yield* withA;
        const b = yield* environments.stage(serverB);
        const stampB = inSharedWorkspace(b.key);
        yield* saveCopy(environments, stampB, 'agents of B');

        //* When
        yield* environments.discard(b.key);

        //* Then
        expect(yield* environments.active).toEqual(Option.some(a));
        expect(yield* environments.pending).toEqual(Option.none());
        expect((yield* server.current).url).toBe(serverA);
        expect(yield* listCopy(environments, stampA)).toBe('agents of A');
        expect(yield* listCopy(environments, stampB)).toBeUndefined();
      }),
    ),
  );

  it.effect(
    'gives B a key of its own, so A’s copy of the same workspace ID never shows under B',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          const { environments, server, a, stampA } = yield* withA;
          const b = yield* environments.stage(serverB);

          //* When
          yield* environments.commit;

          //* Then
          expect(b.key).not.toBe(a.key);
          expect(yield* environments.active).toEqual(Option.some(b));
          expect((yield* server.current).url).toBe(serverB);
          const stampB = inSharedWorkspace(b.key);
          expect(yield* listCopy(environments, stampB)).toBeUndefined();
          expect(yield* listCopy(environments, stampA)).toBeUndefined();
        }),
      ),
  );

  it.effect.each([
    { when: 'before the write', persists: false },
    { when: 'after the write, before it returns', persists: true },
  ])('is the same here and after a restart when the switch is interrupted $when', ({ persists }) =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments } = yield* withA;
        yield* environments.stage(serverB);
        const store = yield* KeyValueStore.KeyValueStore;
        const reached = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();
        const hold = Effect.andThen(Deferred.succeed(reached, undefined), Deferred.await(release));
        const holding = KeyValueStore.make({
          ...store,
          set: (key, value) =>
            persists
              ? Effect.andThen(store.set(key, value), hold)
              : Effect.andThen(hold, store.set(key, value)),
        });
        const held = yield* Effect.provideService(start, KeyValueStore.KeyValueStore, holding);
        const switching = yield* Effect.forkChild(held.environments.commit);
        yield* Deferred.await(reached);

        //* When
        const interrupting = yield* Effect.forkChild(Fiber.interrupt(switching));
        yield* Effect.yieldNow;
        yield* Deferred.succeed(release, undefined);
        yield* Fiber.join(interrupting);
        const restarted = yield* start;

        //* Then
        const active = yield* held.environments.active;
        expect(yield* restarted.environments.active).toEqual(active);
        expect(Option.map(active, ({ url }) => url)).toEqual(
          Option.some((yield* held.server.current).url),
        );
      }),
    ),
  );

  it.effect('drops a late reply from A once B is active, and stops A’s requests', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, server, stampA } = yield* withA;
        const requestToA = yield* Effect.forkIn(Effect.never, (yield* server.current).scope);
        yield* environments.stage(serverB);

        //* When
        yield* environments.commit;

        //* Then
        expect(
          yield* environments.keepIfActiveOrStaged(stampA.environment, 'late list from A'),
        ).toEqual(Option.none());
        expect(yield* Fiber.await(requestToA)).toSatisfy((exit) => exit._tag === 'Failure');
      }),
    ),
  );

  it.effect('removes the server and everything stored under it when forgotten', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, server, a, stampA } = yield* withA;
        const requestToA = yield* Effect.forkIn(Effect.never, (yield* server.current).scope);

        //* When
        yield* environments.forget(a.key);

        //* Then
        expect(yield* environments.active).toEqual(Option.none());
        expect(yield* listCopy(environments, stampA)).toBeUndefined();
        expect((yield* server.current).url).not.toBe(serverA);
        expect(yield* Fiber.await(requestToA)).toSatisfy((exit) => exit._tag === 'Failure');
        const restarted = yield* start;
        expect(yield* restarted.environments.active).toEqual(Option.none());
      }),
    ),
  );

  it.effect('removes a replacement staged beside the server it forgets', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        const staged = yield* environments.stage(serverB);

        //* When
        yield* environments.forget(a.key);

        //* Then
        const store = yield* KeyValueStore.KeyValueStore;
        expect(yield* environments.staged).toEqual(Option.none());
        expect(yield* keysOf(store, a.key)).toEqual([]);
        expect(yield* keysOf(store, staged.key)).toEqual([]);
      }),
    ),
  );

  it.effect('forgets no server that became active since', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        yield* environments.stage(serverB);
        yield* environments.commit;

        //* When
        yield* environments.forget(a.key);

        //* Then
        expect(Option.map(yield* environments.active, ({ url }) => url)).toEqual(
          Option.some(serverB),
        );
      }),
    ),
  );

  it.effect('finishes on start a removal a restart interrupted', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const store = yield* KeyValueStore.KeyValueStore;
        yield* store.set(
          'environments',
          JSON.stringify({
            version: 1,
            value: { active: null, pending: null, retiring: ['old'] },
          }),
        );
        yield* store.set(`${environmentPrefix(EnvironmentKey.make('old'))}agents`, 'left behind');

        //* When
        yield* start;

        //* Then
        expect(yield* store.keys).toEqual(['environments']);
      }),
    ),
  );

  it.effect.each([
    { text: 'of a format this build does not know', raw: '{"version":99}' },
    { text: 'cut short by a partial write', raw: '{"version":1,"value":{"active"' },
  ])('keeps every secret and all data at each start while the server list is $text', ({ raw }) =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a, stampA } = yield* withA;
        yield* environments.signIn(a.key, Redacted.make('mul_current'), details);
        const store = yield* KeyValueStore.KeyValueStore;
        const secrets = yield* SecretStore;
        const list = Option.getOrThrow(Option.fromUndefinedOr(yield* store.get('environments')));
        yield* store.set('environments', raw);
        const keys = yield* store.keys;
        const ids = yield* secrets.ids;

        //* When
        const first = yield* Effect.flip(start);
        const second = yield* Effect.flip(start);

        //* Then
        expect([first._tag, second._tag]).toEqual(['UnreadableServerList', 'UnreadableServerList']);
        expect(ids).toHaveLength(1);
        expect(yield* secrets.ids).toEqual(ids);
        expect(yield* store.keys).toEqual(keys);
        expect(yield* store.get('environments')).toBe(raw);
        // A build that can read the list finds everything again.
        yield* store.set('environments', list);
        const restored = yield* start;
        expect(yield* secretOf(restored.environments, a.key)).toBe('mul_current');
        expect(yield* listCopy(restored.environments, stampA)).toBe('agents of A');
      }),
    ),
  );

  it.effect('keeps a readable record when another one beside it is unreadable', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, stampA } = yield* withA;
        const store = yield* KeyValueStore.KeyValueStore;
        const brokenKey = `${environmentPrefix(stampA.environment)}account/user-1/workspace/${sharedWorkspace}/selected`;
        yield* store.set(brokenKey, 'not a record');
        const copies = environments.records(stampA, Schema.String);

        //* When
        const broken = yield* copies.get('selected');

        //* Then
        expect(broken).toEqual(Option.none());
        const setAside = brokenKey.replace(/selected$/, 'unreadable/selected');
        expect(yield* store.get(setAside)).toBe('not a record');
        expect(yield* copies.get('agents')).toEqual(Option.some('agents of A'));
        expect(yield* copies.get('unreadable/selected')).toEqual(Option.none());
        expect(yield* store.has(brokenKey)).toBe(false);
      }),
    ),
  );
});

/** Text that this build cannot read as a list of servers. */
const unreadableList = '{"version":99}';

/** A phone with a signed-in server, its data, an image, a setting and a copy set aside, whose list reads `list`. */
const phoneWithList = (list: string) =>
  Effect.gen(function* () {
    const store = yield* KeyValueStore.KeyValueStore;
    const secrets = yield* SecretStore;
    const files = yield* ImageFiles;
    yield* store.set('environment/e0/sign-in', '{"version":1,"value":{"id":"s0"}}');
    yield* store.set('environment/e0/account/a0/workspaces', 'the list');
    yield* store.set('unreadable/setup/address', 'set aside');
    yield* store.set('first-connection', '{"version":1,"value":true}');
    yield* store.set('environments', list);
    yield* secrets.set('e0/s0', Redacted.make('mul_current'));
    yield* secrets.set('e1/s1', Redacted.make('mul_other'));
    yield* files.set('e0/a0/w0', 'https://a.example.test/logo', new Uint8Array([1]));
  });

/** Everything the phone holds, in its three stores. */
const held = Effect.gen(function* () {
  const store = yield* KeyValueStore.KeyValueStore;
  const keys = [...(yield* store.keys)].sort();
  return {
    stored: yield* Effect.forEach(keys, (key) =>
      Effect.map(store.get(key), (value) => [key, value]),
    ),
    secrets: [...(yield* (yield* SecretStore).ids)].sort(),
    images: yield* (yield* ImageFiles).folders(''),
  };
});

const nothingHeld = { stored: [], secrets: [], images: [] };

/** Starts over on a phone whose stores refuse every change after the first `allowed`, as one closed then would. */
const startOverStoppedAfter = (allowed: number) =>
  Effect.gen(function* () {
    const store = yield* KeyValueStore.KeyValueStore;
    const secrets = yield* SecretStore;
    const files = yield* ImageFiles;
    let left = allowed;
    const counted = <A, E>(change: Effect.Effect<A, E>, refusal: E) =>
      Effect.suspend(() => {
        left -= 1;
        return left < 0 ? Effect.fail(refusal) : change;
      });
    return yield* Effect.exit(startOver).pipe(
      Effect.provideService(
        KeyValueStore.KeyValueStore,
        KeyValueStore.make({
          ...store,
          set: (key, value) =>
            counted(
              store.set(key, value),
              new KeyValueStore.KeyValueStoreError({ method: 'set', message: 'stopped' }),
            ),
          remove: (key) =>
            counted(
              store.remove(key),
              new KeyValueStore.KeyValueStoreError({ method: 'remove', message: 'stopped' }),
            ),
        }),
      ),
      Effect.provideService(SecretStore, {
        ...secrets,
        remove: (id) => counted(secrets.remove(id), new SecretFailure({ cause: 'stopped' })),
      }),
      Effect.provideService(ImageFiles, {
        ...files,
        remove: (folder) => counted(files.remove(folder), new StorageFailure({ cause: 'stopped' })),
      }),
    );
  });

/** The marker, two secrets, four keys beside the list, the images and the marker again. */
const changes = 9;

describe('starting over', () => {
  it.effect('leaves nothing on the phone, and the next start has no server', () =>
    run(
      Effect.gen(function* () {
        //* Given
        yield* phoneWithList(unreadableList);

        //* When
        yield* startOver;

        //* Then
        expect(yield* held).toEqual(nothingHeld);
        const { environments } = yield* start;
        expect(yield* environments.active).toEqual(Option.none());
      }),
    ),
  );

  it.effect.each(Array.from({ length: changes }, (_, allowed) => ({ allowed })))(
    'stopped after $allowed changes fails, stops the next start at the list and is finished when asked again',
    ({ allowed }) =>
      run(
        Effect.gen(function* () {
          //* Given
          yield* phoneWithList(unreadableList);

          //* When
          const stopped = yield* startOverStoppedAfter(allowed);

          //* Then
          expect(Exit.isFailure(stopped)).toBe(true);
          const left = yield* held;
          expect(left.secrets).toHaveLength(Math.min(2, Math.max(0, 3 - allowed)));
          expect(yield* Effect.flip(start)).toMatchObject({
            _tag: 'UnreadableServerList',
            startingOver: allowed > 0,
          });
          expect(yield* held).toEqual(left);
          yield* startOver;
          expect(yield* held).toEqual(nothingHeld);
        }),
      ),
  );

  it.effect('makes no more changes than the cases above stop at', () =>
    run(
      Effect.gen(function* () {
        //* Given
        yield* phoneWithList(unreadableList);

        //* When
        const finished = yield* startOverStoppedAfter(changes);

        //* Then
        expect(Exit.isSuccess(finished)).toBe(true);
        expect(yield* held).toEqual(nothingHeld);
      }),
    ),
  );

  it.effect('removes nothing when the list can be read', () =>
    run(
      Effect.gen(function* () {
        //* Given
        yield* phoneWithList(
          '{"version":1,"value":{"active":{"key":"e0","url":"https://a.example.test"},"pending":null,"retiring":[]}}',
        );
        const before = yield* held;

        //* When
        yield* startOver;

        //* Then
        expect(yield* held).toEqual(before);
      }),
    ),
  );

  it.effect('fails and changes nothing when the protected store cannot say what it holds', () =>
    run(
      Effect.gen(function* () {
        //* Given
        yield* phoneWithList(unreadableList);
        const before = yield* held;
        const secrets = yield* SecretStore;

        //* When
        const failure = yield* Effect.flip(
          Effect.provideService(startOver, SecretStore, {
            ...secrets,
            ids: Effect.fail(new SecretFailure({ cause: 'refused' })),
          }),
        );

        //* Then
        expect(failure._tag).toBe('SecretFailure');
        expect(yield* held).toEqual(before);
      }),
    ),
  );

  it.effect('fails and removes nothing when storage refuses to read the list', () =>
    run(
      Effect.gen(function* () {
        //* Given
        yield* phoneWithList(unreadableList);
        const before = yield* held;
        const store = yield* KeyValueStore.KeyValueStore;
        const refusing = KeyValueStore.make({
          ...store,
          get: () =>
            Effect.fail(
              new KeyValueStore.KeyValueStoreError({ method: 'get', message: 'refused' }),
            ),
        });

        //* When
        const failure = yield* Effect.flip(
          Effect.provideService(startOver, KeyValueStore.KeyValueStore, refusing),
        );

        //* Then
        expect(failure._tag).toBe('StorageFailure');
        expect(yield* held).toEqual(before);
      }),
    ),
  );
});

describe('the sign-in on a server', () => {
  it.effect('saved by an earlier version of the app is still read, under the same ID', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { a } = yield* withA;
        const store = yield* KeyValueStore.KeyValueStore;
        const secrets = yield* SecretStore;
        // Written out, not saved by the app under test, so a change of the stored format fails here.
        yield* store.set(
          `environment/${a.key}/sign-in`,
          '{"version":1,"value":{"id":"0123456789abcdef0123456789abcdef","kind":"session","account":"account-a"}}',
        );
        yield* secrets.set(
          `${a.key}/0123456789abcdef0123456789abcdef`,
          Redacted.make('mul_earlier'),
        );

        //* When
        const { environments } = yield* start;
        const read = Option.getOrThrow(yield* environments.signedIn(a.key));

        //* Then
        expect({ ...read, secret: Redacted.value(read.secret) }).toEqual({
          id: '0123456789abcdef0123456789abcdef',
          kind: 'session',
          account: 'account-a',
          secret: 'mul_earlier',
        });
      }),
    ),
  );

  it.effect('discards on start a secret no sign-in refers to', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        const secrets = yield* SecretStore;
        const signIn = Option.getOrThrow(
          yield* environments.signIn(a.key, Redacted.make('mul_current'), details),
        );
        // A secret written before its reference was committed, then the app ended.
        yield* secrets.set(`${a.key}/interrupted`, Redacted.make('mul_orphan'));

        //* When
        const restarted = yield* start;

        //* Then
        expect(yield* secrets.ids).toEqual([`${a.key}/${signIn}`]);
        const kept = yield* restarted.environments.signedIn(a.key);
        expect(Option.map(kept, ({ secret }) => Redacted.value(secret))).toEqual(
          Option.some('mul_current'),
        );
      }),
    ),
  );

  it.effect('keeps its secret at each start while its reference is unreadable', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        yield* environments.signIn(a.key, Redacted.make('mul_current'), details);
        const store = yield* KeyValueStore.KeyValueStore;
        const secrets = yield* SecretStore;
        const kept = yield* secrets.ids;
        const reference = `${environmentPrefix(a.key)}sign-in`;
        yield* store.set(reference, '{"version":99}');
        yield* secrets.set('another-server/orphan', Redacted.make('mul_orphan'));

        //* When
        yield* start;
        const { environments: restarted } = yield* start;

        //* Then
        expect(yield* secrets.ids).toEqual(kept);
        expect(yield* store.get(reference)).toBe('{"version":99}');
        expect(yield* secretOf(restarted, a.key)).toBeUndefined();
      }),
    ),
  );

  it.effect('replaces one whose reference is unreadable, and its secret, by signing in again', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        yield* environments.signIn(a.key, Redacted.make('mul_old'), details);
        const store = yield* KeyValueStore.KeyValueStore;
        const secrets = yield* SecretStore;
        yield* store.set(`${environmentPrefix(a.key)}sign-in`, '{"version":99}');

        //* When
        yield* environments.signIn(a.key, Redacted.make('mul_new'), details);

        //* Then
        expect(yield* secretOf(environments, a.key)).toBe('mul_new');
        expect(yield* secrets.ids).toHaveLength(1);
      }),
    ),
  );

  it.effect('keeps the sign-in saved when the protected store cannot be read', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        const secrets = yield* SecretStore;
        yield* environments.signIn(a.key, Redacted.make('mul_current'), details);
        const failing = SecretStore.of({
          ...secrets,
          get: () => Effect.fail(new SecretFailure({ cause: 'locked' })),
          ids: Effect.fail(new SecretFailure({ cause: 'locked' })),
        });

        //* When
        const restarted = yield* Effect.provideService(start, SecretStore, failing);
        const read = yield* Effect.flip(restarted.environments.signedIn(a.key));

        //* Then
        expect(read._tag).toBe('SecretFailure');
        const later = yield* environments.signedIn(a.key);
        expect(Option.map(later, ({ secret }) => Redacted.value(secret))).toEqual(
          Option.some('mul_current'),
        );
      }),
    ),
  );

  it.effect('reads a sign-in whose secret is missing as signed out', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        const secrets = yield* SecretStore;
        const signIn = Option.getOrThrow(
          yield* environments.signIn(a.key, Redacted.make('mul_current'), details),
        );
        yield* secrets.remove(`${a.key}/${signIn}`);

        //* When
        const read = yield* environments.signedIn(a.key);

        //* Then
        expect(read).toEqual(Option.none());
      }),
    ),
  );

  it.effect(
    'saves nothing for A once B is active, so a late sign-in or copy never outlives A',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          const { environments, a, stampA } = yield* withA;
          yield* environments.stage(serverB);
          yield* environments.commit;

          //* When
          const lateSignIn = yield* environments.signIn(a.key, Redacted.make('mul_late'), details);
          yield* saveCopy(environments, stampA, 'late agents of A');

          //* Then
          expect(lateSignIn).toEqual(Option.none());
          const store = yield* KeyValueStore.KeyValueStore;
          const keysOfA = (yield* store.keys).filter((key) =>
            key.startsWith(environmentPrefix(a.key)),
          );
          expect(keysOfA).toEqual([]);
          expect(yield* (yield* SecretStore).ids).toEqual([]);
        }),
      ),
  );

  it.effect(
    'comes with the switch to a replacement, and the old one goes, after a restart too',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          const { environments, server, a } = yield* withA;
          yield* environments.signIn(a.key, Redacted.make('mul_a'), details);
          const b = yield* environments.stage(serverB);
          const issuer = Option.getOrThrow(yield* environments.staged).server;

          //* When
          const switched = yield* environments.commitSignedIn(
            issuer,
            Redacted.make('mul_b'),
            details,
          );
          const restarted = yield* start;

          //* Then
          expect(switched).toBe(true);
          expect(yield* server.current).toBe(issuer);
          const store = yield* KeyValueStore.KeyValueStore;
          expect(yield* keysOf(store, a.key)).toEqual([]);
          expect(yield* (yield* SecretStore).ids).toHaveLength(1);
          for (const app of [environments, restarted.environments]) {
            expect(yield* app.active).toEqual(Option.some(b));
            expect(yield* secretOf(app, b.key)).toBe('mul_b');
          }
        }),
      ),
  );

  it.effect('of a replacement is not kept by a restart that came before the switch', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        yield* environments.signIn(a.key, Redacted.make('mul_a'), details);
        const b = yield* environments.stage(serverB);
        // The app ended with B's secret and its reference written, and not the switch.
        const store = yield* KeyValueStore.KeyValueStore;
        const secrets = yield* SecretStore;
        yield* secrets.set(`${b.key}/accepted`, Redacted.make('mul_b'));
        yield* store.set(
          `${environmentPrefix(b.key)}sign-in`,
          JSON.stringify({ version: 1, value: { id: 'accepted', ...details } }),
        );

        //* When
        const restarted = yield* start;

        //* Then
        expect(yield* restarted.environments.active).toEqual(Option.some(a));
        expect(yield* secretOf(restarted.environments, a.key)).toBe('mul_a');
        expect(yield* secrets.ids).toHaveLength(1);
        expect(yield* restarted.environments.pending).toEqual(Option.some(b));
      }),
    ),
  );

  it.effect('leaves only the newest secret after a second sign-in, without a restart', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        yield* environments.signIn(a.key, Redacted.make('mul_first'), details);

        //* When
        const second = Option.getOrThrow(
          yield* environments.signIn(a.key, Redacted.make('mul_second'), details),
        );

        //* Then
        expect(yield* (yield* SecretStore).ids).toEqual([`${a.key}/${second}`]);
      }),
    ),
  );

  it.effect('is the new one even when the previous secret cannot be removed', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        yield* environments.signIn(a.key, Redacted.make('mul_first'), details);
        const refusing = SecretStore.of({
          ...(yield* SecretStore),
          remove: () => Effect.fail(new SecretFailure({ cause: 'locked' })),
        });
        const refused = yield* Effect.provideService(start, SecretStore, refusing);

        //* When
        const second = yield* refused.environments.signIn(
          a.key,
          Redacted.make('mul_second'),
          details,
        );

        //* Then
        expect(Option.isSome(second)).toBe(true);
        expect(yield* secretOf(refused.environments, a.key)).toBe('mul_second');
      }),
    ),
  );

  it.effect('stays the previous one when a new sign-in is interrupted before its reference', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        const secrets = yield* SecretStore;
        const first = Option.getOrThrow(
          yield* environments.signIn(a.key, Redacted.make('mul_first'), details),
        );
        const store = yield* KeyValueStore.KeyValueStore;
        const reached = yield* Deferred.make<void>();
        const stalling = KeyValueStore.make({
          ...store,
          set: (key, value) =>
            key === `${environmentPrefix(a.key)}sign-in`
              ? Effect.andThen(Deferred.succeed(reached, undefined), Effect.never)
              : store.set(key, value),
        });
        const stalled = yield* Effect.provideService(start, KeyValueStore.KeyValueStore, stalling);
        const second = yield* Effect.forkChild(
          stalled.environments.signIn(a.key, Redacted.make('mul_second'), details),
        );
        yield* Deferred.await(reached);
        const written = yield* secrets.ids;

        //* When
        yield* Fiber.interrupt(second);
        const restarted = yield* start;

        //* Then
        expect(written).toHaveLength(2);
        expect(yield* secretOf(restarted.environments, a.key)).toBe('mul_first');
        expect(yield* secrets.ids).toEqual([`${a.key}/${first}`]);
      }),
    ),
  );

  it.effect('stays the previous one when the protected store refuses the new secret', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        const secrets = yield* SecretStore;
        yield* environments.signIn(a.key, Redacted.make('mul_first'), details);
        const refusing = SecretStore.of({
          ...secrets,
          set: () => Effect.fail(new SecretFailure({ cause: 'locked' })),
        });
        const refused = yield* Effect.provideService(start, SecretStore, refusing);

        //* When
        const failure = yield* Effect.flip(
          refused.environments.signIn(a.key, Redacted.make('mul_second'), details),
        );

        //* Then
        expect(failure._tag).toBe('SecretFailure');
        expect(yield* secretOf(environments, a.key)).toBe('mul_first');
      }),
    ),
  );

  it.effect('stays on the active server when the switch to a replacement cannot be written', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        yield* environments.signIn(a.key, Redacted.make('mul_a'), details);
        yield* environments.stage(serverB);
        const store = yield* KeyValueStore.KeyValueStore;
        const failing = KeyValueStore.make({
          ...store,
          set: (key, value) =>
            key === 'environments'
              ? Effect.fail(
                  new KeyValueStore.KeyValueStoreError({ method: 'set', message: 'disk full' }),
                )
              : store.set(key, value),
        });
        const interrupted = yield* Effect.provideService(
          start,
          KeyValueStore.KeyValueStore,
          failing,
        );

        //* When
        const { server: issuer } = Option.getOrThrow(yield* interrupted.environments.staged);
        yield* Effect.flip(
          interrupted.environments.commitSignedIn(issuer, Redacted.make('mul_b'), details),
        );
        const secretsLeft = yield* (yield* SecretStore).ids;
        const restarted = yield* start;

        //* Then
        expect(yield* restarted.environments.active).toEqual(Option.some(a));
        expect(yield* secretOf(restarted.environments, a.key)).toBe('mul_a');
        expect(secretsLeft).toHaveLength(1);
      }),
    ),
  );

  it.effect('is not overwritten by the late renewal of an earlier one', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        const first = Option.getOrThrow(
          yield* environments.signIn(a.key, Redacted.make('mul_first'), details),
        );
        yield* environments.signIn(a.key, Redacted.make('mul_second'), details);

        //* When
        const saved = yield* environments.renew(a.key, first, Redacted.make('mul_late'));

        //* Then
        expect(saved).toBe(false);
        expect(yield* secretOf(environments, a.key)).toBe('mul_second');
        expect(yield* (yield* SecretStore).ids).toHaveLength(1);
      }),
    ),
  );

  it.effect('is not ended by the late refusal of an earlier one', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        const first = Option.getOrThrow(
          yield* environments.signIn(a.key, Redacted.make('mul_first'), details),
        );
        yield* environments.signIn(a.key, Redacted.make('mul_second'), details);

        //* When
        const ended = yield* environments.endSignIn(a.key, first);

        //* Then
        expect(ended).toBe(false);
        expect(yield* secretOf(environments, a.key)).toBe('mul_second');
      }),
    ),
  );

  it.effect('is not ended by a late refusal that overlaps a new sign-in', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        const first = Option.getOrThrow(
          yield* environments.signIn(a.key, Redacted.make('mul_first'), details),
        );
        const store = yield* KeyValueStore.KeyValueStore;
        const reached = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();
        const holding = KeyValueStore.make({
          ...store,
          remove: (key) =>
            key === `${environmentPrefix(a.key)}sign-in`
              ? Deferred.succeed(reached, undefined).pipe(
                  Effect.andThen(Deferred.await(release)),
                  Effect.andThen(store.remove(key)),
                )
              : store.remove(key),
        });
        const held = yield* Effect.provideService(start, KeyValueStore.KeyValueStore, holding);
        const ending = yield* Effect.forkChild(held.environments.endSignIn(a.key, first));
        yield* Deferred.await(reached);

        //* When
        // Started at once, so without the lock it would save its reference before the held removal.
        const signingIn = yield* Effect.forkChild(
          held.environments.signIn(a.key, Redacted.make('mul_second'), details),
          { startImmediately: true },
        );
        yield* Deferred.succeed(release, undefined);
        yield* Fiber.join(ending);
        yield* Fiber.join(signingIn);

        //* Then
        expect(yield* secretOf(held.environments, a.key)).toBe('mul_second');
      }),
    ),
  );

  it.effect('keeps its secret when its reference cannot be read at start', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        yield* environments.signIn(a.key, Redacted.make('mul_current'), details);
        const store = yield* KeyValueStore.KeyValueStore;
        const failing = KeyValueStore.make({
          ...store,
          get: (key) =>
            key === `${environmentPrefix(a.key)}sign-in`
              ? Effect.fail(
                  new KeyValueStore.KeyValueStoreError({ method: 'get', message: 'unreadable' }),
                )
              : store.get(key),
        });

        //* When
        const started = yield* Effect.provideService(start, KeyValueStore.KeyValueStore, failing);
        const restarted = yield* start;

        //* Then
        expect(yield* started.environments.active).toEqual(Option.some(a));
        expect(yield* secretOf(restarted.environments, a.key)).toBe('mul_current');
      }),
    ),
  );

  it.effect('removes its secret when it ends, even when the stored IDs cannot be listed', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        const secrets = yield* SecretStore;
        const signIn = Option.getOrThrow(
          yield* environments.signIn(a.key, Redacted.make('mul_current'), details),
        );
        const unlisted = SecretStore.of({
          ...secrets,
          ids: Effect.fail(new SecretFailure({ cause: 'unreadable' })),
        });
        const restarted = yield* Effect.provideService(start, SecretStore, unlisted);

        //* When
        const ended = yield* restarted.environments.endSignIn(a.key, signIn);

        //* Then
        expect(ended).toBe(true);
        expect(yield* secrets.ids).toEqual([]);
      }),
    ),
  );

  it.effect('stays ended when its secret could not be removed, which the next start does', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        const secrets = yield* SecretStore;
        const signIn = Option.getOrThrow(
          yield* environments.signIn(a.key, Redacted.make('mul_current'), details),
        );
        const refusing = SecretStore.of({
          ...secrets,
          remove: () => Effect.fail(new SecretFailure({ cause: 'locked' })),
        });
        const refused = yield* Effect.provideService(start, SecretStore, refusing);
        yield* Effect.flip(refused.environments.endSignIn(a.key, signIn));
        const left = yield* secrets.ids;

        //* When
        const restarted = yield* start;

        //* Then
        expect(left).toEqual([`${a.key}/${signIn}`]);
        expect(yield* restarted.environments.signedIn(a.key)).toEqual(Option.none());
        expect(yield* secrets.ids).toEqual([]);
      }),
    ),
  );
});

describe('the stored records', () => {
  type Owned = { readonly a: EnvironmentKey; readonly environments: Environments['Service'] };
  const inA = ({ a }: Owned) => ({ environment: a, account: details.account });
  it.effect.each([
    {
      removal: 'its server is forgotten',
      remove: ({ a, environments }: Owned) => environments.forget(a),
      owner: ({ a }: Owned): string => a,
    },
    {
      removal: 'its server is replaced',
      remove: ({ environments }: Owned) =>
        Effect.andThen(environments.stage(serverB), environments.commit),
      owner: ({ a }: Owned): string => a,
    },
    {
      removal: 'its account is cleared',
      remove: (owned: Owned) => owned.environments.clearAccount(inA(owned)),
      owner: (): string => details.account,
    },
    {
      removal: 'its workspace is cleared',
      remove: (owned: Owned) =>
        owned.environments.clearWorkspace({ ...inA(owned), workspace: sharedWorkspace }),
      owner: (): string => sharedWorkspace,
    },
  ])('leave no key naming the owner, unreadable ones included, once $removal', (removal) =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a, stampA } = yield* withA;
        const owned: Owned = { a: a.key, environments };
        // The copy `withA` stored is another account's, in a workspace of the same ID.
        yield* environments.clearAccount({ environment: a.key, account: firstUser });
        yield* environments.signIn(a.key, Redacted.make('mul_current'), details);
        const store = yield* KeyValueStore.KeyValueStore;
        const stamp = inSharedWorkspace(stampA.environment, details.account);
        yield* saveCopy(environments, stamp, 'agents of A');
        yield* store.set(`environment/${a.key}/sign-in`, 'not a reference');
        yield* store.set(
          `environment/${a.key}/account/${details.account}/workspace/${sharedWorkspace}/selected`,
          'not a record',
        );
        yield* environments.signedIn(a.key);
        yield* environments.records(stamp, Schema.String).get('selected');
        const naming = Effect.map(store.keys, (keys) =>
          keys.filter((key) => key.includes(removal.owner(owned))),
        );
        expect(yield* naming).toContainEqual(expect.stringContaining('unreadable/'));

        //* When
        yield* removal.remove(owned);

        //* Then
        expect(yield* naming).toEqual([]);
      }),
    ),
  );

  it.effect('stores {version: 1, value} and reads an unknown version as unreadable', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, stampA } = yield* withA;
        const store = yield* KeyValueStore.KeyValueStore;
        const key = `${environmentPrefix(stampA.environment)}account/user-1/workspace/${sharedWorkspace}/agents`;
        const stored = yield* store.get(key);

        //* When
        yield* store.set(key, JSON.stringify({ version: 2, value: 'x' }));
        const read = yield* listCopy(environments, stampA);

        //* Then
        expect(JSON.parse(stored ?? 'null')).toEqual({ version: 1, value: 'agents of A' });
        expect(read).toBeUndefined();
      }),
    ),
  );

  it.effect('clears one workspace and keeps the same ID under another account or server', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a, stampA } = yield* withA;
        const b = yield* environments.stage(serverB);
        const otherAccount = inSharedWorkspace(a.key, AccountId.make('user-2'));
        const otherServer = inSharedWorkspace(b.key);
        yield* saveCopy(environments, otherAccount, 'agents of user-2');
        yield* saveCopy(environments, otherServer, 'agents of B');

        //* When
        yield* environments.clearWorkspace({
          environment: a.key,
          account: firstUser,
          workspace: sharedWorkspace,
        });

        //* Then
        expect(yield* listCopy(environments, stampA)).toBeUndefined();
        expect(yield* listCopy(environments, otherAccount)).toBe('agents of user-2');
        expect(yield* listCopy(environments, otherServer)).toBe('agents of B');
      }),
    ),
  );

  it.effect('drops an account’s late writes from its clearing on, and past its next sign-in', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        const owner = { environment: a.key, account: details.account };
        yield* environments.signIn(a.key, Redacted.make('mul_first'), details);
        const before = Option.getOrThrow(yield* environments.generation(owner));
        const stampOf = (generation: number): Stamp => ({
          environment: a.key,
          account: { id: details.account, workspace: sharedWorkspace, generation },
        });

        //* When
        yield* environments.clearAccount(owner);
        const whileOut = yield* environments.generation(owner);
        yield* saveCopy(environments, stampOf(before), 'late, signed out');
        const signedOut = yield* listCopy(environments, stampOf(before));
        yield* environments.signIn(a.key, Redacted.make('mul_second'), details);
        yield* saveCopy(environments, stampOf(before), 'late, signed in again');
        const signedInAgain = yield* listCopy(environments, stampOf(before));

        //* Then
        expect(whileOut).toEqual(Option.none());
        expect(signedOut).toBeUndefined();
        expect(signedInAgain).toBeUndefined();
        const now = Option.getOrThrow(yield* environments.generation(owner));
        yield* saveCopy(environments, stampOf(now), 'current');
        expect(yield* listCopy(environments, stampOf(now))).toBe('current');
      }),
    ),
  );

  it.effect('drops a late write for a workspace cleared since, and keeps its siblings’', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        const sibling = WorkspaceId.make('workspace-2');
        const stampOf = (workspace: WorkspaceId): Stamp => ({
          environment: a.key,
          account: { id: firstUser, workspace, generation: 0 },
        });

        //* When
        yield* environments.clearWorkspace({
          environment: a.key,
          account: firstUser,
          workspace: sharedWorkspace,
        });
        yield* saveCopy(environments, stampOf(sharedWorkspace), 'late');
        yield* saveCopy(environments, stampOf(sibling), 'agents of the sibling');

        //* Then
        expect(yield* listCopy(environments, stampOf(sharedWorkspace))).toBeUndefined();
        expect(yield* listCopy(environments, stampOf(sibling))).toBe('agents of the sibling');
      }),
    ),
  );

  it.effect('keeps what was entered for a replacement staged again', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments } = yield* withA;
        const b = yield* environments.stage(serverB);
        yield* saveCopy(environments, inSharedWorkspace(b.key), 'entered for B');

        //* When
        const again = yield* environments.stage(serverB);

        //* Then
        expect(again).toEqual(b);
        expect(yield* listCopy(environments, inSharedWorkspace(again.key))).toBe('entered for B');
      }),
    ),
  );

  it.effect('keeps a replacement staged since the one a late discard is for', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments } = yield* withA;
        const b = yield* environments.stage(serverB);
        const c = yield* environments.stage('https://c.example.test');

        //* When
        yield* environments.discard(b.key);

        //* Then
        expect(yield* environments.pending).toEqual(Option.some(c));
      }),
    ),
  );

  it.effect('removes an earlier staged replacement’s data when another is staged', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments } = yield* withA;
        const b = yield* environments.stage(serverB);
        yield* saveCopy(environments, inSharedWorkspace(b.key), 'agents of B');

        //* When
        yield* environments.stage('https://c.example.test');

        //* Then
        const store = yield* KeyValueStore.KeyValueStore;
        expect(
          (yield* store.keys).filter((key) => key.startsWith(environmentPrefix(b.key))),
        ).toEqual([]);
      }),
    ),
  );

  it.effect(
    'switches servers even when the old data cannot be removed, which the next start does',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          const { environments, a } = yield* withA;
          const b = yield* environments.stage(serverB);
          const store = yield* KeyValueStore.KeyValueStore;
          const refusing = yield* Effect.provideService(
            start,
            KeyValueStore.KeyValueStore,
            refusingToClear(store),
          );

          //* When
          const switched = yield* refusing.environments.commit;
          const left = yield* keysOf(store, a.key);
          const restarted = yield* start;

          //* Then
          expect(switched).toEqual(b);
          expect((yield* refusing.server.current).url).toBe(serverB);
          expect(left).not.toEqual([]);
          expect(yield* restarted.environments.active).toEqual(Option.some(b));
          expect(yield* keysOf(store, a.key)).toEqual([]);
        }),
      ),
  );

  it.effect('switches servers again while the data of an earlier one still cannot be removed', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments } = yield* withA;
        yield* environments.stage(serverB);
        const refusing = yield* Effect.provideService(
          start,
          KeyValueStore.KeyValueStore,
          refusingToClear(yield* KeyValueStore.KeyValueStore),
        );
        yield* refusing.environments.commit;

        //* When
        const c = yield* refusing.environments.stage('https://c.example.test');
        yield* refusing.environments.commit;

        //* Then
        expect(yield* refusing.environments.active).toEqual(Option.some(c));
      }),
    ),
  );

  it.effect(
    'forgets a server whose data it cannot remove yet, and removes that at the next start',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          const { a } = yield* withA;
          const store = yield* KeyValueStore.KeyValueStore;
          const refusing = yield* Effect.provideService(
            start,
            KeyValueStore.KeyValueStore,
            refusingToClear(store),
          );

          //* When
          yield* refusing.environments.forget(a.key);
          const left = yield* keysOf(store, a.key);
          const restarted = yield* start;

          //* Then
          expect(yield* refusing.environments.active).toEqual(Option.none());
          expect(left).not.toEqual([]);
          expect(yield* restarted.environments.active).toEqual(Option.none());
          expect(yield* keysOf(store, a.key)).toEqual([]);
        }),
      ),
  );
});

describe('the workspace logos on the phone', () => {
  const owner = (environment: EnvironmentKey, account = 'user-1', generation = 0) => ({
    environment,
    account: AccountId.make(account),
    generation,
  });
  const keep = (environments: Environments['Service'], of: ReturnType<typeof owner>, id: string) =>
    environments.logos(of).set(WorkspaceId.make(id), 'https://cdn.test/a.png', new Uint8Array());
  const heldBy = (environments: Environments['Service'], of: ReturnType<typeof owner>) =>
    Effect.map(environments.logos(of).held, (held) => [...held.keys()]);

  it.effect('leave with the account or the workspace they belong to, and with no other', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        for (const account of ['user-1', 'user-2'])
          for (const id of ['w1', 'w2']) yield* keep(environments, owner(a.key, account), id);

        //* When
        yield* environments.clearAccount(owner(a.key, 'user-1'));
        yield* environments.clearWorkspace({
          ...owner(a.key, 'user-2'),
          workspace: WorkspaceId.make('w1'),
        });

        //* Then
        expect(yield* heldBy(environments, owner(a.key, 'user-1'))).toEqual([]);
        expect(yield* heldBy(environments, owner(a.key, 'user-2'))).toEqual(['w2']);
      }),
    ),
  );

  it.effect.each([
    [
      'its account was cleared',
      (app: Environments['Service'], of: ReturnType<typeof owner>) => app.clearAccount(of),
    ],
    [
      'its server was forgotten',
      (app: Environments['Service'], of: ReturnType<typeof owner>) => app.forget(of.environment),
    ],
    [
      'its server was replaced',
      (app: Environments['Service']) => Effect.andThen(app.stage(serverB), app.commit),
    ],
  ] as const)('drop a late one once %s', ([, end]) =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        yield* keep(environments, owner(a.key), 'w1');
        const before = yield* heldBy(environments, owner(a.key));

        //* When
        yield* end(environments, owner(a.key));
        const late = yield* keep(environments, owner(a.key), 'w1');

        //* Then
        expect(before).toEqual(['w1']);
        expect(late).toEqual(Option.none());
        expect(yield* (yield* ImageFiles).folders('')).toEqual([]);
      }),
    ),
  );

  it.effect('are removed on start once their server or account holds nothing else', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { a } = yield* withA;
        const files = yield* ImageFiles;
        const kept = `${folderName(a.key)}/${folderName(firstUser)}/w1`;
        for (const folder of [
          kept,
          `${folderName(a.key)}/other-account/w1`,
          'other-server/user-1/w1',
        ])
          yield* files.set(folder, 'https://cdn.test/a.png', new Uint8Array());

        //* When
        const { environments } = yield* start;

        //* Then
        expect(yield* files.folders('')).toEqual([a.key]);
        expect(yield* files.folders(a.key)).toEqual([firstUser]);
        expect(yield* heldBy(environments, owner(a.key))).toEqual(['w1']);
      }),
    ),
  );

  it.effect('that could not be removed with their account are removed on the next start', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const files = yield* ImageFiles;
        const { environments, a } = yield* Effect.provideService(withA, ImageFiles, {
          ...files,
          remove: () => Effect.fail(new StorageFailure({ cause: new Error('busy') })),
        });
        yield* keep(environments, owner(a.key), 'w1');

        //* When
        const cleared = yield* Effect.result(environments.clearAccount(owner(a.key)));
        const left = yield* files.folders('');
        yield* start;

        //* Then
        expect(cleared._tag).toBe('Failure');
        expect(left).toEqual([a.key]);
        expect(yield* files.folders(a.key)).toEqual([]);
      }),
    ),
  );
});

describe('the pictures of agents and squads on the phone', () => {
  const place = (environment: EnvironmentKey, workspace = 'w1') => ({
    environment,
    account: AccountId.make('user-1'),
    workspace: WorkspaceId.make(workspace),
    generation: 0,
  });
  // An agent and a squad with the same ID, whose pictures must not take each other's place.
  const keep = (environments: Environments['Service'], of: ReturnType<typeof place>) =>
    Effect.all([
      environments
        .pictures(of)
        .set(AgentId.make('one'), 'https://cdn.test/a.png', new Uint8Array()),
      environments
        .squadPictures(of)
        .set(SquadId.make('one'), 'https://cdn.test/s.png', new Uint8Array()),
    ]);
  const heldBy = (environments: Environments['Service'], of: ReturnType<typeof place>) =>
    Effect.map(
      Effect.all([environments.pictures(of).held, environments.squadPictures(of).held]),
      (both) => both.map((held) => [...held.values()].map(({ address }) => address)),
    );
  const both = [['https://cdn.test/a.png'], ['https://cdn.test/s.png']];

  // The names are written out: under another one, an update would lose the pictures the phone already holds.
  it.effect('lie in the folders where earlier versions of the app saved them', () =>
    run(
      Effect.gen(function* () {
        const { environments, a } = yield* withA;
        yield* keep(environments, place(a.key));
        const files = yield* ImageFiles;
        expect(yield* files.folders(`${a.key}/user-1/w1`)).toEqual(['agents', 'squads']);
      }),
    ),
  );

  it.effect.each([
    [
      'its workspace was lost',
      (app: Environments['Service'], of: ReturnType<typeof place>) => app.clearWorkspace(of),
    ],
    [
      'its account was cleared',
      (app: Environments['Service'], of: ReturnType<typeof place>) => app.clearAccount(of),
    ],
    [
      'its server was forgotten',
      (app: Environments['Service'], of: ReturnType<typeof place>) => app.forget(of.environment),
    ],
    [
      'its server was replaced',
      (app: Environments['Service']) => Effect.andThen(app.stage(serverB), app.commit),
    ],
  ] as const)('leave, and drop a late one, once %s', ([, end]) =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        yield* keep(environments, place(a.key));
        const before = yield* heldBy(environments, place(a.key));

        //* When
        yield* end(environments, place(a.key));
        const late = yield* keep(environments, place(a.key));

        //* Then
        expect(before).toEqual(both);
        expect(late).toEqual([Option.none(), Option.none()]);
        const files = yield* ImageFiles;
        expect(
          yield* files.folders(`${a.key}/user-1`).pipe(Effect.orElseSucceed(() => [])),
        ).toEqual([]);
      }),
    ),
  );

  it.effect('stay when the logo of their workspace is replaced or removed', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        const of = place(a.key);
        const logos = environments.logos(of);
        yield* keep(environments, of);

        //* When
        yield* logos.set(of.workspace, 'https://cdn.test/one.png', new Uint8Array());
        yield* logos.set(of.workspace, 'https://cdn.test/two.png', new Uint8Array());
        yield* logos.removeImage(of.workspace);

        //* Then
        expect([...(yield* logos.held).keys()]).toEqual([]);
        expect(yield* heldBy(environments, of)).toEqual(both);
      }),
    ),
  );

  it.effect('stay in another workspace when theirs is lost', () =>
    run(
      Effect.gen(function* () {
        const { environments, a } = yield* withA;
        yield* keep(environments, place(a.key, 'w1'));
        yield* keep(environments, place(a.key, 'w2'));

        yield* environments.clearWorkspace(place(a.key, 'w1'));

        expect(yield* heldBy(environments, place(a.key, 'w1'))).toEqual([[], []]);
        expect(yield* heldBy(environments, place(a.key, 'w2'))).toEqual(both);
      }),
    ),
  );
});
