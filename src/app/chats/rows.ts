import { Option } from 'effect';
import { type FileId, fileAt } from '../../client/files';
import type { TaskId } from '../../client/tasks';
import { isUnreadable } from '../../client/tolerant';
import { type Block, blocksOf } from '../../design/markdown-blocks';
import { aroundImages } from '../../design/markdown-images';
import type { Outgoing, TakeOut, TakingOut } from '../../services/chat-drafts';
import type { WorkNow } from '../../services/chat-page';
import type { Source } from '../../services/chat-quotes';
import { type HeldWork, noWork, type Step, type Works } from '../../services/chat-steps';
import type {
  FollowUp,
  KeptFile,
  KeptImage,
  KeptMessage,
  Transcript,
} from '../../services/chat-transcripts';

/** The key of the row for a block of a reply. */
export const rowOf = (message: string, block: number) => `${message} ${block}`;

type Delivery = 'sending' | 'delivered' | 'waiting' | undefined;

/**
 * One row of an open conversation. A reply is a row for its head and one for each of its steps and blocks, so that only what
 * is near the screen of a long one is laid out.
 */
export type ChatPart =
  | {
      readonly key: string;
      readonly kind: 'head';
      readonly from: 'agent' | 'system';
      /** Undefined for a reply that is not there yet. */
      readonly at: number | undefined;
    }
  | { readonly key: string; readonly kind: 'wakeup'; readonly at: number | undefined }
  | {
      readonly key: string;
      readonly kind: 'person';
      readonly of: KeptMessage;
      /** On its way, waiting for its turn, or the last thing in the conversation; undefined on any other, which the server has too. */
      readonly delivery: Delivery;
    }
  /** Under a message that waits: what can be done to it, and what became of that. */
  | {
      readonly key: string;
      readonly kind: 'waits';
      readonly message: string;
      /** Whether the phone knows its turn, without which nothing can be asked of it. */
      readonly isKnown: boolean;
      readonly takeOut: TakeOut | undefined;
      /** Whether it was to go into a reply that did not take it. */
      readonly isLateSteer: boolean;
    }
  /** That the agent took a message up before it was taken out. */
  | { readonly key: string; readonly kind: 'too-late'; readonly to: TakingOut }
  /** That a message is back in the field, as its reply was stopped before it began. */
  | { readonly key: 'returned'; readonly kind: 'returned' }
  | { readonly key: string; readonly kind: 'stopped'; readonly isTextKnown: boolean }
  | WorkPart
  | {
      readonly key: string;
      readonly kind: 'block';
      readonly block: Block;
      /** Whether it is all written. */
      readonly isWhole: boolean;
      /** Where a passage of it is from; undefined where none can be quoted, as only finished replies of agents can. */
      readonly source: Source | undefined;
    }
  | {
      readonly key: string;
      readonly kind: 'image';
      readonly image: KeptImage;
      /** What it is called, empty when nothing says. */
      readonly name: string;
      readonly from: KeptMessage['from'];
    }
  /** A file that is no image the app draws, by its name. */
  | {
      readonly key: string;
      readonly kind: 'file';
      readonly id: FileId;
      readonly name: string;
      readonly from: KeptMessage['from'];
    }
  /** The files of which the app could read nothing. */
  | { readonly key: string; readonly kind: 'files'; readonly count: number }
  | {
      readonly key: string;
      readonly kind: 'failed';
      readonly reason: string;
      /** The message the reply was to, when it is the last one and has words to write again. */
      readonly again: string | undefined;
    }
  | {
      readonly key: string;
      /** `image-not-sent` stands for the image of a person's message that the server took without it. */
      readonly kind: 'no-text' | 'no-reply' | 'unknown-kind' | 'image-not-sent';
    }
  | {
      readonly key: string;
      readonly kind: 'follow-ups';
      readonly followUps: ReadonlyArray<FollowUp>;
    };

