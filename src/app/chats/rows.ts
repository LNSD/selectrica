import { Option } from 'effect';
import { type Block, blocksOf } from '../../design/markdown-blocks';
import type { Outgoing } from '../../services/chat-drafts';
import type { KeptMessage, Transcript } from '../../services/chat-transcripts';

type Delivery = 'sending' | 'delivered' | undefined;

/**
 * One row of an open conversation. A reply is a row for its head and one for each of its blocks, so that only what is near
 * the screen of a long one is laid out.
 */
export type ChatPart =
  | { readonly key: string; readonly kind: 'head' | 'wakeup'; readonly of: KeptMessage }
  | {
      readonly key: string;
      readonly kind: 'person';
      readonly of: KeptMessage;
      /** On its way, or the last thing in the conversation; undefined on any other, which the server has too. */
      readonly delivery: Delivery;
    }
  | { readonly key: 'working'; readonly kind: 'working' }
  /** That a message is back in the field, as its reply was stopped before it began. */
  | { readonly key: 'returned'; readonly kind: 'returned' }
  | { readonly key: string; readonly kind: 'stopped'; readonly isTextKnown: boolean }
  | { readonly key: string; readonly kind: 'block'; readonly block: Block }
  | { readonly key: string; readonly kind: 'files'; readonly count: number }
  | { readonly key: string; readonly kind: 'failed'; readonly reason: string }
  | { readonly key: string; readonly kind: 'no-text' };

const partsOf = (message: KeptMessage, delivery: Delivery): ReadonlyArray<ChatPart> => {
  const { id, from, text, files, failure, stopped } = message;
  const ends: ReadonlyArray<ChatPart> = [
    ...(files > 0 ? [{ key: `${id} files`, kind: 'files' as const, count: files }] : []),
    ...(failure === undefined
      ? []
      : [{ key: `${id} failed`, kind: 'failed' as const, reason: failure }]),
    ...(stopped === undefined
      ? []
      : [
          {
            key: `${id} stopped`,
            kind: 'stopped' as const,
            isTextKnown: stopped === 'known',
          },
        ]),
  ];
  if (message.isWakeup) return [{ key: id, kind: 'wakeup', of: message }];
  const nothing: ReadonlyArray<ChatPart> =
    text === '' && ends.length === 0 ? [{ key: `${id} no text`, kind: 'no-text' }] : [];
  if (from === 'person')
    return [{ key: id, kind: 'person', of: message, delivery }, ...nothing, ...ends];
  return [
    { key: id, kind: 'head', of: message },
    ...(text === '' ? [] : blocksOf(text)).map(
      (block, index): ChatPart => ({ key: `${id} ${index}`, kind: 'block', block }),
    ),
    ...nothing,
    ...ends,
  ];
};

/**
 * Makes the rows of a conversation, the last one first, as a list that opens at its end takes them. A message that has not
 * changed keeps its rows, so a refresh of a long conversation reads no reply's Markdown again.
 */
export const makeChatRows = () => {
  let known = new Map<string, { readonly of: string; readonly parts: ReadonlyArray<ChatPart> }>();
  return (
    { messages }: Pick<Transcript, 'messages'>,
    { delivered, sending, returned }: Pick<Outgoing, 'delivered' | 'sending' | 'returned'>,
    { isWorking, isReturned }: { readonly isWorking: boolean; readonly isReturned: boolean },
  ): ReadonlyArray<ChatPart> => {
    const next: typeof known = new Map();
    const add = (message: KeptMessage, delivery: Delivery) => {
      const of = JSON.stringify([message, delivery]);
      const before = known.get(message.id);
      next.set(message.id, before?.of === of ? before : { of, parts: partsOf(message, delivery) });
    };
    // The history can have a delivered message already.
    const held = new Set(messages.map(({ id }) => id));
    const all = [...messages, ...delivered.filter(({ id }) => !held.has(id))].filter(
      ({ id }) => !returned.has(id),
    );
    for (const message of all) add(message, message === all.at(-1) ? 'delivered' : undefined);
    if (Option.isSome(sending)) add(sending.value, 'sending');
    known = next;
    const last: ReadonlyArray<ChatPart> = [
      ...(isReturned ? [{ key: 'returned', kind: 'returned' } as const] : []),
      ...(isWorking ? [{ key: 'working', kind: 'working' } as const] : []),
    ];
    return [...[...next.values()].flatMap(({ parts }) => parts), ...last].reverse();
  };
};
