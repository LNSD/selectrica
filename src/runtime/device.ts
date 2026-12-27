import { Effect, Equal, Layer, Option, Queue, Stream } from 'effect';
import { fetch as expoFetch } from 'expo/fetch';
import Constants from 'expo-constants';
import {
  addNetworkStateListener,
  type NetworkState as ExpoNetworkState,
  getNetworkStateAsync,
} from 'expo-network';
import { AppState, Platform } from 'react-native';
import * as Image from '../client/image';
import { overFetch } from '../client/no-redirect';
import { type AppPhase, DeviceSignals, type NetworkState, networkTypes } from '../client/signals';
import { ClientIdentity } from '../client/transport';

/** The client's identity read from the device: the app's version and its operating system (adr-004 decision 3). */
export const identityLayer = Layer.succeed(ClientIdentity, {
  version: Constants.expoConfig?.version ?? '0.0.0',
  os: Platform.OS === 'ios' ? 'ios' : 'android',
});

const appPhase = (state: string): AppPhase | undefined =>
  state === 'active' || state === 'background' || state === 'inactive' ? state : undefined;

const networkState = ({ type, isInternetReachable }: ExpoNetworkState): NetworkState => ({
  type: networkTypes.find((known) => known === type?.toLowerCase()) ?? 'unknown',
  online: Option.fromUndefinedOr(isInternetReachable),
});

/** The device's signals: `expo-network`'s listener and React Native's `AppState` (adr-004 decision 21). */
export const signalsLayer = Layer.succeed(DeviceSignals, {
  networkChanges: Stream.callback<NetworkState>((queue) => {
    const listen = Effect.sync(() => {
      let told = false;
      const subscription = addNetworkStateListener((state) => {
        told = true;
        Queue.offerUnsafe(queue, networkState(state));
      });
      // Android tells a listener nothing when the app starts with no network, so the state is asked for once. A change
      // told meanwhile is newer than the answer. Without an answer that can be read, the first change tells.
      getNetworkStateAsync()
        .then((state) => {
          if (!told) Queue.offerUnsafe(queue, networkState(state));
        })
        .catch(() => {});
      return subscription;
    });
    return Effect.acquireRelease(listen, (subscription) =>
      Effect.sync(() => subscription.remove()),
    );
  }).pipe(
    // Android reports the same state again every few seconds, as the signal strength moves. Each would ping the
    // server, or dial one that is down before its back-off ends, and take a place in the record.
    Stream.changesWith((a, b) => a.type === b.type && Equal.equals(a.online, b.online)),
  ),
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

/** The device's image client, over Expo's `fetch`. */
export const imageLayer = Image.overFetch(expoFetch as unknown as typeof fetch);