/** What tells of the work of a reply. `task` is undefined while the server has not said which it is. */
type WorkPart =
  | {
      readonly key: string;
      readonly kind: 'work';
      readonly state: 'working' | 'worked' | 'stopped';
      /** What it does now. */
      readonly step: Step | undefined;
      /** When it began, for work whose time still runs. */
      readonly since: number | undefined;
      readonly took: number | undefined;
      /** What opens and closes its steps; undefined while there are none. */
      readonly toggles: { readonly key: string; readonly isOpen: boolean } | undefined;
      /** The task whose steps are read as the person opens the list; undefined for those that come by themselves. */
      readonly reads: TaskId | undefined;
    }
  | {
      readonly key: string;
      readonly kind: 'earlier-steps';
      readonly count: number;
      /** What brings them back. */
      readonly toggle: string;
    }
  | {
      readonly key: string;
      readonly kind: 'step';
      readonly step: Step;
      readonly isCurrent: boolean;
      /** Whether more can still come back of it. */
      readonly isOver: boolean;
      readonly isOpen: boolean;
    }
  | {
      readonly key: string;
      readonly kind: 'steps-note';
      readonly note: 'done' | 'private' | 'loading' | 'none';
    }
  | { readonly key: string; readonly kind: 'steps-failed'; readonly task: TaskId };

/** What the person opened (true) and closed (false), by the key of what they tapped. */
export type Opened = ReadonlyMap<string, boolean>;

/** How many of the last steps show before the person asks for those before them. */
const stepsShown = 3;

interface Listed {
  readonly task: TaskId;
  readonly held: HeldWork;
  readonly phase: 'working' | 'worked' | 'failed' | 'stopped';
  /** Whether it ended in words that stand nowhere else. */
  readonly losesWords: boolean;
  readonly opened: Opened;
}

/** The steps of a list, the last of them the words that a reply ended in and that stand nowhere else. */
const stepsOf = ({ held: { steps, answer }, losesWords }: Listed): ReadonlyArray<Step> =>
  answer === '' || !losesWords
    ? steps
    : [...steps, { key: wordsCutOff, isHidden: false, kind: 'words', text: answer }];
/** A key that no entry has, as those count from 1. */
const wordsCutOff = 0;

const stepParts = (listed: Listed): ReadonlyArray<ChatPart> => {
  const { task, held, phase, opened } = listed;
  const steps = stepsOf(listed);
  const all = `${task} earlier`;
  const hidden = opened.get(all) === true ? 0 : Math.max(0, steps.length - stepsShown);
  const isWorking = phase === 'working';
  const isRead = isWorking || held.isWhole;
  const note = (of: 'done' | 'private' | 'loading' | 'none'): ChatPart => ({
    key: `${task} ${of}`,
    kind: 'steps-note',
    note: of,
  });
  return [
    ...(hidden === 0
      ? []
      : [{ key: all, kind: 'earlier-steps' as const, count: hidden, toggle: all }]),
    ...steps.slice(hidden).map((step, at): ChatPart => {
      const key = `${task} step ${step.key}`;
      return {
        key,
        kind: 'step',
        step,
        isCurrent: isWorking && held.answer === '' && hidden + at === steps.length - 1,
        isOver: !isWorking,
        isOpen: opened.get(key) === true,
      };
    }),
    ...(held.failed && !isRead
      ? [{ key: `${task} failed`, kind: 'steps-failed' as const, task }]
      : isRead
        ? []
        : [note('loading')]),
    ...(isRead && !isWorking && steps.length === 0 ? [note('none')] : []),
    ...(isRead && phase === 'worked' && steps.length > 0 ? [note('done')] : []),
    ...(steps.some(({ isHidden }) => isHidden) ? [note('private')] : []),
  ];
};

/** The work of a reply that is there. Its steps are read once the person opens them. */
const workParts = (message: KeptMessage, works: Works, opened: Opened): ReadonlyArray<ChatPart> => {
  const { work, form, failure, stopped } = message;
  if (work === undefined || form === 'unknown') return [];
  const { task, took } = work;
  const held = works.get(task) ?? noWork;
  const phase = failure !== undefined ? 'failed' : stopped !== undefined ? 'stopped' : 'worked';
  const isOpen = opened.get(task) === true;
  const losesWords = failure !== undefined || stopped === 'unknown';
  return [
    {
      key: `${task} work`,
      kind: 'work',
      state: phase === 'worked' ? 'worked' : 'stopped',
      step: undefined,
      since: undefined,
      took,
      toggles: { key: task, isOpen },
      reads: task,
    },
    ...(isOpen ? stepParts({ task, held, phase, losesWords, opened }) : []),
  ];
};

