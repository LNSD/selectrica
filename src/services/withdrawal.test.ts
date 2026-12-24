/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { Option } from 'effect';
import { type TokenEntry, TokenId } from '../client/tokens';
import { tokenToDelete } from './withdrawal';

const secret = 'mul_0123456789abcdef';
const entry = (id: string, token_prefix: string): TokenEntry => ({
  id: TokenId.make(id),
  token_prefix,
});

describe('the token to delete', () => {
  it.each<[string, ReadonlyArray<TokenEntry>, Option.Option<string>]>([
    [
      'the one whose prefix matches',
      [entry('other', 'mul_other000'), entry('mine', 'mul_01234567')],
      Option.some('mine'),
    ],
    ['none when no prefix matches', [entry('other', 'mul_other000')], Option.none()],
    [
      'none when two tokens share the prefix',
      [entry('mine', 'mul_01234567'), entry('twin', 'mul_01234567')],
      Option.none(),
    ],
    ['none when the only prefix is empty', [entry('blank', '')], Option.none()],
    [
      'the match beside an entry with an empty prefix',
      [entry('blank', ''), entry('mine', 'mul_01234567')],
      Option.some('mine'),
    ],
    ['none when the list is empty', [], Option.none()],
  ])('is %s', (_name, listed, expected) => {
    //* When
    const id = tokenToDelete(listed, secret);

    //* Then
    expect(id).toEqual(expected);
  });
});
