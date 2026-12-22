import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Duration, Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { parameters } from '../../client/parameters';
import { useAnnounce } from '../../design/announce';
import { Waiting } from '../../design/busy';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { NavigationRow } from '../../design/rows';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { sharedNames } from '../../services/workspace';
import { useSignOut } from '../account/sign-out';
import { AgentsSection } from '../agents/parts';
import { agentsView, refreshAgents } from '../agents/view';
import { Replace } from '../replace';

import { refreshingText, signInAgainLabel } from '../request-state/messages';
import { FailureNotice } from '../request-state/request-view';
import { openPrompt, sessionView } from '../session';
import {
  signedOutNotice,
  signingOutText,
  signOutLabel,
  unreadableNotice,
} from '../sign-in/messages';
import { accountLabel, chooseHeading, loadingWorkspacesText, noWorkspace } from './messages';
import { DatedRow, LostNotice, WorkspaceBar, WorkspaceRows } from './parts';
import { chooseWorkspace, refreshWorkspaces, workspaceView } from './view';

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
  const agents = useAtomValue(agentsView);
  const reloadAgents = useAtomSet(refreshAgents);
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
  // The screen's one refresh, by pulling or its control: the agents and the workspace list behind the switcher.
  const onPull = () => {
    refresh();
    reloadAgents();
  };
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
            {/* The agents' line, control and notice are the screen's only ones; the list's own are on the switcher. */}
            <AgentsSection onRefresh={onPull} onSignInAgain={() => prompt()} />
            {/* Set apart, so Account never reads as the last agent. */}
            <View style={styles.apart}>{accountRow}</View>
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

  // With a workspace chosen, pulling refreshes its agents as well as the workspace list.
  const shownAgents =
    AsyncResult.isSuccess(agents) && agents.value.status === 'ready' ? agents.value : undefined;
  const pulling =
    (view.refreshing && Option.isSome(view.copy)) ||
    (shownAgents?.refreshing === true && Option.isSome(shownAgents.copy));

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={onPull} />}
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
  // space-8 in all: this margin over the content's space-4 gap.
  apart: { marginTop: space[8] - space[4] },
});
