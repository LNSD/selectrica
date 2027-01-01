/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Effect, Layer } from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { appClientLayer, json, recordWith } from '../../src/client/test-transport';
import { appServices } from '../../src/runtime/runtime';
import { layerMemory as imagesInMemory } from '../../src/services/environment/image-files';
import { layerMemory as secretsInMemory } from '../../src/services/environment/secrets';
import { phoneWith } from '../../src/services/test-photos';
import { writeTo } from '../../src/trace/trace';

// The app's runtime brings the recording itself: this test clears what the client's test layers record with, as the
// app's own client records nothing by itself.
describe("the app's runtime", () => {
  it.effect('records spans and logs over a client that brings no recording of its own', () =>
    Effect.gen(function* () {
      //* Given
      const lines: Array<string> = [];
      const previous = writeTo((line) => lines.push(line));
      // A client layer built with no recording, as the app's own client is.
      const recording = recordWith(Layer.empty);
      const client = appClientLayer(() => json(200, {}));
      recordWith(recording);
      const services = appServices(
        client,
        KeyValueStore.layerMemory,
        secretsInMemory,
        imagesInMemory,
        phoneWith().layer,
      );

      //* When
      yield* Effect.logWarning('something went wrong').pipe(
        Effect.withSpan('something'),
        Effect.provide(services),
        Effect.ensuring(Effect.sync(() => writeTo(previous))),
      );

      //* Then
      const parsed = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
      expect(parsed).toContainEqual(expect.objectContaining({ type: 'span', name: 'something' }));
      expect(parsed).toContainEqual(
        expect.objectContaining({ type: 'log', level: 'Warn', message: 'something went wrong' }),
      );
    }),
  );
});
