/** @module-tag property */
import { describe, expect, it } from '@effect/vitest';
import { Schema } from 'effect';
import { htmlOf, markdownOf, piecesIn, piecesOf } from '../src/design/reference-markdown';

const agent = '[@Sage](mention://agent/7b1f0c52-3f0e-4a57-9d0e-2c6a4f3b8e11)';
const issue = '[ACM-367](mention://issue/0d9a6a3e-51c4-4b7e-8f62-9b1d7c2e4a05)';
const pull = '[acme/app#234](https://github.com/acme/app/pull/234)';
const shortPull = '[#234](https://github.com/acme/app/pull/234)';

/** Links beside the marks that change how Markdown and HTML are read. */
const Message = Schema.Array(
  Schema.Literals([
    agent,
    issue,
    pull,
    shortPull,
    ' ',
    '\n',
    '`',
    '```',
    '!',
    '\\',
    '[',
    ']',
    '<b>',
    '&amp;',
    '"',
    'é',
    '🙂',
    'word',
  ]),
);

describe('any message with references', () => {
  it.prop('goes out as it came in', [Message], ([parts]) => {
    const markdown = parts.join('');
    expect(markdownOf(piecesOf(markdown))).toBe(markdown);
  });

  it.prop('goes out as it came in after the native input has held it', [Message], ([parts]) => {
    const markdown = parts.join('');
    // The native input drops the character that keeps the last empty line.
    const held = htmlOf(piecesOf(markdown)).replace('\u200b', '');
    expect(markdownOf(piecesIn(held, new Set([agent, issue, pull, shortPull])))).toBe(markdown);
  });
});
