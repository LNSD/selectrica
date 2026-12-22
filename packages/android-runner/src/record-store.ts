// What the daemon must still know after a crash: one private file per record, replaced as a whole.
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Data, Effect, Option, Schema } from 'effect';
import { ensurePrivateDir } from './runner-state.ts';

export class RecordNotSaved extends Data.TaggedError('RecordNotSaved')<{
  readonly file: string;
  readonly cause: unknown;
}> {}

export const logNotSaved = ({ file, cause }: RecordNotSaved) =>
  Effect.logError('record not saved').pipe(Effect.annotateLogs({ file, reason: String(cause) }));

export const makeRecordStore = <A>(directory: string, schema: Schema.Decoder<A>) => {
  const decode = Schema.decodeUnknownOption(Schema.fromJsonString(schema));
  const fileOf = (id: string) => join(directory, `${id}.json`);
  return {
    save(id: string, record: A) {
      const file = fileOf(id);
      return Effect.try({
        try: () => {
          ensurePrivateDir(directory);
          writeFileSync(`${file}.tmp`, `${JSON.stringify(record)}\n`, { mode: 0o600 });
          renameSync(`${file}.tmp`, file);
        },
        catch: (cause) => new RecordNotSaved({ file, cause }),
      });
    },
    forget: (id: string) => rmSync(fileOf(id), { force: true }),
    /** Every readable record, and how many files could not be read. */
    load() {
      ensurePrivateDir(directory);
      const files = readdirSync(directory).filter((name) => name.endsWith('.json'));
      const records = files.flatMap((name) =>
        Option.toArray(decode(readFileSync(join(directory, name), 'utf8'))),
      );
      return { records, unreadable: files.length - records.length };
    },
  };
};
