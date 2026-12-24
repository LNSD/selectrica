/** @module-tag unit */
import { Option } from 'effect';
import { describe, expect, it } from 'vitest';
import { emojiOf } from './emoji';

describe('the character of an avatar', () => {
  it.each([
    ['an emoji', 'emoji:🐧', '🐧'],
    ['a joined emoji', 'emoji:👩‍💻', '👩‍💻'],
    ['an emoji with a skin tone', 'emoji:👋🏽', '👋🏽'],
    ['a flag', 'emoji:🇪🇸', '🇪🇸'],
    ['an emoji drawn by a selector', 'emoji:❤️', '❤️'],
    ['a letter', 'emoji:B', 'B'],
    ['a letter with a combining accent', 'emoji:e\u0301', 'e\u0301'],
    ['an emoji with white space around it', ' emoji: 🦊 ', '🦊'],
  ])('is read from %s', (_, listed, character) => {
    expect(emojiOf(listed)).toEqual(Option.some(character));
  });

  it.each([
    ['nothing', 'emoji:'],
    ['only a space', 'emoji: '],
    ['only a joiner', 'emoji:\u200d'],
    ['only a selector', 'emoji:\ufe0f'],
    ['two emoji', 'emoji:🦊🐧'],
    ['a word', 'emoji:fox'],
    ['an address', 'https://cdn.test/emoji:🦊.png'],
    ['an empty value', ''],
  ])('is none for %s', (_, listed) => {
    expect(emojiOf(listed)).toEqual(Option.none());
  });
});
