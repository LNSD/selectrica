import type { ReactNode } from 'react';
import { Text } from '../../design/text';
import type { PlaceId } from '../../services/workspace-list';
import { useAgentsOf } from '../agents/view';
import { useChosen } from '../workspace/page';
import { withAgentText } from './messages';
import { useNewChat } from './new-chat-view';
import { useAgentOf, useChatsOf } from './view';

// What a notice of a message or a chat that failed is about. It is told only in the workspace it is of.

/** The conversation by its title, else by its agent. */
export const ChatSubject = ({ target }: { readonly target: string }) => (
  <InPlace>{(place) => <Chat place={place} id={target} />}</InPlace>
);

/** The chat about to be started, by its agent. */
export const NewChatSubject = () => <InPlace>{(place) => <Unstarted place={place} />}</InPlace>;

const InPlace = ({ children }: { readonly children: (place: PlaceId) => ReactNode }) => {
  const { ready } = useAgentsOf(useChosen().chosen?.id);
  return ready === undefined ? null : children(ready);
};

const Chat = ({ place, id }: { readonly place: PlaceId; readonly id: string }) => {
  const chat = useChatsOf(place.workspace).copy?.chats.find((its) => its.id === id);
  const agent = useAgentOf(place.workspace)(chat?.agent);
  return <Subject text={chat?.title || (agent && withAgentText(agent.name))} />;
};

const Unstarted = ({ place }: { readonly place: PlaceId }) => {
  const agent = useAgentOf(place.workspace)(useNewChat(place).unstarted?.agent);
  return <Subject text={agent && withAgentText(agent.name)} />;
};

const Subject = ({ text }: { readonly text: string | undefined }) =>
  text === undefined ? null : (
    <Text variant="subhead" color="textSecondary" numberOfLines={2}>
      {text}
    </Text>
  );
