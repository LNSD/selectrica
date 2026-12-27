import { useAtomValue } from '@effect/atom-react';
import { CommonActions, useIsFocused, useNavigation } from '@react-navigation/native';
import { Effect } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useEffect, useLayoutEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { cloudUrl } from '../client/server';
import { appRuntime } from '../runtime/runtime';
import { type LeftOff, leftOff } from '../services/server-choice';
import { holdsWelcome } from './home';
import { NothingYet } from './launch-screen';
import { WelcomeScreen, welcomeTitle } from './setup/welcome';
import { pagesOf } from './sign-in/pages';
import { SignedIn } from './signed-in';
import { Launcher } from './workspace/launcher';

/** Its name in the navigator while it is the launcher, which has no app bar to show it in. */
export const homeTitle = 'Home';

/**
 * Home, where a start opens: the launcher with an account to show (prd-007, "Choose a workspace and read its agents").
 * It hands over to nothing then, so there is only ever one. With no account, a start opens the page left before a
 * restart, over the ones that lead to it; Welcome when there is none. A sign-out runs behind Welcome.
 */
export default function Home() {
  const { top } = useSafeAreaInsets();
  return (
    <SignedIn
      otherwise={(session) => (
        <Resume connected={!holdsWelcome(session)} signingOut={session.status === 'signing-out'} />
      )}
    >
      {(shown) => (
        // With no app bar, this keeps what scrolls clear of the status bar.
        <View style={[styles.launcher, { paddingTop: top }]}>
          <Launcher {...shown} />
        </View>
      )}
    </SignedIn>
  );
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

/** During a sign-out nothing is taken up: what is left on the phone is being removed. */
const nothingLeft: Effect.Effect<LeftOff> = Effect.succeed({ at: 'welcome' });

/**
 * Welcome, in place; or the page left before a restart, over the ones that lead to it. Read once: a server chosen from
 * Welcome leaves this under the pages it opens, and Welcome stays as it is when a sign-out ends.
 */
const Resume = ({
  connected,
  signingOut,
}: {
  readonly connected: boolean;
  readonly signingOut: boolean;
}) => {
  const navigation = useNavigation();
  const focused = useIsFocused();
  // Only the launcher goes without the app bar: Welcome, drawn here in place, has its own page's bar and title.
  // The launcher can take its place on this same screen, as when a sign-in ends after the person went back.
  useLayoutEffect(() => {
    navigation.setOptions({ title: welcomeTitle, headerShown: true });
    return () => navigation.setOptions({ title: homeTitle, headerShown: false });
  }, [navigation]);
  const [atOpening] = useState(() => ({
    connected,
    left: appRuntime.atom(signingOut ? nothingLeft : leftOff(connected)),
  }));
  const result = useAtomValue(atOpening.left);
  const left = AsyncResult.isSuccess(result) ? result.value : undefined;
  useEffect(() => {
    // Under another screen, it leaves that screen alone.
    if (left === undefined || !focused) return;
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
  }, [navigation, left, atOpening, focused]);
  return left?.at === 'welcome' ? <WelcomeScreen /> : <NothingYet />;
};

const styles = StyleSheet.create({ launcher: { flex: 1 } });
