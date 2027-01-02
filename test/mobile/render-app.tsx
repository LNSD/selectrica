import { createNavigationContainerRef, createStaticNavigation } from '@react-navigation/native';
import { act, cleanup, render } from '@testing-library/react-native';
import type { ComponentProps, ComponentType, ReactNode } from 'react';
import { Linking } from 'react-native';
import { vi } from 'vitest';
import { linking, NavigationRoot, rootStack } from '../../src/app/navigator';
import { ClientServicesContext } from '../../src/runtime/provider';

/** How long the app's atom registry outlives its unmount, in milliseconds, as `RegistryProvider` sets it. */
const closeDelay = 500;

// Taken before the timers are faked, so waiting on it takes real time.
const realTimeout = setTimeout;
const realImmediate = setImmediate;

/**
 * Lets what the clock just started end. Replies are read and saved in real time, so a test that only moves the clock runs
 * ahead of the app, by more the busier the machine is.
 */
export const realWorkEnds = async () => {
  for (let turn = 0; turn < 5; turn += 1)
    await new Promise<void>((resolve) => void realImmediate(resolve));
};

export interface RenderAppOptions {
  /** The path the app opens at, as a `multica://` link would give it: `/dev/catalogue`. The places when absent. A
   * promise holds the navigation back until it resolves, as Android does while it reads the link. */
  readonly initialUrl?: string | Promise<string>;
  /** Extra screens used only by tests, keyed by their path: `fixtures/inbox`. */
  readonly routes?: Readonly<Record<string, ComponentType>>;
  /** The client's services the app runs on, in place of the live ones: a stub transport's. */
  readonly client?: ComponentProps<typeof ClientServicesContext.Provider>['value'];
  /** Wraps the app, above its providers, as the app's own entry has nothing there. */
  readonly wrapper?: ComponentType<{ readonly children: ReactNode }>;
}

/** The navigation of the app last rendered, for a test to go where the screen offers no tap. */
export const navigation = createNavigationContainerRef<ReactNavigation.RootParamList>();

let linkListener: ((url: string) => void) | undefined;

const appLink = (path: string) => `multica://${path.replace(/^\//, '')}`;

/** Delivers a `multica://` link to the app already running, as Android does when one opens it. */
export const openUrl = (path: string) => linkListener?.(appLink(path));

/**
 * Renders the app's root stack, plus any test-only `routes`. Its screens are imported through Vite, so `vi.mock`
 * reaches the modules they import. Timers are fake from here on.
 */
export const renderApp = ({
  initialUrl = '/',
  routes = {},
  client,
  wrapper,
}: RenderAppOptions = {}) => {
  // Screens wait on timers (the short delay, a stated wait), which a test moves with vi.advanceTimersByTimeAsync.
  vi.useFakeTimers();
  // A link still being read goes through the app's own reading of it. One that is known opens in the first render.
  if (typeof initialUrl !== 'string')
    vi.spyOn(Linking, 'getInitialURL').mockImplementation(() => initialUrl.then(appLink));
  const Navigation = createStaticNavigation(
    rootStack(
      Object.fromEntries(
        Object.entries(routes).map(([path, screen]) => [path, { screen, linking: path }]),
      ),
    ),
  );
  const app = (
    <NavigationRoot
      Navigation={Navigation}
      navigationRef={navigation}
      linking={{
        ...linking,
        ...(typeof initialUrl === 'string' && { getInitialURL: () => appLink(initialUrl) }),
        subscribe: (listener) => {
          linkListener = listener;
          return () => {
            linkListener = undefined;
          };
        },
      }}
    />
  );
  return render(
    client === undefined ? (
      app
    ) : (
      <ClientServicesContext.Provider value={client}>{app}</ClientServicesContext.Provider>
    ),
    { wrapper },
  );
};

/**
 * Ends the app's process. Unmounting alone leaves its services running, and the next `renderApp` drops the timer that
 * would close them, so they could still write what a test clears. This waits the close out, and what `isBusy` tells of.
 */
export const closeApp = async (isBusy = () => false) => {
  await cleanup();
  if (!vi.isFakeTimers()) return;
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  await pass(closeDelay);
  // A reply's body and a save end in real time, which a busy machine stretches past the fake close. The fake clock
  // stands still meanwhile, so a timer that nothing clears is still found.
  for (let n = 0; n < 100 && (isBusy() || vi.getTimerCount() > 0); n++) {
    await new Promise((resolve) => realTimeout(resolve, 10));
    await pass(0);
  }
};
