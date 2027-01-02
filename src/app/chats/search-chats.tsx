import { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ChatId } from '../../client/chats';
import type { WorkspaceId } from '../../client/workspaces';
import { Button } from '../../design/button';
import type { Found } from '../../design/chat-row';
import { BackButton } from '../../design/icon-button';
import { SearchField } from '../../design/search-field';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import type { ChatCopy, KeptChat } from '../../services/chats';
import type { ReadyList } from '../../services/workspace-list';
import { useClose } from '../close';
import { NothingYet } from '../launch-screen';
import { Replace } from '../replace';
import { ScreenScroll } from '../screen-scroll';
import { SignedIn } from '../signed-in';
import { useChosen } from '../workspace/page';
import {
  archivedTitle,
  clearSearchLabel,
  noneFoundTitle,
  resultsText,
  searchLabel,
  searchScopeText,
  showMoreChats,
  unnamedAgent,
  untitled,
} from './messages';
import { findIn, soughtIn } from './narrowing';
import { Centred, type OpenRow, Rows, rowsAtOnce, useListRows, useOpenRow } from './parts';
import { useAgentOf, useChatsOf } from './view';

/**
 * Finds a conversation by its title or its agent in the list the phone holds, whatever that list is narrowed to, and asks
 * the server for nothing. It lies over the list, which Back and Clear return to where it was left.
 */
export default function SearchChats() {
  return <SignedIn>{() => <InChosen />}</SignedIn>;
}

const InChosen = () => {
  const { view, chosen } = useChosen();
  if (view === undefined) return <NothingYet />;
  // The places say why there is none.
  if (chosen === undefined) return <Replace to="Places" />;
  return <Search key={chosen.id} workspace={chosen.id} />;
};

const Search = ({ workspace }: { readonly workspace: WorkspaceId }) => {
  const close = useClose();
  const { top } = useSafeAreaInsets();
  const [typed, setTyped] = useState('');
  const openRow = useOpenRow();
  const { ready, copy, working, refused } = useChatsOf(workspace);
  return (
    <View style={[styles.screen, { paddingTop: top }]}>
      <ScreenScroll
        above={
          <View style={styles.head}>
            <BackButton onPress={close} />
            <View style={styles.field}>
              <SearchField
                label={searchLabel}
                clearLabel={clearSearchLabel}
                onChangeText={setTyped}
                onClear={typed === '' ? undefined : close}
              />
            </View>
          </View>
        }
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={() => openRow.set(undefined)}
      >
        {soughtIn(typed) === '' ? (
          <Text variant="subhead" color="textSecondary">
            {searchScopeText}
          </Text>
        ) : ready === undefined || copy === undefined || refused ? null : (
          <Results
            ready={ready}
            copy={copy}
            working={working}
            openRow={openRow}
            typed={typed.trim()}
            onClear={close}
          />
        )}
      </ScreenScroll>
    </View>
  );
};

const Results = ({
  ready,
  copy,
  working,
  openRow,
  typed,
  onClear,
}: {
  readonly ready: ReadyList<ChatCopy>;
  readonly copy: ChatCopy;
  readonly working: ReadonlySet<ChatId>;
  readonly openRow: OpenRow;
  readonly typed: string;
  readonly onClear: () => void;
}) => {
  const [most, setMost] = useState(rowsAtOnce);
  const agentOf = useAgentOf(ready.workspace);
  const { those, rowsOf } = useListRows({ ready, copy, working, openRow });
  const sought = soughtIn(typed);
  const found = new Map<ChatId, Found>();
  for (const chat of copy.chats) {
    // In the words the row shows.
    const title = findIn(chat.title || untitled, sought);
    const who = findIn(agentOf(chat.agent)?.name ?? unnamedAgent, sought);
    if (title !== undefined || who !== undefined) found.set(chat.id, { title, who });
  }
  const isFound = ({ id }: KeptChat) => found.has(id);
  const active = those('active').filter(isFound);
  const archived = those('archived').filter(isFound);
  const count = active.length + archived.length;
  const text = resultsText(count);
  useSay(count === 0 ? noneFoundTitle(typed) : text);
  if (count === 0)
    return (
      <Centred title={noneFoundTitle(typed)} body={searchScopeText}>
        <Button kind="secondary" label={clearSearchLabel} onPress={onClear} />
      </Centred>
    );
  const shown = active.slice(0, most);
  const shownArchived = archived.slice(0, most - shown.length);
  const rows = { ...rowsOf({ active: shown, archived: shownArchived }), found };
  return (
    <>
      <Text variant="footnote" color="textSecondary">
        {text}
      </Text>
      {shown.length === 0 ? null : (
        <Rows {...rows} which="active" title={undefined} chats={shown} />
      )}
      {shownArchived.length === 0 ? null : (
        <Rows {...rows} which="archived" title={archivedTitle} chats={shownArchived} />
      )}
      {shown.length + shownArchived.length < count ? (
        <Button
          kind="secondary"
          label={showMoreChats}
          onPress={() => setMost((now) => now + rowsAtOnce)}
        />
      ) : null}
    </>
  );
};

/** How long the person must stop typing before the result is said. */
const sayDelay = 500;
const useSay = (words: string) => {
  useEffect(() => {
    const later = setTimeout(() => AccessibilityInfo.announceForAccessibility(words), sayDelay);
    return () => clearTimeout(later);
  }, [words]);
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: space[4],
    paddingTop: space[2],
  },
  field: { flex: 1 },
});
