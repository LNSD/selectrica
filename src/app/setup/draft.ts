import { Effect, Option, Schema } from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { Environments } from '../../services/environment/environments';
import { records } from '../../services/environment/record';

// App settings, kept apart from any server's data (adr-014 decision 6).
const draftKey = 'setup/address';

const drafts = Effect.gen(function* () {
  return records(yield* KeyValueStore.KeyValueStore, Schema.String);
});

/** The address the person typed and has not yet remembered, kept across restarts (adr-014 decision 16). */
export const loadDraft = Effect.flatMap(drafts, (stored) => stored.get(draftKey)).pipe(
  Effect.orElseSucceed(() => Option.none<string>()),
);

/** Keeps the typed address, or clears it when the field is empty. A failed write leaves the field as it is. */
export const saveDraft = (text: string) =>
  Effect.flatMap(drafts, (stored) =>
    text.trim() === '' ? stored.remove(draftKey) : stored.set(draftKey, text),
  ).pipe(Effect.ignore);

/** The server remembered on this phone, if any: the address the client is on. */
export const rememberedUrl = Effect.gen(function* () {
  const active = yield* (yield* Environments).active;
  return Option.map(active, (environment) => environment.url);
});

/**
 * Remembers a checked server on **Continue**: it becomes the one active server and the client moves to it
 * (adr-014 decision 6), and the typed address is no longer kept as a draft. Choosing the server already
 * remembered changes nothing.
 */
export const remember = (url: string) =>
  Effect.gen(function* () {
    const environments = yield* Environments;
    const active = yield* environments.active;
    if (!Option.exists(active, (environment) => environment.url === url)) {
      yield* environments.stage(url);
      yield* environments.commit;
    }
    yield* Effect.flatMap(drafts, (stored) => stored.remove(draftKey));
  }).pipe(Effect.withSpan('setup.remember'));
