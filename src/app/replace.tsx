import { useAtomValue } from '@effect/atom-react';
import { CommonActions, useIsFocused, useNavigation } from '@react-navigation/native';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useEffect } from 'react';
import { holdsWelcome, type SessionHome } from './home';
import { NothingYet } from './launch-screen';
import { sessionView } from './session';

/**
 * Whether each screen shows an account, so that with none it cannot be filled. The places do unless they hold Welcome. All
 * but Connection and the diagnostics have the connection notice too, as they show saved data; the others tell a failure
 * where it happened.
 */
export const needsAccount: Readonly<Record<keyof ReactNavigation.RootParamList, boolean>> = {
  Places: true,
  Menu: true,
  Setup: false,
  SelfHosted: false,
  SignIn: false,
  SignInCode: false,
  SignInToReplacement: false,
  SignInToReplacementCode: false,
  SignInAgain: false,
  Agents: true,
  Agent: true,
  Runtimes: true,
  Runtime: true,
  Skills: true,
  Skill: true,
  SkillFile: true,
  Squads: true,
  Squad: true,
  Autopilot: true,
  AutopilotRuns: true,
  Conversation: true,
  ArchivedChats: true,
  ChatMenu: true,
  RenameChat: true,
  ChatImage: true,
  NewChat: true,
  LeaveApp: true,
  Quote: true,
  SwitchWorkspace: true,
  Settings: true,
  Account: true,
  Connection: true,
  Diagnostics: true,
  DiagnosticsEntry: true,
  Appearance: false,
  About: false,
  Catalogue: false,
};

/**
 * Takes this screen's place with `to`, as a start or a screen whose session no longer fits does: Back does not return
 * to the screen it replaced, nor, once no account is left, to a signed-in screen under it. When `to` is already open
 * below, returns to it as the person left it, so the places are never open twice. A screen under another waits
 * until it is in front, so the screen in front is left alone.
 */
export const Replace = ({ to }: { readonly to: SessionHome }) => {
  const navigation = useNavigation();
  const focused = useIsFocused();
  const session = useAtomValue(sessionView);
  const welcome = !AsyncResult.isSuccess(session) || holdsWelcome(session.value);
  useEffect(() => {
    if (!focused) return;
    const accountGone = to !== 'Places' || welcome;
    navigation.dispatch((state) => {
      const stays = ({ name }: { readonly name: keyof typeof needsAccount }) =>
        !accountGone || !needsAccount[name] || (name === 'Places' && welcome);
      const below = state.routes
        .slice(0, -1)
        .filter(stays)
        // The places keep what they show, and forget it with the account.
        .map((route) =>
          accountGone ? { name: route.name, key: route.key, params: route.params } : route,
        );
      const open = below.findLastIndex(({ name }) => name === to);
      // With no account the places hold Welcome, or the page a start opens, so nothing is added over them.
      const places = below.findLastIndex(({ name }) => name === 'Places');
      const at = open === -1 ? places : open;
      const next = at === -1 ? [...below, { name: to }] : below.slice(0, at + 1);
      return CommonActions.reset({ ...state, index: next.length - 1, routes: next });
    });
  }, [navigation, to, focused, welcome]);
  // One that waits its turn must not keep the launch screen over the screen in front.
  return focused ? <NothingYet /> : null;
};
