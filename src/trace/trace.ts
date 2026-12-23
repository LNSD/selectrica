import { Cause, Context, Exit, Layer, Logger, Option, Predicate, References, Tracer } from 'effect';
import { ClientFailure } from '../client/failure';

/**
 * Where trace records go, one line each. Nothing leaves the phone or the test process: the device writes to its own
 * log, which `android-test` collects, and a test keeps them in memory.
 */
export type Sink = (line: string) => void;

/**
 * The tag before every record a build writes to the device's log. The `android-test` recipe in the justfile picks
 * records out by the same literal, so a rename changes both.
 */
const devicePrefix = 'selectrica-trace ';

/** Whether this build records: a development build, or one bundled with `EXPO_PUBLIC_TRACE=1`. */
export const recording = (): boolean =>
  (typeof __DEV__ !== 'undefined' && __DEV__) || process.env.EXPO_PUBLIC_TRACE === '1';

const deviceSink: Sink = (line) => console.log(devicePrefix + line);

// Set once per process: the device's log in a recording build, none in a release build, a buffer in a test.
let sink: Sink | undefined = recording() ? deviceSink : undefined;

/** Sends every record from now on to `next`, or nowhere, and returns where they went before; tests collect them so. */
export const writeTo = (next: Sink | undefined): Sink | undefined => {
  const previous = sink;
  sink = next;
  return previous;
};

const write = (record: Record<string, unknown>) => sink?.(JSON.stringify(record));

const millis = (nanos: bigint) => Number(nanos / 1000n) / 1000;

// Only plain values: an object could hold a reply or a credential, so it is never written.
const plain = (value: unknown): value is string | number | boolean =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';

/**
 * What an error is called in a record: the kind of a failure the user is told (`ClientFailure`), else the error's
 * tag. Never its message or fields, which can hold what a server replied.
 */
const nameOf = (error: unknown): string => {
  if (error instanceof ClientFailure) return error.failure.kind;
  if (Predicate.hasProperty(error, '_tag') && typeof error._tag === 'string') return error._tag;
  if (typeof error !== 'object' || error === null) return typeof error;
  return error.constructor?.name ?? 'object';
};

/**
 * A failure's name, and the name of the error it was made from when it keeps one, so a phone that refused a write and a
 * value that could not be written stay apart under one `StorageFailure`.
 */
const named = (error: unknown) => ({
  failure: nameOf(error),
  ...(Predicate.hasProperty(error, 'cause') && error.cause !== undefined
    ? { cause: nameOf(error.cause) }
    : {}),
});

/** How an operation ended, and the failure kind, or the defect's class, when it did not succeed. */
const ending = (cause: Cause.Cause<unknown>) => {
  if (Cause.hasInterruptsOnly(cause)) return { outcome: 'interrupted' };
  const error = Cause.findErrorOption(cause);
  if (Option.isSome(error)) return { outcome: 'failed', ...named(error.value) };
  return { outcome: 'defect', ...named(Cause.squash(cause)) };
};

// Effect's HTTP client puts the whole address on its spans: the person's own server, and the IDs in a path. The
// client's span around it names the route.
const address = /^(url|server)\./;

/** The attributes of a span or a log that a record may hold. */
const attributesOf = (entries: Iterable<readonly [string, unknown]>) => {
  const kept = [...entries].filter(([name, value]) => plain(value) && !address.test(name));
  return kept.length > 0 ? { attributes: Object.fromEntries(kept) } : {};
};

class RecordedSpan extends Tracer.NativeSpan {
  override end(endTime: bigint, exit: Exit.Exit<unknown, unknown>): void {
    const startTime = this.status.startTime;
    super.end(endTime, exit);
    write({
      type: 'span',
      name: this.name,
      trace: this.traceId,
      span: this.spanId,
      parent: Option.getOrUndefined(Option.map(this.parent, (parent) => parent.spanId)),
      start: new Date(millis(startTime)).toISOString(),
      durationMs: millis(endTime - startTime),
      ...(Exit.isSuccess(exit) ? { outcome: 'ok' } : ending(exit.cause)),
      ...attributesOf(this.attributes),
    });
  }
}

const tracer = Tracer.make({ span: (options) => new RecordedSpan(options) });

const logger = Logger.make(({ message, logLevel, cause, date, fiber }) => {
  if (sink === undefined) return;
  const parts = (Array.isArray(message) ? message : [message]).filter(plain);
  const span = Context.getOption(fiber.context, Tracer.ParentSpan);
  write({
    type: 'log',
    at: date.toISOString(),
    level: logLevel,
    message: parts.join(' '),
    ...(Option.isSome(span) ? { span: span.value.spanId } : {}),
    ...(cause.reasons.length > 0 ? ending(cause) : {}),
    ...attributesOf(Object.entries(fiber.getRef(References.CurrentLogAnnotations))),
  });
});

/**
 * Records every span and log of the effects it is provided to, as one line each, with Effect's own tracer and logger.
 * It replaces the default loggers, so a build that does not record emits no log at all.
 */
export const layer = Layer.mergeAll(
  Layer.succeed(Tracer.Tracer, tracer),
  Logger.layer([logger]),
  Layer.succeed(References.MinimumLogLevel, 'Debug'),
);
