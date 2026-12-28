import { useAtomValue } from '@effect/atom-react';
import { CommonActions, useIsFocused, useNavigation } from '@react-navigation/native';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useEffect } from 'react';
import { holdsWelcome, type SessionHome } from './home';
import { NothingYet } from './launch-screen';
import { sessionView } from './session';

/**
 * Whether each screen shows an account, so that with none it cannot be filled. Home does unless it holds Welcome. All but
 * Connection and the diagnostics have the connection bar too, as they show saved data; the others tell a failure where
 * it happened.
 */
export const needsAccount: Readonly<Record<keyof ReactNavigation.RootParamList, boolean>> = {
  Home: true,
  Setup: false,
  SelfHosted: false,
  SignIn: false,
  SignInCode: false,
  SignInToReplacement: false,
  SignInToReplacementCode: false,
  SignInAgain: false,
  Team: true,
  Agents: true,
  Agent: true,
  Runtimes: true,
  Runtime: true,
  Autopilots: true,
  Skills: true,
  Skill: true,
  SkillFile: true,
  Squads: true,
  Squad: true,
  Autopilot: true,
  AutopilotRuns: true,
  SwitchWorkspace: true,
  Settings: true,
  Account: true,
  Connection: true,
  Diagnostics: true,
  DiagnosticsEntry: true,
  About: false,
  Catalogue: false,
};

/**
 * Takes this screen's place with `to`, as a start or a screen whose session no longer fits does: Back does not return
 * to the screen it replaced, nor, once no account is left, to a signed-in screen under it. When `to` is already open
 * below, returns to it as the person left it, so a link to home never opens a second one. A screen under another waits
 * until it is in front, so the screen in front is left alone.
 */
export const Replace = ({ to }: { readonly to: SessionHome }) => {
  const navigation = useNavigation();
  const focused = useIsFocused();
  const session = useAtomValue(sessionView);
  const welcome = !AsyncResult.isSuccess(session) || holdsWelcome(session.value);
  useEffect(() => {
    if (!focused) return;
    const accountGone = to !== 'Home' || welcome;
    navigation.dispatch(({ routes }) => {
      const below = routes
        .slice(0, -1)
        .filter(({ name }) => !(accountGone && needsAccount[name] && !(name === 'Home' && welcome)))
        .map(({ name, key, params }) => ({ name, key, params }));
      const open = below.findLastIndex(({ name }) => name === to);
      const next = open === -1 ? [...below, { name: to }] : below.slice(0, open + 1);
      return CommonActions.reset({ index: next.length - 1, routes: next });
    });
  }, [navigation, to, focused, welcome]);
  // One that waits its turn must not keep the launch screen over the screen in front.
  return focused ? <NothingYet /> : null;
};
