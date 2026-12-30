/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { type Chat, ChatId } from '../client/chats';
import { isAbout } from './chat-page';
import { toCopy } from './chats';

const chat = (id: string, over: Partial<Chat> = {}): Chat => ({
  id: ChatId.make(id),
  title: id,
  status: 'active',
  unread_count: 0,
  updated_at: '2026-12-21T09:00:00Z',
  ...over,
});
const at = (hour: number) => `2026-12-21T${String(hour).padStart(2, '0')}:00:00Z`;

describe('the conversations of a reply', () => {
  it('are in the order of their last message, whatever the order sent and whenever they last changed', () => {
    const { chats } = toCopy(
      [
        chat('pinned', { last_message: { created_at: at(5) }, updated_at: at(12) }),
        chat('empty', { updated_at: at(7) }),
        chat('newest', { last_message: { created_at: at(9) } }),
      ],
      0,
    );
    expect(chats.map(({ id }) => id)).toEqual(['newest', 'empty', 'pinned']);
  });

  it('leave out the archived ones and any sent twice', () => {
    const sent = [chat('a'), chat('a'), chat('old', { status: 'archived', unread_count: 3 })];
    expect(toCopy(sent, 0).chats.map(({ id }) => id)).toEqual(['a']);
  });
});

describe('an event', () => {
  const [mine, other] = ['mine', 'other'].map((id) => ChatId.make(id));
  const event = (type: string, chat_session_id?: string) => ({
    type,
    frame: { type, payload: chat_session_id === undefined ? {} : { chat_session_id } },
  });

  it.each([
    ['chat:message', mine, true],
    ['chat:done', mine, true],
    // The only word of a reply that failed.
    ['task:failed', mine, true],
    // The only word of a reply that was stopped, which may add a message or take one away.
    ['task:cancelled', mine, true],
    // Its messages then load no more, which is how the page learns that it is gone.
    ['chat:session_deleted', mine, true],
    ['chat:message', other, false],
    ['task:failed', other, false],
    ['task:cancelled', other, false],
    // Of no conversation, or of one it does not name.
    ['task:failed', undefined, false],
    ['chat:message', undefined, true],
    // What the app's own mark comes back as, which would load the messages for nothing.
    ['chat:session_read', mine, false],
  ] as const)('%s of %s reaches the open conversation: %s', (type, of, reaches) => {
    expect(isAbout(mine)(event(type, of) as Parameters<ReturnType<typeof isAbout>>[0])).toBe(
      reaches,
    );
  });
});
