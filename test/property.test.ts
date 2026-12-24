/** @module-tag unit */
/** @module-tag property */
import { describe, expect, it } from '@effect/vitest';
import { Arbitrary, Effect, Exit, Schema } from 'effect';

// A stand-in for an API payload: on the wire the issue number travels as a string.
const Task = Schema.Struct({
  id: Schema.NonEmptyString,
  number: Schema.BigIntFromString,
  status: Schema.Literals(['todo', 'in_progress', 'done']),
  estimate: Schema.Finite,
});
type Task = typeof Task.Type;

// The share of tasks that are done; stated invariant: always between 0 and 1.
const completion = (tasks: ReadonlyArray<Task>): number =>
  tasks.length === 0 ? 0 : tasks.filter((task) => task.status === 'done').length / tasks.length;

describe('Task', () => {
  it.effect.prop('decoding an encoded task gives the task back', [Task], ([task]) =>
    Effect.gen(function* () {
      const encoded = yield* Schema.encodeEffect(Task)(task);
      const decoded = yield* Schema.decodeUnknownEffect(Task)(encoded);
      // toEqual, not toStrictEqual: generated objects may have a null prototype.
      expect(decoded).toEqual(task);
    }),
  );

  // Any value in each field, so the decoder sees wrong types as well as valid ones.
  const AnyFields = Schema.Struct({
    id: Schema.Unknown,
    number: Schema.Unknown,
    status: Schema.Unknown,
    estimate: Schema.Unknown,
  });

  it.prop(
    'decoding never throws: it succeeds or fails with a SchemaError',
    [AnyFields],
    ([input]) => {
      const exit = Schema.decodeUnknownExit(Task)(input);
      if (Exit.isFailure(exit)) {
        expect(Exit.findErrorOption(exit)).toMatchObject({
          _tag: 'Some',
          value: { _tag: 'SchemaError' },
        });
      }
    },
  );

  // Arbitrary.schema gives an Arbitrary to adjust: here, a list of at most 20 tasks.
  const Tasks = Arbitrary.array(Arbitrary.schema(Task), { maxLength: 20 });

  it.prop('completion stays between 0 and 1', [Tasks], ([tasks]) => {
    const share = completion(tasks);
    return share >= 0 && share <= 1;
  });
});
