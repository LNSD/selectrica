import { useAtomSet } from '@effect/atom-react';
import { useNavigation } from '@react-navigation/native';
import { useEffect } from 'react';
import { Text } from '../../design/text';
import { FormPage } from '../form-page';
import { closePrompt } from '../session';
import { SignInForm } from './form';
import { promptIntro } from './messages';

/**
 * The sign-in prompt of adr-004 decision 13, over the screen it interrupted: that screen and its input stay in place
 * beneath it, and closing it, signed in or not, returns there.
 */
export default function SignInAgain() {
  const navigation = useNavigation();
  const close = useAtomSet(closePrompt);
  // However it closes, by signing in, Back or a swipe, the prompt is closed. This screen's hold on the atom is already released when
  // this runs, and an atom nothing holds is interrupted at its first asynchronous step, so `closePrompt` must write
  // without waiting. `PromptHost` holds it too, for now.
  useEffect(() => () => close(), [close]);
  return (
    <FormPage>
      <Text>{promptIntro}</Text>
      <SignInForm onSignedIn={() => navigation.goBack()} />
    </FormPage>
  );
}
