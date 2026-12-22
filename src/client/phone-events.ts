import { DateTime, Effect, Equal, Layer, Stream } from 'effect';
import { Server } from './server';
import { appMoves, DeviceSignals } from './signals';

/** Adds the phone's network changes and the app's moves to the current server's record (adr-004 decision 14). */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const server = yield* Server;
    const signals = yield* DeviceSignals;
    yield* signals.networkChanges.pipe(
      // The phone may report one state several times; only a change is worth a place in the list.
      Stream.changesWith((a, b) => a.type === b.type && Equal.equals(a.online, b.online)),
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
