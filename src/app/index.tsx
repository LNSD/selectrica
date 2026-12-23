import { useAtomValue } from '@effect/atom-react';
import { CommonActions, useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { useEffect } from 'react';
import { Replace } from './replace';
import { sessionView } from './session';
import { useKeptAddress } from './setup/kept-address';
import { WelcomeScreen } from './setup/welcome';

/**
 * Where a start opens: setup until the first connection (prd-007, "Connect and sign in"); the account's
 * screen once signed in, or after a refusal with its copy kept; sign-in after signing out, keeping the server.
 */
export default function Start() {
  const view = useAtomValue(sessionView);
  if (!AsyncResult.isSuccess(view)) return null;
  const session = view.value;
  if (session.status === 'signed-in') return <Replace to="Workspace" />;
  // Sign-in opens while signing out goes on; one the phone stopped is told there, and finished.
  if (session.status === 'signing-out') return <Replace to="SignIn" />;
  if (session.status === 'signed-out' && Option.isSome(session.account))
    return <Replace to="Workspace" />;
  if (session.status === 'signed-out' && session.connected) return <Replace to="SignIn" />;
  return <Setup />;
}

/** Welcome, in place; or, with a self-hosted address kept from before a restart, the server step over it. */
const Setup = () => {
  const navigation = useNavigation();
  const kept = useKeptAddress();
  const resumes = kept !== undefined && kept !== '';
  useEffect(() => {
    if (resumes)
      navigation.dispatch(
        CommonActions.reset({ index: 1, routes: [{ name: 'Setup' }, { name: 'SelfHosted' }] }),
      );
  }, [navigation, resumes]);
  return kept === '' ? <WelcomeScreen /> : null;
};
