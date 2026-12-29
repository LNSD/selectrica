/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Effect, Fiber, Layer, Schema } from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { TestClock } from 'effect/testing';
import { testRecording } from '../client/test-transport';
import {
  appearanceReadLimit,
  defaultAppearance,
  readAppearance,
  saveAppearance,
} from './appearance';

const key = 'settings/appearance';
const memory = Layer.fresh(KeyValueStore.layerMemory);

/** What a start reads of this stored text, and what the phone holds after it. */
const startWith = (text: string) =>
  Effect.gen(function* () {
    const store = yield* KeyValueStore.KeyValueStore;
    yield* store.set(key, text);
    const appearance = yield* readAppearance;
    return { appearance, left: yield* store.get(key), keys: yield* store.keys };
  }).pipe(Effect.provide([memory, testRecording()]));

/** App storage whose read ends as `get` says. */
const storeWhose = (get: Effect.Effect<string | undefined, KeyValueStore.KeyValueStoreError>) =>
  Layer.succeed(
    KeyValueStore.KeyValueStore,
    KeyValueStore.makeStringOnly({
      get: () => get,
      set: () => Effect.void,
      remove: () => Effect.void,
      clear: Effect.void,
      size: Effect.succeed(0),
      keys: Effect.succeed([]),
    }),
  );

describe('the appearance a start reads', () => {
  it.effect('is the default on a phone that never kept one', () =>
    Effect.gen(function* () {
      expect(yield* readAppearance).toEqual({ mode: 'system' });
    }).pipe(Effect.provide([memory, testRecording()])),
  );

  it.effect.each(['system', 'light', 'dark'] as const)('is the %s mode that was kept', (mode) =>
    Effect.gen(function* () {
      yield* saveAppearance({ mode });
      expect(yield* readAppearance).toEqual({ mode });
    }).pipe(Effect.provide([memory, testRecording()])),
  );

  it.effect.each([
    ['a mode this build does not know', '{"version":1,"value":{"mode":"sepia"}}', 'system'],
    ['a mode of another type', '{"version":1,"value":{"mode":7}}', 'system'],
    ['no mode', '{"version":1,"value":{"textSize":"large"}}', 'system'],
    ['fields of a later build', '{"version":1,"value":{"mode":"dark","theme":[]}}', 'dark'],
    ['a later format', '{"version":2,"value":{"mode":"dark"}}', 'system'],
    ['text that is no record', '{"version":1,"val', 'system'],
  ] as const)('takes each field alone from a record with %s, and leaves it', ([, text, mode]) =>
    Effect.gen(function* () {
      const { appearance, left, keys } = yield* startWith(text);

      expect(appearance).toEqual({ mode });
      expect(left).toBe(text);
      expect(keys).toEqual([key]);
    }),
  );

  it.effect.prop('is one the app can draw, whatever is stored', [Schema.Json], ([value]) =>
    Effect.gen(function* () {
      for (const stored of [value, { version: 1, value }, { version: 1, value: { mode: value } }]) {
        const { appearance } = yield* startWith(JSON.stringify(stored));
        expect(['system', 'light', 'dark']).toContain(appearance.mode);
      }
    }),
  );

  it.effect.each([
    [
      'fails',
      Effect.fail(new KeyValueStore.KeyValueStoreError({ method: 'get', message: 'unavailable' })),
    ],
    ['dies', Effect.die(new Error('synthetic'))],
  ] as const)('is the default when the read %s', ([, get]) =>
    Effect.gen(function* () {
      expect(yield* readAppearance).toEqual(defaultAppearance);
    }).pipe(Effect.provide([storeWhose(get), testRecording()])),
  );

  it.effect('is the default once a read that never ends has had its time', () =>
    Effect.gen(function* () {
      //* When
      const read = yield* Effect.forkChild(readAppearance);
      yield* TestClock.adjust(appearanceReadLimit);

      //* Then
      expect(yield* Fiber.join(read)).toEqual(defaultAppearance);
    }).pipe(Effect.provide([storeWhose(Effect.never), testRecording()])),
  );
});
