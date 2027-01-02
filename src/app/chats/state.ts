import type { WorkspaceId } from '../../client/workspaces';
import type { TileState } from '../../design/menu-tile';
import { activeChats } from '../../services/chats';
import { useChatFilter } from './filter-state';
import { chatsText, narrowedText, noChats, notAvailable, unreadText } from './messages';
import { isOn, passes } from './narrowing';
import { useChatsOf } from './view';

/** How many replies wait to be read in the conversations the list shows. It asks for nothing of its own. */
export const useUnreadReplies = (workspace: WorkspaceId) => {
  const { refused, copy } = useChatsOf(workspace);
  if (refused || copy === undefined) return 0;
  return activeChats(copy).reduce((sum, { unread }) => sum + unread, 0);
};

/**
 * The conversations in one line, what is unread first, unknown until they have loaded. Of a narrowed list it says how many
 * of them show.
 */
export const useChatsState = (workspace: WorkspaceId): TileState => {
  const { ready, refused, copy } = useChatsOf(workspace);
  const filter = useChatFilter(ready);
  const unread = useUnreadReplies(workspace);
  if (refused) return { parts: [notAvailable.tile] };
  if (copy === undefined) return 'unknown';
  const total = activeChats(copy).length + copy.unreadable;
  if (total === 0) return { parts: [noChats.title] };
  if (isOn(filter))
    return { parts: [narrowedText(activeChats(copy).filter(passes(filter)).length, total)] };
  return { parts: unread > 0 ? [unreadText(unread), chatsText(total)] : [chatsText(total)] };
};
