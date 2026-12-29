/** @module-tag unit */
import { describe, expect, it } from 'vitest';
import { markdownOf, piecesIn, piecesOf, referenceAt } from './reference-markdown';

const agent = '[@Sage](mention://agent/7b1f0c52-3f0e-4a57-9d0e-2c6a4f3b8e11)';
const issue = '[ACM-367](mention://issue/0d9a6a3e-51c4-4b7e-8f62-9b1d7c2e4a05)';
const pull = '[acme/app#234](https://github.com/acme/app/pull/234)';
const shortPull = '[#234](https://github.com/acme/app/pull/234)';

const chipsOf = (markdown: string) =>
  piecesOf(markdown).flatMap((piece) => (piece.kind === 'text' ? [] : [piece.text]));

describe('a message with references', () => {
  it.each([
    ['an agent', agent, '@Sage'],
    ['an issue', issue, 'ACM-367'],
    ['a pull request', pull, 'acme/app#234'],
    ['a pull request of the known repository', shortPull, '#234'],
  ])('shows %s as a chip', (_, link, text) => {
    expect(chipsOf(`Ask ${link}, please`)).toEqual([text]);
  });

  it.each([
    [
      'its label names another pull request',
      '[acme/app#235](https://github.com/acme/app/pull/234)',
    ],
    ['its label names another repository', '[acme/web#234](https://github.com/acme/app/pull/234)'],
    ['its label names no issue', '[this one](mention://issue/0d9a6a3e)'],
    ['it is in a code span', `\`${issue}\``],
    ['it is in a code block', `\`\`\`\n${issue}\n\`\`\``],
    ['it is in the code block of a list item', `1. one\n     ~~~\n     ${issue}\n     ~~~`],
    ['it is an image', `!${agent}`],
  ])('keeps a link as text when %s', (_, markdown) => {
    expect(chipsOf(markdown)).toEqual([]);
  });

  it('sends the name alone when a chip has come to stand in code', () => {
    const pieces = piecesOf(issue);

    expect(markdownOf([{ kind: 'text', text: '`' }, ...pieces, { kind: 'text', text: '`' }])).toBe(
      '`ACM-367`',
    );
  });
});

/** What the input answered on an Android emulator, with the attribute that carries the address. */
const heldBy = (first: string, second: string) =>
  `<html>\n<p>ab <mention text="ACM-367" indicator="@" address="mention://issue/a1">${first}</mention> cd <mention text="@Sage" indicator="@" address="mention://agent/b2">${second}</mention> &#233;&#128578; ef</p>\n<br>\n</html>`;

describe('what the native input holds', () => {
  const known = new Set(['[ACM-367](mention://issue/a1)', '[@Sage](mention://agent/b2)']);

  it('is sent with the links of its whole chips', () => {
    expect(markdownOf(piecesIn(heldBy('ACM-367', '@Sage'), known))).toBe(
      'ab [ACM-367](mention://issue/a1) cd [@Sage](mention://agent/b2) é🙂 ef\n',
    );
  });

  it('is sent without the link of a chip whose text was edited', () => {
    expect(markdownOf(piecesIn(heldBy('ACM-36', '@Sag'), known))).toBe(
      'ab ACM-36 cd @Sag é🙂 ef\n',
    );
  });

  it('is sent without a link the app did not give it, as pasted HTML can hold', () => {
    const html = heldBy('ACM-367', '@Sage');

    expect(markdownOf(piecesIn(html, new Set(['[ACM-367](mention://issue/a1)'])))).toBe(
      'ab [ACM-367](mention://issue/a1) cd @Sage é🙂 ef\n',
    );
  });

  it('is sent as plain words when another app gave it formatting', () => {
    const html = '<html>\n<h1>Plan</h1>\n<ul>\n<li>one <b>bold</b></li>\n</ul>\n</html>';

    expect(markdownOf(piecesIn(html, known))).toBe('Plan\none bold');
  });

  it('is an empty message when it is empty', () => {
    expect(markdownOf(piecesIn('<html>\n</html>', known))).toBe('');
  });
});

describe('the reference a caret stands in', () => {
  // ACM-367 is 3 to 10, @Sage 11 to 16, the line break 16, and #234 17 to 21.
  const pieces = piecesOf(`ab ${issue} ${agent}\n${shortPull}`);

  it.each([
    ['inside an issue', 4, 'issue', 'ACM-367'],
    ['before its last letter', 9, 'issue', 'ACM-367'],
    ['inside a pull request on the next line', 18, 'pull', '#234'],
  ])('is the one %s', (_, caret, kind, text) => {
    expect(referenceAt(pieces, caret)).toMatchObject({ kind, text });
  });

  it.each([
    ['in plain text', 1],
    ['before a chip', 3],
    ['after a chip', 10],
    ['inside an agent', 13],
    ['at the end', 21],
  ])('is none %s', (_, caret) => {
    expect(referenceAt(pieces, caret)).toBeUndefined();
  });
});
