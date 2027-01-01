/** @module-tag integration */
import { Context, Effect, Layer, Option } from 'effect';
import { KeyValueStore } from 'effect/persistence';
import type { NetworkState } from 'expo-network';
import { AppState } from 'react-native';
import { describe, expect, test, vi } from 'vitest';
import { Server } from '../../src/client/server';
import { appClientLayer, json } from '../../src/client/test-transport';
import { signalsLayer } from '../../src/runtime/device';
import { appServices } from '../../src/runtime/runtime';
import { layerMemory as imagesInMemory } from '../../src/services/environment/image-files';
import { layerMemory as secretsInMemory } from '../../src/services/environment/secrets';
import { phoneWith } from '../../src/services/test-photos';

// The phone's network module is native; the test speaks for it.
const phone = vi.hoisted(() => ({
  network: new Set<(state: { type?: string; isInternetReachable?: boolean }) => void>(),
}));
vi.mock('expo-network', () => ({
  // Never answered: what the listeners are told is all there is.
  getNetworkStateAsync: () => new Promise(() => {}),
  addNetworkStateListener: (listener: (state: NetworkState) => void) => {
    const added = listener as Parameters<typeof phone.network.add>[0];
    phone.network.add(added);
    return { remove: () => phone.network.delete(added) };
  },
}));

/**
 * The record, live updates, the workspaces, conversations, agents, tasks, week, members, computers, skills, autopilots, allowance and
 * squads, and the connection status listen to the network.
 */
const networkReaders = 14;

describe('the app’s record', () => {
  test('holds what the phone reported of its network and the app’s moves', async () => {
    const moves = vi.spyOn(AppState, 'addEventListener');
    const entries = await Effect.runPromise(
      Effect.gen(function* () {
        const client = Layer.merge(
          appClientLayer(() => json(200, {})),
          signalsLayer,
        );
        const services = yield* Layer.build(
          appServices(
            client,
            KeyValueStore.layerMemory,
            secretsInMemory,
            imagesInMemory,
            phoneWith().layer,
          ),
        );
        yield* Effect.promise(() =>
          vi.waitFor(() => expect(phone.network.size).toBe(networkReaders)),
        );

        for (const tell of phone.network) {
          tell({ type: 'WIFI', isInternetReachable: true });
          // Android says the same again every few seconds: no change.
          tell({ type: 'WIFI', isInternetReachable: true });
          tell({ type: 'NONE', isInternetReachable: false });
          tell({});
        }
        for (const [, listener] of moves.mock.calls) listener('background');
        yield* Effect.sleep('10 millis');

        const { activity } = yield* Context.get(services, Server).current;
        return yield* activity.entries;
      }).pipe(Effect.scoped),
    );

    expect(entries).toHaveLength(4);
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          _tag: 'NetworkChanged',
          type: 'wifi',
          online: Option.some(true),
        }),
        expect.objectContaining({
          _tag: 'NetworkChanged',
          type: 'none',
          online: Option.some(false),
        }),
        expect.objectContaining({ _tag: 'NetworkChanged', type: 'unknown', online: Option.none() }),
        expect.objectContaining({ _tag: 'AppMoved', to: 'background' }),
      ]),
    );
  });
});
