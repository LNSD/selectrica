/** @module-tag unit */
import { Option } from 'effect';
import { describe, expect, it } from 'vitest';
import { answeredNow, standingIn } from './chat-page';
import type { KeptMessage, SentPart } from './chat-transcripts';

const noon = Date.parse('2026-12-30T12:00:00Z');
const message = (id: string, from: KeptMessage['from'], at = noon): KeptMessage => ({
  id,
  from,
  form: 'message',
  failure: undefined,
  stopped: undefined,
  text: id,
  at,
  files: [],
});
const time = new Date(noon).toISOString();
const partFrom = (next: SentPart['next']): SentPart => ({
  items: [
    { id: 'answered', role: 'user', created_at: time },
    { id: 'reply', role: 'assistant', created_at: time },
    { id: 'last', role: 'user', created_at: time },
  ],
  next,
});
const whole = partFrom(Option.none());
const newestOnly = partFrom(Option.some({ created_at: time, id: 'answered' }));

describe('the messages an agent answers now', () => {
  it('are the person’s after its last reply', () => {
    const all = [message('a', 'person'), message('b', 'agent')];
    const now = [message('c', 'person'), message('d', 'person')];
    expect(answeredNow([...all, ...now])).toEqual(now);
    expect(answeredNow(all)).toEqual([]);
  });
});

describe('how a message stands on the server', () => {
  it.each([
    ['with a reply after it', whole, message('answered', 'person'), 'answered'],
    ['with no reply after it', whole, message('last', 'person'), 'open'],
    ['that waits for its turn', whole, message('waits', 'person'), 'waiting'],
    ['not in the whole history', whole, message('lost', 'person', noon - 1), 'gone'],
    ['newer than the part read', newestOnly, message('lost', 'person', noon + 1), 'gone'],
    ['older than the part read', newestOnly, message('early', 'person', noon - 1), 'answered'],
  ] as const)('for one %s', (_, part, asked, expected) => {
    expect(standingIn(part, new Set(['waits']))(asked)).toBe(expected);
  });
});
