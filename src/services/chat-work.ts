import { Effect, Option, Queue, Stream, SubscriptionRef } from 'effect';
import { decodeTaskMessageEvent, readTaskMessages } from '../client/task-messages';
import type { TaskId } from '../client/tasks';
import { isUnreadable } from '../client/tolerant';
import type { WorkspaceId } from '../client/workspaces';
import { addEntries, type HeldWork, noWork, type Works } from './chat-steps';
import { LiveEvents } from './live-events';

/** A task whose steps are wanted. Once it `isOver`, what is read is all of it, and it is not read again. */
interface Ask {
  readonly task: TaskId;
  readonly isOver: boolean;
}

/**
 * What the agent did for the replies of one conversation, for as long as its page is open: read when asked for, and told by
 * events for the task it works on now, which `current` gives.
 */
export const openWorks = (workspace: WorkspaceId, current: Effect.Effect<Option.Option<TaskId>>) =>
  Effect.gen(function* () {
    const live = yield* LiveEvents;
    const works = yield* SubscriptionRef.make<Works>(new Map());

    const change = (task: TaskId, by: (held: HeldWork) => HeldWork) =>
      SubscriptionRef.update(works, (now) => {
        const held = now.get(task) ?? noWork;
        const next = by(held);
        return next === held ? now : new Map(now).set(task, next);
      });
    /**
     * Reads what the agent did for a task, from the last entry a request brought: one told of by an event may follow another
     * that was lost. A read that fails leaves what is held, and never the messages without their own load.
     */
    const read = ({ task, isOver }: Ask) =>
      Effect.gen(function* () {
        const { readUpTo, isWhole } = (yield* SubscriptionRef.get(works)).get(task) ?? noWork;
        if (isWhole) return;
        yield* change(task, (held) => ({ ...held, loading: true, failed: false }));
        const result = yield* Effect.result(
          readTaskMessages(workspace, task, Option.fromUndefinedOr(readUpTo)),
        );
        if (result._tag === 'Failure')
          return yield* change(task, (held) => ({ ...held, loading: false, failed: true }));
        const entries = result.success.flatMap((entry) => (isUnreadable(entry) ? [] : [entry]));
        yield* change(task, (held) => ({
          ...addEntries(held, entries),
          readUpTo: entries.at(-1)?.seq ?? readUpTo,
          isWhole: isOver,
          loading: false,
          failed: false,
        }));
      });
    // One at a time, each task once however often it is asked for meanwhile.
    const asks = yield* Queue.unbounded<Ask>();
    yield* Effect.forkScoped(
      Effect.forever(
        Effect.gen(function* () {
          const asked = yield* Queue.takeAll(asks);
          const last = new Map(asked.map((ask) => [ask.task, ask]));
          yield* Effect.forEach(last.values(), read, { discard: true });
        }),
      ),
    );
    // A step names its task and no conversation, so only those of the work known here are taken. The read that follows the
    // news of that work brings any told of before.
    yield* Effect.forkScoped(
      Stream.runForEach(
        Stream.filter(live.events('task'), ({ type }) => type === 'task:message'),
        ({ frame }) =>
          Effect.gen(function* () {
            const event = decodeTaskMessageEvent(frame);
            const task = yield* current;
            if (Option.isNone(event) || Option.isNone(task)) return;
            const { task_id, ...entry } = event.value.payload;
            if (task_id === task.value)
              yield* change(task.value, (held) => addEntries(held, [entry]));
          }),
      ),
    );

    return {
      works: SubscriptionRef.changes(works),
      ask: (ask: Ask) => {
        Queue.offerUnsafe(asks, ask);
      },
      forget: SubscriptionRef.set(works, new Map()),
    };
  });
