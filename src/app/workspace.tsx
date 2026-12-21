import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Duration, Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { parameters } from '../client/parameters';
import { useAnnounce } from '../design/announce';
import { Waiting } from '../design/busy';
import { Button } from '../design/button';
import { Message } from '../design/message';
import { NavigationRow } from '../design/rows';
import { space } from '../design/space';
import { Text } from '../design/text';
import { refreshingText, signInAgainLabel } from '../request-state/messages';
import { FailureNotice } from '../request-state/request-view';
import {
  signedOutNotice,
  signingOutText,
  signOutLabel,
  unreadableNotice,
} from '../sign-in/messages';
import { openPrompt, sessionView } from '../sign-in/view';
import { sharedNames } from '../workspace/choice';
import {
  accountLabel,
  chooseHeading,
  loadingWorkspacesText,
  noWorkspace,
} from '../workspace/messages';
import { DatedRow, LostNotice, WorkspaceBar, WorkspaceRows } from '../workspace/parts';
import { chooseWorkspace, refreshWorkspaces, workspaceView } from '../workspace/view';
import { Replace } from './replace';
import { useSignOut } from './sign-out';

/**
 * Where a signed-in start opens (prd-007, "Choose a workspace and read its agents"): the chosen workspace named above
 * its content with the switcher one tap away; the list to choose from when several are listed and none is chosen;
 * and, for an account with none, how to get access with refresh, sign-out and a change of server. The dated copy
 * shows at once, online or offline, and refreshes in the background.
 */
export default function Workspace() {
  const navigation = useNavigation();
  const session = useAtomValue(sessionView);
  const result = useAtomValue(workspaceView);
  const refresh = useAtomSet(refreshWorkspaces);
  const choose = useAtomSet(chooseWorkspace);
  const prompt = useAtomSet(openPrompt);
  const { signingOut, onSignOut } = useSignOut();

  const view = AsyncResult.isSuccess(result) ? result.value : undefined;
  const loading =
    view?.status === 'ready' && Option.isNone(view.copy) && Option.isNone(view.failure);
  const refreshing = view?.status === 'ready' && Option.isSome(view.copy) && view.refreshing;
  // Loading, or a refresh over the dated list, is spoken once it has lasted the announce delay.
  useAnnounce(
    loading ? loadingWorkspacesText : refreshing ? refreshingText : undefined,
    Duration.toMillis(parameters.announceDelay),
  );

  if (!AsyncResult.isSuccess(session)) return null;
  const signedIn = session.value;
  if (signedIn.status === 'none') return <Replace to="Setup" />;
  const account =
    signedIn.status === 'signed-in' ? Option.some(signedIn.account) : signedIn.account;
  if (Option.isNone(account)) return signingOut ? null : <Replace to="SignIn" />;
  if (view === undefined || view.status === 'none') return null;

  const onRefresh = () => refresh();
  const failure = Option.match(view.failure, {
    onNone: () => null,
    onSome: (failure) => (
      <FailureNotice failure={failure} onTryAgain={onRefresh} onSignInAgain={() => prompt()} />
    ),
  });
  const sessionNotice =
    signedIn.status === 'signed-out' ? (
      <Message
        kind="warning"
        title={signedOutNotice.what}
        body={signedOutNotice.next}
        actions={<Button kind="secondary" label={signInAgainLabel} onPress={() => prompt()} />}
      />
    ) : signedIn.unreadable ? (
      <Message kind="warning" title={unreadableNotice.what} body={unreadableNotice.next} />
    ) : null;
  const lost = Option.match(view.lost, {
    onNone: () => null,
    onSome: (name) => <LostNotice name={name} />,
  });
  const accountRow = (
    <NavigationRow title={accountLabel} onPress={() => navigation.navigate('Account')} />
  );

  const content = Option.match(view.copy, {
    // Nothing kept yet: loading, or the failure in its place, never "no workspace".
    onNone: () => (
      <>
        {Option.isNone(view.failure) ? (
          <Waiting mode="area" text={loadingWorkspacesText} />
        ) : (
          failure
        )}
        {accountRow}
      </>
    ),
    onSome: (copy) => {
      const dated = <DatedRow copy={copy} refreshing={view.refreshing} onRefresh={onRefresh} />;
      if (Option.isSome(view.chosen)) {
        const workspace = view.chosen.value;
        return (
          <>
            <WorkspaceBar
              workspace={workspace}
              shared={sharedNames(copy.workspaces).has(workspace.id)}
              onPress={() => navigation.navigate('SwitchWorkspace')}
            />
            {dated}
            {failure}
            {accountRow}
          </>
        );
      }
      if (copy.workspaces.length === 0 && copy.unreadable === 0)
        return (
          <>
            <Text variant="heading">{noWorkspace.title}</Text>
            <Text>{noWorkspace.body(signedIn.url)}</Text>
            {dated}
            {failure}
            <View style={styles.actions}>
              <Button
                kind="primary"
                label={noWorkspace.checkAgain}
                onPress={onRefresh}
                busy={view.refreshing}
              />
              <Button
                kind="secondary"
                label={signOutLabel}
                onPress={onSignOut}
                busy={signingOut}
                taskText={signingOutText}
              />
              <Button
                kind="secondary"
                label={noWorkspace.changeServer}
                onPress={() => navigation.navigate('Setup')}
              />
            </View>
          </>
        );
      return (
        <>
          <Text variant="heading">{chooseHeading}</Text>
          {dated}
          {failure}
          <WorkspaceRows
            workspaces={copy.workspaces}
            unreadable={copy.unreadable}
            chosen={undefined}
            onChoose={(id) => choose(id)}
          />
          {accountRow}
        </>
      );
    },
  });

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={view.refreshing && Option.isSome(view.copy)}
          onRefresh={onRefresh}
        />
      }
    >
      {sessionNotice}
      {lost}
      {content}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space[4], gap: space[4] },
  actions: { gap: space[3] },
});
