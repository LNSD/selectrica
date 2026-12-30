/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { Deferred, Effect } from 'effect';
import * as Atom from 'effect/reactivity/Atom';
import * as AtomRegistry from 'effect/reactivity/AtomRegistry';

// HYP-007 of adr-004: whether an action runs to its end after its screen left. A screen that shows an atom mounts it, and
// leaving releases it.

/** An action that waits for the test, started from a screen that shows it. */
const started = (keep: <A extends Atom.Atom<unknown>>(atom: A) => A) =>
  Effect.gen(function* () {
    const ends: Array<string> = [];
    const gate = yield* Deferred.make<void>();
    const action = keep(
      Atom.fn((name: string) =>
        Deferred.await(gate).pipe(
          Effect.andThen(Effect.sync(() => ends.push(`${name} done`))),
          Effect.onInterrupt(() => Effect.sync(() => ends.push(`${name} stopped`))),
        ),
      ),
    );
    const registry = AtomRegistry.make();
    const leave = registry.mount(action);
    registry.set(action, 'first');
    const settled = Effect.promise(() => new Promise((done) => setTimeout(done, 5)));
    yield* settled;
    return {
      ends,
      leave: Effect.andThen(Effect.sync(leave), settled),
      startAgain: Effect.andThen(
        Effect.sync(() => registry.set(action, 'second')),
        settled,
      ),
      finish: Effect.andThen(Deferred.succeed(gate, undefined), settled),
    };
  });

describe('an action atom', () => {
  // Live: the registry releases an atom on a timer of its own, which the test clock does not move.
  it.live('kept alive runs to its end after its screen left', () =>
    Effect.gen(function* () {
      const { ends, leave, finish } = yield* started(Atom.keepAlive);
      yield* leave;
      yield* finish;
      expect(ends).toEqual(['first done']);
    }),
  );

  it.live('not kept alive is stopped as its screen leaves', () =>
    Effect.gen(function* () {
      const { ends, leave, finish } = yield* started((atom) => atom);
      yield* leave;
      yield* finish;
      expect(ends).toEqual(['first stopped']);
    }),
  );

  // Why `makeAction` guards the start itself: on the atom alone, a second tap stops the first and sends another.
  it.live('started again while it runs stops the first run, kept alive or not', () =>
    Effect.gen(function* () {
      const { ends, startAgain, finish } = yield* started(Atom.keepAlive);
      yield* startAgain;
      yield* finish;
      expect(ends).toEqual(['first stopped', 'second done']);
    }),
  );
});
