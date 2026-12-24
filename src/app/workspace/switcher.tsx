import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { StackActions, useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WorkspaceId } from '../../client/workspaces';
import { Waiting } from '../../design/busy';
import { Button } from '../../design/button';
import { Control } from '../../design/control';
import { radius, space } from '../../design/space';
import { Text } from '../../design/text';
import { useTheme } from '../../design/theme';
import { sharedNames } from '../../services/workspace';
import { NothingYet } from '../launch-screen';
import { Replace } from '../replace';
import { HeldNotice, heldTap } from '../request-state/request-view';
import { openPrompt } from '../session';
import { SignedIn } from '../signed-in';
import {
  closeLabel,
  fullName,
  loadingWorkspacesText,
  swipeTip,
  switchText,
  switchToText,
} from './messages';
import { DatedRow, LostNotice, StaleListNotice, WorkspaceRows } from './parts';
import {
  chooseWorkspace,
  keptWorkspaces,
  refreshWorkspaces,
  tryWorkspacesAgain,
  workspaceView,
} from './view';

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
 * The picker, opened over the workspace by its bar (prd-007): the dated list with its refresh and its failure, the
 * workspace on screen marked and selected. A tap selects, and only the button below the list, which names the
 * workspace, switches and closes. Leaving any other way changes nothing. The saved list shows at once, offline too.
 * With no list saved it says that one loads; when none comes, the workspace takes its place, which says why. The
 * session's notice stays on that screen: a refresh here says that the sign-in ended.
 */
export default function SwitchWorkspace() {
  return <SignedIn>{() => <Picker />}</SignedIn>;
}

const Picker = () => {
  const close = useClose();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const result = useAtomValue(workspaceView);
  const keptResult = useAtomValue(keptWorkspaces);
  const refresh = useAtomSet(refreshWorkspaces);
  const tryAgain = useAtomSet(tryWorkspacesAgain);
  const lastTry = useAtomValue(tryWorkspacesAgain);
  const choose = useAtomSet(chooseWorkspace);
  const prompt = useAtomSet(openPrompt);
  const switched = useRef(false);
  // The workspace a tap selected; until one does, the selection is the workspace shown now.
  const [picked, setPicked] = useState<WorkspaceId>();

  const view =
    AsyncResult.isSuccess(result) && result.value.status === 'ready' ? result.value : undefined;
  const snapshot = view === undefined ? undefined : Option.getOrUndefined(view.snapshot);
  const copy = snapshot?.copy;
  const target = copy?.workspaces.find(({ id }) => id === picked);
  // A refresh took the selected row away: the selection returns to the workspace shown now, for good.
  const gone = picked !== undefined && copy !== undefined && target === undefined;
  useEffect(() => {
    if (gone) setPicked(undefined);
  }, [gone]);

  // The list loads as the picker opens, so its failure tells of the connection now, not of the last refresh. Signed
  // out nothing is sent: it would ask for a sign-in the person did not call for.
  const signedIn = view?.owner.signedIn === true;
  useEffect(() => {
    if (signedIn) refresh();
  }, [signedIn, refresh]);
  // The pull's own indicator answers a pull only, so opening the picker does not flash it.
  const [pulled, setPulled] = useState(false);
  const refreshing = view?.refreshing === true;
  useEffect(() => {
    if (!refreshing) setPulled(false);
  }, [refreshing]);

  if (view === undefined) return <NothingYet />;
  if (snapshot === undefined || copy === undefined)
    return refreshing ? (
      <Waiting mode="area" text={loadingWorkspacesText} />
    ) : (
      <Replace to="Workspace" />
    );
  const onPull = () => {
    setPulled(true);
    tryAgain();
  };
  const shownNow = Option.getOrUndefined(Option.map(snapshot.chosen, ({ id }) => id));
  const switchable = target !== undefined && target.id !== shownNow;
  const onSwitch = () => {
    if (switched.current || !switchable) return;
    switched.current = true;
    choose(target.id);
    close();
  };

  const kept = AsyncResult.isSuccess(keptResult) ? keptResult.value : undefined;
  // Only told while a load may not be possible; online with a fresh list, choosing the workspace loads it.
  const notLoaded = new Set(
    kept === undefined || Option.isNone(view.failure)
      ? []
      : copy.workspaces.map(({ id }) => id).filter((id) => !kept.has(id)),
  );
  const shared = sharedNames(copy.workspaces);

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.list}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={pulled && refreshing} onRefresh={onPull} />}
      >
        <View style={styles.above}>
          {Option.match(view.lost, {
            onNone: () => null,
            onSome: (name) => <LostNotice name={name} />,
          })}
          <DatedRow copy={copy} refreshing={view.refreshing} onRefresh={() => tryAgain()} />
          {Option.match(view.failure, {
            onNone: () => null,
            onSome: (failure) => (
              <StaleListNotice
                failure={failure}
                copy={copy}
                onTryAgain={() => tryAgain()}
                onSignInAgain={() => prompt()}
              />
            ),
          })}
          <HeldNotice until={heldTap(lastTry, view.failure)} />
        </View>
        <WorkspaceRows
          workspaces={copy.workspaces}
          unreadable={copy.unreadable}
          shownNow={shownNow}
          selected={target?.id ?? shownNow}
          notLoaded={notLoaded}
          onSelect={setPicked}
        />
        {copy.workspaces.length > 1 ? (
          <View style={[styles.tip, { borderTopColor: colors.separator }]}>
            <Text variant="footnote" color="textSecondary">
              {swipeTip}
            </Text>
          </View>
        ) : null}
      </ScrollView>
      <View
        style={[
          styles.footer,
          { borderTopColor: colors.separator, paddingBottom: space[3] + insets.bottom },
        ]}
      >
        <Button
          kind="primary"
          label={
            switchable
              ? switchToText(fullName(target.name, shared.has(target.id) ? target.slug : undefined))
              : switchText
          }
          onPress={onSwitch}
          disabled={!switchable}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  list: { flex: 1 },
  content: { paddingVertical: space[4], gap: space[4] },
  above: { paddingHorizontal: space[4], gap: space[4] },
  tip: {
    marginHorizontal: space[4],
    paddingTop: space[4],
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footer: {
    paddingTop: space[3],
    paddingHorizontal: space[4],
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  // Android draws the title right after it.
  close: { paddingVertical: space[3], paddingHorizontal: space[2], marginRight: space[3] },
});
