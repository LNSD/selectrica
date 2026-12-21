import {
  CommonActions,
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
import { StatusBar } from 'expo-status-bar';
import type { ComponentProps, ComponentType } from 'react';
import { ClientProvider } from '../client/provider';
import { Text } from '../design/text';
import { type Theme, ThemeProvider, useTheme } from '../design/theme';
import About from './about';
import Catalogue, { catalogueIncluded } from './dev/catalogue';
import ServerCheck from './dev/server';
import Workspaces from './dev/workspaces';
import Home from './index';
import SignIn from './sign-in';

// The app's one navigator: a flat native stack, declared here with every screen, its title and its link path
// (adr-017 decisions 1 and 3). File names under src/app carry no routing meaning.

declare global {
  namespace ReactNavigation {
    interface RootParamList extends RootParamListOf {}
    /** The design system's theme, which the app bar reads (adr-016). */
    interface Theme {
      // Imported inline: a bare `Theme` here would name this interface itself.
      readonly design: import('../design/theme').Theme;
    }
  }
}

/** Every screen on the theme's background, with the app bar in its colours and Inter (adr-016). */
const screenOptions = ({
  theme: { design },
}: {
  readonly theme: NavigationTheme;
}): NativeStackNavigationOptions => ({
  headerStyle: { backgroundColor: design.colors.background },
  headerTintColor: design.colors.textPrimary,
  // The title is the design system's Headline, so it grows with the phone's text size (adr-016 decision 5); the
  // native header would draw it at a fixed size.
  headerTitle: ({ children }) => (
    <Text variant="headline" role="heading">
      {children}
    </Text>
  ),
  headerShadowVisible: false,
  contentStyle: { backgroundColor: design.colors.background },
  // Under reduced motion, moving between screens is a cross-fade (adr-016 decision 12).
  animation: design.reduceMotion ? 'fade' : 'default',
});

const inDevelopment = () => __DEV__;

/**
 * Every screen. Until the first sign-in, which a later build adds, home is setup (prd-007). A release build registers
 * no development screen, so a link to one opens home (adr-017 decision 6); the device-test build keeps the catalogue.
 */
const screens = {
  Home: { screen: Home, options: { title: 'Selectrica' }, linking: '' },
  SignIn: { screen: SignIn, options: { title: 'Sign in' }, linking: 'sign-in' },
  About: { screen: About, options: { title: 'About' }, linking: 'about' },
  ServerCheck: {
    screen: ServerCheck,
    options: { title: 'Server check' },
    linking: 'dev/server',
    if: inDevelopment,
  },
  Workspaces: {
    screen: Workspaces,
    options: { title: 'Workspaces' },
    linking: 'dev/workspaces',
    if: inDevelopment,
  },
  Catalogue: {
    screen: Catalogue,
    options: { title: 'Catalogue' },
    linking: 'dev/catalogue',
    if: catalogueIncluded,
  },
};

/** The root stack, with `extra` screens only the screen tests add. */
export const rootStack = <
  Extra extends Record<string, { screen: ComponentType; linking: string }> = Record<never, never>,
>(
  extra: Extra = {} as Extra,
) =>
  createNativeStackNavigator({
    initialRouteName: 'Home',
    screenOptions,
    screens: { ...screens, ...extra },
  });

const RootStack = rootStack();

type RootParamListOf = StaticParamList<typeof RootStack>;

/** `selectrica://` links. A path that matches no screen opens home (adr-017 decision 3). */
export const linking = {
  enabled: true,
  prefixes: ['selectrica://'],
  getStateFromPath: (path, options) =>
    getStateFromPath(path, options) ?? { routes: [{ name: 'Home' }] },
  // A link to home while the app is open returns to the home under the current screen rather than adding a second.
  getActionFromState: (state, options) =>
    state.routes.at(-1)?.name === 'Home'
      ? CommonActions.navigate({ name: 'Home', pop: true })
      : getActionFromState(state, options),
} satisfies Omit<LinkingOptions<RootParamListOf>, 'config'>;

/** React Navigation's theme from the design system's: its colours for what the navigator draws itself. */
const navigationTheme = (design: Theme): NavigationTheme => {
  const dark = design.mode === 'D' || design.mode === 'DH';
  const base = dark ? DarkTheme : DefaultTheme;
  return {
    ...base,
    colors: {
      ...base.colors,
      background: design.colors.background,
      card: design.colors.background,
      text: design.colors.textPrimary,
    },
    design,
  };
};

type StaticLinking = ComponentProps<ReturnType<typeof createStaticNavigation>>['linking'];

/** A static navigation of the root stack, under the design system's theme and the client. */
export const NavigationRoot = ({
  Navigation,
  linking: links,
  navigationRef,
}: {
  readonly Navigation: ReturnType<typeof createStaticNavigation>;
  readonly linking: StaticLinking;
  readonly navigationRef?: NavigationContainerRefWithCurrent<ParamListBase>;
}) => (
  <ThemeProvider>
    <ClientProvider>
      <Themed Navigation={Navigation} linking={links} navigationRef={navigationRef} />
    </ClientProvider>
  </ThemeProvider>
);

const Themed = ({
  Navigation,
  linking: links,
  navigationRef,
}: {
  readonly Navigation: ReturnType<typeof createStaticNavigation>;
  readonly linking: StaticLinking;
  readonly navigationRef?: NavigationContainerRefWithCurrent<ParamListBase>;
}) => {
  const theme = navigationTheme(useTheme());
  return (
    <>
      <StatusBar style={theme.dark ? 'light' : 'dark'} />
      <Navigation theme={theme} linking={links} ref={navigationRef} />
    </>
  );
};

const Navigation = createStaticNavigation(RootStack);

/** The app: the one stack under the design system's theme and the client. */
export const App = () => <NavigationRoot Navigation={Navigation} linking={linking} />;
