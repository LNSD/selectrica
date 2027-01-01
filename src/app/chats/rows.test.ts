/** @module-tag unit */
import { Option } from 'effect';
import { describe, expect, it } from 'vitest';
import { FileId } from '../../client/files';
import { TaskId } from '../../client/tasks';
import { addEntries, noWork } from '../../services/chat-steps';
import type { KeptFile, KeptMessage } from '../../services/chat-transcripts';
import { type ChatPart, type Going, makeChatRows, repliesAfter } from './rows';

const imageId = '00000000-0000-4000-8000-0000000000f1';

const message = (id: string, from: KeptMessage['from'], text = `text of ${id}`): KeptMessage => ({
  id,
  from,
  form: 'message',
  failure: undefined,
  stopped: undefined,
  text,
  at: 0,
  files: [],
});
const history = { messages: [message('m1', 'person'), message('m2', 'agent')] };
const none = {
  delivered: [],
  sending: Option.none(),
  sentAfter: undefined,
  isSteering: false,
  waiting: [],
  steered: new Set<string>(),
  takeOuts: new Map(),
  returned: new Set<string>(),
  imageNotConfirmed: new Set<string>(),
};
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
  serverUrl: 'https://multica.test',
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

  it.each([
    ['is not there yet', [], true],
    ['is there', [message('m3', 'person', 'Go on')], false],
    ['is there with its reply', [message('m3', 'person', 'Go on'), message('m4', 'agent')], false],
    ['has other words from elsewhere', [message('m3', 'person', 'Stop')], true],
  ] as const)('show a message on its way once when one in the history %s', (_, added, shows) => {
    // The same words were sent before, and the space around them is not in the history.
    const earlier = [message('m0', 'person', 'Go on'), ...history.messages];
    const outgoing = {
      ...none,
      sending: Option.some(message('attempt', 'person', ' Go on\n')),
      sentAfter: new Set(earlier.map(({ id }) => id)),
    };
    const rows = told(makeChatRows()({ messages: [...earlier, ...added] }, outgoing, atRest));
    expect(rows.includes('attempt sending')).toBe(shows);
    // Earlier messages loaded meanwhile are not it either.
    const more = [message('m-1', 'person', 'Go on'), ...earlier, ...added];
    const grown = told(makeChatRows()({ messages: more }, outgoing, atRest));
    expect(grown.includes('attempt sending')).toBe(shows);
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

  it('say that an image was not sent with a message, unless the history has it', () => {
    const sent = { ...message('m3', 'person'), files: [] };
    const outgoing = { ...none, delivered: [sent], imageNotConfirmed: new Set(['m3']) };
    const note = [...before, 'm3 delivered', 'm3 image not sent image-not-sent'];
    const rowsOf = makeChatRows();
    expect(told(rowsOf(history, outgoing, atRest))).toEqual(note);
    expect(told(rowsOf({ messages: [...history.messages, sent] }, outgoing, atRest))).toEqual(note);

    const image = { id: FileId.make(imageId), size: undefined, hasSmaller: false };
    const whole = { ...sent, files: [{ id: image.id, name: 'plan.png', image }] };
    expect(told(rowsOf({ messages: [...history.messages, whole] }, outgoing, atRest))).toEqual([
      ...before,
      'm3 delivered',
      `m3 file ${imageId} image`,
    ]);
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
    expect(sources([], { ...atWork, now: { task, since: 0, canSteer: false }, works })).toEqual([
      undefined,
    ]);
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

describe('the files of a message', () => {
  const [one, two] = [
    FileId.make('0b9f4a52-7c1e-4d38-9a60-1f2e3d4c5b6a'),
    FileId.make('5d2c8e10-3f4b-4a79-8c21-9e8d7c6b5a40'),
  ];
  const at = (id: string) => `/api/attachments/${id}/download`;
  const picture = (id: FileId): KeptFile => ({
    id,
    name: `${id.slice(0, 4)}.png`,
    image: { id, size: { width: 300, height: 200 }, hasSmaller: false },
  });
  const rowsOf = (message: KeptMessage) =>
    [...makeChatRows()({ messages: [message] }, none, atRest)].reverse();
  /** What each row but the head shows. */
  const shown = (message: KeptMessage) =>
    rowsOf(message).flatMap((row) => {
      if (row.kind === 'block') return [`words ${'text' in row.block ? row.block.text : ''}`];
      if (row.kind === 'person') return [`person ${row.of.text}`];
      if (row.kind === 'image') return [`image ${row.image.id}`];
      return row.kind === 'file' ? [`file ${row.name}`] : [];
    });

  it('stand in the text where a reply names them, and once', () => {
    const reply = {
      ...message('m', 'agent', `Before ![shot](${at(one)}) after.`),
      files: [picture(one), picture(two)],
    };
    expect(shown(reply)).toEqual(['words Before', `image ${one}`, 'words after.', `image ${two}`]);
  });

  it('name one that is no image once too, where the reply names it', () => {
    const reply = {
      ...message('m', 'agent', `See ![report](${at(one)}) first.`),
      files: [{ id: one, name: 'report.pdf', image: undefined }],
    };
    expect(shown(reply)).toEqual(['words See', 'file report.pdf', 'words first.']);
  });

  it('are found by the full address of the server too, and are links on any other host', () => {
    const text = `![a](https://multica.test${at(one)})\n\n![b](https://elsewhere.test${at(two)})`;
    expect(shown(message('m', 'agent', text))).toEqual([
      `image ${one}`,
      `words [b](<https://elsewhere.test${at(two)}>)`,
    ]);
  });

  it('leave the key of a block to its first words, so that a quote finds it', () => {
    const rows = rowsOf(message('m', 'agent', `![shot](${at(one)}) after.\n\nThen.`));
    expect(rows.map(({ key }) => key)).toEqual(['m', 'm 0 image 0', 'm 0', 'm 1']);
  });

  it('stand under the words of a person, which no longer name them', () => {
    const sent = {
      ...message('m', 'person', `Look at this\n\n![shot](${at(one)})`),
      files: [picture(one), { id: two, name: 'times.csv', image: undefined }],
    };
    expect(shown(sent)).toEqual(['person Look at this', `image ${one}`, 'file times.csv']);
  });
});

describe('the replies yet to be reached', () => {
  const messages = [
    ...history.messages,
    message('m3', 'agent'),
    message('m4', 'person'),
    message('m5', 'agent'),
  ];
  it.each([
    ['m2', ['m3', 'm5']],
    ['m3', ['m5']],
    ['m5', []],
    [undefined, ['m2', 'm3', 'm5']],
    ['one no longer held', ['m2', 'm3', 'm5']],
  ])('after %s are %o', (reached, expected) => {
    expect(repliesAfter(messages, reached)).toEqual(expected);
  });
});
