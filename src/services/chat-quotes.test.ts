/** @module-tag unit */
import { describe, expect, it, test } from '@effect/vitest';
import { Schema } from 'effect';
import {
  contentOf,
  inFront,
  isSendable,
  type Quote,
  quoteOf,
  type Writing,
  without,
  writingOf,
} from './chat-quotes';

const quote = (over: Partial<Quote> = {}): Quote => ({
  id: 'q',
  excerpt: 'Both wait on the token refresh.',
  isCode: false,
  note: 'Why here?',
  ...over,
});
/** What a reader is told of a message, without the names the phone gives its quotes. */
const told = ({ text, quotes }: Writing) => ({
  text,
  quotes: quotes.map(({ excerpt, isCode, note }) => ({ excerpt, isCode, note })),
});

describe('a message with quotes', () => {
  test('goes out with each passage as a block quote, its note under it, and the message after a rule', () => {
    const code = quote({ excerpt: 'if (a) {\n\n  b();\n}', isCode: true, note: ' Is this slow? ' });
    expect(contentOf({ text: ' Fix both.\n', quotes: [quote(), code] })).toBe(
      [
        '> Both wait on the token refresh.',
        '',
        'Why here?',
        '',
        '> ```',
        '> if (a) {',
        '> ',
        '>   b();',
        '> }',
        '> ```',
        '',
        'Is this slow?',
        '',
        '---',
        '',
        'Fix both.',
      ].join('\n'),
    );
  });

  test.each([
    ['marks', 'a *b* `c` [d](e) <f> snake_case _g_ $h$ \\ & | ~'],
    ['what starts a list, a heading or a rule', '1. one\n- two\n# three\n---\n+ four'],
    ['a mention', '[@Bot](mention://agent/a1)'],
    ['a quote', '> said before'],
  ])('keeps %s of a passage as the words they are', (_, excerpt) => {
    const sent = contentOf({ text: '', quotes: [quote({ excerpt })] });
    expect(told(writingOf(sent, 'k')).quotes).toEqual([
      { excerpt, isCode: false, note: 'Why here?' },
    ]);
  });

  test('keeps code whole that has a fence of its own', () => {
    const excerpt = '\tindented\n```ts\nx\n````\n  end';
    const sent = contentOf({ text: 'Go', quotes: [quote({ excerpt, isCode: true })] });
    expect(told(writingOf(sent, 'k'))).toEqual({
      text: 'Go',
      quotes: [{ excerpt, isCode: true, note: 'Why here?' }],
    });
  });

  test.each([
    ['nothing', { text: ' ', quotes: [] }, false],
    ['words alone', { text: 'Go', quotes: [] }, true],
    ['a quote with its note', { text: '', quotes: [quote()] }, true],
    ['a quote without one', { text: '', quotes: [quote({ note: ' ' })] }, false],
    ['words beside a quote without one', { text: 'Go', quotes: [quote({ note: '' })] }, false],
  ])('can be sent or not with %s', (_, writing, expected) => {
    expect(isSendable(writing)).toBe(expected);
  });

  it.prop('without quotes is sent and read to the letter', [Schema.String], ([text]) => {
    expect(contentOf({ text, quotes: [] })).toBe(text);
    expect(contentOf(writingOf(text, 'k'))).toBe(text);
  });

  it.prop(
    'loses nothing of what was written, whatever that is',
    [Schema.String, Schema.String, Schema.String, Schema.Boolean],
    ([excerpt, note, text, isCode]) => {
      const sent = contentOf({ text, quotes: [quote({ excerpt, note, isCode })] });
      expect(contentOf(writingOf(sent, 'k'))).toBe(sent);
    },
  );
});

describe('a message put back in the field', () => {
  const sent: Writing = { text: 'First', quotes: [quote()] };

  test('stands before what was written since, and is taken out again without it', () => {
    const since: Writing = { text: 'Next', quotes: [quote({ note: 'Another note' })] };
    const both = inFront([sent], since);
    expect(both.text).toBe('First\nNext');
    expect(both.quotes.map(({ note }) => note)).toEqual(['Why here?', 'Another note']);
    expect(new Set(both.quotes.map(({ id }) => id)).size).toBe(2);
    expect(told(without(sent, both))).toEqual(told(since));
  });

  test('leaves a line that was typed first alone when it had no words of its own', () => {
    const alone: Writing = { text: '', quotes: [quote()] };
    expect(without(alone, inFront([alone], { text: '\nNext', quotes: [] })).text).toBe('\nNext');
  });

  test('keeps a quote whose note was changed since', () => {
    const changed = quote({ note: 'Why there?' });
    expect(without(sent, { text: 'First', quotes: [changed] })).toEqual({
      text: '',
      quotes: [changed],
    });
  });
});

test.each([
  ['words', '  a sentence. \n', false, 'a sentence.'],
  ['code', '\n  \n    indented();\n  }\n\n', true, '    indented();\n  }'],
])('a selection of %s loses the space around it alone', (_, selected, isCode, expected) => {
  const source = { message: 'r1', block: 2 };
  const quoted = quoteOf(source, selected, isCode);
  expect(quoted).toMatchObject({ excerpt: expected, isCode, note: '', source });
  // The same words from the same place are the same quote, however much space was selected with them.
  expect(quoteOf(source, expected, isCode)?.id).toBe(quoted?.id);
  expect(quoteOf({ ...source, block: 3 }, selected, isCode)?.id).not.toBe(quoted?.id);
});

test('a selection of space alone is no quote', () => {
  expect(quoteOf({ message: 'r1', block: 0 }, ' \n ', true)).toBeUndefined();
});
