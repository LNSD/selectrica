import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import {
  type ComponentProps,
  type ComponentRef,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
} from 'react';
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

type Part = ComponentRef<typeof View>;

const OpenAtContext = createContext<(part: Part) => void>(() => {});

/** A part of the page that it opens at, just under the bar, while `opensHere` says so. The page moves there once only. */
export const PagePart = ({
  opensHere,
  ...view
}: { readonly opensHere: boolean } & Omit<ComponentProps<typeof View>, 'ref' | 'onLayout'>) => {
  const part = useRef<Part>(null);
  const openAt = useContext(OpenAtContext);
  return (
    <View
      {...view}
      ref={part}
      onLayout={() => {
        if (opensHere && part.current !== null) openAt(part.current);
      }}
    />
  );
};

/**
 * A screen about the chosen workspace (prd-007, "Choose a workspace and read its agents"): the bar that names it, pinned
 * while `children` scroll, with the others one tap or one swipe away. The session's `notice` and a lost workspace are
 * told above it. With no workspace to show, `without` takes the place of it all.
 */
export const WorkspacePage = ({
  notice,
  without,
  refreshControl,
  children,
}: {
  readonly notice: ReactNode;
  readonly without: (view: NoneChosen, lost: ReactNode) => ReactNode;
  /** For a page the person can pull down to load again. */
  readonly refreshControl?: ComponentProps<typeof ScreenScroll>['refreshControl'];
  readonly children: (workspace: Listed) => ReactNode;
}) => {
  const navigation = useNavigation();
  const result = useAtomValue(workspaceView);
  const choose = useAtomSet(chooseWorkspace);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const above = useRef<Part>(null);
  const content = useRef<Part>(null);
  const opened = useRef(false);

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

  const openAt = (part: Part) => {
    if (opened.current || content.current === null) return;
    opened.current = true;
    part.measureLayout(content.current, (_x, y) => {
      // The bar stays in view, so what is above it is all that has to scroll away before the content does.
      const to = (height: number) => scroll.current?.scrollTo({ y: height + y, animated: false });
      if (above.current === null) to(0);
      else above.current.measure((_left, _top, _width, height) => to(height));
    });
  };

  if (view === undefined) return <NothingYet />;

  const lost = Option.match(view.lost, {
    onNone: () => null,
    onSome: (name) => <LostNotice name={name} />,
  });
  if (snapshot === undefined || chosen === undefined) return without(view, lost);

  const notices =
    notice === null && lost === null ? null : (
      <View key="notices" ref={above} style={styles.notices}>
        {notice}
        {lost}
      </View>
    );
  return (
    <ScreenScroll
      ref={scroll}
      refreshControl={refreshControl}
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
      <View key="content" ref={content} style={styles.content}>
        <OpenAtContext value={openAt}>{children(chosen)}</OpenAtContext>
      </View>
    </ScreenScroll>
  );
};

const styles = StyleSheet.create({
  notices: { padding: space[4], gap: space[4] },
  content: { padding: contentPadding, gap: space[4] },
});
