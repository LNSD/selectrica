/** @module-tag unit */
import { Schema } from 'effect';
import { describe, expect, test } from 'vitest';
import lower from '../../test/exchanges/fixtures/v0.15.0/OUT-122.json' with { type: 'json' };
import upper from '../../test/exchanges/fixtures/v0.17.0/OUT-122.json' with { type: 'json' };
import { TaskMessage } from '../client/task-messages';
import { addEntries, noWork, workOf } from './chat-steps';

const decode = Schema.decodeUnknownSync(Schema.Array(TaskMessage));
type Entry = Partial<TaskMessage>;
const entries = (...sent: ReadonlyArray<Entry>) =>
  sent.map((entry, at): TaskMessage => ({ seq: at + 1, type: 'text', ...entry }));
const use = (call_id: string | undefined, tool: string): Entry => ({
  type: 'tool_use',
  tool,
  input: { command: `${tool} ${call_id}` },
  ...(call_id && { call_id }),
});
const result = (call_id: string | undefined, tool: string, output: string): Entry => ({
  type: 'tool_result',
  tool,
  output,
  ...(call_id && { call_id }),
});
const text = (content: string): Entry => ({ type: 'text', content });
/** What each tool gave back, in the order they were used. */
const outputs = (...sent: ReadonlyArray<Entry>) =>
  workOf(entries(...sent)).steps.map((step) =>
    step.kind === 'tool' ? `${step.input.command ?? 'none'}: ${step.output?.text}` : step.kind,
  );

describe('the steps of a reply', () => {
  test.each([
    ['v0.15.0', lower],
    ['v0.17.0', upper],
  ])('as %s sent them are one for each tool, with what came back', (_, { response }) => {
    const { steps, answer } = workOf(decode(response.body));
    expect(steps).toMatchObject([
      { kind: 'thought', text: 'Which tests are there?' },
      { kind: 'words', text: 'Reading the tests.' },
      { kind: 'tool', tool: 'Bash', output: { text: 'one.test.ts', isCut: false } },
      { kind: 'tool', tool: 'Read', output: undefined },
      { kind: 'error', text: 'the provider refused' },
    ]);
    expect(answer).toBe('');
  });

  test('keep what each of two tools at once gave back apart, whichever ends first', () => {
    expect(
      outputs(
        use('a', 'Bash'),
        use('b', 'Bash'),
        result('b', 'Bash', 'two'),
        result('a', 'Bash', 'one'),
      ),
    ).toEqual(['Bash a: one', 'Bash b: two']);
  });

  test('tie what came back to the first open use of its tool when neither has an ID', () => {
    expect(
      outputs(use(undefined, 'Read'), use(undefined, 'Bash'), result(undefined, 'Bash', 'done')),
    ).toEqual(['Read undefined: undefined', 'Bash undefined: done']);
  });

  test('tell of a result whose use never came, and leave the use that still waits', () => {
    expect(
      outputs(use('b', 'Bash'), result('a', 'Bash', 'one'), result('b', 'Bash', 'two')),
    ).toEqual(['Bash b: two', 'none: one']);
  });

  test('stay private when either half of one is', () => {
    const hidden = { details_hidden: true };
    const { steps } = workOf(
      entries({ ...use('a', 'Bash'), ...hidden }, { ...result('a', 'Bash', ''), ...hidden }),
    );
    expect(steps).toMatchObject([{ tool: 'Bash', isHidden: true }]);
  });

  test('end where the answer starts, which grows in several entries', () => {
    const work = workOf(
      entries(
        text('Looking. '),
        use('a', 'Bash'),
        result('a', 'Bash', ''),
        text('It is '),
        text('done.'),
      ),
    );
    expect(work.steps.map(({ kind }) => kind)).toEqual(['words', 'tool']);
    expect(work.answer).toBe('It is done.');
  });

  test('take back what looked like the answer when another tool follows it', () => {
    const { steps, answer } = workOf(entries(text('First I look.'), use('a', 'Bash')));
    expect(steps.map(({ kind }) => kind)).toEqual(['words', 'tool']);
    expect(answer).toBe('');
  });

  test('stand once each and in order when events and a read bring the same ones', () => {
    const [first, second, third] = entries(
      use('a', 'Bash'),
      result('a', 'Bash', 'one'),
      text('Done.'),
    );
    if (!first || !second || !third) throw new Error('three entries');
    const told = addEntries(addEntries(noWork, [third]), [second]);
    const read = addEntries(told, [first, second]);
    expect(read.entries.map(({ seq }) => seq)).toEqual([1, 2, 3]);
    expect(read).toMatchObject({ answer: 'Done.', steps: [{ output: { text: 'one' } }] });
  });
});
