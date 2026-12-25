import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { type ComponentRef, type ReactNode, useEffect, useRef } from 'react';
import { type ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { space } from '../../design/space';
import type { Listed, WorkspaceView } from '../../services/workspace';
import { NothingYet } from '../launch-screen';
import { ScreenScroll } from '../screen-scroll';
import { WorkspaceBar } from './bar';
import { LostNotice } from './parts';
import { chooseWorkspace, workspaceView } from './view';

/** The space around what the page holds under its bar. */
const contentPadding = space[4];

/** How wide what a `WorkspacePage` holds is, for a part whose form depends on it. */
export const useContentWidth = () => {
  const { width } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  return width - left - right - 2 * contentPadding;
};

/** The workspaces of an account none of which can be shown: no list yet, an empty one, or only unreadable entries. */
export type NoneChosen = Extract<WorkspaceView, { status: 'ready' }>;

/**
 * A screen about the chosen workspace (prd-007, "Choose a workspace and read its agents"): the bar that names it, pinned
 * while `children` scroll, with the others one tap or one swipe away. The session's `notice` and a lost workspace are
 * told above it. With no workspace to show, `without` takes the place of it all.
 */
export const WorkspacePage = ({
  notice,
  without,
  children,
}: {
  readonly notice: ReactNode;
  readonly without: (view: NoneChosen, lost: ReactNode) => ReactNode;
  readonly children: (workspace: Listed) => ReactNode;
}) => {
  const navigation = useNavigation();
  const result = useAtomValue(workspaceView);
  const choose = useAtomSet(chooseWorkspace);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  const view =
    AsyncResult.isSuccess(result) && result.value.status === 'ready' ? result.value : undefined;
  const snapshot = view === undefined ? undefined : Option.getOrUndefined(view.snapshot);
  const chosen = snapshot === undefined ? undefined : Option.getOrUndefined(snapshot.chosen);

  // Another workspace starts from the top.
  const shownId = chosen?.id;
  const scrolledFor = useRef(shownId);
  useEffect(() => {
    if (scrolledFor.current === shownId) return;
    scrolledFor.current = shownId;
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [shownId]);

  if (view === undefined) return <NothingYet />;

  const lost = Option.match(view.lost, {
    onNone: () => null,
    onSome: (name) => <LostNotice name={name} />,
  });
  if (snapshot === undefined || chosen === undefined) return without(view, lost);

  const notices =
    notice === null && lost === null ? null : (
      <View key="notices" style={styles.notices}>
        {notice}
        {lost}
      </View>
    );
  return (
    <ScreenScroll
      ref={scroll}
      gap={0}
      padding={0}
      // The bar is inside the list, so a vertical drag that starts on it scrolls as anywhere else.
      stickyHeaderIndices={[notices === null ? 0 : 1]}
    >
      {notices}
      <WorkspaceBar
        key="bar"
        workspaces={snapshot.copy.workspaces}
        workspace={chosen}
        onPress={() => navigation.navigate('SwitchWorkspace')}
        onShow={(id) => choose(id)}
      />
      <View key="content" style={styles.content}>
        {children(chosen)}
      </View>
    </ScreenScroll>
  );
};

const styles = StyleSheet.create({
  notices: { padding: space[4], gap: space[4] },
  content: { padding: contentPadding, gap: space[4] },
});
