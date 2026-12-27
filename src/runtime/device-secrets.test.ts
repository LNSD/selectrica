/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Context, Effect, Fiber, Layer, Option, Redacted } from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { beforeEach, vi } from 'vitest';
import { AccountId } from '../client/account';
import * as Server from '../client/server';
import { testRecording } from '../client/test-transport';
import * as Environments from '../services/environment/environments';
import { layerMemory as imagesInMemory } from '../services/environment/image-files';
import type { EnvironmentKey } from '../services/environment/record';
import { SecretStore } from '../services/environment/secrets';
import { layer } from './device-secrets';

const phone = vi.hoisted(() => new Map<string, string>());
/** The entries the phone refuses to read. */
const refused = vi.hoisted(() => new Set<string>());
/** How many more changes the phone takes, in both its stores: none after them, as when the system ends the app. */
const changes = vi.hoisted(() => ({
  left: Number.POSITIVE_INFINITY,
  take() {
    if (this.left === 0) throw new Error('the app is closed');
    this.left -= 1;
  },
}));

/** What the next write to the protected store waits for. */
const writing = vi.hoisted(() => ({ next: undefined as (() => Promise<void>) | undefined }));

vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: async (key: string) => {
    if (refused.has(key)) throw new Error('the phone refused the read');
    return phone.get(key) ?? null;
  },
  setItemAsync: async (key: string, value: string) => {
    changes.take();
    await writing.next?.();
    phone.set(key, value);
  },
  deleteItemAsync: async (key: string) => {
    changes.take();
    phone.delete(key);
  },
}));

beforeEach(() => {
  phone.clear();
  refused.clear();
  changes.left = Number.POSITIVE_INFINITY;
  writing.next = undefined;
});

/** What the phone holds after `list` was damaged, with two secrets it used to name. */
const damaged = (list: string) => {
  phone.set('secret-ids', list);
  phone.set('secret.server.old', 'old-secret');
  phone.set('secret.server.older', 'older-secret');
  return Object.fromEntries(phone);
};

const lists: ReadonlyArray<readonly [string, string]> = [
  ['cut short', '["server/old","serv'],
  ['of another shape', '{"ids":["server/old"]}'],
];

