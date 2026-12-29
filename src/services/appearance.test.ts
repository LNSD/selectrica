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
      expect(yield* readAppearance).toEqual({
        mode: 'system',
        lightTheme: 'selectric',
        darkTheme: 'selectric',
        bar: 'floating',
        textSize: 100,
        font: 'inter',
      });
    }).pipe(Effect.provide([memory, testRecording()])),
  );

  it.effect.each(['system', 'light', 'dark'] as const)('is the %s mode that was kept', (mode) =>
    Effect.gen(function* () {
      yield* saveAppearance({ ...defaultAppearance, mode, bar: 'material' });
      expect(yield* readAppearance).toEqual({ ...defaultAppearance, mode, bar: 'material' });
    }).pipe(Effect.provide([memory, testRecording()])),
  );

  it.effect.each(['selectric', 'violet', 'teal', 'terracotta'] as const)(
    'has the %s theme that was kept for one side, and the other side as it was',
    (theme) =>
      Effect.gen(function* () {
        for (const kept of [
          {
            ...defaultAppearance,
            mode: 'dark',
            lightTheme: theme,
            darkTheme: 'teal',
            bar: 'material',
          },
          {
            ...defaultAppearance,
            mode: 'dark',
            lightTheme: 'teal',
            darkTheme: theme,
            bar: 'material',
          },
        ] as const) {
          yield* saveAppearance(kept);
          expect(yield* readAppearance).toEqual(kept);
        }
      }).pipe(Effect.provide([memory, testRecording()])),
  );

  it.effect.each([90, 100, 110, 120, 130] as const)(
    'has the text size of %s percent that was kept, in the font that was kept',
    (textSize) =>
      Effect.gen(function* () {
        for (const font of ['inter', 'system'] as const) {
          const kept = { ...defaultAppearance, mode: 'dark', textSize, font } as const;
          yield* saveAppearance(kept);
          expect(yield* readAppearance).toEqual(kept);
        }
      }).pipe(Effect.provide([memory, testRecording()])),
  );

  it.effect.each([
    ['a mode this build does not know', '{"version":1,"value":{"mode":"sepia"}}', {}],
    ['a mode of another type', '{"version":1,"value":{"mode":7}}', {}],
    ['no mode', '{"version":1,"value":{"textSize":"large"}}', {}],
    [
      'a mode alone, as an earlier build wrote',
      '{"version":1,"value":{"mode":"dark"}}',
      { mode: 'dark' },
    ],
    [
      'fields of a later build',
      '{"version":1,"value":{"mode":"dark","lightTheme":"violet","textSize":[]}}',
      { mode: 'dark', lightTheme: 'violet' },
    ],
    [
      'a dark theme this build does not know',
      '{"version":1,"value":{"mode":"dark","lightTheme":"violet","darkTheme":"moss"}}',
      { mode: 'dark', lightTheme: 'violet' },
    ],
    [
      'a light theme of another type',
      '{"version":1,"value":{"mode":"light","lightTheme":null,"darkTheme":"teal"}}',
      { mode: 'light', darkTheme: 'teal' },
    ],
    [
      'themes beside a mode this build does not know',
      '{"version":1,"value":{"mode":"sepia","lightTheme":"teal","darkTheme":"terracotta"}}',
      { lightTheme: 'teal', darkTheme: 'terracotta' },
    ],
    [
      'a bar beside a mode this build does not know',
      '{"version":1,"value":{"mode":"sepia","darkTheme":"teal","bar":"material"}}',
      { darkTheme: 'teal', bar: 'material' },
    ],
    [
      'a bar this build does not know',
      '{"version":1,"value":{"mode":"dark","lightTheme":"violet","bar":"rail"}}',
      { mode: 'dark', lightTheme: 'violet' },
    ],
    [
      'a bar of another type',
      '{"version":1,"value":{"mode":"light","darkTheme":"teal","bar":["material"]}}',
      { mode: 'light', darkTheme: 'teal' },
    ],
    [
      'a mode and themes without a bar, as the build before it wrote',
      '{"version":1,"value":{"mode":"dark","lightTheme":"teal","darkTheme":"violet"}}',
      { mode: 'dark', lightTheme: 'teal', darkTheme: 'violet' },
    ],
    [
      'a mode, themes and a bar, as the build before it wrote',
      '{"version":1,"value":{"mode":"dark","lightTheme":"violet","darkTheme":"teal","bar":"material"}}',
      { mode: 'dark', lightTheme: 'violet', darkTheme: 'teal', bar: 'material' },
    ],
    [
      'a text size that is no step of this build',
      '{"version":1,"value":{"mode":"dark","lightTheme":"violet","darkTheme":"teal","textSize":140,"font":"system"}}',
      { mode: 'dark', lightTheme: 'violet', darkTheme: 'teal', font: 'system' },
    ],
    [
      'a font this build does not know',
      '{"version":1,"value":{"mode":"dark","lightTheme":"violet","darkTheme":"teal","textSize":130,"font":"serif"}}',
      { mode: 'dark', lightTheme: 'violet', darkTheme: 'teal', textSize: 130 },
    ],
    [
      'a text size and a font beside a mode and a theme this build does not know',
      '{"version":1,"value":{"mode":"sepia","lightTheme":"moss","darkTheme":"teal","textSize":90,"font":"system"}}',
      { darkTheme: 'teal', textSize: 90, font: 'system' },
    ],
    ['a later format', '{"version":2,"value":{"mode":"dark"}}', {}],
    ['text that is no record', '{"version":1,"val', {}],
  ] as const)('takes each field alone from a record with %s, and leaves it', ([, text, read]) =>
    Effect.gen(function* () {
      const { appearance, left, keys } = yield* startWith(text);

      expect(appearance).toEqual({ ...defaultAppearance, ...read });
      expect(left).toBe(text);
      expect(keys).toEqual([key]);
    }),
  );

  it.effect.prop('is one the app can draw, whatever is stored', [Schema.Json], ([value]) =>
    Effect.gen(function* () {
      const fields = {
        mode: value,
        lightTheme: value,
        darkTheme: value,
        textSize: value,
        font: value,
        bar: value,
      };
      const themes = ['selectric', 'violet', 'teal', 'terracotta'];
      for (const stored of [value, { version: 1, value }, { version: 1, value: fields }]) {
        const { appearance } = yield* startWith(JSON.stringify(stored));
        expect(['system', 'light', 'dark']).toContain(appearance.mode);
        expect(themes).toContain(appearance.lightTheme);
        expect(themes).toContain(appearance.darkTheme);
        expect(['floating', 'material']).toContain(appearance.bar);
        expect([90, 100, 110, 120, 130]).toContain(appearance.textSize);
        expect(['inter', 'system']).toContain(appearance.font);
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
