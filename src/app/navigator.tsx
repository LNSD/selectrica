import { useAtomSet, useAtomValue } from '@effect/atom-react';
import {
  CommonActions,
  createNavigationContainerRef,
  createStaticNavigation,
  DarkTheme,
  DefaultTheme,
  getActionFromState,
  getStateFromPath,
  type LinkingOptions,
  type NavigationContainerRefWithCurrent,
  type Theme as NavigationTheme,
  type ParamListBase,
  type StaticParamList,
} from '@react-navigation/native';
import {
  createNativeStackNavigator,
  type NativeStackNavigationOptions,
} from '@react-navigation/native-stack';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { StatusBar } from 'expo-status-bar';
import { type ComponentProps, type ComponentType, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';
import { Text } from '../design/text';
import { type Theme, useTheme } from '../design/theme';
import { ClientProvider } from '../runtime/provider';
import About, { aboutTitle } from './about';
import Account from './account/screen';
import { ActionNoticeHost } from './actions/notice';
import AgentDetail from './agents/detail';
import { agentsTitle } from './agents/messages';
import Agents from './agents/screen';
import { appearanceTitle } from './appearance/messages';
import { AppearanceProvider } from './appearance/provider';
import Appearance from './appearance/screen';
import AllRuns from './autopilots/all-runs';
import AutopilotDetail from './autopilots/detail';
import { autopilotsTitle } from './autopilots/messages';
import { runsTitle } from './autopilots/page-messages';
import ArchivedChats from './chats/archived';
import ChatMenu from './chats/chat-menu';
import Conversation from './chats/conversation';
import ChatImage from './chats/image';
import LeaveApp from './chats/leave-app';
import {
  archivedTitle,
  chatsTitle,
  imageTitle,
  newChatTitle,
  openInBrowserLabel,
  quoteLabel,
  renameTitle,
} from './chats/messages';
import NewChat from './chats/new-chat';
import QuoteSheet from './chats/quote';
import RenameChat from './chats/rename-chat';
import RuntimeDetail from './computers/detail';
import { runtimesTitle, runtimeTitle } from './computers/messages';
import Runtimes from './computers/screen';
import { ConnectionLayout } from './connection/layout';
import Connection from './connection/screen';
import { KeepSystemInsets } from './covered-height';
import { Catalogue, catalogueIncluded } from './dev/catalogue-gate';
import DiagnosticsEntry from './diagnostics/entry';
import { diagnosticsTitle } from './diagnostics/messages';
import Diagnostics from './diagnostics/screen';
import { LaunchScreen, NothingYet, useCovered } from './launch-screen';
import FullMenu from './places/menu';
import { moreTitle } from './places/messages';
import { Places } from './places/navigator';
import { currentPlace, isTeamList, keepPlaces, linkState } from './places/rules';
import { ScreenBoundary } from './screen-boundary';
import { closePrompt, promptOpen } from './session';
import { settingsTitle } from './settings/messages';
import Settings from './settings/screen';
import { SelfHostedScreen as SelfHosted } from './setup/self-hosted';
import { SignedOutToast } from './setup/signed-out';
import { SetupScreen as Setup, welcomeTitle } from './setup/welcome';
import SignInAgain from './sign-in/again';
import { promptTitle } from './sign-in/messages';
import { pagesOf } from './sign-in/pages';
import SignInToReplacement, { SignInToReplacementCode } from './sign-in/replacement';
import SignIn, { SignInCode } from './sign-in/screen';
import SkillDetail from './skills/detail';
import SkillFile from './skills/file';
import { skillFileTitle, skillsTitle, skillTitle } from './skills/messages';
import Skills from './skills/screen';
import SquadDetail from './squads/detail';
import { squadsTitle } from './squads/messages';
import Squads from './squads/screen';
import { StartupGate } from './startup-gate';
import { ScreenEdgesReport, Toasts } from './toasts';
import SwitchWorkspace, { CloseButton } from './workspace/switcher';

// The app's root navigator: a native stack whose first screen is the places, declared here with every other screen, its
// title and its link path (adr-017 decisions 1 and 3). File names under src/app carry no routing meaning.

declare global {
  namespace ReactNavigation {
    interface RootParamList extends RootParamListOf {}
    /** The design system's theme, which the app bar reads (adr-016). */
    interface Theme {
      // Imported inline: a bare `Theme` here would name this interface itself.
      readonly design: import('../design/theme').Theme;
      /**
       * Whether the launch screen still covers the app. Here because the static `screenOptions` read only the theme.
       */
      readonly covered: boolean;
    }
  }
}

/** Every screen on the theme's background, with the app bar in its colours and Inter (adr-016). */
const screenOptions = ({
  theme: { design, covered },
}: {
  readonly theme: NavigationTheme;
}): NativeStackNavigationOptions => ({
  headerStyle: { backgroundColor: design.colors.background },
  headerTintColor: design.colors.textPrimary,
  // The title is the design system's Headline (adr-016 decision 5).
  headerTitle: ({ children }) => (
    <Text variant="headline" role="heading">
      {children}
    </Text>
  ),
  headerShadowVisible: false,
  contentStyle: { backgroundColor: design.colors.background },
  // A start hands over to its screen under the launch screen, which would fade out over the end of the push.
  animation: covered ? 'none' : 'default',
});

/**
 * Every screen. The places are where a start opens: Chats once signed in, else they hold Welcome or hand over to setup or
 * sign-in (prd-007, "Connect and sign in"). A release build registers no development screen, so a link to one opens the
 * places (adr-017 decision 6); the device-test build keeps the catalogue.
 */
const screens = {
  // A place heads itself, so it needs no title bar. Welcome, drawn there in place, puts the bar back.
  Places: { screen: Places, options: { title: '', headerShown: false }, linking: '' },
  // Over the place and its bar, both still in sight. No link opens it.
  Menu: {
    screen: FullMenu,
    options: {
      title: moreTitle,
      headerShown: false,
      presentation: 'transparentModal' as const,
      animation: 'fade' as const,
      contentStyle: { backgroundColor: 'transparent' },
    },
  },
  // Over the place it was opened from, in sight at its top. No link opens it.
  NewChat: {
    screen: NewChat,
    options: {
      title: newChatTitle,
      headerShown: false,
      presentation: 'transparentModal' as const,
      animation: 'fade' as const,
      contentStyle: { backgroundColor: 'transparent' },
    },
  },
  // What can be done to one conversation, and its new title, over the list. No link opens them.
  ChatMenu: {
    screen: ChatMenu,
    options: {
      title: chatsTitle,
      headerShown: false,
      presentation: 'transparentModal' as const,
      animation: 'fade' as const,
      contentStyle: { backgroundColor: 'transparent' },
    },
  },
  RenameChat: {
    screen: RenameChat,
    options: {
      title: renameTitle,
      headerShown: false,
      presentation: 'transparentModal' as const,
      animation: 'fade' as const,
      contentStyle: { backgroundColor: 'transparent' },
    },
  },
  // Over the screen whose link was tapped, before the app is left. No link opens it.
  LeaveApp: {
    screen: LeaveApp,
    options: {
      title: openInBrowserLabel,
      headerShown: false,
      presentation: 'transparentModal' as const,
      animation: 'fade' as const,
      contentStyle: { backgroundColor: 'transparent' },
    },
  },
  // Over the conversation whose message it is quoted in. No link opens it.
  Quote: {
    screen: QuoteSheet,
    options: {
      title: quoteLabel,
      headerShown: false,
      presentation: 'transparentModal' as const,
      animation: 'fade' as const,
      contentStyle: { backgroundColor: 'transparent' },
    },
  },
  Setup: { screen: Setup, options: { title: welcomeTitle }, linking: 'setup' },
  SelfHosted: {
    screen: SelfHosted,
    options: { title: 'Self-hosted' },
    linking: 'setup/self-hosted',
  },
  // The pages of a sign-in put the way the person came in the title bar, once they know the server.
  SignIn: { screen: SignIn, options: { title: 'Sign in' }, linking: 'sign-in' },
  SignInCode: { screen: SignInCode, options: { title: 'Sign in' }, linking: 'sign-in/code' },
  SignInToReplacement: {
    screen: SignInToReplacement,
    options: { title: 'Sign in' },
    linking: 'setup/sign-in',
  },
  SignInToReplacementCode: {
    screen: SignInToReplacementCode,
    options: { title: 'Sign in' },
    linking: 'setup/sign-in/code',
  },
  SignInAgain: {
    screen: SignInAgain,
    options: { title: promptTitle, presentation: 'modal' as const },
    linking: 'sign-in-again',
  },
  Agents: { screen: Agents, options: { title: agentsTitle }, linking: 'workspace' },
  // Its title is the list it belongs to; the agent's own name heads the screen.
  Agent: {
    screen: AgentDetail,
    options: { title: agentsTitle },
    linking: 'workspace/agent/:agent',
  },
  Runtimes: { screen: Runtimes, options: { title: runtimesTitle }, linking: 'workspace/runtimes' },
  Runtime: {
    screen: RuntimeDetail,
    options: { title: runtimeTitle },
    linking: 'workspace/runtimes/:computer',
  },
  // As an agent's page, under the title of its list.
  Autopilot: {
    screen: AutopilotDetail,
    options: { title: autopilotsTitle },
    linking: 'workspace/autopilots/:autopilot',
  },
  AutopilotRuns: {
    screen: AllRuns,
    options: { title: runsTitle },
    linking: 'workspace/autopilots/:autopilot/runs',
  },
  // As an agent's page, under the title of its list.
  Conversation: {
    screen: Conversation,
    options: { title: chatsTitle },
    linking: 'workspace/chats/:conversation',
  },
  ArchivedChats: {
    screen: ArchivedChats,
    options: { title: archivedTitle },
    linking: 'workspace/chats/archived',
  },
  // Over the conversation it is in. No link opens it.
  ChatImage: { screen: ChatImage, options: { title: imageTitle } },
  Skills: { screen: Skills, options: { title: skillsTitle }, linking: 'workspace/skills' },
  Skill: {
    screen: SkillDetail,
    options: { title: skillTitle },
    linking: 'workspace/skills/:skill',
  },
  Squads: { screen: Squads, options: { title: squadsTitle }, linking: 'workspace/squads' },
  // As an agent's: its title is the list it belongs to.
  Squad: {
    screen: SquadDetail,
    options: { title: squadsTitle },
    linking: 'workspace/squads/:squad',
  },
  // A file's path holds slashes, which the link escapes.
  SkillFile: {
    screen: SkillFile,
    options: { title: skillFileTitle },
    linking: 'workspace/skills/:skill/file/:file',
  },
  // The switcher is a sheet of the same stack: Back and Close both return to the screen under it unchanged (adr-017
  // decision 5), the opening place when a cold link opened it.
  SwitchWorkspace: {
    screen: SwitchWorkspace,
    options: {
      title: 'Workspaces',
      presentation: 'modal' as const,
      headerLeft: () => <CloseButton />,
    },
    linking: 'workspace/switch',
  },
  Settings: { screen: Settings, options: { title: settingsTitle }, linking: 'settings' },
  Appearance: {
    screen: Appearance,
    options: { title: appearanceTitle },
    linking: 'settings/appearance',
  },
  Account: { screen: Account, options: { title: 'Account' }, linking: 'account' },
  Connection: { screen: Connection, options: { title: 'Connection' }, linking: 'connection' },
  Diagnostics: {
    screen: Diagnostics,
    options: { title: diagnosticsTitle },
    linking: 'connection/diagnostics',
  },
  // It puts what the entry is in the title bar.
  DiagnosticsEntry: {
    screen: DiagnosticsEntry,
    options: { title: diagnosticsTitle },
    linking: 'connection/diagnostics/:entry',
  },
  About: { screen: About, options: { title: aboutTitle }, linking: 'about' },
  Catalogue: {
    screen: Catalogue,
    options: { title: 'Catalogue' },
    linking: 'dev/catalogue',
    if: catalogueIncluded,
  },
};

/** The root stack, with `extra` screens only the screen tests add; the app itself passes none. */
export const rootStack = <Extra extends Record<string, { screen: ComponentType; linking: string }>>(
  extra: Extra,
) =>
  createNativeStackNavigator({
    initialRouteName: 'Places',
    UNSTABLE_router: keepPlaces,
    screenOptions,
    // The stack is one pixel taller, past the top of the screen, while a screen's title bar is away. When the phone
    // changes between light and dark meanwhile, Android leaves every view of the stack waiting for a layout, and a
    // bar put back then stays without a height until the stack's own size changes.
    layout: ({ children, state, descriptors }) => {
      const shown = state.routes[state.index]?.key ?? '';
      const titleBarAway = descriptors[shown]?.options.headerShown === false;
      return (
        <View style={{ flex: 1, marginTop: titleBarAway ? -StyleSheet.hairlineWidth : 0 }}>
          {children}
        </View>
      );
    },
    screenLayout: ({ children, route }) => (
      <ScreenEdgesReport>
        {/* Outside the boundary, so the bar stays when the screen fails. */}
        <ConnectionLayout screen={route.name}>
          <ScreenBoundary screen={route.name}>{children}</ScreenBoundary>
        </ConnectionLayout>
      </ScreenEdgesReport>
    ),
    screens: { ...screens, ...extra },
  });

const RootStack = rootStack({});

type RootParamListOf = StaticParamList<typeof RootStack>;

/**
 * `multica://` links. A screen opens over the place it belongs to, and a path that matches none opens the first place
 * (adr-017 decision 3). Multica's own apps use the scheme too, and a link meant for them can carry a sign-in token, so the
 * places get nothing of a link they stand in for.
 */
export const linking = {
  enabled: true,
  prefixes: ['multica://'],
  getStateFromPath: (path, options) => linkState(getStateFromPath(path, options)),
  // With the app open, a link to a place returns to the one under the current screen rather than adding a second. Of any
  // other only its own screen counts, and its path tells the stack's router that a link asks for it (`keepPlaces`). With
  // no account, the places hand over to the screen already open (`Replace`).
  getActionFromState: (state, options) => {
    const route = state.routes.at(-1);
    if (route === undefined) return undefined;
    if (route.name === 'Places')
      return CommonActions.navigate('Places', { screen: currentPlace(state) }, { pop: true });
    if (isTeamList(route.name))
      return CommonActions.navigate({ name: route.name, path: route.path, pop: true });
    return getActionFromState({ routes: [route] }, options);
  },
} satisfies Omit<LinkingOptions<RootParamListOf>, 'config'>;

/** React Navigation's theme from the design system's: its colours for what the navigator draws itself. */
const navigationTheme = (design: Theme, covered: boolean): NavigationTheme => {
  const base = design.mode === 'D' ? DarkTheme : DefaultTheme;
  return {
    ...base,
    colors: {
      ...base.colors,
      background: design.colors.background,
      card: design.colors.background,
      text: design.colors.textPrimary,
    },
    design,
    covered,
  };
};

type StaticLinking = ComponentProps<ReturnType<typeof createStaticNavigation>>['linking'];

/** A static navigation of the root stack, under the design system's theme, the client and the app's toasts. */
export const NavigationRoot = ({
  Navigation,
  linking: links,
  navigationRef,
}: {
  readonly Navigation: ReturnType<typeof createStaticNavigation>;
  readonly linking: StaticLinking;
  readonly navigationRef?: NavigationContainerRefWithCurrent<ReactNavigation.RootParamList>;
}) => (
  <SafeAreaProvider initialMetrics={initialWindowMetrics}>
    <KeepSystemInsets>
      <LaunchScreen>
        <ClientProvider>
          <AppearanceProvider>
            <Toasts>
              <StartupGate>
                <Themed Navigation={Navigation} linking={links} navigationRef={navigationRef} />
              </StartupGate>
            </Toasts>
          </AppearanceProvider>
        </ClientProvider>
      </LaunchScreen>
    </KeepSystemInsets>
  </SafeAreaProvider>
);

const Themed = ({
  Navigation,
  linking: links,
  navigationRef,
}: {
  readonly Navigation: ReturnType<typeof createStaticNavigation>;
  readonly linking: StaticLinking;
  readonly navigationRef?: NavigationContainerRefWithCurrent<ReactNavigation.RootParamList>;
}) => {
  const theme = navigationTheme(useTheme(), useCovered());
  // The prompt opens from outside any screen, so the stack is reached through a ref of its own when none is given.
  const [ownRef] = useState(() => createNavigationContainerRef<ReactNavigation.RootParamList>());
  const ref = navigationRef ?? ownRef;
  const [ready, setReady] = useState(false);
  return (
    <>
      <StatusBar style={theme.dark ? 'light' : 'dark'} />
      {/* The static navigation's ref is untyped; the ref this app holds is typed by its routes (adr-017 decision 2). */}
      <Navigation
        theme={theme}
        linking={links}
        // While the link the app was opened with is read.
        fallback={<NothingYet />}
        ref={ref as unknown as NavigationContainerRefWithCurrent<ParamListBase>}
        onReady={() => setReady(true)}
      />
      <PromptHost navigation={ref} ready={ready} />
      {ready ? <ActionNoticeHost navigation={ref} /> : null}
      <SignedOutToast />
    </>
  );
};

/** Where a person signs in to the server that will replace the one in use. */
const replacementPages: ReadonlySet<string | undefined> = new Set(
  Object.values(pagesOf.replacement),
);

/**
 * Shows the sign-in prompt when the session asks for it: once per refused sign-in, or on "Sign in again"
 * (adr-004 decision 13). It opens over the current screen, which stays in place beneath it.
 */
const PromptHost = ({
  navigation,
  ready,
}: {
  readonly navigation: NavigationContainerRefWithCurrent<ReactNavigation.RootParamList>;
  /** Whether a screen is up. A start asks the server before that, so a refusal can come first. */
  readonly ready: boolean;
}) => {
  const open = useAtomValue(promptOpen);
  const asked = AsyncResult.isSuccess(open) && open.value;
  const close = useAtomSet(closePrompt);
  // Opened once each time the session asks; closing it, by signing in or by Back, ends that ask.
  useEffect(() => {
    if (!asked || !ready) return;
    // The prompt is for the server in use and does not name it. Over the sign-in to its replacement, the person could
    // take one for the other and send a credential to the wrong server. The workspace they return to still offers it.
    if (replacementPages.has(navigation.getCurrentRoute()?.name)) close();
    else navigation.navigate('SignInAgain');
  }, [asked, ready, close, navigation]);
  return null;
};

const Navigation = createStaticNavigation(RootStack);

/** The app: the one stack under the design system's theme and the client. */
export const App = () => <NavigationRoot Navigation={Navigation} linking={linking} />;