describe('the protected store on the phone', () => {
  it.effect('keeps a secret and lists its ID, starting with no list', () =>
    Effect.gen(function* () {
      //* Given
      const store = yield* SecretStore;

      //* When
      yield* store.set('server/new', Redacted.make('new-secret'));

      //* Then
      expect(Object.fromEntries(phone)).toEqual({
        'secret-ids': '["server/new"]',
        'secret.server.new': 'new-secret',
      });
      expect(yield* store.ids).toEqual(['server/new']);
    }).pipe(Effect.provide(layer)),
  );

  it.effect('adds a new secret to the IDs already listed', () =>
    Effect.gen(function* () {
      //* Given
      phone.set('secret-ids', '["server/old"]');
      phone.set('secret.server.old', 'old-secret');
      const store = yield* SecretStore;

      //* When
      yield* store.set('server/new', Redacted.make('new-secret'));

      //* Then
      expect(yield* store.ids).toEqual(['server/old', 'server/new']);
    }).pipe(Effect.provide(layer)),
  );

  it.effect('keeps the other IDs listed when one secret is removed', () =>
    Effect.gen(function* () {
      //* Given
      phone.set('secret-ids', '["server/old","server/new"]');
      phone.set('secret.server.old', 'old-secret');
      phone.set('secret.server.new', 'new-secret');
      const store = yield* SecretStore;

      //* When
      yield* store.remove('server/new');

      //* Then
      expect(yield* store.ids).toEqual(['server/old']);
    }).pipe(Effect.provide(layer)),
  );

  it.effect(
    'refuses a new secret and changes nothing when the phone refuses to read its list',
    () =>
      Effect.gen(function* () {
        //* Given
        phone.set('secret-ids', '["server/old"]');
        phone.set('secret.server.old', 'old-secret');
        refused.add('secret-ids');
        const before = Object.fromEntries(phone);
        const store = yield* SecretStore;

        //* When
        const failure = yield* Effect.flip(store.set('server/new', Redacted.make('new-secret')));

        //* Then
        expect(failure).toMatchObject({
          _tag: 'SecretFailure',
          cause: { message: 'the phone refused the read' },
        });
        expect(Object.fromEntries(phone)).toEqual(before);
      }).pipe(Effect.provide(layer)),
  );

  it.effect.each(lists)(
    'refuses a new secret and changes nothing until its list, %s, is replaced',
    ([, list]) =>
      Effect.gen(function* () {
        //* Given
        const before = damaged(list);
        const store = yield* SecretStore;

        //* When
        const failure = yield* Effect.flip(store.set('server/new', Redacted.make('new-secret')));

        //* Then
        expect(failure).toMatchObject({ _tag: 'SecretFailure', cause: { _tag: 'UnreadableIds' } });
        expect(Object.fromEntries(phone)).toEqual(before);
      }).pipe(Effect.provide(layer)),
  );

  it.effect('fails to list its IDs, and never as an empty list, when the list is unreadable', () =>
    Effect.gen(function* () {
      //* Given
      damaged('not a list');
      const store = yield* SecretStore;

      //* When
      const failure = yield* Effect.flip(store.ids);

      //* Then
      expect(failure).toMatchObject({ _tag: 'SecretFailure', cause: { _tag: 'UnreadableIds' } });
    }).pipe(Effect.provide(layer)),
  );

  it.effect('still reads and removes a secret by its ID when the list is unreadable', () =>
    Effect.gen(function* () {
      //* Given
      const { 'secret.server.old': removed, ...rest } = damaged('not a list');
      const store = yield* SecretStore;

      //* When
      const read = yield* store.get('server/old');
      yield* store.remove('server/old');

      //* Then
      expect(Option.map(read, Redacted.value)).toEqual(Option.some(removed));
      expect(Object.fromEntries(phone)).toEqual(rest);
    }).pipe(Effect.provide(layer)),
  );

  it.effect('keeps a secret listed when the phone refuses to remove it, so asking again does', () =>
    Effect.gen(function* () {
      //* Given
      phone.set('secret-ids', '["server/old"]');
      phone.set('secret.server.old', 'old-secret');
      const store = yield* SecretStore;
      vi.spyOn(phone, 'delete').mockImplementationOnce(() => {
        throw new Error('the phone refused the removal');
      });

      //* When
      const failure = yield* Effect.flip(store.remove('server/old'));

      //* Then
      expect(failure._tag).toBe('SecretFailure');
      expect(yield* store.ids).toEqual(['server/old']);
      yield* store.remove('server/old');
      expect(Object.fromEntries(phone)).toEqual({ 'secret-ids': '[]' });
    }).pipe(Effect.provide(layer)),
  );
});

type Service = Environments.Environments['Service'];

const details = { kind: 'session', account: AccountId.make('account-a') } as const;

/** Starts the app on the phone's stores: a second call is a restart. */
const start = Effect.map(
  Layer.build(Environments.layer.pipe(Layer.provide(Server.layer()))),
  (services) => Context.get(services, Environments.Environments),
);

/** App storage, which takes no change once the phone takes none, and refuses once to read a key in `refused`. */
const appStorage = Layer.effect(
  KeyValueStore.KeyValueStore,
  Effect.map(KeyValueStore.KeyValueStore, (store) =>
    KeyValueStore.make({
      ...store,
      get: (key) =>
        Effect.suspend(() =>
          refused.delete(key)
            ? Effect.fail(new KeyValueStore.KeyValueStoreError({ method: 'get', message: 'busy' }))
            : store.get(key),
        ),
      set: (key, value) =>
        Effect.andThen(
          Effect.sync(() => changes.take()),
          store.set(key, value),
        ),
      remove: (key) =>
        Effect.andThen(
          Effect.sync(() => changes.take()),
          store.remove(key),
        ),
    }),
  ),
).pipe(Layer.provide(KeyValueStore.layerMemory));

const onPhone = Effect.provide(Layer.mergeAll(layer, appStorage, imagesInMemory, testRecording()));

/** A started app with a server, signed in with `first` unless signed out, whose list of IDs then became unreadable. */
const withUnreadableList = ({ signedIn }: { readonly signedIn: boolean }) =>
  Effect.gen(function* () {
    const environments = yield* start;
    const { key } = yield* environments.stage('https://a.example.test');
    yield* environments.commit;
    const signIn = signedIn
      ? yield* environments.signIn(key, Redacted.make('first'), details)
      : Option.none();
    phone.set('secret-ids', 'not a list');
    return { environments: yield* start, key, signIn };
  });

const secretOf = (environments: Service, key: EnvironmentKey) =>
  Effect.map(environments.signedIn(key), (signIn) =>
    Option.getOrUndefined(Option.map(signIn, ({ secret }) => Redacted.value(secret))),
  );

