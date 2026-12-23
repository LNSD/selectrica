import { Effect, Fiber, FiberMap, Option } from 'effect';

/**
 * The loads a service shares between everyone who asks: one at a time for each key. A load runs in the service's scope,
 * so it goes on when the screen that asked closes or asks again, and it ends with the service.
 */
export const makeSharedLoads = Effect.gen(function* () {
  const running = yield* FiberMap.make<string, void, never>();
  /** The load running for `key`, if any. */
  const runningLoad = (key: string): Effect.Effect<Option.Option<Fiber.Fiber<void>>> =>
    FiberMap.get(running, key);
  /** Starts `load` for `key` and returns it, or returns the load already running for that key. */
  const shareLoad = (key: string, load: Effect.Effect<void>): Effect.Effect<Fiber.Fiber<void>> =>
    Effect.uninterruptible(
      Effect.flatMap(
        runningLoad(key),
        Option.match({
          onSome: (fiber) => Effect.succeed(fiber),
          onNone: () => FiberMap.run(running, key, load),
        }),
      ),
    );
  return { runningLoad, shareLoad };
});

/** Starts a load, or finds the one running, and waits for its end; returns at once when none can start. */
export const joinLoad = (startLoad: Effect.Effect<Option.Option<Fiber.Fiber<void>>>) =>
  Effect.flatMap(
    startLoad,
    Option.match({
      onNone: () => Effect.void,
      onSome: (load) => Effect.asVoid(Fiber.await(load)),
    }),
  );
