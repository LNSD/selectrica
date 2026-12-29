import { Cause, Effect, Schema } from 'effect';
import * as KeyValueStore from 'effect/persistence/KeyValueStore';
import { records } from './environment/record';

// An app setting, kept apart from any server's data (adr-014 decision 6), so signing out leaves it.
const appearanceKey = 'settings/appearance';

const defaultTheme = 'selectric' as const;

/** The app's text sizes, in percent of the default. A size taken off the list reads as the default where it was kept. */
export const textSizes = [90, 100, 110, 120, 130] as const;

/** What the app looks like until the person chooses. */
export const defaultAppearance = {
  mode: 'system',
  lightTheme: defaultTheme,
  darkTheme: defaultTheme,
  textSize: 100,
  font: 'inter',
  bar: 'floating',
} as const;

const Theme = Schema.Literals(['selectric', 'violet', 'teal', 'terracotta']).pipe(
  Schema.catchDecoding(() => Effect.succeedSome(defaultTheme)),
  Schema.withDecodingDefaultKey(Effect.succeed(defaultTheme)),
);

/**
 * How the app looks, as the person chose it. Each field that is absent, or holds what this build does not know, reads as
 * its default alone and costs no other. So a field added later needs no new version: a record written before it still
 * reads.
 */
const Appearance = Schema.Struct({
  mode: Schema.Literals(['system', 'light', 'dark']).pipe(
    Schema.catchDecoding(() => Effect.succeedSome(defaultAppearance.mode)),
    Schema.withDecodingDefaultKey(Effect.succeed(defaultAppearance.mode)),
  ),
  lightTheme: Theme,
  darkTheme: Theme,
  textSize: Schema.Literals(textSizes).pipe(
    Schema.catchDecoding(() => Effect.succeedSome(defaultAppearance.textSize)),
    Schema.withDecodingDefaultKey(Effect.succeed(defaultAppearance.textSize)),
  ),
  font: Schema.Literals(['inter', 'system']).pipe(
    Schema.catchDecoding(() => Effect.succeedSome(defaultAppearance.font)),
    Schema.withDecodingDefaultKey(Effect.succeed(defaultAppearance.font)),
  ),
  /** The style of the bar under the places. */
  bar: Schema.Literals(['floating', 'material']).pipe(
    Schema.catchDecoding(() => Effect.succeedSome(defaultAppearance.bar)),
    Schema.withDecodingDefaultKey(Effect.succeed(defaultAppearance.bar)),
  ),
});
export type Appearance = typeof Appearance.Type;

const stored = Effect.map(KeyValueStore.KeyValueStore, (store) => records(store, Appearance));

/** How long a start waits for the record. The launch screen covers it, so it is far above what a read takes. */
export const appearanceReadLimit = '1 second';

/**
 * What the person chose, or the default. A start draws nothing before this ends, so it always ends: a read that fails,
 * dies or takes too long gives the default. An unreadable record is left as it is.
 */
export const readAppearance: Effect.Effect<Appearance, never, KeyValueStore.KeyValueStore> =
  Effect.flatMap(stored, (record) => record.read(appearanceKey)).pipe(
    Effect.timeout(appearanceReadLimit),
    Effect.map((read) => (read._tag === 'Found' ? read.value : defaultAppearance)),
    Effect.catchCause((cause) =>
      Effect.logWarning('appearance not read', cause).pipe(
        Effect.annotateLogs('operation', 'appearance.read'),
        Effect.as(defaultAppearance),
      ),
    ),
  );

/** Keeps the choice for the next start. */
export const saveAppearance = (appearance: Appearance) =>
  Effect.flatMap(stored, (record) => record.set(appearanceKey, appearance)).pipe(
    Effect.tapCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.void
        : Effect.logError('appearance not stored', cause).pipe(
            Effect.annotateLogs('operation', 'appearance.store'),
          ),
    ),
  );
