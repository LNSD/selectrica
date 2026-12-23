import { DateTime, Effect, Layer, Stream } from 'effect';
import { Server } from './server';
import { appMoves, DeviceSignals } from './signals';

/** Adds the phone's network changes and the app's moves to the current server's record (adr-004 decision 14). */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const server = yield* Server;
    const signals = yield* DeviceSignals;
    yield* signals.networkChanges.pipe(
      Stream.runForEach(({ type, online }) =>
        Effect.gen(function* () {
          const { activity } = yield* server.current;
          yield* activity.add({ _tag: 'NetworkChanged', at: yield* DateTime.now, type, online });
        }),
      ),
      Effect.forkScoped,
    );
    yield* appMoves(signals.appPhases).pipe(
      Stream.runForEach((move) =>
        Effect.gen(function* () {
          const { activity } = yield* server.current;
          yield* activity.add({
            _tag: 'AppMoved',
            at: yield* DateTime.now,
            to: move === 'return' ? 'foreground' : 'background',
          });
        }),
      ),
      Effect.forkScoped,
    );
  }),
);
