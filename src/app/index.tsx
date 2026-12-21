import { useAtomValue } from '@effect/atom-react';
import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { SetupScreen } from '../setup/screen';
import { sessionView } from '../sign-in/view';
import { Replace } from './replace';

/**
 * Where a start opens: setup, in place, until the first connection (prd-007, "Connect and sign in"); the account's
 * screen once signed in, or after a refusal with its copy kept; sign-in after signing out, keeping the server.
 */
export default function Start() {
  const view = useAtomValue(sessionView);
  if (!AsyncResult.isSuccess(view)) return null;
  const session = view.value;
  if (session.status === 'signed-in') return <Replace to="Workspace" />;
  if (session.status === 'signed-out' && Option.isSome(session.account))
    return <Replace to="Workspace" />;
  if (session.status === 'signed-out' && session.connected) return <Replace to="SignIn" />;
  return <SetupScreen />;
}
