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
} from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { AccountId } from '../../client/account';
import * as Server from '../../client/server';
import { testRecording } from '../../client/test-transport';
import { WorkspaceId } from '../../client/workspaces';
import { Environments, layer, type Stamp } from './environments';
import { EnvironmentKey, environmentPrefix } from './record';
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
  account: { id, workspace: sharedWorkspace },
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

const run = <A, E>(
  effect: Effect.Effect<A, E, KeyValueStore.KeyValueStore | SecretStore | Scope.Scope>,
) =>
  effect.pipe(
    Effect.scoped,
    Effect.provide(Layer.mergeAll(KeyValueStore.layerMemory, secretsInMemory, testRecording())),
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
        yield* environments.discard;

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
        const { environments, server, stampA } = yield* withA;
        const requestToA = yield* Effect.forkIn(Effect.never, (yield* server.current).scope);

        //* When
        yield* environments.forget;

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

  it.effect('sets an unreadable record aside and starts with no server', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const store = yield* KeyValueStore.KeyValueStore;
        yield* store.set('environments', '{"version":99}');

        //* When
        const { environments } = yield* start;

        //* Then
        expect(yield* environments.active).toEqual(Option.none());
        expect(yield* store.get('unreadable/environments')).toBe('{"version":99}');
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
        expect(yield* copies.get('agents')).toEqual(Option.some('agents of A'));
        expect(yield* copies.get('unreadable/selected')).toEqual(Option.none());
        expect(yield* store.has(brokenKey)).toBe(false);
      }),
    ),
  );
});

describe('the sign-in on a server', () => {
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

  it.effect('keeps a sign-in on a staged replacement through a restart and the commit', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments } = yield* withA;
        const b = yield* environments.stage(serverB);
        const signIn = yield* environments.signIn(b.key, Redacted.make('mul_b'), details);

        //* When
        const restarted = yield* start;
        const afterRestart = yield* restarted.environments.signedIn(b.key);
        yield* restarted.environments.commit;
        const afterCommit = yield* restarted.environments.signedIn(b.key);

        //* Then
        expect(Option.isSome(signIn)).toBe(true);
        for (const read of [afterRestart, afterCommit])
          expect(Option.map(read, ({ secret }) => Redacted.value(secret))).toEqual(
            Option.some('mul_b'),
          );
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
        const b = yield* environments.stage(serverB);
        yield* environments.signIn(b.key, Redacted.make('mul_b'), details);
        const store = yield* KeyValueStore.KeyValueStore;
        const failing = KeyValueStore.make({
          ...store,
          set: () =>
            Effect.fail(
              new KeyValueStore.KeyValueStoreError({ method: 'set', message: 'disk full' }),
            ),
        });
        const interrupted = yield* Effect.provideService(
          start,
          KeyValueStore.KeyValueStore,
          failing,
        );

        //* When
        yield* Effect.flip(interrupted.environments.commit);
        const restarted = yield* start;

        //* Then
        expect(yield* restarted.environments.active).toEqual(Option.some(a));
        expect(yield* secretOf(restarted.environments, a.key)).toBe('mul_a');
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
        yield* Effect.exit(Effect.provideService(start, KeyValueStore.KeyValueStore, failing));
        const restarted = yield* start;

        //* Then
        expect(yield* secretOf(restarted.environments, a.key)).toBe('mul_current');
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

  it.effect('finishes on the next start a removal that failed part way', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { environments, a } = yield* withA;
        yield* environments.stage(serverB);
        const store = yield* KeyValueStore.KeyValueStore;
        const failing = KeyValueStore.make({
          ...store,
          clearPrefix: () =>
            Effect.fail(
              new KeyValueStore.KeyValueStoreError({
                method: 'clearPrefix',
                message: 'interrupted',
              }),
            ),
        });
        const interrupted = yield* Effect.provideService(
          start,
          KeyValueStore.KeyValueStore,
          failing,
        );
        yield* Effect.flip(interrupted.environments.commit);

        //* When
        yield* start;

        //* Then
        expect(
          (yield* store.keys).filter((key) => key.startsWith(environmentPrefix(a.key))),
        ).toEqual([]);
      }),
    ),
  );
});
