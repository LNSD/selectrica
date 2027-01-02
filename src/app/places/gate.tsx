import { useAtomValue } from '@effect/atom-react';
import {
  CommonActions,
  useIsFocused,
  useNavigation,
  useNavigationState,
} from '@react-navigation/native';
import { Effect } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { type ReactNode, useEffect, useLayoutEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { cloudUrl } from '../../client/server';
import { appRuntime } from '../../runtime/runtime';
import { type LeftOff, leftOff } from '../../services/server-choice';
import { WithPill } from '../connection/layout';
import { holdsWelcome } from '../home';
import { NothingYet } from '../launch-screen';
import { WelcomeScreen, welcomeTitle } from '../setup/welcome';
import { pagesOf } from '../sign-in/pages';
import { SignedIn, type SignedInShown } from '../signed-in';
import { useChosen } from '../workspace/page';
import { NoWorkspace } from './no-workspace';
import { openingPlace } from './rules';

/**
 * Holds the places, and so their bar, back until there is an account and a workspace to show. With no account, a start
 * opens the page left before a restart, over the ones that lead to it; Welcome when there is none. A sign-out runs behind
 * Welcome. With no workspace, a page says why.
 */
export const Gate = ({ children }: { readonly children: ReactNode }) => (
  <SignedIn
    otherwise={(session) => (
      <Resume connected={!holdsWelcome(session)} signingOut={session.status === 'signing-out'} />
    )}
  >
    {(shown) => <WithWorkspace shown={shown}>{children}</WithWorkspace>}
  </SignedIn>
);

const WithWorkspace = ({
  shown,
  children,
}: {
  readonly shown: SignedInShown;
  readonly children: ReactNode;
}) => {
  const { top } = useSafeAreaInsets();
  const { view, chosen, lost } = useChosen();
  if (view === undefined) return <NothingYet />;
  if (chosen !== undefined) return children;
  return (
    // With no title bar, this keeps what scrolls clear of the status bar.
    <View style={[styles.page, { paddingTop: top }]}>
      <WithPill>
        <NoWorkspace {...shown} view={view} lost={lost} />
      </WithPill>
    </View>
  );
};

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
 * Puts the opening place under Welcome while it `isShown`, when a link asked for another: Back would go through those, with
 * Welcome on each. In the layout of the places the state read is their own, and what is dispatched goes to the root stack.
 */
const useOpeningPlaceUnder = (isShown: boolean) => {
  const navigation = useNavigation();
  const asked = useNavigationState(({ routes, index }) => routes[index]?.name);
  useEffect(() => {
    if (!isShown || asked === openingPlace) return;
    navigation.dispatch((state) =>
      CommonActions.reset({
        ...state,
        routes: state.routes.map((route) =>
          route.name === 'Places'
            ? { name: route.name, key: route.key, state: { routes: [{ name: openingPlace }] } }
            : route,
        ),
      }),
    );
  }, [navigation, isShown, asked]);
};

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
  // Only the places go without the title bar: Welcome, drawn here in place, has its own page's bar and title.
  // The places can take its place on this same screen, as when a sign-in ends after the person went back.
  useLayoutEffect(() => {
    navigation.setOptions({ title: welcomeTitle, headerShown: true });
    return () => navigation.setOptions({ title: '', headerShown: false });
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
          // A page already open, as when a link to a place arrives, stays as the person left it.
          routes: pages.map((name) => {
            const open = routes.find((route) => route.name === name);
            return open === undefined ? { name } : { name, key: open.key, params: open.params };
          }),
        }),
      );
  }, [navigation, left, atOpening, focused]);
  useOpeningPlaceUnder(left?.at === 'welcome' && focused);
  if (left?.at === 'welcome') return <WelcomeScreen />;
  // Under a screen a link opened, it waits its turn, and must not keep the launch screen over that one.
  return focused ? <NothingYet /> : null;
};

const styles = StyleSheet.create({ page: { flex: 1 } });
