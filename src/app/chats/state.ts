import type { WorkspaceId } from '../../client/workspaces';
import type { TileState } from '../../design/menu-tile';
import { activeChats } from '../../services/chats';
import { chatsText, noChats, notAvailable, unreadText } from './messages';
import { useChatsOf } from './view';

/** How many replies wait to be read in the conversations the list shows. It asks for nothing of its own. */
export const useUnreadReplies = (workspace: WorkspaceId) => {
  const { refused, copy } = useChatsOf(workspace);
  if (refused || copy === undefined) return 0;
  return activeChats(copy).reduce((sum, { unread }) => sum + unread, 0);
};

/** The conversations in one line, what is unread first, unknown until they have loaded. */
export const useChatsState = (workspace: WorkspaceId): TileState => {
  const { refused, copy } = useChatsOf(workspace);
  const unread = useUnreadReplies(workspace);
  if (refused) return { parts: [notAvailable.tile] };
  if (copy === undefined) return 'unknown';
  const total = activeChats(copy).length + copy.unreadable;
  if (total === 0) return { parts: [noChats.title] };
  return { parts: unread > 0 ? [unreadText(unread), chatsText(total)] : [chatsText(total)] };
};
