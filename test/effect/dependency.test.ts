/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { faker } from '@faker-js/faker/locale/en';
import { Context, Effect, Layer } from 'effect';

class Inbox extends Context.Service<
  Inbox,
  { readonly unread: Effect.Effect<ReadonlyArray<string>> }
>()('Inbox') {}

const badge = Effect.gen(function* () {
  const inbox = yield* Inbox;
  const unread = yield* inbox.unread;
  return unread.length > 9 ? '9+' : String(unread.length);
});

const inboxWith = (unread: ReadonlyArray<string>) =>
  Layer.succeed(Inbox, { unread: Effect.succeed(unread) });

describe('a dependency', () => {
  // Written by hand: it.layer takes its layer while the file loads, before the per-test seeding runs.
  it.layer(inboxWith(['SEL-1', 'SEL-2']))('with a stub inbox shared by the file', (it) => {
    it.effect('shows the unread count', () =>
      Effect.gen(function* () {
        expect(yield* badge).toBe('2');
      }),
    );
  });

  it.effect('caps the count, with a stub provided to one test', () =>
    Effect.gen(function* () {
      const many = faker.helpers.multiple(() => `SEL-${faker.number.int({ min: 1, max: 9999 })}`, {
        count: 12,
      });
      expect(yield* badge.pipe(Effect.provide(inboxWith(many)))).toBe('9+');
    }),
  );
});
