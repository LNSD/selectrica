import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Effect, Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { space } from '../../design/space';
import { appRuntime } from '../../runtime/runtime';
import { Environments, type StagedServer } from '../../services/environment/environments';
import { leaveReplacement } from '../../services/server-choice';
import { Replace } from '../replace';
import { SignInForm } from './form';
import { ServerHeading } from './heading';

const readStaged = Effect.flatMap(Environments, (environments) => environments.staged);
const leave = appRuntime.fn(leaveReplacement);

const Replacement = ({ staged }: { readonly staged: StagedServer }) => {
  const navigation = useNavigation();
  const leaveNow = useAtomSet(leave);
  const { environment } = staged;
  // Leaving by Back gives the replacement up; once signed in it is the active server, which this leaves alone. Closing
  // the app is not leaving: the replacement is kept, so choosing it again goes on where the person was.
  useEffect(
    () => navigation.addListener('beforeRemove', () => leaveNow(environment.key)),
    [navigation, leaveNow, environment.key],
  );
  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <ServerHeading url={environment.url} />
      <SignInForm
        on={staged}
        // The old server's data is gone, so no screen before this one is left to go back to.
        onSignedIn={() => navigation.reset({ index: 0, routes: [{ name: 'Workspace' }] })}
      />
    </ScrollView>
  );
};

/**
 * Signing in to the server that will replace the one in use, which stays in use, signed in and with its data, until this
 * succeeds (prd-007, "Settings and updates"; adr-014 decision 8). The replacement is read once, when the screen opens,
 * so what is typed here only ever goes to the server the heading names.
 */
export default function SignInToReplacement() {
  const [atOpening] = useState(() => appRuntime.atom(readStaged));
  const staged = useAtomValue(atOpening);
  if (!AsyncResult.isSuccess(staged)) return null;
  // Opened from a link with nothing staged: the app opens as a start does.
  if (Option.isNone(staged.value)) return <Replace to="Home" />;
  return <Replacement staged={staged.value.value} />;
}

const styles = StyleSheet.create({ content: { padding: space[4], gap: space[4] } });
