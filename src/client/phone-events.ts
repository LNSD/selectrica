import { DateTime, Effect, Layer, Ref, Stream } from 'effect';
import { type NewEntry, phoneAfter, phoneUntold } from './activity';
import { Server } from './server';
import { appMoves, DeviceSignals } from './signals';

/**
 * Adds the phone's network changes and the app's moves to the current server's record (adr-004 decision 14), and tells
 * a record that starts later what the phone said before it.
 */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const server = yield* Server;
    const signals = yield* DeviceSignals;
    const phone = yield* Ref.make(phoneUntold);
    const happened = (entry: NewEntry) =>
      Effect.gen(function* () {
        yield* Ref.update(phone, (before) => phoneAfter(before, entry));
        const { activity } = yield* server.current;
        yield* activity.add(entry);
      });
    yield* server.sessions.pipe(
      Stream.runForEach(({ activity }) => Effect.flatMap(Ref.get(phone), activity.tellPhone)),
      Effect.forkScoped,
    );
    yield* signals.networkChanges.pipe(
      Stream.runForEach(({ type, online }) =>
        Effect.flatMap(DateTime.now, (at) =>
          happened({ _tag: 'NetworkChanged', at, type, online }),
        ),
      ),
      Effect.forkScoped,
    );
    yield* appMoves(signals.appPhases).pipe(
      Stream.runForEach((move) =>
        Effect.flatMap(DateTime.now, (at) =>
          happened({ _tag: 'AppMoved', at, to: move === 'return' ? 'foreground' : 'background' }),
        ),
      ),
      Effect.forkScoped,
    );
  }),
);
