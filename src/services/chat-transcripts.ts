import { Context, Effect, Layer, Option, Ref, Stream } from 'effect';
import { type ChatCursor, type ChatId, type ChatMessage, stoppedContent } from '../client/chats';
import type { FileId, MessageFile } from '../client/files';
import type { ImageSize } from '../client/image-size';
import type { Part } from '../client/paging';
import type { TaskId } from '../client/tasks';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import { timeOf } from './autopilots';
import type { AccountOwner } from './environment/environments';
import { WorkspaceChoice } from './workspace';
import { type PlaceId, placeKey } from './workspace-list';

/** An image the app can draw. */
export interface KeptImage {
  readonly id: FileId;
  /** Undefined when the server does not say, as for an older upload. */
  readonly size: ImageSize | undefined;
  /** Whether the server has a smaller copy of it, which is what a message shows. */
  readonly hasSmaller: boolean;
}

/** A file of a message. */
export interface KeptFile {
  readonly id: FileId;
  /** Empty when the server gave none. */
  readonly name: string;
  /** Undefined for a file that is no image the app draws. */
  readonly image: KeptImage | undefined;
}

/** A message as a conversation shows it, held in memory alone. */
export interface KeptMessage {
  readonly id: string;
  /** Who wrote it; `system` for what neither did, or whose writer this app does not know. */
  readonly from: 'person' | 'agent' | 'system';
  /**
   * What it is: a `wakeup` only says that something set the agent to work, whose text the server keeps back; `no-reply`
   * stands for work that ended with no answer. `unknown` is a kind this app does not know, whose text may not be all there
   * is to it.
   */
  readonly form: 'message' | 'wakeup' | 'no-reply' | 'unknown';
  /** Why the reply it stands for failed, one word of the server's; undefined when none did. */
  readonly failure: string | undefined;
  /** That it stands for a stopped reply, and whether what the agent had written by then is known. */
  readonly stopped: 'known' | 'unknown' | undefined;
  /**
   * Empty when nothing was written, and for a reply that failed, whose text is the raw one of an error. Of a stopped reply,
   * what the agent had written.
   */
  readonly text: string;
  readonly at: number | undefined;
  /** The files that came with it, in the server's order. */
  readonly files: ReadonlyArray<KeptFile | UnreadableItem>;
  /** The work it is the reply of, and how long that took in milliseconds; undefined on any other message. */
  readonly work?: { readonly task: TaskId; readonly took: number | undefined } | undefined;
  /** What the server suggests the person writes next. */
  readonly followUps?: ReadonlyArray<FollowUp>;
}

/** A short name for a message the person may send, and that message. */
export interface FollowUp {
  readonly label: string;
  readonly prompt: string;
}

/** What is loaded of one conversation: its newest messages, from the oldest to the newest, with none left out between. */
export interface Transcript {
  readonly messages: ReadonlyArray<KeptMessage>;
  /** Whether an entry among them could not be read. */
  readonly hasUnreadable: boolean;
  /** Where the messages before these start; none when these are all. */
  readonly earlier: Option.Option<ChatCursor>;
  /** When the newest ones loaded. */
  readonly loadedAt: number;
}

/** One part of a conversation as the server sent it. */
export type SentPart = Part<ChatMessage | UnreadableItem, ChatCursor>;

/** The kinds whose text is what was written. */
const plainKinds: ReadonlyArray<string> = ['message', 'onboarding_opening'];

/** What agents had written in the replies that may have been stopped, by the ID of their work. */
export type Written = ReadonlyMap<TaskId, string>;

/** The work whose text tells what a message is, for one that reads as the server's mark of a stopped reply. */
export const workToRead = (message: ChatMessage) =>
  message.role === 'assistant' &&
  message.content?.trim() === stoppedContent &&
  !message.failure_reason
    ? (message.task_id ?? undefined)
    : undefined;

const stopOf = (message: ChatMessage, written: Written) => {
  const work = workToRead(message);
  if (work === undefined) return undefined;
  const text = written.get(work);
  if (text === undefined) return { stopped: 'unknown', text: '' } as const;
  // An agent can end a reply of its own with that word.
  return text.endsWith(stoppedContent) ? undefined : ({ stopped: 'known', text } as const);
};

const formOf = ({ message_kind }: ChatMessage): KeptMessage['form'] => {
  if (message_kind === 'wakeup') return 'wakeup';
  if (message_kind === 'no_response') return 'no-reply';
  return message_kind && !plainKinds.includes(message_kind) ? 'unknown' : 'message';
};

/**
 * The kinds of image the phone draws. An SVG is none: it is a program more than a picture, and the phone has nothing to draw
 * one with.
 */
const drawnTypes = /^image\/(?:png|jpeg|gif|webp)\s*(?:;|$)/i;

/** Whether the app draws a file of this media type, which are the images a person can send as well. */
export const isDrawn = (type: string) => drawnTypes.test(type);

export const keepFile = (file: typeof MessageFile.Type): KeptFile => {
  const { id, filename, content_type, width, height, thumbnail_url } = file;
  return {
    id,
    name: filename?.trim() ?? '',
    image: isDrawn(content_type ?? '')
      ? {
          id,
          size: width && height && width > 0 && height > 0 ? { width, height } : undefined,
          hasSmaller: Boolean(thumbnail_url),
        }
      : undefined,
  };
};

