import { useAtomSet } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ChatId } from '../../client/chats';
import type { WorkspaceId } from '../../client/workspaces';
import { Button } from '../../design/button';
import { ChatRow, ChatRows } from '../../design/chat-row';
import { Group } from '../../design/group';
import { Icon } from '../../design/icon';
import { Archive, Chat } from '../../design/icons';
import { NavigationRow } from '../../design/rows';
import { space } from '../../design/space';
import { rowLeaveTime, type SwipeAction, SwipeRow } from '../../design/swipe-row';
import { Text } from '../../design/text';
import type { ChatVerb } from '../../services/chat-actions';
import { archivedChats, type ChatCopy, type KeptChat } from '../../services/chats';
import type { ReadyList } from '../../services/workspace-list';
import { useClock } from '../clock';
import { NothingYet } from '../launch-screen';
import { useIsCurrentPlace } from '../places/current';
import { ListNotLoaded } from '../request-state/list-not-loaded';
import { unreadableItemText } from '../request-state/messages';
import { SavedDate } from '../request-state/saved-data';
import { savedText } from '../workspace/messages';
import { ChatAvatar } from './avatar';
import { useDo } from './do';
import {
  actionName,
  actionRunningText,
  activeText,
  allArchived,
  archivedTitle,
  chatActionLabel,
  chatStateText,
  holdLabel,
  loadingChatsText,
  noArchived,
  noChats,
  notAvailable,
  notLoadedText,
  pinnedTitle,
  recentTitle,
  showMoreChats,
  unnamedAgent,
  unreadText,
  untitled,
} from './messages';
import { verbIcon } from './verb-icon';
import { reloadChats, tryChatsAgain, useAgentOf, useChatState, useChatsOf } from './view';

/** Which row lies open, one at most, held by who scrolls the list, as a scroll closes it. */
export interface OpenRow {
  readonly id: ChatId | undefined;
  readonly set: (id: ChatId | undefined) => void;
}
export const useOpenRow = (): OpenRow => {
  const [id, set] = useState<ChatId>();
  return { id, set };
};

type Which = 'active' | 'archived';

/** The conversations of the chosen workspace. The list held shows at once and loads again as the place opens. */
export const ChatsSection = ({
  workspace,
  openRow,
}: {
  readonly workspace: WorkspaceId;
  readonly openRow: OpenRow;
}) => {
  const reload = useAtomSet(reloadChats);
  const isCurrent = useIsCurrentPlace();
  useEffect(() => {
    if (isCurrent) reload();
  }, [isCurrent, reload]);
  return <Chats which="active" workspace={workspace} openRow={openRow} />;
};

/** Those of them that are archived. */
export const ArchivedSection = (props: {
  readonly workspace: WorkspaceId;
  readonly openRow: OpenRow;
}) => <Chats which="archived" {...props} />;

