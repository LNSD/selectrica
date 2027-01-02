import type { AgentId } from '../../client/agents';
import type { KeptChat } from '../../services/chats';

// What narrows the list of conversations: a filter, and the words of a search. Pure, apart from the screens, so each can
// be checked without one.

export interface ChatFilter {
  readonly onlyUnread: boolean;
  /** Undefined for any agent. */
  readonly agent: AgentId | undefined;
}

export const noFilter: ChatFilter = { onlyUnread: false, agent: undefined };

export const isOn = ({ onlyUnread, agent }: ChatFilter) => onlyUnread || agent !== undefined;

/** Whether the list shows a conversation under the filter. An archived one waits on nobody, so it is never unread. */
export const passes =
  ({ onlyUnread, agent }: ChatFilter) =>
  (chat: Pick<KeptChat, 'agent' | 'isArchived' | 'unread'>) =>
    (!onlyUnread || (!chat.isArchived && chat.unread > 0)) &&
    (agent === undefined || chat.agent === agent);

const accents = /[\u0300-\u036f]/g;
/** A text as a search compares it, whatever its case and accents. */
const plain = (text: string) => text.normalize('NFD').replace(accents, '').toLowerCase();

/** The words a search looks for, as they are compared: empty when nothing was asked. */
export const soughtIn = (typed: string) => plain(typed).trim();

/**
 * Where `sought`, which `soughtIn` made, first is in a text: from its first letter up to but not with its last. The places
 * are those of the text as it was written, where a letter and its accent can be one character or two.
 */
export const findIn = (text: string, sought: string): readonly [number, number] | undefined => {
  if (sought === '') return undefined;
  let compared = '';
  // For each character compared, where the one it was made from begins and ends.
  const begins: Array<number> = [];
  const ends: Array<number> = [];
  let at = 0;
  for (const character of text) {
    const made = plain(character);
    const end = at + character.length;
    // An accent written by itself belongs to the letter before it.
    if (made === '' && ends.length > 0) ends[ends.length - 1] = end;
    for (let unit = 0; unit < made.length; unit++) {
      begins.push(at);
      ends.push(end);
    }
    compared += made;
    at = end;
  }
  const first = compared.indexOf(sought);
  const begin = begins[first];
  const end = ends[first + sought.length - 1];
  return begin === undefined || end === undefined ? undefined : [begin, end];
};
