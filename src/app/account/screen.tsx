import { useAtomSet } from '@effect/atom-react';
import { Option } from 'effect';
import { Button } from '../../design/button';
import { ExitButton } from '../../design/exit-button';
import { FactRows } from '../../design/fact-card';
import { Group } from '../../design/group';
import { LongText } from '../../design/long-text';
import { Message } from '../../design/message';
import { PersonHeading } from '../../design/person';
import { space } from '../../design/space';
import { StateRow } from '../../design/state-row';
import { signInEndedText } from '../connection/messages';
import { ScreenScroll } from '../screen-scroll';
import { openPrompt } from '../session';
import { promptTitle, signingOutText, signOutLabel, signOutNotStarted } from '../sign-in/messages';
import { SignedIn, type SignedInShown } from '../signed-in';
import { dayWithYear } from '../when';
import {
  aboutPersonTitle,
  detailLabels,
  detailsTitle,
  signedInText,
  signInKindText,
  signInTitle,
} from './messages';
import { usePersonPicture } from './picture';

/** Who is signed in and how, what the server knows of them, what to do once the sign-in has ended, and signing out. */
export default function Account() {
  return <SignedIn>{(shown) => <Shown {...shown} />}</SignedIn>;
}

const Shown = ({ session, account, notice, signOut }: SignedInShown) => {
  const signInAgain = useAtomSet(openPrompt);
  const picture = usePersonPicture(account.id);
  const ended = session.status === 'signed-out';
  const { github, created, about } = account;
  const joined = created === undefined ? undefined : dayWithYear(created);
  const details = [
    ...(github === undefined ? [] : [{ label: detailLabels.github, value: github }]),
    ...(joined === undefined ? [] : [{ label: detailLabels.joined, value: joined }]),
  ];
  return (
    <ScreenScroll gap={space[6]}>
      {notice}
      <PersonHeading name={account.name} email={account.email} image={picture} />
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
      {details.length === 0 ? null : (
        <Group title={detailsTitle}>
          <FactRows facts={details} />
        </Group>
      )}
      {about === undefined ? null : (
        <Group title={aboutPersonTitle}>
          <LongText text={about} />
        </Group>
      )}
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
