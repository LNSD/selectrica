/** @module-tag unit */
import { Option } from 'effect';
import { describe, expect, it } from 'vitest';
import { TaskId } from '../../client/tasks';
import { addEntries, noWork } from '../../services/chat-steps';
import type { KeptMessage } from '../../services/chat-transcripts';
import { type ChatPart, type Going, makeChatRows } from './rows';

const message = (id: string, from: KeptMessage['from'], text = `text of ${id}`): KeptMessage => ({
  id,
  from,
  form: 'message',
  failure: undefined,
  stopped: undefined,
  text,
  at: 0,
  files: 0,
});
const history = { messages: [message('m1', 'person'), message('m2', 'agent')] };
const none = { delivered: [], sending: Option.none(), returned: new Set<string>() };
/** Each row from the first to the last, with how the person's messages stand. */
const told = (rows: ReadonlyArray<ChatPart>) =>
  [...rows]
    .reverse()
    .map((row) =>
      row.kind === 'person' ? `${row.key} ${row.delivery ?? 'earlier'}` : `${row.key} ${row.kind}`,
    );
const atRest: Going = {
  isWorking: false,
  isReturned: false,
  now: undefined,
  works: new Map(),
  opened: new Map(),
};
const atWork: Going = { ...atRest, isWorking: true };
const before = ['m1 earlier', 'm2 head', 'm2 0 block'];

describe('the rows of a conversation', () => {
  it('end with a message on its way, which is not yet work', () => {
    const sending = Option.some(message('attempt', 'person'));
    expect(told(makeChatRows()(history, { ...none, sending }, atRest))).toEqual([
      ...before,
      'attempt sending',
    ]);
  });

  it('show a delivered message once, before and after the history has it, over the working line', () => {
    const rowsOf = makeChatRows();
    const sent = message('m3', 'person');
    const outgoing = { ...none, delivered: [sent] };
    const once = [...before, 'm3 delivered', 'working head head', 'working work'];
    expect(told(rowsOf(history, outgoing, atWork))).toEqual(once);
    const grown = { messages: [...history.messages, sent] };
    expect(told(rowsOf(grown, outgoing, atWork))).toEqual(once);
    expect(told(rowsOf(grown, none, atWork))).toEqual(once);
  });

  it('say under what the agent had written that its reply was stopped, or that this is not known', () => {
    const stopped = (id: string, text: string, how: KeptMessage['stopped']) => ({
      ...message(id, 'agent', text),
      stopped: how,
    });
    const messages = [stopped('m1', 'Half a', 'known'), stopped('m2', '', 'unknown')];
    expect(told(makeChatRows()({ messages }, none, atRest))).toEqual([
      'm1 head',
      'm1 0 block',
      'm1 stopped stopped',
      'm2 head',
      'm2 stopped stopped',
    ]);
  });

  it('offer to quote what an agent finished alone', () => {
    const reply = message('m', 'agent');
    const sources = (messages: ReadonlyArray<KeptMessage>, going = atRest) =>
      makeChatRows()({ messages }, none, going).flatMap((row) =>
        row.kind === 'block' ? [row.source] : [],
      );
    expect(sources([{ ...reply, text: 'One\n\nTwo' }])).toEqual([
      { message: 'm', block: 1, at: 0 },
      { message: 'm', block: 0, at: 0 },
    ]);
    expect(sources([{ ...reply, stopped: 'known' }])).toEqual([undefined]);
    expect(sources([message('m', 'system')]).filter((source) => source !== undefined)).toEqual([]);
    const task = TaskId.make('t');
    const works = new Map([[task, { ...noWork, answer: 'Being written' }]]);
    expect(sources([], { ...atWork, now: { task, since: 0 }, works })).toEqual([undefined]);
  });

  it('leave out a message that is back in the field, though the history was not read since', () => {
    const outgoing = {
      ...none,
      delivered: [message('m4', 'person')],
      returned: new Set(['m3', 'm4']),
    };
    const messages = [...history.messages, message('m3', 'person')];
    expect(told(makeChatRows()({ messages }, outgoing, { ...atRest, isReturned: true }))).toEqual([
      ...before,
      'returned returned',
    ]);
  });

  it.each([
    [{ failure: 'timeout' }, [' step 1 step', ' step 0 step']],
    [{ stopped: 'unknown' }, [' step 1 step', ' step 0 step']],
    [{ stopped: 'known' }, [' step 1 step']],
    [{}, [' step 1 step', ' done steps-note']],
  ] as const)('keep the words of a reply cut off (%o) as its last step', (how, steps) => {
    const task = TaskId.make('t1');
    const reply = { ...message('m2', 'agent'), ...how, work: { task, took: 1000 } };
    const entries = [
      { seq: 1, type: 'tool_use', tool: 'Bash' },
      { seq: 2, type: 'text', content: 'Half an ans' },
    ];
    const works = new Map([[task, { ...addEntries(noWork, entries), isWhole: true }]]);
    const rows = makeChatRows()({ messages: [reply] }, none, {
      ...atRest,
      works,
      opened: new Map([[task, true]]),
    });
    expect(told(rows).filter((row) => row.startsWith('t1 step') || row.includes('done'))).toEqual(
      steps.map((step) => `t1${step}`),
    );
  });

  it.each([
    ['a message', [], 'text of m1'],
    ['a wakeup', [{ ...message('m3', 'system', ''), form: 'wakeup' }], undefined],
  ] as const)(
    'offer to write again only what a failed reply was to, here %s',
    (_, woken, again) => {
      const failed = { ...message('m4', 'agent', ''), failure: 'timeout' };
      const asked = woken.length === 0 ? history.messages.slice(0, 1) : history.messages;
      const rows = makeChatRows()({ messages: [...asked, ...woken, failed] }, none, atRest);
      expect(rows.find(({ kind }) => kind === 'failed')).toMatchObject({ again });
    },
  );

  it('no longer say that a message was delivered once its reply is there', () => {
    const messages = [...history.messages, message('m3', 'person'), message('m4', 'agent')];
    expect(told(makeChatRows()({ messages }, none, atRest))).toEqual([
      ...before,
      'm3 earlier',
      'm4 head',
      'm4 0 block',
    ]);
  });
});
