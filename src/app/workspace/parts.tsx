import { useAtomSet } from '@effect/atom-react';
import { StyleSheet, View } from 'react-native';
import type { WorkspaceId } from '../../client/workspaces';
import { Control } from '../../design/control';
import { DatedLine } from '../../design/dated-line';
import { Icon } from '../../design/icon';
import { RefreshButton } from '../../design/icon-button';
import { ChevronRight } from '../../design/icons';
import { Message } from '../../design/message';
import { SelectableRow } from '../../design/rows';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { type Copy, type Listed, sharedNames } from '../../services/workspace';
import { refreshingText, unreadableItemText } from '../request-state/messages';
import {
  barName,
  loadedText,
  lostText,
  refreshWorkspacesName,
  shownNowText,
  switchText,
} from './messages';
import { dismissLost } from './view';

/**
 * The chosen workspace, named in full above its content, and one tap from the list to switch (prd-007). The slug
 * shows when another workspace shares its name.
 */
export const WorkspaceBar = ({
  workspace,
  shared,
  onPress,
}: {
  readonly workspace: Listed;
  readonly shared: boolean;
  readonly onPress: () => void;
}) => (
  <Control
    role="button"
    name={barName(workspace.name, shared ? workspace.slug : undefined)}
    onPress={onPress}
    radius={0}
    style={styles.bar}
  >
    <View style={styles.line}>
      <View style={styles.text}>
        <Text variant="heading" role="none">
          {workspace.name}
        </Text>
        {shared ? (
          <Text variant="subhead" color="textSecondary">
            {workspace.slug}
          </Text>
        ) : null}
      </View>
      <Text variant="label">{switchText}</Text>
      <Icon icon={ChevronRight} size={20} color="textSecondary" />
    </View>
  </Control>
);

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

/** The listed workspaces, the chosen one marked in words as well as by its check; one tap chooses. */
export const WorkspaceRows = ({
  workspaces,
  unreadable,
  chosen,
  onChoose,
}: {
  readonly workspaces: ReadonlyArray<Listed>;
  /** How many entries could not be read; each shows as a placeholder after the rows. */
  readonly unreadable: number;
  readonly chosen: WorkspaceId | undefined;
  readonly onChoose: (id: WorkspaceId) => void;
}) => {
  const shared = sharedNames(workspaces);
  return (
    <View>
      {workspaces.map((workspace) => {
        const lines = [
          ...(shared.has(workspace.id) ? [workspace.slug] : []),
          ...(workspace.id === chosen ? [shownNowText] : []),
        ];
        return (
          <SelectableRow
            key={workspace.id}
            title={workspace.name}
            subtitle={lines.length === 0 ? undefined : lines.join('\n')}
            selected={workspace.id === chosen}
            onPress={() => onChoose(workspace.id)}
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
  bar: { paddingVertical: space[3], marginHorizontal: -space[4], paddingHorizontal: space[4] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  text: { flex: 1 },
  unreadable: { paddingVertical: space[3], paddingHorizontal: space[4] },
  dated: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