/** The reply being written. Its steps are open until its answer starts, unless the person says otherwise. */
const nowParts = (now: WorkNow | undefined, works: Works, opened: Opened) => {
  const head: ChatPart = { key: 'working head', kind: 'head', from: 'agent', at: undefined };
  const task = now?.task;
  const held = (task && works.get(task)) ?? noWork;
  const answers = held.answer !== '';
  // Two keys, so that a list opened again while the agent works still closes as the answer starts.
  const key = answers ? `${task} answers` : `${task} works`;
  const isOpen = opened.get(key) ?? !answers;
  const took =
    answers && held.answeredAt !== undefined && now?.since !== undefined
      ? held.answeredAt - now.since
      : undefined;
  const line: ChatPart = {
    key: 'working',
    kind: 'work',
    state: answers ? 'worked' : 'working',
    step: answers ? undefined : held.steps.at(-1),
    since: answers ? undefined : now?.since,
    took,
    toggles: held.steps.length === 0 ? undefined : { key, isOpen },
    reads: undefined,
  };
  return [
    head,
    line,
    ...(task !== undefined && isOpen
      ? stepParts({ task, held, phase: 'working', losesWords: false, opened })
      : []),
    ...(answers ? blocksOf(held.answer) : []).map(
      (block, index): ChatPart => ({
        key: `${task} answer ${index}`,
        kind: 'block',
        block,
        isWhole: false,
        source: undefined,
      }),
    ),
  ];
};

/** The row of a file of a message. */
const filePart = (
  key: string,
  { id, name, image }: KeptFile,
  from: KeptMessage['from'],
): ChatPart =>
  image === undefined
    ? { key, kind: 'file', id, name, from }
    : { key, kind: 'image', image, name, from };

/**
 * The file an image in a text of `message` shows, from the address it is written with: undefined when that is not one of the
 * server's files, and nothing is ever loaded for it then.
 */
const readsFilesOf =
  ({ files }: KeptMessage, serverUrl: string | undefined) =>
  (address: string, alt: string): KeptFile | undefined => {
    const id = Option.getOrUndefined(fileAt(serverUrl, address));
    if (id === undefined) return undefined;
    const file = files.find((its): its is KeptFile => !isUnreadable(its) && its.id === id);
    // One of another message, of which only this is known.
    return file ?? { id, name: alt, image: { id, size: undefined, hasSmaller: false } };
  };

/**
 * A block of a reply as rows, each image of the server's in its place between the words around it. The first words keep the
 * key of the block, which a quote of it names.
 */
const blockParts = (
  block: Block,
  key: string,
  { from, fileOf }: { readonly from: KeptMessage['from']; readonly fileOf: FileOf },
  source: Source | undefined,
): ReadonlyArray<ChatPart> => {
  const whole = { kind: 'block', isWhole: true, source } as const;
  if (block.kind !== 'paragraph' && block.kind !== 'item' && block.kind !== 'heading')
    return [{ ...whole, key, block }];
  let words = 0;
  return aroundImages(block.text, fileOf).map((piece, index): ChatPart => {
    if (piece.kind === 'image') return filePart(`${key} image ${index}`, piece.of, from);
    const isFirst = words === 0;
    words += 1;
    return {
      ...whole,
      key: isFirst ? key : `${key} words ${index}`,
      block: {
        ...block,
        text: piece.text,
        ...(block.kind === 'item' && !isFirst && { marker: '' }),
      },
    };
  });
};
type FileOf = ReturnType<typeof readsFilesOf>;

/** What a message says, without its head and its work. `placed` are the files that stand in its text already. */
const saidParts = (
  message: KeptMessage,
  again: string | undefined,
  placed: ReadonlySet<string>,
): ReadonlyArray<ChatPart> => {
  const { id, from, text, files, failure, form, stopped } = message;
  const readable = new Map(
    files.flatMap((file) => (isUnreadable(file) || placed.has(file.id) ? [] : [[file.id, file]])),
  );
  const unreadable = files.filter(isUnreadable).length;
  const ends: ReadonlyArray<ChatPart> = [
    ...[...readable.values()].map((file) => filePart(`${id} file ${file.id}`, file, from)),
    ...(unreadable > 0 ? [{ key: `${id} files`, kind: 'files' as const, count: unreadable }] : []),
    ...(failure === undefined
      ? []
      : [{ key: `${id} failed`, kind: 'failed' as const, reason: failure, again }]),
    ...(form === 'unknown' ? [{ key: `${id} unknown`, kind: 'unknown-kind' as const }] : []),
    ...(failure === undefined && form === 'no-reply' ? [{ key: `${id} ${form}`, kind: form }] : []),
    ...(stopped === undefined
      ? []
      : [{ key: `${id} stopped`, kind: 'stopped' as const, isTextKnown: stopped === 'known' }]),
  ];
  return text === '' && ends.length === 0 ? [{ key: `${id} no text`, kind: 'no-text' }] : ends;
};

