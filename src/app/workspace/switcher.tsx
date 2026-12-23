import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { StackActions, useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { useRef } from 'react';
import { RefreshControl, ScrollView, StyleSheet } from 'react-native';
import type { WorkspaceId } from '../../client/workspaces';
import { Control } from '../../design/control';
import { radius, space } from '../../design/space';
import { Text } from '../../design/text';
import { FailureNotice } from '../request-state/request-view';
import { openPrompt } from '../session';
import { closeLabel, staleTitle } from './messages';
import { DatedRow, LostNotice, WorkspaceRows } from './parts';
import { chooseWorkspace, refreshWorkspaces, workspaceView } from './view';

/** Closes the switcher onto the screen under it, or onto the workspace when a cold link opened it over nothing. */
const useClose = () => {
  const navigation = useNavigation();
  return () => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.dispatch(StackActions.replace('Workspace'));
  };
};

/** "Close" in the app bar, in words, so leaving the list never depends on Back or a swipe. */
export const CloseButton = () => {
  const close = useClose();
  return (
    <Control
      role="button"
      name={closeLabel}
      onPress={close}
      radius={radius.control}
      style={styles.close}
    >
      <Text variant="label">{closeLabel}</Text>
    </Control>
  );
};

/**
 * The switcher, opened over the workspace by its bar: the dated list with the workspace shown now marked. One tap
 * chooses and closes it; further taps are ignored, so a double tap cannot choose twice. It works offline from the
 * saved list.
 */
export default function SwitchWorkspace() {
  const close = useClose();
  const result = useAtomValue(workspaceView);
  const refresh = useAtomSet(refreshWorkspaces);
  const choose = useAtomSet(chooseWorkspace);
  const prompt = useAtomSet(openPrompt);
  const chose = useRef(false);

  if (!AsyncResult.isSuccess(result)) return null;
  const view = result.value;
  if (view.status === 'none' || Option.isNone(view.snapshot)) return null;
  const { copy, chosen } = view.snapshot.value;
  const onChoose = (id: WorkspaceId) => {
    if (chose.current) return;
    chose.current = true;
    choose(id);
    close();
  };

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={view.refreshing} onRefresh={() => refresh()} />}
    >
      {Option.match(view.lost, {
        onNone: () => null,
        onSome: (name) => <LostNotice name={name} />,
      })}
      <DatedRow copy={copy} refreshing={view.refreshing} onRefresh={() => refresh()} />
      {Option.match(view.failure, {
        onNone: () => null,
        onSome: (failure) => (
          <FailureNotice
            failure={failure}
            onTryAgain={() => refresh()}
            onSignInAgain={() => prompt()}
            staleTitle={staleTitle}
          />
        ),
      })}
      <WorkspaceRows
        workspaces={copy.workspaces}
        unreadable={copy.unreadable}
        chosen={Option.getOrUndefined(Option.map(chosen, ({ id }) => id))}
        onChoose={onChoose}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space[4], gap: space[4] },
  close: { paddingVertical: space[3], paddingHorizontal: space[2] },
});
