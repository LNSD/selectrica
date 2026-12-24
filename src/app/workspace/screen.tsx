import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { NavigationRow } from '../../design/rows';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { useSignOut } from '../account/sign-out';
import { SigningOutOrGone } from '../account/signing-out';
import { AgentsSection } from '../agents/parts';
import { agentsView, refreshAgents } from '../agents/view';
import { NothingYet } from '../launch-screen';
import { Replace } from '../replace';

import { signInAgainLabel } from '../request-state/messages';
import { FailureNotice, HeldNotice, heldTap, NotLoaded } from '../request-state/request-view';
import { openPrompt, sessionView } from '../session';
import {
  signedOutNotice,
  signingOutText,
  signOutLabel,
  signOutNotStarted,
  unreadableNotice,
} from '../sign-in/messages';
import { WorkspaceBar } from './bar';
import {
  accountLabel,
  loadingWorkspacesText,
  notLoadedText,
  noWorkspace,
  unreadableWorkspaces,
} from './messages';
import { DatedRow, LostNotice } from './parts';
import { chooseWorkspace, tryWorkspacesAgain, workspaceView } from './view';

/**
 * Where a signed-in start opens (prd-007, "Choose a workspace and read its agents"): the chosen workspace named above
 * its agents, pinned while they scroll, with the others one tap or one swipe away; and, for an account with none, how
 * to get access with refresh, sign-out and a change of server. The dated copy shows at once, online or offline, and
 * refreshes in the background. The workspace list's own date, refresh and failure are the picker's.
 */
export default function Workspace() {
  const navigation = useNavigation();
  const session = useAtomValue(sessionView);
  const result = useAtomValue(workspaceView);
  const refresh = useAtomSet(tryWorkspacesAgain);
  const lastTry = useAtomValue(tryWorkspacesAgain);
  const agents = useAtomValue(agentsView);
  const reloadAgents = useAtomSet(refreshAgents);
  const choose = useAtomSet(chooseWorkspace);
  const prompt = useAtomSet(openPrompt);
  const { signingOut, notStarted, onSignOut } = useSignOut();

  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  const view = AsyncResult.isSuccess(result) ? result.value : undefined;
  const snapshot = view?.status === 'ready' ? Option.getOrUndefined(view.snapshot) : undefined;
  const chosen = snapshot === undefined ? undefined : Option.getOrUndefined(snapshot.chosen);
  const refreshing = view?.status === 'ready' && snapshot !== undefined && view.refreshing;

  const shownAgents =
    AsyncResult.isSuccess(agents) && agents.value.status === 'ready' ? agents.value : undefined;
  const busy =
    chosen === undefined
      ? refreshing
      : shownAgents?.refreshing === true && Option.isSome(shownAgents.copy);
  // The pull's own indicator answers a pull only: over a refresh the app starts, it would cover the workspace's name.
  const [pulled, setPulled] = useState(false);
  useEffect(() => {
    if (!busy) setPulled(false);
  }, [busy]);

  // Another workspace's agents start from the top.
  const shownId = chosen?.id;
  const scrolledFor = useRef(shownId);
  useEffect(() => {
    if (scrolledFor.current === shownId) return;
    scrolledFor.current = shownId;
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [shownId]);

  if (!AsyncResult.isSuccess(session)) return <NothingYet />;
  const signedIn = session.value;
  if (signedIn.status === 'none') return <Replace to="Setup" />;
  if (signedIn.status === 'signing-out') return <SigningOutOrGone signingOut={signingOut} />;
  const account =
    signedIn.status === 'signed-in' ? Option.some(signedIn.account) : signedIn.account;
  if (Option.isNone(account)) return <SigningOutOrGone signingOut={signingOut} />;
  if (view === undefined || view.status === 'none') return <NothingYet />;

  const onRefresh = () => refresh();
  // The screen's one refresh, by pulling or by the control beside a saved copy's date: the agents and the workspace
  // list behind the switcher.
  const onRefreshAll = () => {
    refresh();
    reloadAgents();
  };
  const onPull = () => {
    setPulled(true);
    onRefreshAll();
  };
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

  const notices =
    sessionNotice === null && lost === null ? null : (
      <View key="notices" style={styles.notices}>
        {sessionNotice}
        {lost}
      </View>
    );
  const refreshControl = <RefreshControl refreshing={pulled && busy} onRefresh={onPull} />;

  if (snapshot !== undefined && chosen !== undefined)
    return (
      <ScrollView
        ref={scroll}
        contentContainerStyle={styles.chosen}
        // The bar is inside the list, so a vertical drag that starts on it scrolls or pulls as anywhere else.
        stickyHeaderIndices={[notices === null ? 0 : 1]}
        refreshControl={refreshControl}
      >
        {notices}
        <WorkspaceBar
          key="bar"
          workspaces={snapshot.copy.workspaces}
          workspace={chosen}
          onPress={() => navigation.navigate('SwitchWorkspace')}
          onShow={(id) => choose(id)}
        />
        <View key="agents" style={styles.agents}>
          {/* The agents' date and control are the screen's only ones; the list's own are on the picker. */}
          <AgentsSection
            workspace={chosen.id}
            signedIn={signedIn.status === 'signed-in'}
            onRefresh={onRefreshAll}
            onSignInAgain={() => prompt()}
          />
          {/* Set apart, so Account never reads as the last agent. */}
          <View style={styles.apart}>{accountRow}</View>
        </View>
      </ScrollView>
    );

  const held = <HeldNotice until={heldTap(lastTry, view.failure)} />;
  const failure = Option.match(view.failure, {
    onNone: () => null,
    onSome: (failure) => (
      <>
        <FailureNotice failure={failure} onTryAgain={onRefresh} onSignInAgain={() => prompt()} />
        {held}
      </>
    ),
  });
  // No workspace to show: none kept yet, none on the server, or none this app could read.
  const content = Option.match(view.snapshot, {
    // Nothing kept yet: loading, the failure in its place or not loaded yet, never "no workspace".
    onNone: () => (
      <>
        <NotLoaded
          failure={view.failure}
          loading={view.refreshing}
          loadingText={loadingWorkspacesText}
          notLoadedText={notLoadedText}
          onTryAgain={onRefresh}
          onSignInAgain={() => prompt()}
        />
        {held}
        {accountRow}
      </>
    ),
    onSome: ({ copy }) => {
      const dated = <DatedRow copy={copy} refreshing={view.refreshing} onRefresh={onRefresh} />;
      if (copy.workspaces.length === 0 && copy.unreadable === 0)
        return (
          <>
            <Text variant="heading">{noWorkspace.title}</Text>
            <Text>{noWorkspace.body(signedIn.url)}</Text>
            {dated}
            {failure}
            {notStarted ? (
              <Message kind="error" title={signOutNotStarted.what} body={signOutNotStarted.next} />
            ) : null}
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
          <Text variant="heading">{unreadableWorkspaces.title}</Text>
          <Text>{unreadableWorkspaces.body}</Text>
          {dated}
          {failure}
          {accountRow}
        </>
      );
    },
  });

  return (
    <ScrollView contentContainerStyle={styles.content} refreshControl={refreshControl}>
      {sessionNotice}
      {lost}
      {content}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space[4], gap: space[4] },
  chosen: { paddingBottom: space[4] },
  notices: { padding: space[4], gap: space[4] },
  agents: { padding: space[4], gap: space[4] },
  actions: { gap: space[3] },
  // space-8 in all: this margin over the content's space-4 gap.
  apart: { marginTop: space[8] - space[4] },
});
