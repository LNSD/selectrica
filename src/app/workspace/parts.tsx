import { useAtomSet } from '@effect/atom-react';
import { StyleSheet, View } from 'react-native';
import type { Failure } from '../../client/failure';
import type { WorkspaceId } from '../../client/workspaces';
import { DatedLine } from '../../design/dated-line';
import { RefreshButton } from '../../design/icon-button';
import { Message } from '../../design/message';
import { SelectableRow } from '../../design/rows';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { type Copy, type Listed, sharedNames } from '../../services/workspace';
import { refreshingText, unreadableItemText } from '../request-state/messages';
import { FailureNotice } from '../request-state/request-view';
import { WorkspaceAvatar } from './avatar';
import {
  loadedText,
  lostText,
  notLoadedYetText,
  offlineList,
  refreshWorkspacesName,
  shownNowText,
  staleListTitle,
} from './messages';
import { dismissLost } from './view';

/** When the list loaded, with the refresh control beside it as the visible alternative to pulling. */
export const DatedRow = ({
  copy,
  refreshing,
  onRefresh,
}: {
  readonly copy: Copy;
  readonly refreshing: boolean;
  readonly onRefresh: () => void;
}) => (
  <View style={styles.dated}>
    <View style={styles.text}>
      <DatedLine
        loadTime={loadedText(copy.loadedAt, Date.now())}
        refreshing={refreshing}
        taskText={refreshingText}
      />
    </View>
    <RefreshButton name={refreshWorkspacesName} onPress={onRefresh} busy={refreshing} />
  </View>
);

/**
 * The listed workspaces, one of them selected; a tap only moves the selection. The workspace on screen says so in
 * words, and while the list may be out of reach, one whose agents were never loaded says that.
 */
export const WorkspaceRows = ({
  workspaces,
  unreadable,
  shownNow,
  selected,
  notLoaded,
  onSelect,
}: {
  readonly workspaces: ReadonlyArray<Listed>;
  /** How many entries could not be read; each shows as a placeholder after the rows. */
  readonly unreadable: number;
  readonly shownNow: WorkspaceId | undefined;
  readonly selected: WorkspaceId | undefined;
  readonly notLoaded: ReadonlySet<WorkspaceId>;
  readonly onSelect: (id: WorkspaceId) => void;
}) => {
  const shared = sharedNames(workspaces);
  return (
    <View>
      {workspaces.map((workspace) => {
        const { id, name, slug } = workspace;
        const lines = [
          ...(shared.has(id) ? [slug] : []),
          ...(id === shownNow ? [shownNowText] : []),
          ...(notLoaded.has(id) ? [notLoadedYetText] : []),
        ];
        return (
          <SelectableRow
            key={id}
            title={name}
            subtitle={lines.length === 0 ? undefined : lines.join('\n')}
            leading={<WorkspaceAvatar workspace={workspace} />}
            selected={id === selected}
            onPress={() => onSelect(id)}
          />
        );
      })}
      {Array.from({ length: unreadable }, (_, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have nothing else to tell them apart
        <Text key={index} style={styles.unreadable}>
          {unreadableItemText}
        </Text>
      ))}
    </View>
  );
};

/**
 * Why the shown list may be out of date, once for the whole list: every workspace is on the one server (adr-014
 * decision 6). Out of reach, it says when the list is from; the refresh control above it is the way to try again.
 */
export const StaleListNotice = ({
  failure,
  copy,
  onTryAgain,
  onSignInAgain,
}: {
  readonly failure: Failure;
  readonly copy: Copy;
  readonly onTryAgain: () => void;
  readonly onSignInAgain: () => void;
}) =>
  failure.kind === 'unreachable' ? (
    <Message
      kind="warning"
      title={offlineList.title}
      body={offlineList.body(copy.loadedAt, Date.now())}
    />
  ) : (
    <FailureNotice
      failure={failure}
      onTryAgain={onTryAgain}
      onSignInAgain={onSignInAgain}
      staleTitle={staleListTitle}
    />
  );

/** A workspace the account lost, named once until dismissed. */
export const LostNotice = ({ name }: { readonly name: string }) => {
  const dismiss = useAtomSet(dismissLost);
  return <Message kind="notice" body={lostText(name)} onDismiss={() => dismiss()} />;
};

const styles = StyleSheet.create({
  text: { flex: 1 },
  unreadable: { paddingVertical: space[3], paddingHorizontal: space[4] },
  dated: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
