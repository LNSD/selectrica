import { useAtomValue } from '@effect/atom-react';
import { useIsFocused } from '@react-navigation/native';
import { Data, Effect, Option, Stream } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';
import { useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';
import type { AccountId } from '../../client/account';
import type { AgentId } from '../../client/agents';
import type { ChatId } from '../../client/chats';
import { LiveConnection } from '../../client/live';
import type { WorkspaceId } from '../../client/workspaces';
import type { Links } from '../../design/markdown';
import { appRuntime } from '../../runtime/runtime';
import { openChat } from '../../services/chat-page';
import { ChatList } from '../../services/chats';
import type { Place, PlaceId } from '../../services/workspace-list';
import { useAgentsOf } from '../agents/view';
import { makeListHook } from '../request-state/list-view';
import { isRefused } from '../request-state/refusal';

const useChatList = makeListHook(
  appRuntime.atom(Stream.unwrap(Effect.map(ChatList, ({ view }) => view))),
);

/** The conversations of the workspace a screen names, and whether the server refuses them to this person. */
export const useChatsOf = (workspace: WorkspaceId | undefined) => {
  const { ready, savedCopy } = useChatList(workspace);
  return {
    ready,
    /** Whether the copy may be out of date, before what the connection says. */
    stale: savedCopy || ready?.restored === true,
    refused: ready !== undefined && isRefused(ready.failure),
    copy: ready === undefined ? undefined : Option.getOrUndefined(ready.copy),
  };
};

/** The agent a conversation is with, undefined while the phone does not know it. */
export const useAgentOf = (workspace: WorkspaceId) => {
  const { ready } = useAgentsOf(workspace);
  const agents = Option.getOrUndefined(ready?.copy ?? Option.none())?.agents;
  return (id: AgentId | undefined) => agents?.find((agent) => agent.id === id);
};

/** What the place does by itself as it opens. */
export const reloadChats = appRuntime.fn(() => Effect.flatMap(ChatList, ({ refresh }) => refresh));
/** The same because the person asks, which also dials at once when live updates are waiting to reconnect. */
const loadAsked = Effect.gen(function* () {
  yield* (yield* LiveConnection).reconnectNow;
  return yield* (yield* ChatList).refresh;
});
export const tryChatsAgain = appRuntime.fn(() => loadAsked);
/** The person's pull, apart from the others so that the indicator turns for it alone. */
export const pullChats = appRuntime.fn(() => loadAsked);

/** Which conversation, and where: equal by value, so a re-render reads the same one and another place never does. */
class Of extends Data.Class<{
  readonly environment: Place['owner']['environment'];
  readonly account: AccountId;
  readonly workspace: WorkspaceId;
  readonly generation: number;
  readonly id: ChatId;
}> {}

// Read while a screen shows it. Leaving it unread stops its requests, so no late reply has a page to reach.
const opened = Atom.family(({ environment, account, workspace, generation, id }: Of) =>
  appRuntime.atom(
    Stream.unwrap(openChat({ owner: { environment, account }, workspace, generation }, id)),
  ),
);

/** The messages of a conversation, undefined until the phone was asked for those it holds. */
export const useOpenChat = ({ owner, workspace, generation }: PlaceId, id: ChatId) => {
  const { environment, account } = owner;
  const result = useAtomValue(opened(new Of({ environment, account, workspace, generation, id })));
  return AsyncResult.isSuccess(result) ? result.value : undefined;
};

/** Whether the person has this screen before them: nothing over it, and the app in front. */
export const useIsBeforePerson = () => {
  const isFocused = useIsFocused();
  const [isActive, setIsActive] = useState(() => AppState.currentState !== 'background');
  useEffect(() => {
    const change = AppState.addEventListener('change', (state) => setIsActive(state === 'active'));
    return () => change.remove();
  }, []);
  return isFocused && isActive;
};

/** The links of a reply: a web address opens in the phone's browser, and any other stays as written. */
export const webLinks: Links = {
  isLink: (address) => /^https?:\/\/[^\s/]/i.test(address),
  onPress: (address) => void Linking.openURL(address),
};
