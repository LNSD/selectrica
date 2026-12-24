import { useAtomValue } from '@effect/atom-react';
import { CommonActions, useNavigation } from '@react-navigation/native';
import { AsyncResult } from 'effect/reactivity';
import { useEffect, useState } from 'react';
import { cloudUrl } from '../client/server';
import { appRuntime } from '../runtime/runtime';
import { type LeftOff, leftOff } from '../services/server-choice';
import { homeOf } from './home';
import { NothingYet } from './launch-screen';
import { Replace } from './replace';
import { sessionView } from './session';
import { WelcomeScreen } from './setup/welcome';
import { pagesOf } from './sign-in/pages';

/**
 * Where a start opens: the session's home (prd-007, "Connect and sign in"). With no account and no sign-out running,
 * that is the page left before a restart, over the ones that lead to it; Welcome when there is none.
 */
export default function Start() {
  const view = useAtomValue(sessionView);
  if (!AsyncResult.isSuccess(view)) return <NothingYet />;
  const session = view.value;
  const home = homeOf(session);
  if (home === 'Workspace' || session.status === 'signing-out') return <Replace to={home} />;
  return <Resume connected={session.status === 'signed-out' && session.connected} />;
}

/** The pages of a sign-in left unfinished, first to last, so Back goes through them as before the restart. */
const signInPages = ({ server, enteringCode }: Extract<LeftOff, { at: 'sign-in' }>) => {
  const { email, code } = pagesOf[server];
  return enteringCode ? [email, code] : [email];
};

const pagesLeft = (left: LeftOff, connected: boolean) => {
  switch (left.at) {
    case 'welcome':
      return [];
    case 'server-step':
      return ['Setup', 'SelfHosted'] as const;
    case 'sign-in': {
      if (connected) return signInPages(left);
      const before =
        left.url === cloudUrl ? (['Setup'] as const) : (['Setup', 'SelfHosted'] as const);
      return [...before, ...signInPages(left)];
    }
  }
};

/**
 * Welcome, in place; or the page left before a restart, over the ones that lead to it. Read once: a server chosen from
 * Welcome leaves this under the pages it opens.
 */
const Resume = ({ connected }: { readonly connected: boolean }) => {
  const navigation = useNavigation();
  const [atOpening] = useState(() => ({
    connected,
    left: appRuntime.atom(leftOff(connected)),
  }));
  const result = useAtomValue(atOpening.left);
  const left = AsyncResult.isSuccess(result) ? result.value : undefined;
  useEffect(() => {
    if (left === undefined) return;
    const pages = pagesLeft(left, atOpening.connected);
    if (pages.length > 0)
      navigation.dispatch(({ routes }) =>
        CommonActions.reset({
          index: pages.length - 1,
          // A page already open, as when a link to home arrives, stays as the person left it.
          routes: pages.map((name) => {
            const open = routes.find((route) => route.name === name);
            return open === undefined ? { name } : { name, key: open.key, params: open.params };
          }),
        }),
      );
  }, [navigation, left, atOpening]);
  return left?.at === 'welcome' ? <WelcomeScreen /> : <NothingYet />;
};
