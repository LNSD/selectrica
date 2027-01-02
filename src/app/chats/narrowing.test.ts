/** @module-tag unit */
import { describe, expect, test } from 'vitest';
import { AgentId } from '../../client/agents';
import { findIn, noFilter, passes, soughtIn } from './narrowing';

const marked = (text: string, typed: string) => {
  const found = findIn(text, soughtIn(typed));
  return found && text.slice(...found);
};

describe('the words of a search', () => {
  test.each([
    ['Release branch', 'rel', 'Rel'],
    ['Why does sign-in fail?', '  SIGN-IN ', 'sign-in'],
    ['Résumé of the week', 'resume', 'Résumé'],
    ['Re\u0301sume\u0301 of the week', 'résumé', 'Re\u0301sume\u0301'],
    ['🌱 İstanbul trip', 'istanbul', 'İstanbul'],
    ['a+b (draft)', '(draft)', '(draft)'],
  ])('in "%s" are found by "%s" as they were written', (text, typed, found) => {
    expect(marked(text, typed)).toBe(found);
  });

  test('are found nowhere when they are not there, or are only spaces', () => {
    expect(marked('Release branch', 'deploy')).toBeUndefined();
    expect(marked('Release branch', '   ')).toBeUndefined();
  });
});

describe('a filter', () => {
  const [sage, scout] = [AgentId.make('sage'), AgentId.make('scout')];
  const chats = [
    { name: 'read', agent: sage, unread: 0, isArchived: false },
    { name: 'unread', agent: sage, unread: 2, isArchived: false },
    { name: 'of another', agent: scout, unread: 1, isArchived: false },
    // The server can still count replies in one that was put away.
    { name: 'archived', agent: sage, unread: 3, isArchived: true },
  ];
  test.each([
    ['none', noFilter, ['read', 'unread', 'of another', 'archived']],
    ['unread', { onlyUnread: true, agent: undefined }, ['unread', 'of another']],
    ['an agent', { onlyUnread: false, agent: sage }, ['read', 'unread', 'archived']],
    ['both', { onlyUnread: true, agent: sage }, ['unread']],
  ])('of %s leaves only what it names', (_, filter, left) => {
    expect(chats.filter(passes(filter)).map(({ name }) => name)).toEqual(left);
  });
});
