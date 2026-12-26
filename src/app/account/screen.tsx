import { useAtomSet } from '@effect/atom-react';
import { Option } from 'effect';
import { Button } from '../../design/button';
import { ExitButton } from '../../design/exit-button';
import { Group } from '../../design/group';
import { Message } from '../../design/message';
import { PersonHeading } from '../../design/person';
import { space } from '../../design/space';
import { StateRow } from '../../design/state-row';
import { signInEndedText } from '../connection/messages';
import { ScreenScroll } from '../screen-scroll';
import { openPrompt } from '../session';
import { promptTitle, signingOutText, signOutLabel, signOutNotStarted } from '../sign-in/messages';
import { SignedIn, type SignedInShown } from '../signed-in';
import { signedInText, signInKindText, signInTitle } from './messages';

/** Who is signed in and how, what to do once the sign-in has ended, and signing out. */
export default function Account() {
  return <SignedIn>{(shown) => <Shown {...shown} />}</SignedIn>;
}

const Shown = ({ session, account, notice, signOut }: SignedInShown) => {
  const signInAgain = useAtomSet(openPrompt);
  const ended = session.status === 'signed-out';
  return (
    <ScreenScroll gap={space[6]}>
      {notice}
      <PersonHeading name={account.name} email={account.email} />
      <Group title={signInTitle}>
        {ended ? (
          <StateRow mark="signed-out" title={signInEndedText.title} line={signInEndedText.body} />
        ) : (
          <StateRow
            // The notice says that the phone cannot read it.
            mark={session.unreadable ? 'sign-in-not-checked' : 'connected'}
            title={signedInText}
            line={Option.getOrUndefined(Option.map(session.kind, (kind) => signInKindText[kind]))}
          />
        )}
      </Group>
      {ended ? <Button kind="primary" label={promptTitle} onPress={() => signInAgain()} /> : null}
      {signOut.notStarted ? (
        <Message kind="error" title={signOutNotStarted.what} body={signOutNotStarted.next} />
      ) : null}
      <ExitButton
        label={signOutLabel}
        onPress={signOut.onSignOut}
        busy={signOut.signingOut}
        taskText={signingOutText}
      />
    </ScreenScroll>
  );
};
