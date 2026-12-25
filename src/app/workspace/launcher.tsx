import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { NavigationRow } from '../../design/rows';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { AgentsButton } from '../agents/button';
import { RuntimesButton } from '../computers/button';
import {
  FailureNotice,
  HeldNotice,
  heldTap,
  NotLoaded,
  ScreenRetry,
} from '../request-state/request-view';
import { ScreenScroll } from '../screen-scroll';
import { openPrompt } from '../session';
import { signingOutText, signOutLabel, signOutNotStarted } from '../sign-in/messages';
import type { SignedInShown } from '../signed-in';
import {
  accountLabel,
  loadingWorkspacesText,
  notLoadedText,
  noWorkspace,
  unreadableWorkspaces,
} from './messages';
import { type NoneChosen, WorkspacePage } from './page';
import { DatedRow } from './parts';
import { tryWorkspacesAgain, useSavedList } from './view';

/** Until Settings has its own button here, the way to the account and signing out. */
const AccountRow = () => {
  const navigation = useNavigation();
  return <NavigationRow title={accountLabel} onPress={() => navigation.navigate('Account')} />;
};

/**
 * What Home shows a signed-in person (prd-007, "Choose a workspace and read its agents"): the chosen workspace, and one
 * button per view with the state that helps decide whether to open it. It draws what the phone holds at once, online or
 * offline, and never waits for the network.
 */
export const Launcher = (shown: SignedInShown) => {
  const navigation = useNavigation();
  return (
    <WorkspacePage
      notice={shown.notice}
      without={(view, lost) => <NoWorkspace {...shown} view={view} lost={lost} />}
    >
      {({ id }) => (
        <>
          <AgentsButton
            workspace={id}
            now={shown.now}
            onPress={() => navigation.navigate('Agents')}
          />
          <RuntimesButton
            workspace={id}
            now={shown.now}
            onPress={() => navigation.navigate('Runtimes')}
          />
          <AccountRow />
        </>
      )}
    </WorkspacePage>
  );
};

/**
 * In place of the buttons when no workspace can be shown: none kept on the phone yet, none on the server, or none this
 * app could read. The last two say how to go on, with a check again and signing out.
 */
const NoWorkspace = ({
  session,
  notice,
  signOut,
  now,
  view,
  lost,
}: SignedInShown & { readonly view: NoneChosen; readonly lost: ReactNode }) => {
  const refresh = useAtomSet(tryWorkspacesAgain);
  const lastTry = useAtomValue(tryWorkspacesAgain);
  const prompt = useAtomSet(openPrompt);
  const saved = useSavedList(view);
  const onRefresh = () => refresh();
  const onSignInAgain = () => prompt();
  const held = <HeldNotice until={heldTap(lastTry, view.failure)} />;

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
          onSignInAgain={onSignInAgain}
        />
        {held}
        <AccountRow />
      </>
    ),
    onSome: ({ copy }) => {
      const { title, body } =
        copy.unreadable === 0
          ? { title: noWorkspace.title, body: noWorkspace.body(session.url) }
          : unreadableWorkspaces;
      return (
        <>
          <Text variant="heading">{title}</Text>
          <Text>{body}</Text>
          <DatedRow stale={saved} copy={copy} now={now} refreshing={view.refreshing} />
          {Option.match(view.failure, {
            onNone: () => null,
            onSome: (failure) => (
              <>
                <FailureNotice
                  failure={failure}
                  onTryAgain={onRefresh}
                  onSignInAgain={onSignInAgain}
                />
                {held}
              </>
            ),
          })}
          {signOut.notStarted ? (
            <Message kind="error" title={signOutNotStarted.what} body={signOutNotStarted.next} />
          ) : null}
          <View style={styles.actions}>
            <ScreenRetry
              kind="primary"
              label={noWorkspace.checkAgain}
              onPress={onRefresh}
              busy={view.refreshing}
            />
            <Button
              kind="secondary"
              label={signOutLabel}
              onPress={signOut.onSignOut}
              busy={signOut.signingOut}
              taskText={signingOutText}
            />
          </View>
        </>
      );
    },
  });

  return (
    <ScreenScroll>
      {notice}
      {lost}
      {content}
    </ScreenScroll>
  );
};

const styles = StyleSheet.create({
  actions: { gap: space[3] },
});
