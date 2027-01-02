import { useAtomSet } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ChatId } from '../../client/chats';
import type { WorkspaceId } from '../../client/workspaces';
import { Button } from '../../design/button';
import { ChatRow, ChatRows } from '../../design/chat-row';
import { FoldHeading, FoldMore } from '../../design/fold';
import { Icon } from '../../design/icon';
import { Chat } from '../../design/icons';
import { space } from '../../design/space';
import { rowLeaveTime, type SwipeAction, SwipeRow } from '../../design/swipe-row';
import { Text } from '../../design/text';
import type { ChatVerb } from '../../services/chat-actions';
import type { ChatCopy, KeptChat } from '../../services/chats';
import type { ReadyList } from '../../services/workspace-list';
import { useClock } from '../clock';
import { NothingYet } from '../launch-screen';
import { useIsCurrentPlace } from '../places/current';
import { ListNotLoaded } from '../request-state/list-not-loaded';
import { unreadableItemText } from '../request-state/messages';
import { SavedDate } from '../request-state/saved-data';
import { savedText } from '../workspace/messages';
import { PagePart } from '../workspace/page';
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
  noChats,
  notAvailable,
  notLoadedText,
  pinnedTitle,
  recentTitle,
  showMoreArchived,
  showMoreChats,
  unnamedAgent,
  unreadText,
  untitled,
} from './messages';
import { verbIcon } from './verb-icon';
import { reloadChats, tryChatsAgain, useAgentOf, useChatState, useChatsOf } from './view';

/** The two kinds of row, which offer different things: an active conversation is never deleted from the list. */
type Which = 'active' | 'archived';

interface RowAt {
  readonly id: ChatId;
  readonly which: Which;
}
/**
 * Which row lies open, one at most, held by who scrolls the list, as a scroll closes it. One that became the other kind
 * since lies open no more, as it would show other actions under the finger.
 */
export interface OpenRow {
  readonly row: RowAt | undefined;
  readonly set: (row: RowAt | undefined) => void;
}
export const useOpenRow = (): OpenRow => {
  const [row, set] = useState<RowAt>();
  return { row, set };
};

/** Where the list is asked to open. Each time it is asked is an object of its own. */
export type OpenAtArchived = {
  readonly at?: 'archived';
};

/** Whether the archived conversations show, and what asked for them last. They are folded away each time the app starts. */
export interface Fold {
  readonly isOpen: boolean;
  readonly toggle: () => void;
  readonly opensHere: object | undefined;
}
export const useFold = (openAt: OpenAtArchived | undefined): Fold => {
  const asked = openAt?.at === 'archived' ? openAt : undefined;
  const [isOpen, setIsOpen] = useState(asked !== undefined);
  useEffect(() => {
    if (asked !== undefined) setIsOpen(true);
  }, [asked]);
  return { isOpen, toggle: () => setIsOpen((was) => !was), opensHere: asked };
};

