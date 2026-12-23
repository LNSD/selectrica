import { Cause, Effect, Option, Schema } from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { cloudUrl } from '../../client/server';
import { Environments } from '../../services/environment/environments';
import { records } from '../../services/environment/record';

// App settings, kept apart from any server's data (adr-014 decision 6).
const draftKey = 'setup/address';

const drafts = Effect.gen(function* () {
  return records(yield* KeyValueStore.KeyValueStore, Schema.String);
});

/** The address the person typed and has not yet remembered, kept across restarts (adr-014 decision 16). */
const loadDraft = Effect.flatMap(drafts, (stored) => stored.get(draftKey)).pipe(
  Effect.orElseSucceed(() => Option.none<string>()),
);

/** Keeps the typed address, or clears it when the field is empty. A failed write leaves the field as it is. */
export const saveDraft = (text: string) =>
  Effect.flatMap(drafts, (stored) =>
    text.trim() === '' ? stored.remove(draftKey) : stored.set(draftKey, text),
  ).pipe(Effect.ignore);

/**
 * The self-hosted address to show again: the one typed and not yet remembered, else the server remembered on this
 * phone; empty when there is neither. Multica Cloud has no address to type.
 */
export const keptAddress = Effect.gen(function* () {
  const draft = yield* loadDraft;
  if (Option.isSome(draft)) return draft.value;
  const active = yield* (yield* Environments).active;
  return Option.match(active, {
    onNone: () => '',
    onSome: ({ url }) => (url === cloudUrl ? '' : url),
  });
});

/**
 * Remembers the chosen server, Multica Cloud at the tap or a checked one on **Continue**: it becomes the one active
 * server and the client moves to it (adr-014 decision 6), and the typed address is no longer kept as a draft.
 * Choosing the server already remembered changes nothing.
 */
export const remember = (url: string) =>
  Effect.gen(function* () {
    const environments = yield* Environments;
    const active = yield* environments.active;
    if (!Option.exists(active, (environment) => environment.url === url)) {
      yield* environments.stage(url);
      yield* environments.commit;
    }
    // The server is remembered by now, so a draft that could not be removed does not fail the choice. It would only
    // fill in the address again.
    yield* Effect.flatMap(drafts, (stored) => stored.remove(draftKey)).pipe(
      Effect.catch((failure) =>
        Effect.logWarning('typed address not cleared', Cause.fail(failure)),
      ),
    );
  }).pipe(Effect.withSpan('setup.remember'));
