import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Duration, Option } from 'effect';
import { type ReactElement, useEffect, useRef } from 'react';
import {
  AccessibilityInfo,
  FlatList,
  type HostInstance,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import { isRefreshing, type ListEnd, refreshOverItems } from '../../client/paging';
import { parameters } from '../../client/parameters';
import { useAnnounce } from '../../design/announce';
import { Waiting } from '../../design/busy';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { useTheme } from '../../design/theme';
import { emptyText, listEndText, loadingMoreText, loadingText } from './messages';
import type { PagedListAtoms } from './paging-atoms';
import { FailureNotice } from './request-view';

// The end-of-list states of adr-004 decision 26 and the paging behaviour of decision 17, shared by every long
// list, drawn as adr-016 decision 14's list ends.

/** What the end of a list shows: more loading, the failure with its try again, nothing more, or empty. */
const ListEndView = <Next,>({
  end,
  empty,
  onTryAgain,
  onSignInAgain,
}: {
  readonly end: ListEnd<Next>;
  readonly empty: boolean;
  readonly onTryAgain: () => void;
  readonly onSignInAgain: () => void;
}) => {
  const loading = end._tag === 'Loading' ? (empty ? loadingText : loadingMoreText) : undefined;
  const complete = end._tag === 'Complete' ? (empty ? emptyText : listEndText) : undefined;
  useAnnounce(loading, Duration.toMillis(parameters.announceDelay));
  useAnnounce(complete);
  // A try again at the list end replaces its control with the loading line, so focus moves there, not to the top of
  // the screen (adr-016 decision 11).
  const retried = useRef(false);
  const loadingLine = useRef<HostInstance>(null);
  useEffect(() => {
    if (end._tag !== 'Loading' || !retried.current) return;
    retried.current = false;
    if (loadingLine.current !== null)
      AccessibilityInfo.sendAccessibilityEvent(loadingLine.current, 'focus');
  }, [end._tag]);
  switch (end._tag) {
    case 'More':
      return null;
    case 'Failed':
      return (
        <FailureNotice
          failure={end.failure}
          onTryAgain={() => {
            retried.current = true;
            onTryAgain();
          }}
          onSignInAgain={onSignInAgain}
        />
      );
    case 'Loading':
      return (
        <View ref={loadingLine} accessible accessibilityLabel={loading} style={styles.end}>
          <Waiting mode={empty ? 'area' : 'line'} text={loading ?? loadingMoreText} />
        </View>
      );
    case 'Complete':
      return (
        <Text
          variant={empty ? 'body' : 'footnote'}
          color={empty ? 'textPrimary' : 'textSecondary'}
          style={empty ? styles.empty : styles.end}
        >
          {complete}
        </Text>
      );
  }
};

/**
 * A long list: it loads its first part when shown, the next part when the user reaches the end of the loaded items
 * (FR-037), and shows at its end that more is loading (FR-038), the failure with try again, which alone loads that
 * part again (FR-039), or that nothing more remains (FR-040). A refresh loads the first part again and shows the
 * list's start (FR-084).
 */
export const PagedFlatList = <Item, Next>({
  list,
  renderItem,
  onSignInAgain,
  header,
  testID,
}: {
  readonly list: PagedListAtoms<Item, Next>;
  readonly renderItem: (item: Item) => ReactElement;
  /** The sign-in prompt of adr-004 decision 13, opened by the "sign in again" step. */
  readonly onSignInAgain: () => void;
  readonly header?: ReactElement;
  readonly testID?: string;
}) => {
  const shown = useAtomValue(list.state);
  const { items, end } = shown;
  const load = useAtomSet(list.load);
  // A refresh over loaded items is told at the list's start, where the refresh leaves the user: its failure above
  // the items (FR-062), its loading by the refresh control alone. The end shows only the next part's states.
  const overItems = refreshOverItems(shown);
  const tryAgain = () => {
    if (end._tag === 'Failed') load(end.from);
  };
  const { colors } = useTheme();
  const ref = useRef<FlatList<Item>>(null);
  const refresh = () => {
    ref.current?.scrollToOffset({ offset: 0, animated: false });
    load(Option.none());
  };
  // The first part, once, when the list is shown.
  // biome-ignore lint/correctness/useExhaustiveDependencies: load the first part only when the list mounts.
  useEffect(() => {
    load(Option.none());
  }, []);

  return (
    <FlatList
      ref={ref}
      testID={testID}
      contentContainerStyle={styles.list}
      data={items}
      keyExtractor={list.idOf}
      renderItem={({ item }) => renderItem(item)}
      onEndReached={() => {
        if (end._tag === 'More') load(Option.some(end.next));
      }}
      refreshControl={
        <RefreshControl
          refreshing={isRefreshing(shown)}
          onRefresh={refresh}
          // The platform's pull indicator is drawn in text secondary (adr-016 decision 6).
          colors={[colors.textSecondary]}
          tintColor={colors.textSecondary}
          progressBackgroundColor={colors.raised}
        />
      }
      ListHeaderComponent={
        <>
          {header}
          {overItems && end._tag === 'Failed' ? (
            <FailureNotice
              failure={end.failure}
              onTryAgain={tryAgain}
              onSignInAgain={onSignInAgain}
            />
          ) : null}
        </>
      }
      ListFooterComponent={
        overItems ? undefined : (
          <ListEndView
            end={end}
            empty={items.length === 0}
            onTryAgain={tryAgain}
            onSignInAgain={onSignInAgain}
          />
        )
      }
    />
  );
};

const styles = StyleSheet.create({
  list: { padding: space[4] },
  end: { paddingVertical: space[3] },
  empty: { marginTop: space[12] },
});
