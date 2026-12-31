/** @module-tag unit */
import { describe, expect, it } from 'vitest';
import { aroundImages } from './markdown-images';

/** The pieces of a text, in which the images at `/own` can be loaded. */
const pieces = (text: string, options?: { asWritten?: boolean }) =>
  aroundImages(text, (address) => (address.startsWith('/own') ? address : undefined), options).map(
    (piece) => (piece.kind === 'image' ? { image: piece.of } : piece.text),
  );

describe('the images in a text', () => {
  it.each([
    ['none', 'Just *words*!', ['Just *words*!']],
    ['one between words', 'See ![a](/own/1) here', ['See', { image: '/own/1' }, 'here']],
    [
      'two side by side',
      '![](/own/1)![b](/own/2 "title")',
      [{ image: '/own/1' }, { image: '/own/2' }],
    ],
    [
      'one in a link',
      '[![a](/own/1)](https://x.test/p)',
      [{ image: '/own/1' }, '[a](<https://x.test/p>)'],
    ],
    ['one that is code', 'Write `![a](/own/1)` so', ['Write `![a](/own/1)` so']],
    ['one that is escaped', 'Write \\![a](/own/1)', ['Write \\![a](/own/1)']],
    ['one not whole yet', 'See ![a](/own', ['See ![a](/own']],
  ])('%s', (_, text, expected) => {
    expect(pieces(text)).toEqual(expected);
  });

  it.each([
    ['its words', '![chart](https://x.test/a.png)', '[chart](<https://x.test/a.png>)'],
    [
      'its address without words',
      '![](https://x.test/a.png)',
      '[https://x.test/a.png](<https://x.test/a.png>)',
    ],
    [
      'where the link around it leads',
      '[![build](https://x.test/b.svg)](https://x.test/run)',
      '[build](<https://x.test/run>)',
    ],
  ])('from elsewhere become a link: %s', (_, text, expected) => {
    expect(pieces(text)).toEqual([expected]);
  });

  it('from elsewhere stay as written where the text is shown so', () => {
    const text = 'See ![a](https://x.test/a.png)';
    expect(pieces(text, { asWritten: true })).toEqual([text]);
  });
});
