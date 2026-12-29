import { useAtomSet } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { WorkspaceId } from '../../client/workspaces';
import { Button } from '../../design/button';
import { ChatRow } from '../../design/chat-row';
import { Group } from '../../design/group';
import { Icon } from '../../design/icon';
import { Chat } from '../../design/icons';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import type { ChatCopy } from '../../services/chats';
import type { ReadyList } from '../../services/workspace-list';
import { useClock } from '../clock';
import { NothingYet } from '../launch-screen';
import { useIsCurrentPlace } from '../places/current';
import { ListNotLoaded } from '../request-state/list-not-loaded';
import { unreadableItemText } from '../request-state/messages';
import { SavedDate } from '../request-state/saved-data';
import { savedText } from '../workspace/messages';
import { ChatAvatar } from './avatar';
import {
  activeText,
  loadingChatsText,
  noChats,
  notAvailable,
  notLoadedText,
  showMoreChats,
  unnamedAgent,
  unreadText,
  untitled,
} from './messages';
import { reloadChats, tryChatsAgain, useAgentOf, useChatsOf } from './view';

/** The conversations of the chosen workspace. The list held shows at once and loads again as the place opens. */
export const ChatsSection = ({ workspace }: { readonly workspace: WorkspaceId }) => {
  const { ready, stale, refused, copy } = useChatsOf(workspace);
  const reload = useAtomSet(reloadChats);
  const isCurrent = useIsCurrentPlace();
  useEffect(() => {
    if (isCurrent) reload();
  }, [isCurrent, reload]);

  if (ready === undefined) return <NothingYet />;
  if (refused) return <Centred title={notAvailable.title} body={notAvailable.body} />;
  if (copy === undefined)
    return (
      <ListNotLoaded
        of={ready}
        tryAgain={tryChatsAgain}
        loadingText={loadingChatsText}
        notLoadedText={notLoadedText}
      />
    );
  return <Loaded key={workspace} ready={ready} copy={copy} stale={stale} />;
};

/** In place of a list: a title and what it means, with the conversations' own symbol. */
const Centred = ({ title, body }: { readonly title: string; readonly body: string }) => (
  <View style={styles.centred}>
    <Icon icon={Chat} size={24} color="textSecondary" />
    <Text variant="headline" style={styles.centredText}>
      {title}
    </Text>
    <Text variant="subhead" color="textSecondary" style={styles.centredText}>
      {body}
    </Text>
  </View>
);

/** How many rows are drawn at first, and how many more each time: the server lists every conversation at once. */
const rowsAtOnce = 50;

const Loaded = ({
  ready,
  copy: { chats, unreadable, loadedAt },
  stale,
}: {
  readonly ready: ReadyList<ChatCopy>;
  readonly copy: ChatCopy;
  readonly stale: boolean;
}) => {
  const navigation = useNavigation();
  const now = useClock();
  const agentOf = useAgentOf(ready.workspace);
  const [most, setMost] = useState(rowsAtOnce);
  const shown = chats.slice(0, most);
  const dated = (
    <SavedDate stale={stale} loadTime={savedText(loadedAt, now)} refreshing={ready.refreshing} />
  );
  if (chats.length === 0 && unreadable === 0)
    return (
      <View style={styles.section}>
        {dated}
        <Centred title={noChats.title} body={noChats.body} />
      </View>
    );
  return (
    <View style={styles.section}>
      {dated}
      {shown.length === 0 ? null : (
        <Group>
          {shown.map(({ id, title, agent: agentId, activeAt, unread }, index) => {
            const agent = agentOf(agentId);
            return (
              <ChatRow
                key={id}
                avatar={<ChatAvatar agent={agent} size="row" />}
                title={title || untitled}
                who={agent?.name ?? unnamedAgent}
                when={activeAt === undefined ? undefined : activeText(activeAt, now)}
                unread={unread > 0 ? { number: unread, words: unreadText(unread) } : undefined}
                last={index === shown.length - 1}
                onPress={() => navigation.navigate('Conversation', { conversation: id })}
              />
            );
          })}
        </Group>
      )}
      {shown.length < chats.length ? (
        <Button
          kind="secondary"
          label={showMoreChats}
          onPress={() => setMost((count) => count + rowsAtOnce)}
        />
      ) : null}
      {Array.from({ length: unreadable }, (_, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have nothing else to tell them apart
        <Text key={index}>{unreadableItemText}</Text>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  section: { gap: space[4] },
  centred: { marginTop: space[12], alignItems: 'center', gap: space[1] },
  centredText: { textAlign: 'center' },
});
