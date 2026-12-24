import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { type ReactNode, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { Waiting } from '../design/busy';
import { Button } from '../design/button';
import { Message } from '../design/message';
import type { AccountRecord, SessionView } from '../services/session';
import { useSignOut } from './account/sign-out';
import { homeOf } from './home';
import { NothingYet } from './launch-screen';
import { Replace } from './replace';
import { signInAgainLabel } from './request-state/messages';
import { openPrompt, sessionView } from './session';
import { signedOutNotice, signingOutText, unreadableNotice } from './sign-in/messages';

/** A session that can show an account: signed in, or ended with the account's copy kept. */
type Connected = Extract<SessionView, { status: 'signed-in' | 'signed-out' }>;

/** What a signed-in screen is given to draw. */
export interface SignedInShown {
  readonly session: Connected;
  readonly account: AccountRecord;
  /** That the sign-in ended or cannot be read; null when there is nothing to say. The screen places it. */
  readonly notice: ReactNode;
  readonly signOut: ReturnType<typeof useSignOut>;
  /** A time on the current day, which decides whether a load time reads as today's; not a running clock. */
  readonly now: number;
}

/** What the person is told of a sign-in that ended with its copy kept, or that the phone cannot read. */
const SessionNotice = ({ ended }: { readonly ended: boolean }) => {
  const prompt = useAtomSet(openPrompt);
  return ended ? (
    <Message
      kind="warning"
      title={signedOutNotice.what}
      body={signedOutNotice.next}
      actions={<Button kind="secondary" label={signInAgainLabel} onPress={() => prompt()} />}
    />
  ) : (
    <Message kind="warning" title={unreadableNotice.what} body={unreadableNotice.next} />
  );
};

/** The first moment of the day after `now`, in the phone's own time zone. */
const nextDay = (now: number) => {
  const day = new Date(now);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
};

/**
 * Every signed-in screen renders inside this. With an account to show, its children draw it; with none, the screen
 * hands over to the session's home. While the screen's own sign-out runs it says so instead, since that ends by opening
 * sign-in itself.
 */
export const SignedIn = ({
  children,
  otherwise = (session) => <Replace to={homeOf(session)} />,
}: {
  readonly children: (shown: SignedInShown) => ReactNode;
  /** Drawn with no account to show, by the screen a start opens on; any other hands over. */
  readonly otherwise?: (session: SessionView) => ReactNode;
}) => {
  const view = useAtomValue(sessionView);
  const signOut = useSignOut();
  const [now, setNow] = useState(Date.now);
  // The day turns while a screen is open, or while the app is away, when no timer runs.
  useEffect(() => {
    const update = () => setNow(Date.now());
    const midnight = setTimeout(update, nextDay(now) - Date.now());
    const change = AppState.addEventListener('change', (state) => {
      if (state === 'active') update();
    });
    return () => {
      clearTimeout(midnight);
      change.remove();
    };
  }, [now]);
  if (!AsyncResult.isSuccess(view)) return <NothingYet />;
  const session = view.value;
  const gone = signOut.signingOut ? (
    <Waiting mode="area" text={signingOutText} />
  ) : (
    otherwise(session)
  );
  if (session.status === 'none' || session.status === 'signing-out') return gone;
  const account = session.status === 'signed-in' ? Option.some(session.account) : session.account;
  if (Option.isNone(account)) return gone;
  const ended = session.status === 'signed-out';
  const notice = ended || session.unreadable ? <SessionNotice ended={ended} /> : null;
  return children({ session, account: account.value, notice, signOut, now });
};
