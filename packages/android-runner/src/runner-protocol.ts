import type { Socket } from 'node:net';
import { Cause, Data, Effect, Queue, Schema } from 'effect';
import type { PHASES } from './android-phases.ts';

/** Raise it when a message changes shape. A daemon and a client of two versions never cooperate. */
export const PROTOCOL_VERSION = 1;

const MAX_LINE_BYTES = 64 * 1024;

const protocol = Schema.Literal(PROTOCOL_VERSION);
const Uuid = Schema.String.check(Schema.isUUID(4));
const Milliseconds = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const shortText = (pattern: RegExp) => Schema.String.check(Schema.isPattern(pattern));

export const COMMANDS = ['start', 'status', 'stop', 'loop'] as const;
export const Command = Schema.Literals(COMMANDS);
export type Command = typeof Command.Type;

/** Names a request in every event of the client and the daemon. */
export const Correlation = Schema.Struct({
  runId: Uuid,
  requestId: Uuid,
  host: shortText(/^[\w.-]{1,255}$/),
  worktree: shortText(/^\/[^\p{Cc}]{0,1023}$/u),
  revision: shortText(/^([0-9a-f]{40}|unknown)$/),
});
export type Correlation = typeof Correlation.Type;

const Target = shortText(/^[\w.:-]{1,128}$/);

export const PhaseTotals = Schema.Struct({
  waiting: Milliseconds,
  boot: Milliseconds,
  execution: Milliseconds,
  cleanup: Milliseconds,
} satisfies Record<(typeof PHASES)[number], typeof Milliseconds>);

const Hello = Schema.Struct({
  type: Schema.Literal('hello'),
  protocol,
  command: Command,
  ...Correlation.fields,
  trace: shortText(/^[0-9a-f]{32}$/),
  span: shortText(/^[0-9a-f]{16}$/),
});
export const Finish = Schema.Struct({
  type: Schema.Literal('finish'),
  protocol,
  exitCode: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 255 })),
  phases: PhaseTotals,
  target: Schema.optionalKey(Target),
});
const StatusQuery = Schema.Struct({ type: Schema.Literal('status'), protocol });

/** What a connection may open with. A `finish` is only valid after a `hello`. */
export const Opening = Schema.Union([Hello, StatusQuery]);

/** The part of a first message that every version keeps, so two versions can name each other. */
export const Envelope = Schema.Struct({ type: Schema.String, protocol: Schema.Int });

export const Incompatible = Schema.Struct({
  type: Schema.Literal('incompatible'),
  protocol: Schema.Int,
});
const Rejected = Schema.Struct({ type: Schema.Literal('rejected'), protocol });
const Welcome = Schema.Struct({
  type: Schema.Literal('welcome'),
  protocol,
  daemonId: Uuid,
  daemonPid: Schema.Int,
});
const Recorded = Schema.Struct({ type: Schema.Literal('recorded'), protocol });

const MetricValue = Schema.Struct({
  name: Schema.String,
  labels: Schema.Record(Schema.String, Schema.String),
  values: Schema.Record(Schema.String, Schema.Number),
});
export type MetricValue = typeof MetricValue.Type;

export const DaemonState = Schema.Struct({
  type: Schema.Literal('state'),
  protocol,
  daemonId: Uuid,
  daemonPid: Schema.Int,
  worktree: Schema.String,
  revision: Schema.String,
  startedAt: Schema.String,
  active: Schema.Array(
    Schema.Struct({ command: Command, startedAt: Schema.String, ...Correlation.fields }),
  ),
  metrics: Schema.Array(MetricValue),
});
export type DaemonState = typeof DaemonState.Type;

export const Reply = Schema.Union([Welcome, Recorded, DaemonState, Rejected, Incompatible]);
export type Reply = typeof Reply.Type;
type Message = typeof Opening.Type | typeof Finish.Type | Reply;

export class ConnectionClosed extends Data.TaggedError('ConnectionClosed') {}
export class InvalidMessage extends Data.TaggedError('InvalidMessage')<{
  readonly cause: unknown;
}> {}

/** Decodes one line of the connection. Unknown fields are dropped, never logged. */
export const decodeLine = <A>(schema: Schema.Decoder<A>, line: string) =>
  Schema.decodeUnknownEffect(Schema.fromJsonString(schema), { errors: 'all' })(line).pipe(
    Effect.mapError((cause) => new InvalidMessage({ cause })),
  );

/** One JSON message per line, in both directions. */
export const openLines = (socket: Socket) =>
  Effect.gen(function* () {
    const lines = yield* Queue.unbounded<string, ConnectionClosed>();
    let pending = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      const parts = (pending + chunk).split('\n');
      pending = parts.pop() ?? '';
      Queue.offerAllUnsafe(lines, parts);
      if (pending.length > MAX_LINE_BYTES) socket.destroy();
    });
    // 'close' follows 'error', and is the one end every reader sees.
    socket.on('error', () => {});
    socket.on('close', () => Queue.failCauseUnsafe(lines, Cause.fail(new ConnectionClosed())));
    return {
      next: Queue.take(lines),
      send: (message: Message) =>
        Effect.sync(() => {
          socket.write(`${JSON.stringify(message)}\n`);
        }),
    };
  });
