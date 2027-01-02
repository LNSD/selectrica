import { useAtomSet } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { type ReactNode, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ChatId } from '../../client/chats';
import type { WorkspaceId } from '../../client/workspaces';
import { Button } from '../../design/button';
import { ChatRow, ChatRows, type Found } from '../../design/chat-row';
import { RemovablePill } from '../../design/choice-pill';
import { FoldHeading, FoldMore } from '../../design/fold';
import { Icon } from '../../design/icon';
import { Chat } from '../../design/icons';
import { space } from '../../design/space';
import { rowLeaveTime, type SwipeAction, SwipeRow } from '../../design/swipe-row';
import { Text } from '../../design/text';
import type { ChatVerb } from '../../services/chat-actions';
import type { ChatCopy, KeptChat } from '../../services/chats';
import type { ReadyList } from '../../services/workspace-list';
import { useAgentPicture } from '../agents/avatar';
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
import { useChatFilter, useSetChatFilter } from './filter-state';
import {
  actionName,
  actionRunningText,
  activeText,
  allArchived,
  archivedTitle,
  chatActionLabel,
  chatStateText,
  clearFiltersLabel,
  hiddenText,
  holdLabel,
  loadingChatsText,
  noChats,
  noneLeftTitle,
  notAvailable,
  notLoadedText,
  pinnedTitle,
  recentTitle,
  removeFilterName,
  showMoreArchived,
  showMoreChats,
  unnamedAgent,
  unreadLabel,
  unreadText,
  untitled,
} from './messages';
import { isOn, passes } from './narrowing';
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

/** In place of a list: a title and what it means, with the conversations' own symbol, and what to do about it. */
export const Centred = ({
  title,
  body,
  children,
}: {
  readonly title: string;
  readonly body: string | undefined;
  readonly children?: ReactNode;
}) => (
  <View style={styles.centred}>
    <Icon icon={Chat} size={24} color="textSecondary" />
    <Text variant="headline" style={styles.centredText}>
      {title}
    </Text>
    {body === undefined ? null : (
      <Text variant="subhead" color="textSecondary" style={styles.centredText}>
        {body}
      </Text>
    )}
    {children === undefined ? null : <View style={styles.under}>{children}</View>}
  </View>
);

/** How many rows are drawn at first, and how many more each time: the server lists every conversation at once. */
export const rowsAtOnce = 50;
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

/**
 * What draws rows of the list, here and in a search of it: the two kinds of conversation apart, by what was done to each
 * as well as by what the list says, and what every group of rows takes.
 */
