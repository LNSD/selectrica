import { readFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { Data, Effect, Schema } from 'effect';

/** Read once, when the daemon starts. No request can change it. */
export const SETTINGS_FILE = join(userInfo().homedir, '.config/selectrica/android-runner.json');

const DEFAULTS = { emulatorLimit: 2, staggerBoots: false };

const Settings = Schema.Struct({
  /** How many emulators the host runs at once. The port range 5554 to 5585 has room for 16. */
  emulatorLimit: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 16 })),
  ),
  /** Whether a boot waits until the one before it has ended. */
  staggerBoots: Schema.optionalKey(Schema.Boolean),
});
const decodeSettings = Schema.decodeUnknownEffect(Schema.fromJsonString(Settings), {
  errors: 'all',
});

class InvalidSettings extends Data.TaggedError('InvalidSettings')<{
  readonly file: string;
  readonly cause: unknown;
}> {
  override get message() {
    return `cannot use ${this.file}: ${String(this.cause)}`;
  }
}

/** A missing file means the defaults. An unreadable one stops the daemon, so that a typo is never a silent default. */
export const loadSettings = Effect.gen(function* () {
  const text = yield* Effect.try({
    try: () => readFileSync(SETTINGS_FILE, 'utf8'),
    catch: (cause) => cause,
  }).pipe(
    Effect.catch((cause) =>
      cause instanceof Error && 'code' in cause && cause.code === 'ENOENT'
        ? Effect.succeed('{}')
        : Effect.fail(cause),
    ),
  );
  return { ...DEFAULTS, ...(yield* decodeSettings(text)) };
}).pipe(Effect.mapError((cause) => new InvalidSettings({ file: SETTINGS_FILE, cause })));
export type Settings = Effect.Success<typeof loadSettings>;