/** The conversations of the chosen workspace. The list held shows at once and loads again as the place opens. */
export const ChatsSection = ({
  workspace,
  openRow,
  fold,
}: {
  readonly workspace: WorkspaceId;
  readonly openRow: OpenRow;
  readonly fold: Fold;
}) => {
  const reload = useAtomSet(reloadChats);
  const isCurrent = useIsCurrentPlace();
  useEffect(() => {
    if (isCurrent) reload();
  }, [isCurrent, reload]);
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
      ready={ready}
      copy={copy}
      stale={stale}
      working={working}
      openRow={openRow}
      fold={fold}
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
/** The same of the archived ones. */
const archivedAtOnce = 10;

/**
 * What is done to the rows of the list, whichever group each is in. `leaving` are those a swipe sent away, which stay
 * drawn as the kind they were until they are out of sight, whatever the list says meanwhile, and `asked` what was asked
 * of one that stays, until the server answers.
 */
const useRowActions = (place: ReadyList<ChatCopy>, openRow: OpenRow) => {
  const navigation = useNavigation();
  const [leaving, setLeaving] = useState<ReadonlyMap<ChatId, Which>>(new Map());
  const run = useDo(place);
  const [asked, setAsked] = useState<ReadonlyMap<ChatId, string>>(new Map());

  const leave = async (verb: 'archive' | 'unarchive', id: ChatId) => {
    const from = verb === 'archive' ? 'active' : 'archived';
    setLeaving((now) => new Map(now).set(id, from));
    const [ended] = await Promise.all([
      run(verb, id),
      new Promise((done) => setTimeout(done, rowLeaveTime)),
    ]);
    setLeaving((now) => new Map([...now].filter(([its]) => its !== id)));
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
  ready,
  copy,
  stale,
  working,
  openRow,
  fold,
}: {
  readonly ready: ReadyList<ChatCopy>;
  readonly copy: ChatCopy;
  readonly stale: boolean;
  readonly working: ReadonlySet<ChatId>;
  readonly openRow: OpenRow;
  readonly fold: Fold;
}) => {
  const now = useClock();
  const [most, setMost] = useState(rowsAtOnce);
  const [mostArchived, setMostArchived] = useState(archivedAtOnce);
  const actions = useRowActions(ready, openRow);
  const stateOf = useChatState(ready, working);
  const { unreadable, loadedAt } = copy;
  const those = (which: Which) =>
    copy.chats.filter(
      ({ id, isArchived }) =>
        (actions.leaving.get(id) ?? (isArchived ? 'archived' : 'active')) === which,
    );
  const chats = those('active');
  const archived = those('archived');
  const shown = chats.slice(0, most);
  const shownArchived = fold.isOpen ? archived.slice(0, mostArchived) : [];
  // One that left its part of the list lies open no more, so the next tap on a row opens its conversation.
  const drawn = openRow.row?.which === 'archived' ? shownArchived : shown;
  const open = drawn.some(({ id }) => id === openRow.row?.id)
    ? openRow
    : { ...openRow, row: undefined };
  const pinned = shown.filter(({ isPinned }) => isPinned);
  const recent = shown.filter(({ isPinned }) => !isPinned);
  const none = archived.length > 0 ? allArchived : noChats;
  const rows = {
    workspace: ready.workspace,
    now,
    openRow: open,
    actions,
    stateOf,
  };
  return (
    <View style={styles.section}>
      <SavedDate stale={stale} loadTime={savedText(loadedAt, now)} refreshing={ready.refreshing} />
      {chats.length === 0 && unreadable === 0 ? (
        <Centred title={none.title} body={none.body} />
      ) : null}
      {pinned.length === 0 ? null : (
        <Rows {...rows} which="active" title={pinnedTitle} chats={pinned} />
      )}
      {recent.length === 0 ? null : (
        <Rows
          {...rows}
          which="active"
          title={pinned.length === 0 ? undefined : recentTitle}
          chats={recent}
        />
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
      {archived.length === 0 ? null : (
        <View>
          {/* Here only while the fold is open, so that the page goes to it once the rows under it have their place. */}
          {fold.isOpen ? <PagePart opensHere={fold.opensHere} /> : null}
          <FoldHeading
            title={archivedTitle}
            count={archived.length}
            isOpen={fold.isOpen}
            onPress={() => {
              openRow.set(undefined);
              fold.toggle();
            }}
          />
          {fold.isOpen ? (
            <>
              <Rows {...rows} which="archived" title={undefined} chats={shownArchived} />
              {shownArchived.length < archived.length ? (
                <FoldMore
                  label={showMoreArchived(
                    Math.min(archivedAtOnce, archived.length - shownArchived.length),
                  )}
                  onPress={() => setMostArchived((count) => count + archivedAtOnce)}
                />
              ) : null}
            </>
          ) : null}
        </View>
      )}
    </View>
  );
};

/** What a swipe offers on each kind of row, the one a long swipe does last. */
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
          openRow.row === undefined ? then() : openRow.set(undefined);
        return (
          <SwipeRow
            key={id}
            actions={[action(aside), action(edge)]}
            isOpen={openRow.row?.id === id}
            onOpen={() => openRow.set({ id, which })}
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
