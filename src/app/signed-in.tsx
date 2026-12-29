import { useAtomValue } from '@effect/atom-react';
import { Option } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { type ReactNode, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { Message } from '../design/message';
import type { AccountRecord, SessionView } from '../services/session';
import { useSignOut } from './account/sign-out';
import { homeOf } from './home';
import { NothingYet } from './launch-screen';
import { Replace } from './replace';
import { sessionView } from './session';
import { unreadableNotice } from './sign-in/messages';

/** A session that can show an account: signed in, or ended with the account's copy kept. */
type Connected = Extract<SessionView, { status: 'signed-in' | 'signed-out' }>;

/** What a signed-in screen is given to draw. */
export interface SignedInShown {
  readonly session: Connected;
  readonly account: AccountRecord;
  /** That the phone cannot read the sign-in; null when it can. The screen places it. The connection notice says signed out. */
  readonly notice: ReactNode;
  readonly signOut: Omit<ReturnType<typeof useSignOut>, 'prompt'>;
  /** A time on the current day, which decides whether a load time reads as today's; not a running clock. */
  readonly now: number;
}

/** The first moment of the day after `now`, in the phone's own time zone. */
const nextDay = (now: number) => {
  const day = new Date(now);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
};

/**
 * Every signed-in screen renders inside this. With an account to show, its children draw it; with none, the screen
 * hands over to the session's home, as it does once a sign-out has started.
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
  const { prompt, ...signOut } = useSignOut(
    AsyncResult.isSuccess(view) &&
      view.value.status === 'signed-in' &&
      Option.contains(view.value.kind, 'token'),
  );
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
  if (session.status === 'none' || session.status === 'signing-out') return otherwise(session);
  const account = session.status === 'signed-in' ? Option.some(session.account) : session.account;
  if (Option.isNone(account)) return otherwise(session);
  const notice =
    session.status === 'signed-in' && session.unreadable ? (
      <Message kind="warning" title={unreadableNotice.what} body={unreadableNotice.next} />
    ) : null;
  return (
    <>
      {children({ session, account: account.value, notice, signOut, now })}
      {prompt}
    </>
  );
};
