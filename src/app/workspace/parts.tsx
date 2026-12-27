import { useAtomSet } from '@effect/atom-react';
import { StyleSheet, View } from 'react-native';
import type { WorkspaceId } from '../../client/workspaces';
import { Message } from '../../design/message';
import { SelectableRow } from '../../design/rows';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { type Copy, type Listed, sharedNames } from '../../services/workspace';
import { unreadableItemText } from '../request-state/messages';
import { SavedDate } from '../request-state/saved-data';
import { WorkspaceAvatar } from './avatar';
import { lostText, notLoadedYetText, savedText, shownNowText, switchToThisText } from './messages';
import { dismissLost } from './view';

/** When the list loaded, while it may be out of date. It has nothing to press: the list catches up by itself. */
export const DatedRow = ({
  stale,
  copy,
  now,
  refreshing,
}: {
  readonly stale: boolean;
  readonly copy: Copy;
  readonly now: number;
  readonly refreshing: boolean;
}) => <SavedDate stale={stale} loadTime={savedText(copy.loadedAt, now)} refreshing={refreshing} />;

/**
 * The listed workspaces, the one on screen selected. It says so in words too, and while the list may be out of reach,
 * one whose agents were never loaded says that.
 */
export const WorkspaceRows = ({
  workspaces,
  unreadable,
  shownNow,
  notLoaded,
  onSelect,
}: {
  readonly workspaces: ReadonlyArray<Listed>;
  /** How many entries could not be read; each shows as a placeholder after the rows. */
  readonly unreadable: number;
  readonly shownNow: WorkspaceId | undefined;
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
            name={[name, ...lines, ...(id === shownNow ? [] : [switchToThisText])].join(', ')}
            title={name}
            subtitle={lines.length === 0 ? undefined : lines.join('\n')}
            leading={<WorkspaceAvatar workspace={workspace} />}
            selected={id === shownNow}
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

/** A workspace the account lost, named once until dismissed. */
export const LostNotice = ({ name }: { readonly name: string }) => {
  const dismiss = useAtomSet(dismissLost);
  return <Message kind="notice" body={lostText(name)} onDismiss={() => dismiss()} />;
};

const styles = StyleSheet.create({
  unreadable: { paddingVertical: space[3], paddingHorizontal: space[4] },
});
