import { Cause, Context, Exit, Layer, Logger, Option, Predicate, References, Tracer } from 'effect';
import { appendEvent } from './runner-state.ts';

/** The daemon logs these, and diagnostics finds the last shutdown by them. */
export const DAEMON_STARTED = 'daemon started';
export const DAEMON_STOPPED = 'daemon stopped';
/** From this event on, the emulator's log in the worktree is the one of this boot. */
export const EMULATOR_BOOTING = 'emulator booting';

const millis = (nanos: bigint) => Number(nanos / 1_000_000n);

// Only plain values. An object could hold a payload or an environment, so it is never written.
const plain = (value: unknown): value is string | number | boolean =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';

const plainEntries = (entries: Iterable<[string, unknown]>) =>
  Object.fromEntries([...entries].filter(([, value]) => plain(value)));

// An error's tag, never its message or fields.
function nameOf(error: unknown): string {
  if (Predicate.hasProperty(error, '_tag') && typeof error._tag === 'string') return error._tag;
  return error instanceof Error ? error.constructor.name : typeof error;
}

function ending(cause: Cause.Cause<unknown>) {
  if (Cause.hasInterruptsOnly(cause)) return { outcome: 'interrupted' };
  return { outcome: 'failed', failure: nameOf(Cause.squash(cause)) };
}

/** Writes every span and log of a process to the shared event log, with its annotations as fields. */
export function eventLog(source: 'client' | 'daemon') {
  const origin = { source, pid: process.pid };

  class RecordedSpan extends Tracer.NativeSpan {
    override end(endTime: bigint, exit: Exit.Exit<unknown, unknown>): void {
      const { startTime } = this.status;
      super.end(endTime, exit);
      appendEvent({
        at: new Date(millis(endTime)).toISOString(),
        type: 'span',
        ...origin,
        name: this.name,
        start: new Date(millis(startTime)).toISOString(),
        durationMs: millis(endTime - startTime),
        ...(Exit.isSuccess(exit) ? { outcome: 'ok' } : ending(exit.cause)),
        ...plainEntries(this.attributes),
        trace: this.traceId,
        span: this.spanId,
        parent: Option.getOrUndefined(this.parent)?.spanId,
      });
    }
  }

  const logger = Logger.make(({ message, logLevel, cause, date, fiber }) => {
    const parts = (Array.isArray(message) ? message : [message]).filter(plain);
    const span = Context.getOption(fiber.context, Tracer.ParentSpan);
    const annotations = Context.get(fiber.context, References.CurrentLogAnnotations);
    appendEvent({
      at: date.toISOString(),
      type: 'log',
      ...origin,
      level: logLevel,
      message: parts.join(' '),
      ...(cause.reasons.length > 0 ? ending(cause) : {}),
      ...plainEntries(Object.entries(annotations)),
      ...(Option.isSome(span) ? { trace: span.value.traceId, span: span.value.spanId } : {}),
    });
  });

  return Layer.mergeAll(
    Layer.succeed(Tracer.Tracer, Tracer.make({ span: (options) => new RecordedSpan(options) })),
    Logger.layer([logger]),
  );
}
