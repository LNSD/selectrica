import { Button } from '../../design/button';
import { Message } from '../../design/message';
import { DetailRow } from '../../design/rows';
import { ScreenScroll } from '../screen-scroll';
import { signingOutText, signOutLabel, signOutNotStarted } from '../sign-in/messages';
import { SignedIn } from '../signed-in';

/** The signed-in account on the active server, its server, and signing out. */
export default function Account() {
  return (
    <SignedIn>
      {({ session, account, notice, signOut }) => (
        <ScreenScroll>
          {notice}
          <DetailRow label="Name" value={account.name} />
          <DetailRow label="Email" value={account.email} />
          <DetailRow label="Server" value={session.url} />
          {signOut.notStarted ? (
            <Message kind="error" title={signOutNotStarted.what} body={signOutNotStarted.next} />
          ) : null}
          <Button
            kind="secondary"
            label={signOutLabel}
            onPress={signOut.onSignOut}
            busy={signOut.signingOut}
            taskText={signingOutText}
          />
        </ScreenScroll>
      )}
    </SignedIn>
  );
}
