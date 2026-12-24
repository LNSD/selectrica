/** @module-tag unit */
import { Option } from 'effect';
import { describe, expect, test } from 'vitest';
import { appendPart } from './paging';

describe('a part added to a list', () => {
  test('keeps an identifier it repeats once', () => {
    const part = { items: [{ id: 'a' }, { id: 'a' }], next: Option.none() };
    expect(appendPart([], part, (entry) => entry.id).items).toHaveLength(1);
  });
});
