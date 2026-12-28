import { useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { NavigationRow } from '../../design/rows';
import { homeOf } from '../home';
import { NothingYet } from '../launch-screen';
import { Replace } from '../replace';
import { sessionView } from '../session';
import { otherServerLabel } from './messages';
import { CodePage, EmailPage } from './pages';

/**
 * The email page of signing in to the active server, as setup remembered it. Signing in to another server to replace it
 * is `SignInToReplacement`. Back returns to setup with the choice as it was. Opened with nothing under it, as on a phone
 * an earlier build signed out and left with its server, "Choose another server" opens setup, unless there is an account
 * to show: signing out is then the way to leave the server. With no server, or one a sign-out is removing, the
 * session's home takes its place.
 */
export default function SignIn() {
  const navigation = useNavigation();
  const view = useAtomValue(sessionView);
  if (!AsyncResult.isSuccess(view)) return <NothingYet />;
  const session = view.value;
  if (session.status === 'none' || session.status === 'signing-out')
    return <Replace to={homeOf(session)} />;
  const { url } = session;
  return (
    <EmailPage
      // This screen stays mounted under setup: what was typed for one server is never offered to another.
      key={url}
      on={{ server: 'active', url }}
      after={
        // With an account to show, setup would only hand over to the places.
        navigation.canGoBack() || homeOf(session) !== 'SignIn' ? null : (
          <NavigationRow title={otherServerLabel} onPress={() => navigation.navigate('Setup')} />
        )
      }
    />
  );
}

/**
 * Entering the emailed code for the active server. Back returns to its email. With no server, or one a
 * sign-out is removing, the session's home takes its place.
 */
export function SignInCode() {
  const view = useAtomValue(sessionView);
  if (!AsyncResult.isSuccess(view)) return <NothingYet />;
  const session = view.value;
  if (session.status === 'none' || session.status === 'signing-out')
    return <Replace to={homeOf(session)} />;
  const { url } = session;
  // As for the email: a code typed for one server is never offered to another.
  return <CodePage key={url} on={{ server: 'active', url }} />;
}
