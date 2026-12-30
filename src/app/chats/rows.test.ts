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
  stopped: undefined,
  text,
  at: 0,
  files: 0,
});
const history = { messages: [message('m1', 'person'), message('m2', 'agent')] };
const none = { delivered: [], sending: Option.none(), returned: new Set<string>() };
const idle = { isWorking: false, isReturned: false };
const working = { isWorking: true, isReturned: false };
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
    expect(told(makeChatRows()(history, { ...none, sending }, idle))).toEqual([
      ...before,
      'attempt sending',
    ]);
  });

  it('show a delivered message once, before and after the history has it, over the working line', () => {
    const rowsOf = makeChatRows();
    const sent = message('m3', 'person');
    const outgoing = { ...none, delivered: [sent] };
    const once = [...before, 'm3 delivered', 'working working'];
    expect(told(rowsOf(history, outgoing, working))).toEqual(once);
    const grown = { messages: [...history.messages, sent] };
    expect(told(rowsOf(grown, outgoing, working))).toEqual(once);
    expect(told(rowsOf(grown, none, working))).toEqual(once);
  });

  it('say under what the agent had written that its reply was stopped, or that this is not known', () => {
    const stopped = (id: string, text: string, how: KeptMessage['stopped']) => ({
      ...message(id, 'agent', text),
      stopped: how,
    });
    const messages = [stopped('m1', 'Half a', 'known'), stopped('m2', '', 'unknown')];
    expect(told(makeChatRows()({ messages }, none, idle))).toEqual([
      'm1 head',
      'm1 0 block',
      'm1 stopped stopped',
      'm2 head',
      'm2 stopped stopped',
    ]);
  });

  it('leave out a message that is back in the field, though the history was not read since', () => {
    const outgoing = {
      ...none,
      delivered: [message('m4', 'person')],
      returned: new Set(['m3', 'm4']),
    };
    const messages = [...history.messages, message('m3', 'person')];
    expect(
      told(makeChatRows()({ messages }, outgoing, { isWorking: false, isReturned: true })),
    ).toEqual([...before, 'returned returned']);
  });

  it('no longer say that a message was delivered once its reply is there', () => {
    const messages = [...history.messages, message('m3', 'person'), message('m4', 'agent')];
    expect(told(makeChatRows()({ messages }, none, idle))).toEqual([
      ...before,
      'm3 earlier',
      'm4 head',
      'm4 0 block',
    ]);
  });
});
