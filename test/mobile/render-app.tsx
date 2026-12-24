import { createNavigationContainerRef, createStaticNavigation } from '@react-navigation/native';
import { render } from '@testing-library/react-native';
import type { ComponentType, ReactNode } from 'react';
import { vi } from 'vitest';
import { linking, NavigationRoot, rootStack } from '../../src/app/navigator';

interface RenderAppOptions {
  /** The path the app opens at, as a `selectrica://` link would give it: `/dev/server`. Home when absent. A
   * promise holds the navigation back until it resolves, as Android does while it reads the link. */
  readonly initialUrl?: string | Promise<string>;
  /** Extra screens used only by tests, keyed by their path: `fixtures/inbox`. */
  readonly routes?: Readonly<Record<string, ComponentType>>;
  /** Wraps the app, above its providers, as the app's own entry has nothing there. */
  readonly wrapper?: ComponentType<{ readonly children: ReactNode }>;
}

/** The navigation of the app last rendered, for a test to go where the screen offers no tap. */
export const navigation = createNavigationContainerRef<ReactNavigation.RootParamList>();

let linkListener: ((url: string) => void) | undefined;

const appLink = (path: string) => `selectrica://${path.replace(/^\//, '')}`;

/** Delivers a `selectrica://` link to the app already running, as Android does when one opens it. */
export const openUrl = (path: string) => linkListener?.(appLink(path));

/**
 * Renders the app's root stack, plus any test-only `routes`. Its screens are imported through Vite, so `vi.mock`
 * reaches the modules they import. Timers are fake from here on.
 */
export const renderApp = ({ initialUrl = '/', routes = {}, wrapper }: RenderAppOptions = {}) => {
  // Screens wait on timers (the short delay, a stated wait), which a test moves with vi.advanceTimersByTimeAsync.
  vi.useFakeTimers();
  const Navigation = createStaticNavigation(
    rootStack(
      Object.fromEntries(
        Object.entries(routes).map(([path, screen]) => [path, { screen, linking: path }]),
      ),
    ),
  );
  return render(
    <NavigationRoot
      Navigation={Navigation}
      navigationRef={navigation}
      linking={{
        ...linking,
        getInitialURL: () =>
          typeof initialUrl === 'string' ? appLink(initialUrl) : initialUrl.then(appLink),
        subscribe: (listener) => {
          linkListener = listener;
          return () => {
            linkListener = undefined;
          };
        },
      }}
    />,
    { wrapper },
  );
};
