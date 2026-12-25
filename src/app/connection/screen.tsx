import { useAtomSet } from '@effect/atom-react';
import { useIsFocused } from '@react-navigation/native';
import { Option } from 'effect';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FactTile, FactTiles } from '../../design/fact-tile';
import { Panel } from '../../design/panel';
import { PersonPanel } from '../../design/person';
import { space } from '../../design/space';
import { Checks } from '../../design/status';
import { StatusCard, type StatusCardProps, spokenStatus } from '../../design/status-card';
import { Text } from '../../design/text';
import type { Status } from '../../services/connection-status';
import { NothingYet } from '../launch-screen';
import { openPrompt } from '../session';
import { SignedIn, type SignedInShown } from '../signed-in';
import {
  checkConnectionLabel,
  checkingText,
  lastSignedInAsTitle,
  signedInAsTitle,
  signInKindText,
} from './messages';
import { cardOf, lastFailureOf, ranAt, securityOf, stepsOf, versionOf } from './shown';
import { checkNow, toldConnected, useConnectionStatus } from './view';

/**
 * The connection to the server: whether it works, why not and what to do next, then what a check found, who is signed
 * in and the facts worth telling whoever runs the server. It draws the app's one connection
 * status and works out none of it.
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

const Details = ({
  session,
  account,
  status,
}: SignedInShown & {
  readonly status: Status;
}) => {
  const inFront = useIsFocused();
  const { bottom, left, right } = useSafeAreaInsets();
  const check = useAtomSet(checkNow);
  const told = useAtomSet(toldConnected);
  const signInAgain = useAtomSet(openPrompt);
  const { verdict, retrying } = status;

  // The card says "Connected" itself, so nothing has to tell it on the screen the person goes back to.
  useEffect(() => {
    if (inFront && verdict === 'connected') told();
  }, [inFront, verdict, told]);

  const [pulled, setPulled] = useState(false);
  useEffect(() => {
    if (!retrying) setPulled(false);
  }, [retrying]);

  const known = { status, session, name: account.name, now: Date.now() };
  const { action, ...card } = cardOf(known);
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

  const signedIn = session.status === 'signed-in';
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
        refresh={
          card.state === 'connected'
            ? { name: checkConnectionLabel, onPress: () => check(), busy: retrying }
            : undefined
        }
      />
      <Checks title="Checks" ran={ranAt(known)} steps={stepsOf(known)} />
      <PersonPanel
        title={signedIn ? signedInAsTitle : lastSignedInAsTitle}
        name={account.name}
        email={account.email}
        detail={
          signedIn
            ? Option.getOrUndefined(Option.map(session.kind, (kind) => signInKindText[kind]))
            : undefined
        }
      />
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
    </ScrollView>
  );
};

const styles = StyleSheet.create({ content: { padding: space[4], gap: space[3] } });