interface MessageParts {
  /** Its head, or the whole of a person's message. */
  readonly first: ReadonlyArray<ChatPart>;
  readonly said: ReadonlyArray<ChatPart>;
}

const isQuotable = ({ from, form, failure, stopped }: KeptMessage) =>
  from === 'agent' && form === 'message' && failure === undefined && stopped === undefined;

/** A person's message with the images of its text under it, with its other files, as the text is shown as they wrote it. */
const withImagesUnder = (message: KeptMessage, fileOf: FileOf): KeptMessage => {
  const pieces = aroundImages(message.text, fileOf, { asWritten: true });
  const images = new Map(
    pieces.flatMap((piece) => (piece.kind === 'image' ? [[piece.of.id, piece.of]] : [])),
  );
  if (images.size === 0) return message;
  const text = pieces.flatMap((piece) => (piece.kind === 'text' ? [piece.text] : [])).join('\n');
  const listed = new Set(message.files.flatMap((file) => (isUnreadable(file) ? [] : [file.id])));
  const added = [...images.values()].filter(({ id }) => !listed.has(id));
  return { ...message, text, files: [...message.files, ...added] };
};

const partsOf = (
  message: KeptMessage,
  delivery: Delivery,
  again: string | undefined,
  serverUrl: string | undefined,
): MessageParts => {
  const { id, from, text, at } = message;
  if (message.form === 'wakeup') return { first: [{ key: id, kind: 'wakeup', at }], said: [] };
  const fileOf = readsFilesOf(message, serverUrl);
  if (from === 'person') {
    const shown = withImagesUnder(message, fileOf);
    return {
      first: [{ key: id, kind: 'person', of: shown, delivery }],
      said: saidParts(shown, again, new Set()),
    };
  }
  const blocks = (text === '' ? [] : blocksOf(text)).flatMap((block, index) =>
    blockParts(
      block,
      rowOf(id, index),
      { from, fileOf },
      isQuotable(message)
        ? { message: id, block: index, ...(at !== undefined && { at }) }
        : undefined,
    ),
  );
  const placed = new Set(
    blocks.flatMap((part) => {
      if (part.kind === 'image') return [part.image.id];
      return part.kind === 'file' ? [part.id] : [];
    }),
  );
  return {
    first: [{ key: id, kind: 'head', from, at }],
    said: [...blocks, ...saidParts(message, again, placed)],
  };
};

/**
 * Whether the history has the message on its way already, as the server can take one long before it answers the send. It is
 * the person's with the same words, after all that was there before it went out: no ID tells, as the server gives the one it
 * was sent under nowhere (upstream `server/internal/handler/chat.go`, read at Multica v0.15.0 `2e230d5e` and v0.19.2).
 */
const hasTaken = (
  messages: ReadonlyArray<KeptMessage>,
  { sending, sentAfter, waiting }: Pick<Outgoing, 'sending' | 'sentAfter' | 'waiting'>,
) => {
  if (Option.isNone(sending) || sentAfter === undefined) return false;
  const { text } = sending.value;
  // It can be among those that wait as well.
  return [
    ...messages.slice(messages.findLastIndex(({ id }) => sentAfter.has(id)) + 1),
    ...waiting.filter(({ id }) => !sentAfter.has(id)),
  ].some((its) => its.from === 'person' && its.text.trim() === text.trim());
};

/**
 * The replies among the messages after `reached`, from the oldest: all of them when that is not among them. Each is named
 * by its message, which is also the key of the row of its head.
 */
