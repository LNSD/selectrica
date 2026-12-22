// Serves readers inside the daemon. Nothing a reader does may hold up a request.
import type { Socket } from 'node:net';
import { Data, Effect, Metric } from 'effect';
import { answer, type Source } from './log-answer.ts';
import {
  type End,
  type Message,
  type openLines,
  PROTOCOL_VERSION,
  type ReadQuery,
} from './runner-protocol.ts';

const MAX_READERS = 8;
/** A reader that takes nothing for this long is dropped. */
const PATIENCE = '5 seconds';

class SlowReader extends Data.TaggedError('SlowReader') {}

const reads = Metric.counter('android_reads_total', { incremental: true });

/** Waits until the reader has taken the message, so the daemon holds at most one for each reader. */
const sendPaced = (socket: Socket, message: Message) =>
  Effect.callback<void>((resume) => {
    // A connection that is gone reports an error here. The one watching the connection ends the read.
    socket.write(`${JSON.stringify(message)}\n`, () => resume(Effect.void));
  }).pipe(
    Effect.timeoutOrElse({ duration: PATIENCE, orElse: () => Effect.fail(new SlowReader()) }),
  );

export const makeReaders = (source: Source, daemonId: string) => {
  let readers = 0;
  const count = (log: ReadQuery['log'], reason: string) =>
    Metric.update(Metric.withAttributes(reads, { log, reason }), 1);

  return (
    socket: Socket,
    lines: Effect.Success<ReturnType<typeof openLines>>,
    query: ReadQuery,
  ) => {
    const full = readers >= MAX_READERS;
    const serve = Effect.gen(function* () {
      yield* sendPaced(socket, { type: 'reading', protocol: PROTOCOL_VERSION, daemonId });
      const end: End = full
        ? { reason: 'too-many-readers', omitted: 0 }
        : yield* answer(query, source, (entry) =>
            sendPaced(socket, { type: 'entry', protocol: PROTOCOL_VERSION, entry }),
          );
      yield* sendPaced(socket, { type: 'end', protocol: PROTOCOL_VERSION, end });
      yield* count(query.log, end.reason);
    }).pipe(
      Effect.catchTag('SlowReader', () =>
        Effect.andThen(
          Effect.sync(() => socket.destroy()),
          count(query.log, 'dropped'),
        ),
      ),
    );
    return Effect.acquireUseRelease(
      Effect.sync(() => {
        readers++;
      }),
      // A reader that leaves closes the connection, which ends the read at once.
      () => Effect.raceFirst(serve, Effect.forever(lines.next)),
      () =>
        Effect.sync(() => {
          readers--;
        }),
    );
  };
};
