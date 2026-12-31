/** @module-tag unit */
import { describe, expect, test } from 'vitest';
import { blocksOf, linesInParts, spansOf, withoutFrontMatter } from './markdown-blocks';

/** The most characters one block holds. */
const longest = 4000;

const code = (text: string, depth = 0) => ({ kind: 'code', depth, text });
const item = (marker: string, text: string, depth = 0) => ({ kind: 'item', marker, depth, text });
const paragraph = (text: string) => ({ kind: 'paragraph', text });
const plain = (text: string) => ({ kind: 'plain', text });
const heading = (level: number, text: string) => ({ kind: 'heading', level, text });

describe('the blocks of a text', () => {
  test.each([
    [
      'headings',
      '# One #\n## Two\n#### C#\n#no',
      [heading(1, 'One'), heading(2, 'Two'), heading(3, 'C#'), paragraph('#no')],
    ],
    ['underlined headings', 'One\n===\nTwo\n---', [heading(1, 'One'), heading(2, 'Two')]],
    ['paragraphs, whose lines join', 'a\r\nb\n\nc', [paragraph('a b'), paragraph('c')]],
    [
      'lists, nested and numbered',
      '- a\n  goes on\n  - b\n1. c\n* d',
      [item('•', 'a goes on'), item('•', 'b', 1), item('1.', 'c'), item('•', 'd')],
    ],
    [
      'an item that goes on after a break',
      '- a\n\n  more\n\nafter',
      [item('•', 'a'), item('', 'more'), paragraph('after')],
    ],
    [
      'a code block, whose lines stay',
      '```sh\n# a\n\n  - b\n```\nc',
      [code('# a\n\n  - b'), paragraph('c')],
    ],
    [
      'a code block in an item',
      '- a\n  ```\n  x\n    y\n  ```\n- b',
      [item('•', 'a'), code('x\n  y', 1), item('•', 'b')],
    ],
    ['a fence inside a longer one', '````\n```\nx\n```\n````', [code('```\nx\n```')]],
    ['a code block never closed', '~~~\nx\n# y', [code('x\n# y')]],
    [
      'an indented code block',
      'a\n\n    x\n\n    y\n\nb',
      [paragraph('a'), code('x\n\ny'), paragraph('b')],
    ],
    ['a rule', 'a\n\n---\n* * *', [paragraph('a'), { kind: 'rule' }, { kind: 'rule' }]],
    [
      'a table as written',
      '| a | b |\n|---|---|\n| 1 | 2 |',
      [code('| a | b |\n|---|---|\n| 1 | 2 |')],
    ],
    [
      'a quote and HTML as written',
      '> a\n> *b*\n\n<img src="x">',
      [
        { kind: 'plain', text: '> a\n> *b*' },
        { kind: 'plain', text: '<img src="x">' },
      ],
    ],
    [
      'a rule and what follows it, when a reply starts with one',
      '---\n## A\nb\n\n---\nc',
      [{ kind: 'rule' }, heading(2, 'A'), paragraph('b'), { kind: 'rule' }, paragraph('c')],
    ],
    [
      'lines that end where two spaces or a backslash end them',
      'a  \nb\\\nc\\\\\nd\\',
      [paragraph('a\nb\nc\\\\ d\\')],
    ],
    [
      'code whose indent is made of tabs',
      '- a\n\t```go\n\tif x {\n\t\ty()\n\t}\n\t```',
      [item('•', 'a'), code('if x {\n    y()\n}', 1)],
    ],
    [
      'a table and a quote deep in a list',
      '- a\n  - b\n\n    | c |\n    |---|\n\n    > d\n    > e\n\n    f',
      [
        item('•', 'a'),
        item('•', 'b', 1),
        code('| c |\n|---|', 2),
        plain('> d\n> e'),
        item('', 'f', 1),
      ],
    ],
    [
      'HTML as written, and the code right under it',
      '<details><summary>a</summary>\n```\n  b\n```\n</details>',
      [plain('<details><summary>a</summary>'), code('  b'), plain('</details>')],
    ],
    ['words that start with an address', '<https://a.test> b', [paragraph('<https://a.test> b')]],
    ['a fence that nothing follows', 'a\n```sh', [paragraph('a'), plain('```sh')]],
    ['words beside a fence with no code', 'a\n```npm test', [paragraph('a'), plain('```npm test')]],
    ['marks alone, as written', '```', [plain('```')]],
    ['a list whose first item is not written yet', 'a\n-', [paragraph('a'), item('•', '')]],
    ['nothing', ' \n\n', []],
  ])('are %s', (_, text, blocks) => {
    expect(blocksOf(text)).toEqual(blocks);
  });

  test('lose no word of a text too long for one block, and stay within the limit', () => {
    const words = Array.from({ length: 3000 }, (_, index) => `word${index}`).join(' ');
    const blocks = blocksOf(`${words}\n\n\`\`\`\n${'x\n'.repeat(250)}\`\`\``);
    const texts = blocks.map((block) => ('text' in block ? block.text : ''));
    expect(texts.every(({ length }) => length <= longest)).toBe(true);
    expect(blocks.map(({ kind }) => kind)).toEqual([
      ...Array(Math.ceil(words.length / longest)).fill('paragraph'),
      'code',
      'code',
      'code',
    ]);
    expect(texts.slice(0, -3).join('')).toBe(words);
  });

  test('never part the two halves of one character', () => {
    const [first, second] = linesInParts([`${'x'.repeat(longest - 1)}😀`]);
    expect([first?.length, second]).toEqual([longest - 1, '😀']);
  });

  // Each takes seconds when a pattern goes back over what it has read. The limit is far above what they take.
  test.each([
    ['one line of a megabyte', 'x'.repeat(2 ** 20)],
    ['a heading of spaces', `# ${' '.repeat(2 ** 20)}x`],
    ['marks that open nothing', '*_`[<'.repeat(2 ** 20 / 5)],
    ['lists', '- a **b** `c`\n'.repeat(2 ** 20 / 14)],
    ['addresses that end in marks', `https://a.test/${')'.repeat(3900)} `.repeat(2 ** 8)],
    ['lines that end in backslashes', `a${'\\'.repeat(2 ** 20)}\nb`],
  ])('are found soon in %s', (_, text) => {
    const started = performance.now();
    for (const block of blocksOf(text).slice(0, 20))
      if ('text' in block) spansOf(block.text, { isLink: () => false, readsReferences: true });
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('a reply still being written', () => {
  const reply = `Two **slow** tests, in \`auth.ts\`:

1. The [first one](https://a.test/one) waits
   - for *each* retry
2. The second

\`\`\`sh
if slow; then
  just test
fi
\`\`\`

<b>Note</b> that https://b.test/two says more.
> A quote

| Name | Time |
|---|---|
| first | 9 s |`;
  const shown = (text: string) =>
    blocksOf(text)
      .flatMap((block) =>
        block.kind === 'rule'
          ? []
          : block.kind === 'code' || block.kind === 'plain'
            ? [block.text]
            : [
                block.kind === 'item' ? block.marker : '',
                ...spansOf(block.text, { isLink: () => true }).map((span) => span.text),
              ],
      )
      .join(' ');
  /** The words of a text but the two that are drawn as something else: a link's address and the language of code. */
  const wordsOf = (text: string) =>
    text
      .replace('](https://a.test/one)', '] ')
      .replace('```sh\ni', '\ni')
      .match(/[\p{L}\p{N}]+/gu) ?? [];

  test('shows every word there is, wherever it stops', () => {
    const lost = Array.from({ length: reply.length }, (_, at) => reply.slice(0, at + 1)).filter(
      (text) => wordsOf(shown(text)).join(' ') !== wordsOf(text).join(' '),
    );
    expect(lost).toEqual([]);
  });
});

describe('the front matter of a file', () => {
  test('is shown as written', () => {
    expect(blocksOf('---\nname: x\n---\n# A', { hasFrontMatter: true })).toEqual([
      code('name: x'),
      heading(1, 'A'),
    ]);
  });
});

describe('the front matter of a skill', () => {
  test.each([
    ['is left out', '\uFEFF---\nname: a\n---\n# A', '# A'],
    ['stays when it never ends', '---\nname: a\n# A', '---\nname: a\n# A'],
    ['is not a rule further down', '# A\n---\nb\n---', '# A\n---\nb\n---'],
  ])('%s', (_, text, rest) => {
    expect(withoutFrontMatter(text)).toBe(rest);
  });
});

describe('the web addresses in a text', () => {
  const links = (text: string) =>
    spansOf(text, { isLink: (address) => /^https?:\/\/[^/]/.test(address) }).map(
      ({ text: words, link }) => (link === undefined ? words : `<${link}>`),
    );

  test.each([
    [
      'are links',
      'see https://a.test/b_c_d?e=*f*g now',
      ['see ', '<https://a.test/b_c_d?e=*f*g>', ' now'],
    ],
    ['leave out the end of a sentence', 'At https://a.test/b.', ['At ', '<https://a.test/b>', '.']],
    [
      'keep the parentheses of their own',
      '(https://a.test/b_(c)) [d](https://a.test/b_(c))',
      ['(', '<https://a.test/b_(c)>', ') ', '<https://a.test/b_(c)>'],
    ],
    ['are links in angle brackets', '<https://a.test/b>.', ['<https://a.test/b>', '.']],
    ['are links in bold words', '**https://a.test/b**', ['<https://a.test/b>']],
    [
      'are no links in code or in a word',
      '`https://a.test` xhttps://a.test',
      ['https://a.test', ' xhttps://a.test'],
    ],
    [
      'are one link in the words of another',
      '[https://a.test](https://b.test)',
      ['<https://b.test>'],
    ],
    ['stay as written with no host', 'https:// <https:///a>', ['https:// <https:///a>']],
  ])('%s', (_, text, expected) => {
    expect(links(text)).toEqual(expected);
  });
});

describe('the words of a block', () => {
  /** Each span as its text with the looks it has. */
  const spans = (text: string) =>
    spansOf(text, { isLink: (address) => address.endsWith('.md') }).map(
      ({ text: words, strong, emphasis, code: isCode, link }) =>
        [words, strong && 'strong', emphasis && 'emphasis', isCode && 'code', link]
          .filter(Boolean)
          .join(' | '),
    );

  test.each([
    [
      'a **b** *c* __d__ _e_',
      ['a ', 'b | strong', ' ', 'c | emphasis', ' ', 'd | strong', ' ', 'e | emphasis'],
    ],
    [
      '**a *b* `c*`**',
      ['a  | strong', 'b | strong | emphasis', '  | strong', 'c* | strong | code'],
    ],
    ['`` a`b `` and `c', ['a`b | code', ' and `c']],
    ['snake_case_name 2 * 3 * 4 \\*a\\*', ['snake_case_name 2 * 3 * 4 *a*']],
    [
      'see [the `a` file](x/a.md "A")',
      ['see ', 'the  | x/a.md', 'a | code | x/a.md', ' file | x/a.md'],
    ],
    ['[site](https://a.test) ![alt](a.md)', ['[site](https://a.test) ![alt](a.md)']],
    ['[](a.md) **', ['[](a.md) **']],
    ['***a*** **b *c***', ['a | strong | emphasis', ' ', 'b  | strong', 'c | strong | emphasis']],
    ['**`src/**/*.md`** *a\\*b*', ['src/**/*.md | strong | code', ' ', 'a*b | emphasis']],
    ['_`a`_`b`', ['a | emphasis | code', 'b | code']],
  ])('of %s', (text, expected) => {
    expect(spans(text)).toEqual(expected);
  });
});

describe('the references in a reply', () => {
  const id = '0b7e4c1a-5d2f-4e83-9a6c-3f1d8e2b70ad';
  /** Each span as what it is, its text and where it leads. */
  const read = (text: string) =>
    spansOf(text, {
      isLink: (address) => address.startsWith('https:'),
      isName: (address) => address.startsWith('mention:'),
      readsReferences: true,
    }).map(({ text: words, link, reference, code: isCode }) =>
      [reference?.kind ?? (link ? 'link' : isCode ? 'code' : 'text'), words, link]
        .filter(Boolean)
        .join(' | '),
    );
  const issue = `[ACM-1](mention://issue/${id})`;

  test.each([
    ['an issue', issue, [`issue | ACM-1 | mention://issue/${id}`]],
    ['an agent', `[@Sage](mention://agent/${id})`, [`agent | @Sage | mention://agent/${id}`]],
    [
      'an agent whose name holds brackets',
      `[@Sage \\[beta\\]](mention://agent/${id})`,
      [`agent | @Sage [beta] | mention://agent/${id}`],
    ],
    [
      'a pull request',
      '[acme/app#2](https://github.com/acme/app/pull/2)',
      ['pull | acme/app#2 | https://github.com/acme/app/pull/2'],
    ],
  ])('are read by their address and label: %s', (_, text, spans) => {
    expect(read(text)).toEqual(spans);
  });

  test.each([
    [
      'names another pull request',
      '[#3](https://github.com/acme/app/pull/2)',
      ['link | #3 | https://github.com/acme/app/pull/2'],
    ],
    [
      'names an issue on a web page',
      '[ACM-1](https://evil.test)',
      ['link | ACM-1 | https://evil.test'],
    ],
    ['is of a person', `[@Ada](mention://member/${id})`, ['text | @Ada']],
    ['stands in code', `\`${issue}\``, [`code | ${issue}`]],
    ['has an address of no ID', '[ACM-1](mention://issue/ACM-1)', ['text | ACM-1']],
    ['leads to another scheme', '[ACM-1](intent://x)', ['text | [ACM-1](intent://x)']],
  ])('are not a chip when a link %s', (_, text, spans) => {
    expect(read(text)).toEqual(spans);
  });

  test('stay text until the last letter of their link is written', () => {
    for (let end = 1; end < issue.length; end += 1)
      expect(read(`See ${issue.slice(0, end)}`)).toEqual([`text | See ${issue.slice(0, end)}`]);
    expect(read(`See ${issue}`)).toHaveLength(2);
  });
});