const listed = () => phone.get('secret-ids');

/** The IDs of the secrets the phone holds, whatever its list says. */
const held = () =>
  [...phone.keys()]
    .filter((key) => key.startsWith('secret.'))
    .map((key) => key.slice('secret.'.length).replace('.', '/'));

/** Real time, as a write to the phone's store is no Effect that the test clock could move. */
const afterPendingWork = Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 20)));

describe('a list of secret IDs that is not unreadable', () => {
  it.effect.each([
    { list: 'readable', stored: ['["server/old"]'] },
    { list: 'missing', stored: [] },
  ])('stays as it is when it is $list', ({ stored }) =>
    Effect.gen(function* () {
      //* Given
      for (const list of stored) phone.set('secret-ids', list);
      const before = Object.fromEntries(phone);
      const store = yield* SecretStore;

      //* When
      yield* store.relist(Effect.succeed(['server/new']));

      //* Then
      expect(Object.fromEntries(phone)).toEqual(before);
    }).pipe(Effect.provide(layer)),
  );
});

describe('an unreadable list of secret IDs', () => {
  it.effect('names the next sign-in when the one replacing it was interrupted', () =>
    Effect.gen(function* () {
      //* Given
      const { environments, key } = yield* withUnreadableList({ signedIn: false });
      const reached = Promise.withResolvers<void>();
      const landing = Promise.withResolvers<void>();
      writing.next = () => {
        writing.next = undefined;
        reached.resolve();
        return landing.promise;
      };
      const first = yield* Effect.forkChild(
        environments.signIn(key, Redacted.make('interrupted'), details),
      );
      yield* Effect.promise(() => reached.promise);

      //* When
      const interrupting = yield* Effect.forkChild(Fiber.interrupt(first));
      const second = yield* Effect.forkChild(
        environments.signIn(key, Redacted.make('new'), details),
      );
      // Time for the second to finish, were it not held behind the write that has not landed.
      yield* afterPendingWork;
      landing.resolve();
      yield* afterPendingWork;
      yield* Fiber.join(interrupting);
      const signIn = yield* Fiber.join(second);

      //* Then
      expect(listed()).toBe(JSON.stringify([`${key}/${Option.getOrThrow(signIn)}`]));
      expect(yield* secretOf(yield* start, key)).toBe('new');
    }).pipe(Effect.scoped, onPhone),
  );

  it.effect('is replaced by a first sign-in, which a restart keeps', () =>
    Effect.gen(function* () {
      //* Given
      const { environments, key } = yield* withUnreadableList({ signedIn: false });

      //* When
      const signIn = yield* environments.signIn(key, Redacted.make('new'), details);

      //* Then
      const id = `${key}/${Option.getOrThrow(signIn)}`;
      expect(yield* secretOf(yield* start, key)).toBe('new');
      expect(listed()).toBe(JSON.stringify([id]));
    }).pipe(Effect.scoped, onPhone),
  );

  it.effect('is replaced by a renewal, whose secret a restart keeps and a sign-out removes', () =>
    Effect.gen(function* () {
      //* Given
      const { environments, key, signIn } = yield* withUnreadableList({ signedIn: true });
      const id = Option.getOrThrow(signIn);

      //* When
      const renewed = yield* environments.renew(key, id, Redacted.make('renewed'));

      //* Then
      expect(renewed).toBe(true);
      expect(listed()).toBe(JSON.stringify([`${key}/${id}`]));
      const restarted = yield* start;
      expect(yield* secretOf(restarted, key)).toBe('renewed');
      yield* restarted.removeSignIn(key);
      expect(Object.fromEntries(phone)).toEqual({ 'secret-ids': '[]' });
    }).pipe(Effect.scoped, onPhone),
  );

  it.effect('lets the next start discard orphans again', () =>
    Effect.gen(function* () {
      //* Given
      const { environments, key, signIn } = yield* withUnreadableList({ signedIn: true });
      const id = Option.getOrThrow(signIn);
      yield* environments.renew(key, id, Redacted.make('renewed'));
      yield* (yield* SecretStore).set(`${key}/orphan`, Redacted.make('orphan'));

      //* When
      yield* start;

      //* Then
      expect(held()).toEqual([`${key}/${id}`]);
    }).pipe(Effect.scoped, onPhone),
  );

  it.effect.each([
    { list: 'the phone refuses to read', stored: '["server/old"]' },
    { list: 'the phone refuses to read and that is unreadable', stored: 'not a list' },
  ])('is not taken from a list $list', ({ stored }) =>
    Effect.gen(function* () {
      //* Given
      const { environments, key, signIn } = yield* withUnreadableList({ signedIn: true });
      phone.set('secret-ids', stored);
      refused.add('secret-ids');
      const before = Object.fromEntries(phone);

      //* When
      const failures = [
        yield* Effect.flip(environments.signIn(key, Redacted.make('new'), details)),
        yield* Effect.flip(
          environments.renew(key, Option.getOrThrow(signIn), Redacted.make('renewed')),
        ),
        yield* Effect.flip(environments.removeSignIn(key)),
      ];

      //* Then
      expect(failures.map(({ _tag }) => _tag)).toEqual(Array(3).fill('SecretFailure'));
      expect(Object.fromEntries(phone)).toEqual(before);
      expect(yield* secretOf(environments, key)).toBe('first');
    }).pipe(Effect.scoped, onPhone),
  );

  it.effect.each([
    {
      change: 'a sign-out',
      run: (environments: Service, key: EnvironmentKey) => environments.removeSignIn(key),
    },
    {
      change: 'a change of server',
      run: (environments: Service) =>
        Effect.flatMap(environments.staged, (staged) =>
          environments.commitSignedIn(
            Option.getOrThrow(staged).server,
            Redacted.make('new'),
            details,
          ),
        ),
    },
  ])("keeps the list when the sign-in's reference cannot be read during $change", ({ run }) =>
    Effect.gen(function* () {
      //* Given
      const { environments, key, signIn } = yield* withUnreadableList({ signedIn: true });
      const id = `${key}/${Option.getOrThrow(signIn)}`;
      // Before the refusal: staging reads the reference too.
      yield* environments.stage('https://b.example.test');
      refused.add(`environment/${key}/sign-in`);

      //* When
      const failure = yield* Effect.flip(run(environments, key));
      const kept = { list: listed(), held: held() };
      yield* run(environments, key);
      yield* start;

      //* Then
      expect(failure._tag).toBe('StorageFailure');
      expect(kept).toEqual({ list: 'not a list', held: [id] });
      expect(held()).not.toContain(id);
    }).pipe(Effect.scoped, onPhone),
  );

  it.effect.each([
    {
      change: 'a new sign-in',
      run: (environments: Service, key: EnvironmentKey) =>
        environments.signIn(key, Redacted.make('new'), details),
      ends: 'new',
    },
    {
      change: 'a renewal',
      run: (environments: Service, key: EnvironmentKey) =>
        Effect.flatMap(environments.signedIn(key), (signIn) =>
          environments.renew(key, Option.getOrThrow(signIn).id, Redacted.make('new')),
        ),
      ends: 'new',
    },
    {
      change: 'a sign-in on a replacement server',
      run: (environments: Service) =>
        Effect.gen(function* () {
          yield* environments.stage('https://b.example.test');
          const { server } = Option.getOrThrow(yield* environments.staged);
          return yield* environments.commitSignedIn(server, Redacted.make('new'), details);
        }),
      ends: 'new',
    },
    {
      change: 'a sign-out',
      run: (environments: Service, key: EnvironmentKey) => environments.removeSignIn(key),
      ends: undefined,
    },
  ])('never leaves a secret unlisted when the app is closed during $change', ({ run, ends }) =>
    Effect.gen(function* () {
      let closed = true;
      for (let allowed = 0; closed; allowed += 1) {
        const after = `closed after ${allowed} changes`;
        const [left, reads] = yield* Effect.gen(function* () {
          //* Given
          phone.clear();
          const { environments, key } = yield* withUnreadableList({ signedIn: true });

          //* When
          changes.left = allowed;
          yield* Effect.exit(run(environments, key));
          closed = changes.left === 0;
          changes.left = Number.POSITIVE_INFINITY;
          const stopped = { list: listed(), held: held() };
          const restarted = yield* start;
          const active = Option.getOrThrow(yield* restarted.active).key;
          return [stopped, yield* secretOf(restarted, active)] as const;
        }).pipe(Effect.scoped, onPhone);

        //* Then
        if (left.list !== 'not a list')
          expect(JSON.parse(left.list ?? ''), after).toEqual(expect.arrayContaining(left.held));
        if (closed) expect(['first', ends], after).toContain(reads);
        else expect(reads, after).toBe(ends);
      }
    }),
  );
});
