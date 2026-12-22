import { type FileHandle, open, stat } from 'node:fs/promises';
import { StringDecoder } from 'node:string_decoder';
import { Effect } from 'effect';

/** Small, because decoding a chunk is the longest that a reader keeps the daemon from other work. */
const CHUNK_BYTES = 16 * 1024;
/** A longer line is cut, so that no log can grow the memory of its reader. */
const MAX_LOG_LINE = 64 * 1024;

/** Turns chunks into whole lines. What follows the last line break waits for the next chunk. */
export function makeLineSplitter(maxLength = MAX_LOG_LINE) {
  const decoder = new StringDecoder('utf8');
  let pending = '';
  return {
    push(chunk: Buffer): string[] {
      const parts = (pending + decoder.write(chunk)).split('\n');
      pending = (parts.pop() ?? '').slice(0, maxLength);
      return parts.map((line) => line.slice(0, maxLength));
    },
    /** An unfinished last line, once nothing more will come. */
    rest(): string[] {
      const last = pending;
      pending = '';
      return last ? [last] : [];
    },
  };
}

// A log that cannot be opened is one the reader cannot have, whatever the reason.
async function openLog(path: string): Promise<{ file: FileHandle; inode: number } | undefined> {
  const file = await open(path, 'r').catch(() => undefined);
  if (!file) return undefined;
  const found = await file.stat();
  if (found.isFile()) return { file, inode: found.ino };
  await file.close();
  return undefined;
}

export type Each<E = never> = (line: string) => Effect.Effect<void, E>;

/**
 * Reads a log file a chunk at a time, so that a long one never holds up the other work of the process.
 * `drain` reads what was added since the last call, also when the file was replaced or emptied in between.
 */
export const openTail = (path: string) =>
  Effect.gen(function* () {
    let current = yield* Effect.promise(() => openLog(path));
    const inode = current?.inode;
    let position = 0;
    let splitter = makeLineSplitter();
    const buffer = Buffer.allocUnsafe(CHUNK_BYTES);
    const close = Effect.promise(async () => current?.file.close());
    yield* Effect.addFinalizer(() => close);

    const readOn = <E>(each: Each<E>) =>
      Effect.gen(function* () {
        while (current) {
          const { file } = current;
          const { bytesRead } = yield* Effect.promise(() =>
            file.read(buffer, 0, CHUNK_BYTES, position),
          );
          if (bytesRead === 0) return;
          position += bytesRead;
          for (const line of splitter.push(buffer.subarray(0, bytesRead))) yield* each(line);
        }
      });

    const rest = <E>(each: Each<E>) =>
      Effect.gen(function* () {
        for (const line of splitter.rest()) yield* each(line);
      });

    /** Reads a file that nothing will be added to, to its very end. */
    const once = <E>(each: Each<E>) => Effect.andThen(readOn(each), rest(each));

    const drain = <E>(each: Each<E>) =>
      Effect.gen(function* () {
        // Looked up first: whoever replaced the file has written the last of the old one by now.
        const found = yield* Effect.promise(() => stat(path).catch(() => undefined));
        if (found && current?.inode === found.ino && found.size < position) {
          position = 0;
          splitter = makeLineSplitter();
        }
        yield* readOn(each);
        if (!found || found.ino === current?.inode) return;
        yield* rest(each);
        yield* close;
        current = yield* Effect.promise(() => openLog(path));
        position = 0;
        splitter = makeLineSplitter();
        yield* readOn(each);
      });

    return { inode, drain, once };
  });
export type Tail = Effect.Success<ReturnType<typeof openTail>>;
