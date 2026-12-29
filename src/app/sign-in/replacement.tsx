import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { Effect, Option } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useEffect, useState } from 'react';
import { appRuntime } from '../../runtime/runtime';
import { Environments, type StagedServer } from '../../services/environment/environments';
import { leaveReplacement } from '../../services/server-choice';
import { NothingYet } from '../launch-screen';
import { Replace } from '../replace';
import { CodePage, EmailPage } from './pages';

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
  return <EmailPage on={{ server: staged, url: environment.url }} />;
};

/** The replacement staged when the screen opened, read once; undefined until it is read. */
const useStagedAtOpening = () => {
  const [atOpening] = useState(() => appRuntime.atom(readStaged));
  const staged = useAtomValue(atOpening);
  return AsyncResult.isSuccess(staged) ? staged.value : undefined;
};

/**
 * The email page of signing in to the server that will replace the one in use, which stays in use, signed in and with
 * its data, until this succeeds (prd-007, "Settings and updates"; adr-014 decision 8). The replacement is read once, when the screen opens,
 * so what is typed here only ever goes to the server the heading names.
 */
export default function SignInToReplacement() {
  const staged = useStagedAtOpening();
  if (staged === undefined) return <NothingYet />;
  // Opened from a link with nothing staged: the app opens as a start does.
  if (Option.isNone(staged)) return <Replace to="Places" />;
  return <Replacement staged={staged.value} />;
}

/** Entering the emailed code for the replacement. Back returns to its email, and the replacement stays staged. */
export function SignInToReplacementCode() {
  const staged = useStagedAtOpening();
  if (staged === undefined) return <NothingYet />;
  if (Option.isNone(staged)) return <Replace to="Places" />;
  return <CodePage on={{ server: staged.value, url: staged.value.environment.url }} />;
}
