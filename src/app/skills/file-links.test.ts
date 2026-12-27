/** @module-tag unit */
import { expect, test } from 'vitest';
import { linkedFile } from './file-links';

const paths = new Set(['a.md', 'docs/b c.md', 'docs/d.md']);

test.each([
  ['a.md', undefined, 'a.md'],
  ['./docs/d.md#part', undefined, 'docs/d.md'],
  ['docs/b%20c.md', undefined, 'docs/b c.md'],
  ['d.md', 'docs/b c.md', 'docs/d.md'],
  ['../a.md', 'docs/d.md', 'a.md'],
  ['../../a.md', 'docs/d.md', undefined],
  ['d.md', undefined, undefined],
  ['/a.md', undefined, undefined],
  ['https://a.test/a.md', undefined, undefined],
  ['javascript:a.md', undefined, undefined],
  ['%E0%A4.md', undefined, undefined],
  ['#part', undefined, undefined],
])('the link %s in %s leads to %s', (address, from, file) => {
  expect(linkedFile(address, from, paths)).toBe(file);
});