export const repliesAfter = (
  messages: ReadonlyArray<KeptMessage>,
  reached: string | undefined,
): ReadonlyArray<string> =>
  messages
    .slice(messages.findIndex(({ id }) => id === reached) + 1)
    .flatMap(({ id, from }) => (from === 'agent' ? [id] : []));

/** What the rows are made of beside the messages. */
export interface Going {
  readonly isWorking: boolean;
  /** Whether the field holds a message that came back as its reply was stopped. */
  readonly isReturned: boolean;
  /** Which work that is, once the server has said. */
  readonly now: WorkNow | undefined;
  readonly works: Works;
  readonly opened: Opened;
  /** The server the conversation is on, which tells its files from what is elsewhere; undefined while that is not read. */
  readonly serverUrl: string | undefined;
}

/**
 * Makes the rows of a conversation, the last one first, as a list that opens at its end takes them. A message that has not
 * changed keeps its rows, so a refresh of a long conversation reads no reply's Markdown again.
 */
export const makeChatRows = () => {
  let known = new Map<string, { readonly of: string; readonly parts: MessageParts }>();
  return (
    { messages }: Pick<Transcript, 'messages'>,
    {
      delivered,
      sending,
      sentAfter,
      isSteering,
      waiting,
      steered,
      takeOuts,
      returned,
      imageNotConfirmed,
    }: Omit<Outgoing, 'sends' | 'stop' | 'requestsEnded'>,
    { isWorking, isReturned, now, works, opened, serverUrl }: Going,
  ): ReadonlyArray<ChatPart> => {
    const next: typeof known = new Map();
    const rows: Array<ChatPart> = [];
    const add = (message: KeptMessage, delivery: Delivery, again?: string) => {
      const of = JSON.stringify([message, delivery, again, serverUrl]);
      const before = known.get(message.id);
      const parts = before?.of === of ? before.parts : partsOf(message, delivery, again, serverUrl);
      next.set(message.id, { of, parts });
      rows.push(...parts.first, ...workParts(message, works, opened), ...parts.said);
      if (imageNotConfirmed.has(message.id) && message.files.length === 0)
        rows.push({ key: `${message.id} image not sent`, kind: 'image-not-sent' });
      const takeOut = takeOuts.get(message.id);
      if (delivery === 'waiting')
        rows.push({
          key: `${message.id} waits`,
          kind: 'waits',
          message: message.id,
          isKnown: waiting.some(({ id, task }) => id === message.id && task !== undefined),
          takeOut,
          isLateSteer: steered.has(message.id),
        });
      else if (takeOut?.state.status === 'too-late')
        rows.push({ key: `${message.id} too late`, kind: 'too-late', to: takeOut.to });
    };
    // The history can have a delivered message already.
    const held = new Set(messages.map(({ id }) => id));
    const left = waiting.filter(({ id }) => !held.has(id) && !returned.has(id));
    const isLeft = new Set(left.map(({ id }) => id));
    const all = [
      ...messages,
      ...delivered.filter(({ id }) => !held.has(id) && !isLeft.has(id)),
    ].filter(({ id }) => !returned.has(id));
    const last = all.at(-1);
    const isAtRest = !isWorking && Option.isNone(sending);
    // What set the agent to work on the last reply: a message of the person, or a wakeup, which holds nothing to send again.
    const cause = all.slice(0, -1).findLast(({ from }) => from !== 'agent');
    const asked = cause?.from === 'person' ? cause.text : undefined;
    for (const message of all)
      if (message === last) add(message, 'delivered', isAtRest ? asked || undefined : undefined);
      else add(message, undefined);
    const isShown = Option.isSome(sending) && !hasTaken(all, { sending, sentAfter, waiting: left });
    const isToWait = isWorking && !isSteering;
    if (isShown && !isToWait) add(sending.value, 'sending');
    if (isReturned) rows.push({ key: 'returned', kind: 'returned' });
    if (isWorking) rows.push(...nowParts(now, works, opened));
    // Under the reply that runs, as the agent takes them up after it.
    for (const message of left) add(message, 'waiting');
    if (isShown && isToWait) add(sending.value, 'sending');
    known = next;
    const followUps = last?.from === 'agent' && isAtRest ? (last.followUps ?? []) : [];
    if (followUps.length > 0)
      rows.push({ key: `${last?.id} follow-ups`, kind: 'follow-ups', followUps });
    return rows.reverse();
  };
};
