import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Option } from 'effect';
import { type ReactElement, useEffect, useRef } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text } from 'react-native';
import { isRefreshing, type ListEnd, refreshOverItems } from '../client/paging';
import type { PagedListAtoms } from '../client/paging-atoms';
import { parameters } from '../client/parameters';
import { emptyText, listEndText, loadingMoreText, loadingText } from './messages';
import { FailureNotice, useAnnounce } from './request-view';

// The end-of-list states of adr-004 decision 26 and the paging behaviour of decision 17, shared by every long
// list. Plain platform styling; the design system restyles them later.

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
  useAnnounce(loading, parameters.announceDelay);
  useAnnounce(complete);
  switch (end._tag) {
    case 'More':
      return null;
    case 'Failed':
      return (
        <FailureNotice
          failure={end.failure}
          onTryAgain={onTryAgain}
          onSignInAgain={onSignInAgain}
        />
      );
    case 'Loading':
      return <Text style={styles.end}>{loading}</Text>;
    case 'Complete':
      return <Text style={styles.end}>{complete}</Text>;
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
      refreshControl={<RefreshControl refreshing={isRefreshing(shown)} onRefresh={refresh} />}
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
  list: { padding: 16 },
  end: { paddingVertical: 12 },
});
