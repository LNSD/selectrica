import type { LucideIcon } from 'lucide-react-native';
import { Archive, ArchiveRestore, Pin, PinOff, Trash } from '../../design/icons';
import type { ChatVerb } from '../../services/chat-actions';

/** The symbol of each thing done to a conversation, on a swiped row and in the menu alike. */
export const verbIcon: { readonly [V in ChatVerb]: LucideIcon } = {
  pin: Pin,
  unpin: PinOff,
  archive: Archive,
  unarchive: ArchiveRestore,
  delete: Trash,
};
