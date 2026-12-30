/** @module-tag unit */
import { Option } from 'effect';
import { describe, expect, it } from 'vitest';
import type { KeptMessage } from '../../services/chat-transcripts';
import { type ChatPart, makeChatRows } from './rows';

const message = (id: string, from: KeptMessage['from'], text = `text of ${id}`): KeptMessage => ({
  id,
  from,
  isWakeup: false,
  failure: undefined,
  text,
  at: 0,
  files: 0,
});
const history = { messages: [message('m1', 'person'), message('m2', 'agent')] };
const none = { delivered: [], sending: Option.none() };
/** Each row from the first to the last, with how the person's messages stand. */
const told = (rows: ReadonlyArray<ChatPart>) =>
  [...rows]
    .reverse()
    .map((row) =>
      row.kind === 'person' ? `${row.key} ${row.delivery ?? 'earlier'}` : `${row.key} ${row.kind}`,
    );
const before = ['m1 earlier', 'm2 head', 'm2 0 block'];

describe('the rows of a conversation', () => {
  it('end with a message on its way, which is not yet work', () => {
    const sending = Option.some(message('attempt', 'person'));
    expect(told(makeChatRows()(history, { ...none, sending }, false))).toEqual([
      ...before,
      'attempt sending',
    ]);
  });

  it('show a delivered message once, before and after the history has it, over the working line', () => {
    const rowsOf = makeChatRows();
    const sent = message('m3', 'person');
    const outgoing = { ...none, delivered: [sent] };
    const once = [...before, 'm3 delivered', 'working working'];
    expect(told(rowsOf(history, outgoing, true))).toEqual(once);
    const grown = { messages: [...history.messages, sent] };
    expect(told(rowsOf(grown, outgoing, true))).toEqual(once);
    expect(told(rowsOf(grown, none, true))).toEqual(once);
  });

  it('no longer say that a message was delivered once its reply is there', () => {
    const messages = [...history.messages, message('m3', 'person'), message('m4', 'agent')];
    expect(told(makeChatRows()({ messages }, none, false))).toEqual([
      ...before,
      'm3 earlier',
      'm4 head',
      'm4 0 block',
    ]);
  });
});
