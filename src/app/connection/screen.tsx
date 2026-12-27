import { useAtomSet } from '@effect/atom-react';
import { Option } from 'effect';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AccessibilityInfo, RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FactTile, FactTiles } from '../../design/fact-tile';
import { Message } from '../../design/message';
import { Panel } from '../../design/panel';
import { space } from '../../design/space';
import { Checks } from '../../design/status';
import { StatusCard, type StatusCardProps, spokenStatus } from '../../design/status-card';
import { Text } from '../../design/text';
import type { Status } from '../../services/connection-status';
import { DiagnosticsCard } from '../diagnostics/card';
import { CopyDiagnostics } from '../diagnostics/copy';
import { NothingYet } from '../launch-screen';
import { openPrompt } from '../session';
import { signOutLabel, signOutNotStarted } from '../sign-in/messages';
import { SignedIn, type SignedInShown } from '../signed-in';
import { checkConnectionLabel, checkingText } from './messages';
import { cardOf, lastFailureOf, ranAt, securityOf, stepsOf, versionOf } from './shown';
import { checkNow, useConnectionStatus } from './view';

/**
 * The connection to the server, checked as the screen opens: whether it works, why not and what to do next, then what a
 * check found and the facts worth telling whoever runs the server. Who is signed in is on Account. It draws the app's
 * one connection status and works out none of it.
 */
export default function Connection() {
  return <SignedIn>{(shown) => <Shown {...shown} />}</SignedIn>;
}

const Shown = (shown: SignedInShown) => {
  const status = useConnectionStatus();
  return status === undefined ? <NothingYet /> : <Details {...shown} status={status} />;
};

/** Speaks `words` once each time a check ends while the screen is open. */
const useAnnounceEnd = (lastCheck: Status['lastCheck'], words: string) => {
  const latest = useRef(words);
  latest.current = words;
  const ended = Option.getOrUndefined(lastCheck);
  const spoken = useRef(ended);
  useEffect(() => {
    if (ended === spoken.current) return;
    spoken.current = ended;
    if (ended !== undefined) AccessibilityInfo.announceForAccessibility(latest.current);
  }, [ended]);
};

/**
 * Has one check run to its end as the screen opens, while signed in; one that runs already is that one. As the app
 * starts, the status refuses a check until it knows of the account, and as it learns of it forgets one that runs or has
 * just ended. It also refuses one while another try runs, as the bar's. So it is asked again at each change of the
 * status, until it holds the result of one that ended since.
 */
const useCheckOnOpening = (status: Status, check: () => void) => {
  const lastCheck = Option.getOrUndefined(status.lastCheck);
  const before = useRef(lastCheck);
  const start = useEffectEvent(check);
  useEffect(() => {
    const isChecked = lastCheck !== undefined && lastCheck !== before.current;
    if (!isChecked && !status.retrying && status.verdict !== 'signed-out') start();
  }, [status, lastCheck]);
};

const Details = ({
  session,
  account,
  signOut,
  status,
}: SignedInShown & {
  readonly status: Status;
}) => {
  const { bottom, left, right } = useSafeAreaInsets();
  const check = useAtomSet(checkNow);
  const signInAgain = useAtomSet(openPrompt);
  const { verdict, retrying } = status;
  useCheckOnOpening(status, check);

  const [pulled, setPulled] = useState(false);
  useEffect(() => {
    if (!retrying) setPulled(false);
  }, [retrying]);

  const known = { status, session, name: account.name, now: Date.now() };
  const { action, offersSignOut, ...card } = cardOf(known);
  let button: StatusCardProps['action'];
  if (action?.does === 'check')
    button = {
      label: action.label,
      onPress: () => check(),
      busy: retrying,
      taskText: checkingText,
    };
  if (action?.does === 'sign-in-again')
    button = { label: action.label, onPress: () => signInAgain() };
  useAnnounceEnd(status.lastCheck, spokenStatus(card));

  const { encrypted, ...security } = securityOf(session.url);
  return (
    <ScrollView
      // The last line clears the bottom inset, and in landscape the buttons clear a system bar at the side.
      contentContainerStyle={[
        styles.content,
        {
          paddingBottom: space[4] + bottom,
          paddingLeft: space[4] + left,
          paddingRight: space[4] + right,
        },
      ]}
      refreshControl={
        // Signed out, the next step is to sign in again and no control checks.
        verdict === 'signed-out' ? undefined : (
          <RefreshControl
            refreshing={pulled && retrying}
            onRefresh={() => {
              setPulled(true);
              check();
            }}
          />
        )
      }
    >
      <StatusCard
        {...card}
        action={button}
        otherwise={offersSignOut ? { label: signOutLabel, onPress: signOut.onSignOut } : undefined}
        refresh={
          card.state === 'connected'
            ? { name: checkConnectionLabel, onPress: () => check(), busy: retrying }
            : undefined
        }
      />
      {signOut.notStarted ? (
        <Message kind="error" title={signOutNotStarted.what} body={signOutNotStarted.next} />
      ) : null}
      <Checks title="Checks" ran={ranAt(known)} steps={stepsOf(known)} />
      <FactTiles>
        <FactTile about={encrypted ? 'encrypted' : 'not-encrypted'} {...security} />
        <FactTile about="server" {...versionOf(known)} />
        <FactTile about="failure" {...lastFailureOf(known)} />
      </FactTiles>
      <Panel title="Address">
        <Text lineBreakStrategyIOS="standard" textBreakStrategy="simple">
          {session.url}
        </Text>
      </Panel>
      <DiagnosticsCard />
      <CopyDiagnostics url={session.url} signIn={session} status={status} />
    </ScrollView>
  );
};

const styles = StyleSheet.create({ content: { padding: space[4], gap: space[3] } });
