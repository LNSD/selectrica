import { useAtomValue } from '@effect/atom-react';
import { useScrollToTop } from '@react-navigation/native';
import { Option } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import {
  type ComponentProps,
  type ComponentRef,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
} from 'react';
import { type ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { type Listed, sharedNames, type WorkspaceView } from '../../services/workspace';
import { NothingYet } from '../launch-screen';
import { ScreenScroll } from '../screen-scroll';
import { fullName, savedAfterNameText } from './messages';
import { LostNotice } from './parts';
import { workspaceView } from './view';

/** The space around what the page holds. */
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

const OpenAtContext = createContext<(part: Part, asked: object) => void>(() => {});

/**
 * A part of the page that it opens at when `opensHere` asks for it. The page moves there once for each object that asks, also
 * when it is already drawn, as a list the person returns to is.
 */
export const PagePart = ({
  opensHere,
  ...view
}: { readonly opensHere: object | undefined } & Omit<
  ComponentProps<typeof View>,
  'ref' | 'onLayout'
>) => {
  const part = useRef<Part>(null);
  const isLaidOut = useRef(false);
  const openAt = useContext(OpenAtContext);
  useEffect(() => {
    if (opensHere !== undefined && isLaidOut.current && part.current !== null)
      openAt(part.current, opensHere);
  }, [openAt, opensHere]);
  return (
    <View
      {...view}
      ref={part}
      onLayout={() => {
        isLaidOut.current = true;
        if (opensHere !== undefined && part.current !== null) openAt(part.current, opensHere);
      }}
    />
  );
};

/** The workspaces as the phone holds them, the chosen one, and the notice of one the account lost. */
export const useChosen = () => {
  const result = useAtomValue(workspaceView);
  const view =
    AsyncResult.isSuccess(result) && result.value.status === 'ready' ? result.value : undefined;
  const snapshot = view === undefined ? undefined : Option.getOrUndefined(view.snapshot);
  const chosen = snapshot === undefined ? undefined : Option.getOrUndefined(snapshot.chosen);
  const lost =
    view === undefined
      ? null
      : Option.match(view.lost, {
          onNone: () => null,
          onSome: (name) => <LostNotice name={name} />,
        });
  /** The chosen workspace by name, with its slug when another shares the name. */
  const name =
    snapshot === undefined || chosen === undefined
      ? undefined
      : fullName(
          chosen.name,
          sharedNames(snapshot.copy.workspaces).has(chosen.id) ? chosen.slug : undefined,
        );
  return { view, chosen, lost, name };
};

/** When what the page shows was loaded, for its `saved`. It adds no line, so nothing under it moves as it comes and goes. */
export const SavedAfterName = ({
  loadedAt,
  now,
}: {
  readonly loadedAt: number;
  readonly now: number;
}) => (
  <Text variant="subhead" color="textSecondary">
    {savedAfterNameText(loadedAt, now)}
  </Text>
);

/**
 * A screen about the chosen workspace (prd-007, "Choose a workspace and read its agents"), under its name. The session's
 * `notice` and a lost workspace are told above it. With no workspace to show, `without` takes the place of it all.
 */
export const WorkspacePage = ({
  notice,
  without,
  heading,
  saved,
  refreshControl,
  onScrollBeginDrag,
  children,
}: {
  readonly notice: ReactNode;
  readonly without: (view: NoneChosen, lost: ReactNode) => ReactNode;
  /** What stands under the workspace's name, at the top of a screen that has no title bar. */
  readonly heading?: (workspace: Listed) => ReactNode;
  /** A `SavedAfterName` while what the page shows may be out of date. A long name is cut, never the time. */
  readonly saved?: (workspace: Listed) => ReactNode;
  /** For a page the person can pull down to load again. */
  readonly refreshControl?: ComponentProps<typeof ScreenScroll>['refreshControl'];
  /** A finger begins to scroll the page. */
  readonly onScrollBeginDrag?: () => void;
  readonly children: (workspace: Listed) => ReactNode;
}) => {
  const { view, chosen, lost, name } = useChosen();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const content = useRef<Part>(null);
  const openedFor = useRef<object>(undefined);
  // A tap on the current place in the bar goes back to its top.
  useScrollToTop(scroll);

  // Another workspace starts from the top.
  const shownId = chosen?.id;
  const scrolledFor = useRef(shownId);
  useEffect(() => {
    if (scrolledFor.current === shownId) return;
    scrolledFor.current = shownId;
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [shownId]);

  const openAt = useCallback((part: Part, asked: object) => {
    if (openedFor.current === asked || content.current === null) return;
    openedFor.current = asked;
    part.measureLayout(content.current, (_x, y) =>
      scroll.current?.scrollTo({ y, animated: false }),
    );
  }, []);

  if (view === undefined) return <NothingYet />;
  if (chosen === undefined) return without(view, lost);
  return (
    <ScreenScroll
      ref={scroll}
      innerViewRef={content}
      refreshControl={refreshControl}
      {...(onScrollBeginDrag && { onScrollBeginDrag })}
      padding={contentPadding}
    >
      {notice}
      {lost}
      <View testID="workspace-heading">
        <View style={styles.nameLine}>
          <Text variant="subhead" color="textSecondary" numberOfLines={1} style={styles.name}>
            {name}
          </Text>
          {saved?.(chosen)}
        </View>
        {heading?.(chosen)}
      </View>
      <OpenAtContext value={openAt}>{children(chosen)}</OpenAtContext>
    </ScreenScroll>
  );
};

const styles = StyleSheet.create({
  nameLine: { flexDirection: 'row', gap: space[1] },
  name: { flexShrink: 1 },
});
