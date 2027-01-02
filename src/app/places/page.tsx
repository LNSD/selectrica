import type { ComponentProps, ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { TileState } from '../../design/menu-tile';
import { RoomFor } from '../../design/room-for';
import { Text } from '../../design/text';
import type { Listed } from '../../services/workspace';
import { NothingYet } from '../launch-screen';
import { SignedIn, type SignedInShown } from '../signed-in';
import { WorkspacePage } from '../workspace/page';

/** A place's title and, once it is known, its state in one line. The line keeps its room meanwhile, also
 * while what is under it says why there is nothing to count. */
export const PlaceHeading = ({
  title,
  state,
  spare,
}: {
  readonly title: string;
  readonly state: TileState;
  /** What the state may change to with nothing new to tell, which the line keeps room for. */
  readonly spare?: TileState | undefined;
}) => {
  const said = stateText(state);
  const other = spare === undefined ? said : stateText(spare);
  return (
    <>
      <Text variant="title">{title}</Text>
      <RoomFor spare={other === said ? undefined : <StateText text={other} />}>
        <StateText text={said} />
      </RoomFor>
    </>
  );
};

const stateText = (state: TileState) =>
  state === 'unknown' || state.isToldBelow ? ' ' : state.parts.join(' · ');

const StateText = ({ text }: { readonly text: string }) => (
  <Text variant="subhead" color="textSecondary">
    {text}
  </Text>
);

/**
 * One of the app's places, or a list the full menu opens (adr-017 decision 1): the chosen workspace's name, the place's own heading, then what it holds.
 * It has no title bar. The gate around the places has an account and a workspace to show, or it draws none of them.
 */
export const PlacePage = ({
  heading,
  saved,
  refreshControl,
  onScrollBeginDrag,
  children,
}: {
  readonly heading: (workspace: Listed, shown: SignedInShown) => ReactNode;
  /** When what it holds was loaded, after the workspace's name, for a place that has no such line of its own. */
  readonly saved?: (workspace: Listed, shown: SignedInShown) => ReactNode;
  readonly refreshControl?: ComponentProps<typeof WorkspacePage>['refreshControl'];
  readonly onScrollBeginDrag?: () => void;
  readonly children: (workspace: Listed, shown: SignedInShown) => ReactNode;
}) => {
  const { top } = useSafeAreaInsets();
  return (
    <SignedIn otherwise={() => <NothingYet />}>
      {(shown) => (
        // With no title bar, this keeps what scrolls clear of the status bar.
        <View style={[styles.page, { paddingTop: top }]}>
          <WorkspacePage
            notice={shown.notice}
            heading={(workspace) => heading(workspace, shown)}
            saved={(workspace) => saved?.(workspace, shown)}
            refreshControl={refreshControl}
            {...(onScrollBeginDrag && { onScrollBeginDrag })}
            without={() => <NothingYet />}
          >
            {(workspace) => children(workspace, shown)}
          </WorkspacePage>
        </View>
      )}
    </SignedIn>
  );
};

const styles = StyleSheet.create({ page: { flex: 1 } });
