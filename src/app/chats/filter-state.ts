import { useAtomSet, useAtomValue } from '@effect/atom-react';
import * as Option from 'effect/Option';
import * as Atom from 'effect/reactivity/Atom';
import { useCallback } from 'react';
import type { ChatCopy } from '../../services/chats';
import type { PlaceId, ReadyList } from '../../services/workspace-list';
import { type ChatFilter, noFilter } from './narrowing';

/** Whose list a filter is for: one of another account or workspace names agents this one does not have. */
type Whose = Pick<PlaceId, 'owner' | 'workspace'>;
const keyOf = ({ owner: { environment, account }, workspace }: Whose) =>
  [environment, account, workspace].join('/');

// Held by the app that runs and stored nowhere, so a start shows the whole list.
const chosen = Atom.keepAlive(
  Atom.make<{ readonly of: string; readonly filter: ChatFilter } | undefined>(undefined),
);

/** What the list of a place is narrowed to. With no conversation in it there is nothing to narrow, whatever was chosen. */
export const useChatFilter = (place: ReadyList<ChatCopy> | undefined) => {
  const held = useAtomValue(chosen);
  if (place === undefined || held?.of !== keyOf(place)) return noFilter;
  const hasChats = Option.exists(place.copy, ({ chats }) => chats.length > 0);
  return hasChats ? held.filter : noFilter;
};

export const useSetChatFilter = () => {
  const set = useAtomSet(chosen);
  return {
    filterBy: (place: Whose, filter: ChatFilter) => set({ of: keyOf(place), filter }),
    clear: useCallback(() => set(undefined), [set]),
  };
};