export const useListRows = ({
  ready,
  copy,
  working,
  openRow,
}: {
  readonly ready: ReadyList<ChatCopy>;
  readonly copy: ChatCopy;
  readonly working: ReadonlySet<ChatId>;
  readonly openRow: OpenRow;
}) => {
  const now = useClock();
  const actions = useRowActions(ready, openRow);
  const stateOf = useChatState(ready, working);
  return {
    now,
    isLeaving: (id: ChatId) => actions.leaving.has(id),
    those: (which: Which) =>
      copy.chats.filter(
        ({ id, isArchived }) =>
          (actions.leaving.get(id) ?? (isArchived ? 'archived' : 'active')) === which,
      ),
    rowsOf: (shown: { readonly [W in Which]: ReadonlyArray<KeptChat> }) => {
      const { row } = openRow;
      // One that left its part of the list lies open no more, so the next tap on a row opens its conversation.
      const isShown = row !== undefined && shown[row.which].some(({ id }) => id === row.id);
      return {
        workspace: ready.workspace,
        now,
        openRow: isShown ? openRow : { ...openRow, row: undefined },
        actions,
        stateOf,
      };
    },
  };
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
  const [most, setMost] = useState(rowsAtOnce);
  const [mostArchived, setMostArchived] = useState(archivedAtOnce);
  const { now, isLeaving, those, rowsOf } = useListRows({ ready, copy, working, openRow });
  const { loadedAt } = copy;
  const filter = useChatFilter(ready);
  const isNarrowed = isOn(filter);
  // One sent away by a swipe stays until it is out of sight.
  const isLeft = (chat: KeptChat) => isLeaving(chat.id) || passes(filter)(chat);
  const allActive = those('active');
  const chats = allActive.filter(isLeft);
  const archived = those('archived').filter(isLeft);
  // What cannot be read cannot be told to pass either, so it is hidden with the others.
  const unreadable = isNarrowed ? 0 : copy.unreadable;
  const hidden = isNarrowed ? allActive.length + copy.unreadable - chats.length : 0;
  const shown = chats.slice(0, most);
  const shownArchived = fold.isOpen ? archived.slice(0, mostArchived) : [];
  const pinned = shown.filter(({ isPinned }) => isPinned);
  const recent = shown.filter(({ isPinned }) => !isPinned);
  const none = archived.length > 0 ? allArchived : noChats;
  const rows = rowsOf({ active: shown, archived: shownArchived });
  return (
    <View style={styles.section}>
      <SavedDate stale={stale} loadTime={savedText(loadedAt, now)} refreshing={ready.refreshing} />
      {isNarrowed ? <Filters place={ready} /> : null}
      {chats.length === 0 && unreadable === 0 && !isNarrowed ? (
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
      {isNarrowed && (hidden > 0 || chats.length === 0) ? (
        <Hidden place={ready} count={hidden} isAll={chats.length === 0} />
      ) : null}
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

/** What the list is narrowed to, each of which a tap takes away. */
const Filters = ({ place }: { readonly place: ReadyList<ChatCopy> }) => {
  const filter = useChatFilter(place);
  const { filterBy } = useSetChatFilter();
  const agent = useAgentOf(place.workspace)(filter.agent);
  const pictureOf = useAgentPicture();
  const name = agent?.name ?? unnamedAgent;
  return (
    <View style={styles.filters}>
      {filter.onlyUnread ? (
        <RemovablePill
          label={unreadLabel}
          name={removeFilterName(unreadLabel)}
          onRemove={() => filterBy(place, { ...filter, onlyUnread: false })}
        />
      ) : null}
      {filter.agent === undefined ? null : (
        <RemovablePill
          label={name}
          name={removeFilterName(name)}
          agent={pictureOf(agent)}
          onRemove={() => filterBy(place, { ...filter, agent: undefined })}
        />
      )}
    </View>
  );
};

/** Under what a filter leaves: how many others it hides, or that it hides `isAll`, and the way back to them. */
const Hidden = ({
  place,
  count,
  isAll,
}: {
  readonly place: ReadyList<ChatCopy>;
  readonly count: number;
  readonly isAll: boolean;
}) => {
  const { onlyUnread, agent } = useChatFilter(place);
  const { clear } = useSetChatFilter();
  const agentOf = useAgentOf(place.workspace);
  const who = agent === undefined ? undefined : (agentOf(agent)?.name ?? unnamedAgent);
  const body = count === 0 ? undefined : hiddenText(count);
  const back = <Button kind="secondary" label={clearFiltersLabel} onPress={clear} />;
  return isAll ? (
    <Centred title={noneLeftTitle(onlyUnread, who)} body={body}>
      {back}
    </Centred>
  ) : (
    <View style={styles.hidden}>
      <Text variant="subhead" color="textSecondary" style={styles.centredText}>
        {body}
      </Text>
      {/* As wide as its words, as a button is as wide as what holds it. */}
      <View>{back}</View>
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

export const Rows = ({
  which,
  title: groupTitle,
  chats,
  workspace,
  now,
  openRow,
  actions: { leaving, asked, act },
  stateOf,
  found,
}: {
  readonly which: Which;
  readonly title: string | undefined;
  readonly chats: ReadonlyArray<KeptChat>;
  readonly workspace: WorkspaceId;
  readonly now: number;
  readonly openRow: OpenRow;
  readonly actions: ReturnType<typeof useRowActions>;
  readonly stateOf: ReturnType<typeof useChatState>;
  /** Where a search found its words in each. */
  readonly found?: ReadonlyMap<ChatId, Found>;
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
              found={found?.get(id)}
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
  under: { marginTop: space[3] },
  hidden: { alignItems: 'center', gap: space[3] },
  // The targets of the pills keep their lines apart, and bring space of their own.
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: space[2],
    marginVertical: -space[2],
  },
});
