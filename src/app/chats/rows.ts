import { type Block, blocksOf } from '../../design/markdown-blocks';
import type { KeptMessage, Transcript } from '../../services/chat-transcripts';

/**
 * One row of an open conversation. A reply is a row for its head and one for each of its blocks, so that only what is near
 * the screen of a long one is laid out.
 */
export type ChatPart =
  | { readonly key: string; readonly kind: 'person' | 'head' | 'wakeup'; readonly of: KeptMessage }
  | { readonly key: string; readonly kind: 'block'; readonly block: Block }
  | { readonly key: string; readonly kind: 'files'; readonly count: number }
  | { readonly key: string; readonly kind: 'failed'; readonly reason: string }
  | { readonly key: string; readonly kind: 'no-text' };

const partsOf = (message: KeptMessage): ReadonlyArray<ChatPart> => {
  const { id, from, text, files, failure } = message;
  const ends: ReadonlyArray<ChatPart> = [
    ...(files > 0 ? [{ key: `${id} files`, kind: 'files' as const, count: files }] : []),
    ...(failure === undefined
      ? []
      : [{ key: `${id} failed`, kind: 'failed' as const, reason: failure }]),
  ];
  if (message.isWakeup) return [{ key: id, kind: 'wakeup', of: message }];
  const nothing: ReadonlyArray<ChatPart> =
    text === '' && ends.length === 0 ? [{ key: `${id} no text`, kind: 'no-text' }] : [];
  if (from === 'person') return [{ key: id, kind: 'person', of: message }, ...nothing, ...ends];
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
  return ({ messages }: Transcript): ReadonlyArray<ChatPart> => {
    const next: typeof known = new Map();
    for (const message of messages) {
      const of = JSON.stringify(message);
      const before = known.get(message.id);
      next.set(message.id, before?.of === of ? before : { of, parts: partsOf(message) });
    }
    known = next;
    return [...next.values()].flatMap(({ parts }) => parts).reverse();
  };
};
