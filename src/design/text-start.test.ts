/** @module-tag unit */
import { describe, expect, it } from 'vitest';
import { startOf } from './text-start';

describe('the start of a text', () => {
  it.each([
    ['one short line', 'Be kind.', undefined],
    ['three short lines', 'a\nb\nc', undefined],
    ['four short lines', 'a\nb\nc\nd', 3],
    ['one long line', 'x'.repeat(121), 3],
  ])('of %s shows %s', (_, text, lines) => {
    expect(startOf(text)?.lines).toBe(lines);
  });
});
