/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Context, Deferred, Effect, Layer, Option, Ref, Stream } from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { AccountId } from '../client/account';
import { LiveConnection } from '../client/live';
import { fakeSignals } from '../client/test-signals';
import { AnsweringSocket, fakeSockets } from '../client/test-socket';
import { appClientLayer, json, testServerUrl } from '../client/test-transport';
import * as Environments from './environment/environments';
import { layerMemory as imagesInMemory } from './environment/image-files';
import { layerMemory as secretsInMemory } from './environment/secrets';
import { layer as imagesLayer } from './images';
import { layer as liveEventsLayer } from './live-events';
import { layer as liveWorkspaceLayer } from './live-workspace';
import { Session, layer as sessionLayer } from './session';
import { signInHere } from './test-sign-in';
import { layer as choiceLayer, WorkspaceChoice } from './workspace';

const alice = { id: AccountId.make('account-alice'), name: 'Alice', email: 'alice@example.test' };

/** Lets work that no event reports settle in real time, as replies are read by the platform's own promises. */
const settle = Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));

/**
 * The app signed in, with its live connection accepted, on a server that can end the session and never answers a
 * sign-out. It runs the app's own session and connection, so ending the sign-in closes the connection as on the phone.
 * `beforeRefusal` runs before a refused reply arrives, and `beforeMarker` before a sign-out is recorded on the phone.
 */
const connected = ({
  beforeRefusal = Effect.void,
  beforeMarker = Effect.void,
}: {
  readonly beforeRefusal?: Effect.Effect<void>;
  readonly beforeMarker?: Effect.Effect<void>;
} = {}) =>
  Effect.gen(function* () {
    let accepts = true;
    const withdrawing = yield* Deferred.make<void>();
    const refusedRequest = yield* Deferred.make<void>();
    const sockets = fakeSockets(AnsweringSocket);
    const signals = yield* fakeSignals;
    const client = appClientLayer(
      (request) => {
        if (new URL(request.url).pathname === '/api/tokens')
          return Effect.andThen(Deferred.succeed(withdrawing, undefined), Effect.never);
        if (accepts) return json(200, [{ id: 'a', name: 'a', slug: 'a' }]);
        return Effect.as(
          Effect.andThen(Deferred.succeed(refusedRequest, undefined), beforeRefusal),
          json(401, { error: 'invalid token' }),
        );
      },
      { sockets: sockets.layer },
    );
    const store = Layer.effect(
      KeyValueStore.KeyValueStore,
      Effect.map(KeyValueStore.KeyValueStore, (kept) => ({
        ...kept,
        set: (key: string, value: string | Uint8Array) =>
          key.endsWith('/sign-out')
            ? Effect.andThen(beforeMarker, kept.set(key, value))
            : kept.set(key, value),
      })),
    ).pipe(Layer.provide(KeyValueStore.layerMemory));
    const services = yield* Layer.build(
      liveWorkspaceLayer.pipe(
        Layer.provideMerge(choiceLayer),
        Layer.provideMerge(liveEventsLayer),
        Layer.provideMerge(imagesLayer),
        Layer.provideMerge(sessionLayer),
        Layer.provideMerge(Environments.layer),
        Layer.provideMerge(
          Layer.mergeAll(client, signals.layer, store, secretsInMemory, imagesInMemory),
        ),
      ),
    );
    const environments = Context.get(services, Environments.Environments);
    yield* environments.stage(testServerUrl);
    yield* environments.commit;
    const session = Context.get(services, Session);
    const opened = yield* Ref.make(0);
    yield* session.prompt.pipe(
      Stream.changes,
      Stream.runForEach((open) => (open ? Ref.update(opened, (count) => count + 1) : Effect.void)),
      Effect.forkScoped({ startImmediately: true }),
    );
    yield* signInHere(services, 'mul_alice', 'token', alice);
    yield* settle;
    const socket = sockets.last();
    socket.open();
    socket.receive({ type: 'auth_ack' });
    yield* settle;
    return {
      session,
      /** How many times the prompt opened. */
      opened: Ref.get(opened),
      connection: Context.get(services, LiveConnection),
      refresh: Context.get(services, WorkspaceChoice).refresh,
      endSession: () => {
        accepts = false;
      },
      refuseLive: () => {
        socket.receive({ error: 'invalid token' });
        socket.drop();
      },
      refusedRequest: Deferred.await(refusedRequest),
      withdrawing: Deferred.await(withdrawing),
    };
  });

describe('a session the server ended', () => {
  it.live('opens the sign-in prompt once when live updates are refused first', () =>
    Effect.gen(function* () {
      //* Given
      const app = yield* connected();
      app.endSession();

      //* When
      app.refuseLive();
      yield* app.refusedRequest;
      yield* settle;

      //* Then
      const view = Option.getOrThrow(yield* Stream.runHead(app.session.view));
      expect(view.status).toBe('signed-out');
      expect(yield* app.opened).toBe(1);
    }).pipe(Effect.scoped),
  );

  it.live('opens the sign-in prompt once when a request is refused first', () =>
    Effect.gen(function* () {
      //* Given
      const app = yield* connected();
      app.endSession();

      //* When
      yield* app.refresh;
      yield* settle;

      //* Then
      const view = Option.getOrThrow(yield* Stream.runHead(app.session.view));
      expect(view.status).toBe('signed-out');
      expect(yield* app.opened).toBe(1);
    }).pipe(Effect.scoped),
  );
});

describe('the live connection', () => {
  it.live('closes without waiting for the server when refused during a sign-out', () =>
    Effect.gen(function* () {
      //* Given
      const marking = yield* Deferred.make<void>();
      const mark = yield* Deferred.make<void>();
      const refuse = yield* Deferred.make<void>();
      const app = yield* connected({
        beforeRefusal: Deferred.await(refuse),
        beforeMarker: Effect.andThen(Deferred.succeed(marking, undefined), Deferred.await(mark)),
      });
      app.endSession();
      app.refuseLive();
      yield* app.refusedRequest;
      // The sign-out has begun and has shown nothing yet, so the connection is still open when it is refused.
      yield* Effect.forkChild(app.session.signOut);
      yield* Deferred.await(marking);
      yield* Deferred.succeed(refuse, undefined);
      yield* settle;

      //* When
      yield* Deferred.succeed(mark, undefined);
      yield* app.withdrawing;
      const closed = yield* app.connection.changes.pipe(
        Stream.filter(Option.isNone),
        Stream.runHead,
        Effect.timeoutOption('2 seconds'),
      );

      //* Then
      expect(Option.isSome(closed)).toBe(true);
      expect(yield* app.opened).toBe(0);
    }).pipe(Effect.scoped),
  );
});
