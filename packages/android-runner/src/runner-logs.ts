// Reads what the runner and its devices logged, for the android-logs command and for scripts.
import type { Socket } from 'node:net';
import { Effect } from 'effect';
import { answer, WITHOUT_DAEMON } from './log-answer.ts';
import { makeLineSplitter } from './log-tail.ts';
import {
  connect,
  DaemonRefused,
  DaemonTimedOut,
  type DaemonUnavailable,
  decodeReply,
  queryState,
} from './runner-client.ts';
import { type End, type Entry, PROTOCOL_VERSION, type ReadQuery } from './runner-protocol.ts';

export type { End, EndReason, Entry, ReadQuery, Subject } from './runner-protocol.ts';

type Emit = (entry: Entry) => Effect.Effect<void>;

/** JSON escapes can make a line of a log six times as long on its way here. */
const MAX_MESSAGE_LENGTH = 1024 * 1024;

// Takes a chunk only when it is asked for a line it does not have. A reader that stops asking fills the
// connection, and the daemon drops it.
function pullLines(socket: Socket) {
  const splitter = makeLineSplitter(MAX_MESSAGE_LENGTH);
  const chunks = socket[Symbol.asyncIterator]();
  const ready: string[] = [];
  return Effect.promise(async (): Promise<string | undefined> => {
    while (ready.length === 0) {
      // A connection that breaks has ended like one that closes.
      const next = await chunks.next().catch(() => undefined);
      if (!next || next.done) return undefined;
      ready.push(...splitter.push(next.value));
    }
    return ready.shift();
  });
}

/** The daemon closes without a last word when it is gone, or when it dropped this reader. */
const whyClosed = (daemonId: string) =>
  queryState.pipe(
    Effect.map((state) => (state.daemonId === daemonId ? 'dropped' : 'daemon-exited')),
    Effect.catch(() => Effect.succeed('daemon-exited' as const)),
  );

/** Undefined when no daemon took the question. */
const askDaemon = (query: ReadQuery, emit: Emit) =>
  Effect.gen(function* () {
    const socket = yield* connect;
    const next = pullLines(socket);
    socket.write(`${JSON.stringify({ type: 'read', protocol: PROTOCOL_VERSION, query })}\n`);
    const timedOut = { orElse: () => Effect.fail(new DaemonTimedOut()) };
    const first = yield* next.pipe(Effect.timeoutOrElse({ duration: '2 seconds', ...timedOut }));
    // A daemon that is stopping closes the connection before it answers.
    if (first === undefined) return undefined;
    const opened = yield* decodeReply(first);
    if (opened.type !== 'reading') return yield* new DaemonRefused();

    return yield* Effect.gen(function* () {
      while (true) {
        const line = yield* next;
        if (line === undefined) {
          return { reason: yield* whyClosed(opened.daemonId), omitted: 0 } satisfies End;
        }
        const reply = yield* decodeReply(line);
        if (reply.type === 'end') return reply.end;
        if (reply.type !== 'entry') return yield* new DaemonRefused();
        yield* emit(reply.entry);
      }
      // The daemon ends the answer in time. This is for one that hangs.
    }).pipe(Effect.timeoutOrElse({ duration: `${query.seconds + 10} seconds`, ...timedOut }));
  }).pipe(
    Effect.scoped,
    Effect.catchTag('NotListening', () => Effect.succeed(undefined)),
  );

/**
 * Hands every entry the query asks for to `emit`, and says why the answer ended. With no daemon running it reads
 * the kept logs itself, gives the same answer and starts none.
 */
export const readLogs = (query: ReadQuery, emit: Emit): Effect.Effect<End, DaemonUnavailable> =>
  Effect.gen(function* () {
    // An answer with a known size is taken whole, so that a pager may take its time over it.
    const follow = query.log !== 'metrics' && query.follow;
    const held: Entry[] = [];
    const take: Emit = follow ? emit : (entry) => Effect.sync(() => held.push(entry));
    const end = (yield* askDaemon(query, take)) ?? (yield* answer(query, WITHOUT_DAEMON, take));
    for (const entry of held) yield* emit(entry);
    return end;
  });
