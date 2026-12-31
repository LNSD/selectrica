import type { ComponentType } from 'react';
import type { Destination } from '../../services/action-notices';
import { sendName } from '../../services/chat-drafts';
import { startName } from '../../services/new-chat';
import { ChatSubject, NewChatSubject } from '../chats/notice-subject';

type Routes = ReactNavigation.RootParamList;
const to = <Screen extends keyof Routes>(screen: Screen, params: Routes[Screen]): Destination => ({
  screen,
  params,
});

/** What the notice of a failed action needs of the feature it is of. */
interface ActionKind {
  /** Where what was entered is, for an action that can fail before any screen showed it. */
  readonly home: (target: string) => Destination;
  /** Names what it was done to, so that two notices of one kind can be told apart. It draws nothing without a name. */
  readonly Subject: ComponentType<{ readonly target: string }>;
}

/** Every action that posts a notice, by its name. */
export const actionKinds = new Map<string, ActionKind>([
  [
    sendName,
    { home: (target) => to('Conversation', { conversation: target }), Subject: ChatSubject },
  ],
  [startName, { home: () => to('NewChat', undefined), Subject: NewChatSubject }],
]);
