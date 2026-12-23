import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup } from '@testing-library/react-native';
import { Duration, Effect } from 'effect';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import { type Answer, appClientLayer, transportFailure } from '../../src/client/test-transport';
import { ClientServicesContext } from '../../src/runtime/provider';
import { renderApp } from './render-app';
import { secureStore } from './secure-store.setup';

/** How long the app's atom registry outlives its unmount, as `RegistryProvider` sets it. */
const closeDelay = Duration.millis(500);

/** A request the server has received and not answered. */
interface Held {
  /** Resolves once a request is held. */
  readonly asked: Promise<void>;
  /** Answers every request held here, and lets the app take the answer in. */
  readonly release: (answer: Answer) => Promise<void>;
}

/**
 * A phone whose connection, clock and storage a test moves by hand. The app's own services, screens and navigation run
 * over it. The clock starts at `now` and moves only through `pass`. Call `reset` after each test.
 */
export const controlledPhone = (now: Date) => {
  const answers = new Map<string, Answer>();
  const sent: Array<string> = [];
  let connected = true;
  let waiting = 0;

  const services = appClientLayer((request) => {
    const { pathname } = new URL(request.url);
    sent.push(pathname);
    if (!connected) return transportFailure(request);
    const answer = answers.get(pathname);
    return answer === undefined
      ? Effect.die(new Error(`The test gave no answer for ${pathname}`))
      : answer(request);
  });
  const wrapper = ({ children }: { readonly children: ReactNode }) => (
    <ClientServicesContext.Provider value={services}>{children}</ClientServicesContext.Provider>
  );

  const pass = (duration: Duration.Input) =>
    act(() => vi.advanceTimersByTimeAsync(Duration.toMillis(duration)));

  const start = async (initialUrl = '/') => {
    if (!vi.isFakeTimers()) {
      vi.useFakeTimers();
      vi.setSystemTime(now);
    }
    await renderApp({ initialUrl, wrapper });
  };

  /**
   * Ends the app's process. Unmounting alone leaves its services running, and the next `renderApp` drops the timer that
   * would close them, so this waits the close out and fails when a request or a timer is left.
   */
  const stop = async () => {
    await cleanup();
    if (!vi.isFakeTimers()) return;
    await pass(closeDelay);
    const timers = vi.getTimerCount();
    if (waiting > 0 || timers > 0)
      throw new Error(`The stopped app left ${waiting} requests and ${timers} timers`);
  };

  /** Removes what is stored under every key that `keep` refuses, in app storage and the protected store. */
  const forget = async (keep: (key: string) => boolean) => {
    const lost = (await AsyncStorage.getAllKeys()).filter((key) => !keep(key));
    await AsyncStorage.multiRemove(lost);
    for (const key of [...secureStore.keys()]) if (!keep(key)) secureStore.delete(key);
  };

  return {
    /** Answers every later request for `path`. A request already held stays held. */
    answer: (path: string, answer: Answer) => void answers.set(path, answer),
    /** Holds every later request for `path`, until another answer is set for it. */
    hold: (path: string): Held => {
      const asked = Promise.withResolvers<void>();
      const released = Promise.withResolvers<Answer>();
      answers.set(path, (request) =>
        Effect.gen(function* () {
          waiting += 1;
          asked.resolve();
          const answer = yield* Effect.promise(() => released.promise);
          const answered = answer(request);
          return Effect.isEffect(answered) ? yield* answered : answered;
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              waiting -= 1;
            }),
          ),
        ),
      );
      return {
        asked: asked.promise,
        release: (answer) => act(async () => released.resolve(answer)),
      };
    },
    /** Every later request fails to reach the server. */
    disconnect: () => {
      connected = false;
    },
    reconnect: () => {
      connected = true;
    },
    /** The path of every request sent since the phone was made or reset, in order. */
    sent: (): ReadonlyArray<string> => sent,
    /** How many requests wait for an answer. */
    waiting: () => waiting,
    /** Moves the clock, and lets the app do what falls due. */
    pass,
    start,
    stop,
    /** Stops the app and starts it again over what `keep` accepts of the stored keys; everything when absent. */
    restart: async ({ keep = () => true }: { keep?: (key: string) => boolean } = {}) => {
      await stop();
      await forget(keep);
      await start();
    },
    /** Stops the app and empties the phone, for the next test to start on a new one. */
    reset: async () => {
      try {
        await stop();
      } finally {
        await forget(() => false);
        answers.clear();
        sent.length = 0;
        connected = true;
        vi.useRealTimers();
      }
    },
  };
};
