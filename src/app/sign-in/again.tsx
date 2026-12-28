import { useAtomSet, useAtomValue } from '@effect/atom-react';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useEffect } from 'react';
import { Text } from '../../design/text';
import { useClose } from '../close';
import { FormPage } from '../form-page';
import { homeOf } from '../home';
import { NothingYet } from '../launch-screen';
import { Replace } from '../replace';
import { closePrompt, sessionView } from '../session';
import { SignInForm } from './form';
import { promptIntro } from './messages';

/**
 * The sign-in prompt of adr-004 decision 13, over the screen it interrupted: that screen and its input stay in place
 * beneath it, and closing it, signed in or not, returns there. Opened by a cold link over nothing, signing in opens the places.
 * With no account whose sign-in could be renewed, or while a sign-out runs, the session's home takes its place.
 */
export default function SignInAgain() {
  const leave = useClose();
  const view = useAtomValue(sessionView);
  const close = useAtomSet(closePrompt);
  // However it closes, by signing in, Back or a swipe, the prompt is closed. This screen's hold on the atom is already released when
  // this runs, and an atom nothing holds is interrupted at its first asynchronous step, so `closePrompt` must write
  // without waiting. `PromptHost` holds it too, for now.
  useEffect(() => () => close(), [close]);
  if (!AsyncResult.isSuccess(view)) return <NothingYet />;
  const home = homeOf(view.value);
  if (home !== 'Places' || view.value.status === 'signing-out') return <Replace to={home} />;
  return (
    <FormPage>
      <Text>{promptIntro}</Text>
      <SignInForm onSignedIn={leave} />
    </FormPage>
  );
}
