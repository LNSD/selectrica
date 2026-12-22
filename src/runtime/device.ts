import { Effect, Layer, Queue, Stream } from 'effect';
import { fetch as expoFetch } from 'expo/fetch';
import Constants from 'expo-constants';
import { addNetworkStateListener } from 'expo-network';
import { AppState, Platform } from 'react-native';
import { overFetch } from '../client/no-redirect';
import { type AppPhase, DeviceSignals } from '../client/signals';
import { ClientIdentity } from '../client/transport';

/** The client's identity read from the device: the app's version and its operating system (adr-004 decision 3). */
export const identityLayer = Layer.succeed(ClientIdentity, {
  version: Constants.expoConfig?.version ?? '0.0.0',
  os: Platform.OS === 'ios' ? 'ios' : 'android',
});

const appPhase = (state: string): AppPhase | undefined =>
  state === 'active' || state === 'background' || state === 'inactive' ? state : undefined;

/** The device's signals: `expo-network`'s listener and React Native's `AppState` (adr-004 decision 21). */
export const signalsLayer = Layer.succeed(DeviceSignals, {
  networkChanges: Stream.callback<void>((queue) => {
    const listen = Effect.sync(() =>
      addNetworkStateListener(() => {
        Queue.offerUnsafe(queue, undefined);
      }),
    );
    return Effect.acquireRelease(listen, (subscription) =>
      Effect.sync(() => subscription.remove()),
    );
  }),
  appPhases: Stream.callback<AppPhase>((queue) => {
    const listen = Effect.sync(() =>
      AppState.addEventListener('change', (state) => {
        const phase = appPhase(state);
        if (phase !== undefined) Queue.offerUnsafe(queue, phase);
      }),
    );
    return Effect.acquireRelease(listen, (subscription) =>
      Effect.sync(() => subscription.remove()),
    );
  }),
});

/** The device's no-redirect client, over Expo's `fetch`. */
export const noRedirectLayer = overFetch(expoFetch as unknown as typeof fetch).pipe(
  Layer.provide(identityLayer),
);