const keep = (message: ChatMessage, written: Written): KeptMessage => {
  const form = formOf(message);
  const stop = stopOf(message, written);
  const { failure_reason, role, task_id } = message;
  const hasNoText = Boolean(failure_reason) || form === 'no-reply';
  return {
    id: message.id,
    from:
      form === 'wakeup' || (role !== 'user' && role !== 'assistant')
        ? 'system'
        : role === 'user'
          ? 'person'
          : 'agent',
    form,
    failure: failure_reason || undefined,
    stopped: stop?.stopped,
    text: stop?.text ?? (hasNoText ? '' : (message.content?.trim() ?? '')),
    at: timeOf(message.created_at),
    files: (message.attachments ?? []).map((file) => (isUnreadable(file) ? file : keepFile(file))),
    work:
      role === 'assistant' && task_id
        ? { task: task_id, took: message.elapsed_ms ?? undefined }
        : undefined,
    followUps: (message.quick_actions ?? []).flatMap((entry) =>
      isUnreadable(entry) || entry.label.trim() === '' || entry.prompt.trim() === ''
        ? []
        : [{ label: entry.label.trim(), prompt: entry.prompt }],
    ),
  };
};

/** The messages of a part, each once, but those `held` already has. */
const readable = ({ items }: SentPart, written: Written, held: ReadonlyArray<KeptMessage> = []) => {
  const known = new Set(held.map(({ id }) => id));
  const messages = new Map(
    items.flatMap((item) => (isUnreadable(item) ? [] : [[item.id, keep(item, written)] as const])),
  );
  return [...messages.values()].filter(({ id }) => !known.has(id));
};

/**
 * What is held once the newest part loaded again. The messages held before it stay in front of it when the two meet. When
 * more came meanwhile than one part holds, they do not, and only the new part is left, so none is missing unseen.
 */
export const withNewest = (
  held: Option.Option<Transcript>,
  part: SentPart,
  loadedAt: number,
  written: Written = new Map(),
): Transcript => {
  const messages = readable(part, written);
  const newest: Transcript = {
    messages,
    hasUnreadable: part.items.some(isUnreadable),
    earlier: part.next,
    loadedAt,
  };
  const oldest = messages[0];
  // With none before it, the part is the whole conversation.
  if (Option.isNone(held) || Option.isNone(part.next) || oldest === undefined) return newest;
  const meetsAt = held.value.messages.findIndex(({ id }) => id === oldest.id);
  if (meetsAt === -1) return newest;
  const isNew = new Set(messages.map(({ id }) => id));
  return {
    messages: [
      ...held.value.messages.slice(0, meetsAt).filter(({ id }) => !isNew.has(id)),
      ...messages,
    ],
    hasUnreadable: held.value.hasUnreadable || newest.hasUnreadable,
    earlier: held.value.earlier,
    loadedAt,
  };
};

/** What is held once the part before `from` loaded; nothing changes when the held messages no longer start there. */
export const withEarlier = (
  held: Transcript,
  from: ChatCursor,
  part: SentPart,
  written: Written = new Map(),
): Transcript =>
  Option.exists(held.earlier, ({ id }) => id === from.id)
    ? {
        ...held,
        messages: [...readable(part, written, held.messages), ...held.messages],
        hasUnreadable: held.hasUnreadable || part.items.some(isUnreadable),
        earlier: part.next,
      }
    : held;

/** How many conversations are held at most, the last ones kept. */
export const transcriptsHeld = 20;

export class ChatTranscripts extends Context.Service<
  ChatTranscripts,
  {
    /** What was loaded of a conversation since the app started. */
    readonly held: (place: PlaceId, id: ChatId) => Effect.Effect<Option.Option<Transcript>>;
    /** Holds it, unless its account is no longer the one shown. */
    readonly keep: (place: PlaceId, id: ChatId, transcript: Transcript) => Effect.Effect<void>;
    readonly forget: (place: PlaceId, id: ChatId) => Effect.Effect<void>;
  }
>()('chats/ChatTranscripts') {}

/** Whose a conversation is, to drop what is held of it when another account is shown. */
export const accountKey = ({ environment, account }: AccountOwner) => `${environment}/${account}`;
const keyOf = (place: PlaceId, id: ChatId) => `${placeKey(place)}/${id}`;

interface Held {
  /** Whose conversations these are; none while no account is shown. */
  readonly account: string | undefined;
  /** The last kept at the end. */
  readonly transcripts: ReadonlyMap<string, Transcript>;
}

/**
 * The messages loaded, so that a conversation opened again without a connection can still be read. They are the person's
 * own words and are never stored: they go with the app, and when another account or none is shown.
 */
export const layer = Layer.effect(
  ChatTranscripts,
  Effect.gen(function* () {
    const choice = yield* WorkspaceChoice;
    const state = yield* Ref.make<Held>({ account: undefined, transcripts: new Map() });
    yield* Effect.forkScoped(
      Stream.runForEach(choice.view, (view) => {
        const account = view.status === 'ready' ? accountKey(view.owner) : undefined;
        return Ref.update(state, (now) =>
          now.account === account ? now : { account, transcripts: new Map() },
        );
      }),
    );
    return ChatTranscripts.of({
      held: (place, id) =>
        Effect.map(Ref.get(state), ({ transcripts }) =>
          Option.fromUndefinedOr(transcripts.get(keyOf(place, id))),
        ),
      keep: (place, id, transcript) =>
        Ref.update(state, (now) => {
          if (now.account !== accountKey(place.owner)) return now;
          const key = keyOf(place, id);
          const others = [...now.transcripts].filter(([its]) => its !== key);
          return {
            ...now,
            transcripts: new Map([...others.slice(1 - transcriptsHeld), [key, transcript]]),
          };
        }),
      forget: (place, id) =>
        Ref.update(state, (now) => ({
          ...now,
          transcripts: new Map([...now.transcripts].filter(([its]) => its !== keyOf(place, id))),
        })),
    });
  }),
);
