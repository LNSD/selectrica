import { Effect, Layer, PubSub, Stream } from 'effect';
import { type AppPhase, DeviceSignals } from './signals';

/** Device signals the test sends (adr-004 decision 27): network changes and changes of the app's state. */
export const fakeSignals = Effect.gen(function* () {
  const network = yield* PubSub.unbounded<void>();
  const phases = yield* PubSub.unbounded<AppPhase>();
  return {
    layer: Layer.succeed(DeviceSignals, {
      networkChanges: Stream.fromPubSub(network),
      appPhases: Stream.fromPubSub(phases),
    }),
    networkChange: PubSub.publish(network, undefined),
    app: (phase: AppPhase) => PubSub.publish(phases, phase),
  };
});

/** Device signals that never fire, for tests about something else. */
export const noSignals = Layer.succeed(DeviceSignals, {
  networkChanges: Stream.never,
  appPhases: Stream.never,
});