const Chats = ({
  which,
  workspace,
  openRow,
}: {
  readonly which: Which;
  readonly workspace: WorkspaceId;
  readonly openRow: OpenRow;
}) => {
  const { ready, stale, refused, copy, working } = useChatsOf(workspace);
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
  return (
    <Loaded
      key={workspace}
      which={which}
      ready={ready}
      copy={copy}
      stale={stale}
      working={working}
      openRow={openRow}
    />
  );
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

/**
 * What is done to the rows of the list, whichever group each is in. `leaving` are those a swipe sent away, which stay
 * drawn until they are out of sight, whatever the list says meanwhile, and `asked` what was asked of one that stays, until
 * the server answers.
 */
const useRowActions = (place: ReadyList<ChatCopy>, openRow: OpenRow) => {
  const navigation = useNavigation();
  const [leaving, setLeaving] = useState<ReadonlySet<ChatId>>(new Set());
  const run = useDo(place);
  const [asked, setAsked] = useState<ReadonlyMap<ChatId, string>>(new Map());

  const leave = async (verb: 'archive' | 'unarchive', id: ChatId) => {
    setLeaving((now) => new Set(now).add(id));
    const [ended] = await Promise.all([
      run(verb, id),
      new Promise((done) => setTimeout(done, rowLeaveTime)),
    ]);
    setLeaving((now) => new Set([...now].filter((its) => its !== id)));
    if (ended === 'working')
      navigation.navigate('ChatMenu', { conversation: id, opensAt: 'working' });
  };
  const change = async (verb: 'pin' | 'unpin', id: ChatId) => {
    setAsked((now) => new Map(now).set(id, actionRunningText[verb]));
    await run(verb, id);
    setAsked((now) => new Map([...now].filter(([its]) => its !== id)));
  };
  // By the conversation's ID alone, so a list that changed its order meanwhile changes nothing here.
  const act = (verb: ChatVerb, id: ChatId) => {
    openRow.set(undefined);
    if (leaving.has(id) || asked.has(id)) return;
    if (verb === 'archive' || verb === 'unarchive') void leave(verb, id);
    else if (verb === 'delete')
      navigation.navigate('ChatMenu', { conversation: id, opensAt: 'delete' });
    else void change(verb, id);
  };
  return { leaving, asked, act };
};

const Loaded = ({
  which,
  ready,
  copy,
  stale,
  working,
  openRow,
}: {
  readonly which: Which;
  readonly ready: ReadyList<ChatCopy>;
  readonly copy: ChatCopy;
  readonly stale: boolean;
  readonly working: ReadonlySet<ChatId>;
  readonly openRow: OpenRow;
}) => {
  const navigation = useNavigation();
  const now = useClock();
  const [most, setMost] = useState(rowsAtOnce);
  const actions = useRowActions(ready, openRow);
  const stateOf = useChatState(ready, working);
  const { unreadable, loadedAt } = copy;
  const isArchive = which === 'archived';
  const chats = copy.chats.filter(
    ({ id, isArchived }) => isArchived === isArchive || actions.leaving.has(id),
  );
  const shown = chats.slice(0, most);
  // One that left the list lies open no more, so the next tap on a row opens its conversation.
  const open = shown.some(({ id }) => id === openRow.id) ? openRow : { ...openRow, id: undefined };
  const pinned = shown.filter(({ isPinned }) => isPinned);
  const recent = shown.filter(({ isPinned }) => !isPinned);
  const hasArchived = !isArchive && archivedChats(copy).length > 0;
  const none = isArchive ? noArchived : hasArchived ? allArchived : noChats;
  const rows = {
    which,
    workspace: ready.workspace,
    now,
    openRow: open,
    actions,
    stateOf,
  };
  return (
    <View style={styles.section}>
      <SavedDate stale={stale} loadTime={savedText(loadedAt, now)} refreshing={ready.refreshing} />
      {chats.length === 0 && (isArchive || unreadable === 0) ? (
        <Centred title={none.title} body={none.body} />
      ) : null}
      {pinned.length === 0 ? null : <Rows {...rows} title={pinnedTitle} chats={pinned} />}
      {recent.length === 0 ? null : (
        <Rows {...rows} title={pinned.length === 0 ? undefined : recentTitle} chats={recent} />
      )}
      {shown.length < chats.length ? (
        <Button
          kind="secondary"
          label={showMoreChats}
          onPress={() => setMost((count) => count + rowsAtOnce)}
        />
      ) : null}
      {isArchive
        ? null
        : Array.from({ length: unreadable }, (_, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have nothing else to tell them apart
            <Text key={index}>{unreadableItemText}</Text>
          ))}
      {hasArchived ? (
        <Group>
          <NavigationRow
            lead={{ icon: Archive }}
            title={archivedTitle}
            onPress={() => navigation.navigate('ArchivedChats')}
          />
        </Group>
      ) : null}
    </View>
  );
};

/** What a swipe offers in each list, the one a long swipe does last. */
const swipes = {
  active: (chat: KeptChat) => [chat.isPinned ? 'unpin' : 'pin', 'archive'] as const,
  archived: () => ['delete', 'unarchive'] as const,
};
const verbTone: { readonly [V in ChatVerb]: SwipeAction['tone'] } = {
  pin: 'plain',
  unpin: 'plain',
  archive: 'main',
  unarchive: 'main',
  delete: 'danger',
};

const Rows = ({
  which,
  title: groupTitle,
  chats,
  workspace,
  now,
  openRow,
  actions: { leaving, asked, act },
  stateOf,
}: {
  readonly which: Which;
  readonly title: string | undefined;
  readonly chats: ReadonlyArray<KeptChat>;
  readonly workspace: WorkspaceId;
  readonly now: number;
  readonly openRow: OpenRow;
  readonly actions: ReturnType<typeof useRowActions>;
  readonly stateOf: ReturnType<typeof useChatState>;
}) => {
  const navigation = useNavigation();
  const agentOf = useAgentOf(workspace);
  return (
    <ChatRows title={groupTitle}>
      {chats.map((chat) => {
        const { id, activeAt, unread } = chat;
        const title = chat.title || untitled;
        const agent = agentOf(chat.agent);
        const action = (verb: ChatVerb): SwipeAction => ({
          icon: verbIcon[verb],
          tone: verbTone[verb],
          label: chatActionLabel[verb],
          name: actionName(chatActionLabel[verb], title),
          onPress: () => act(verb, id),
        });
        const spoken = (verb: ChatVerb) => ({
          name: verb,
          label: chatActionLabel[verb],
          onAction: () => act(verb, id),
        });
        const [aside, edge] = swipes[which](chat);
        // One put away tells only what it was about.
        const isActive = which === 'active';
        const state = isActive ? stateOf(id) : undefined;
        /** With a row open, a tap on any only closes it. */
        const unlessOpen = (then: () => void) => () =>
          openRow.id === undefined ? then() : openRow.set(undefined);
        return (
          <SwipeRow
            key={id}
            actions={[action(aside), action(edge)]}
            isOpen={openRow.id === id}
            onOpen={() => openRow.set(id)}
            onClose={() => openRow.set(undefined)}
            isLeaving={leaving.has(id)}
          >
            <ChatRow
              picture={<ChatAvatar agent={agent} size="tile" />}
              title={title}
              who={agent?.name ?? unnamedAgent}
              state={state && { mark: state, words: chatStateText[state] }}
              when={
                asked.get(id) ?? (activeAt === undefined ? undefined : activeText(activeAt, now))
              }
              unread={
                isActive && unread > 0 ? { number: unread, words: unreadText(unread) } : undefined
              }
              onPress={unlessOpen(() => navigation.navigate('Conversation', { conversation: id }))}
              hold={{
                label: holdLabel,
                onHold: unlessOpen(() => navigation.navigate('ChatMenu', { conversation: id })),
              }}
              actions={[
                spoken(aside),
                ...(isActive
                  ? [
                      {
                        name: 'rename',
                        label: chatActionLabel.rename,
                        onAction: () => navigation.navigate('RenameChat', { conversation: id }),
                      },
                    ]
                  : []),
                spoken(edge),
              ]}
            />
          </SwipeRow>
        );
      })}
    </ChatRows>
  );
};

const styles = StyleSheet.create({
  section: { gap: space[4] },
  centred: { marginTop: space[12], alignItems: 'center', gap: space[1] },
  centredText: { textAlign: 'center' },
});
