/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Effect, Option, Redacted } from 'effect';
import { beforeEach, vi } from 'vitest';
import { SecretStore } from '../services/environment/secrets';
import { layer } from './device-secrets';

const phone = vi.hoisted(() => new Map<string, string>());
/** The entries the phone refuses to read. */
const refused = vi.hoisted(() => new Set<string>());

vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: async (key: string) => {
    if (refused.has(key)) throw new Error('the phone refused the read');
    return phone.get(key) ?? null;
  },
  setItemAsync: async (key: string, value: string) => void phone.set(key, value),
  deleteItemAsync: async (key: string) => void phone.delete(key),
}));

beforeEach(() => {
  phone.clear();
  refused.clear();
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
    'refuses a new secret and changes nothing when its list is %s',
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
