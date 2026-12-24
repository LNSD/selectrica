/** @module-tag unit */
import { expect, it } from '@effect/vitest';
import { Deferred, Effect, Fiber } from 'effect';
import { parameters } from '../client/parameters';
import { ImageSlots, layer } from './image-slots';

it.effect('a load that stops waiting for a place leaves every place to the others', () =>
  Effect.gen(function* () {
    //* Given
    const slots = yield* ImageSlots;
    const release = yield* Deferred.make<void>();
    const fork = <A>(load: Effect.Effect<A>) => Effect.forkChild(load, { startImmediately: true });
    const logos = yield* Effect.forEach(Array.from({ length: parameters.imagesAtOnce }), () =>
      fork(slots.within('logo')(Deferred.await(release))),
    );
    const left = yield* fork(slots.within('picture')(Effect.void));
    yield* Fiber.interrupt(left);

    //* When
    yield* Deferred.succeed(release, undefined);
    yield* Fiber.awaitAll(logos);

    //* Then
    let running = 0;
    yield* Effect.forEach(Array.from({ length: parameters.imagesAtOnce }), () =>
      fork(
        slots.within('picture')(
          Effect.andThen(
            Effect.sync(() => running++),
            Effect.never,
          ),
        ),
      ),
    );
    expect(running).toBe(parameters.imagesAtOnce);
  }).pipe(Effect.provide(layer)),
);
