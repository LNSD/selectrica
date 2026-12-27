/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Context, Deferred, Effect, Layer, Option, Stream } from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { AccountId } from '../client/account';
import { fakeSignals } from '../client/test-signals';
import { AnsweringSocket, fakeSockets } from '../client/test-socket';
import { type Answer, appClientLayer, json, testServerUrl } from '../client/test-transport';
import { AutopilotList, layer as autopilotsLayer } from './autopilots';
import * as Environments from './environment/environments';
import { layerMemory as imagesInMemory } from './environment/image-files';
import { layerMemory as secretsInMemory } from './environment/secrets';
import { layer as imagesLayer } from './images';
import { LastShown, layer as lastShownLayer } from './last-shown';
import { layer as liveEventsLayer } from './live-events';
import { Session, layer as sessionLayer } from './session';
import { signInHere } from './test-sign-in';
import { layer as choiceLayer, WorkspaceChoice } from './workspace';

const alice = { id: AccountId.make('account-alice'), name: 'Alice', email: 'alice@example.test' };
const bob = { id: AccountId.make('account-bob'), name: 'Bob', email: 'bob@example.test' };

/** Lets a reply's body, read by the platform's own promises, settle in real time. */
const settle = Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

/** The app signed in as Alice, over what `autopilots` and `workspaces` answer. */
const opened = (autopilots: Answer, workspaces: () => ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const signals = yield* fakeSignals;
    const answer: Answer = (request) => {
      const { pathname } = new URL(request.url);
      if (pathname === '/api/workspaces')
        return json(
          200,
          workspaces().map((id) => ({ id, name: id, slug: id })),
        );
      if (pathname.startsWith('/api/tokens')) return json(401, { error: 'invalid token' });
      return autopilots(request);
    };
    const client = appClientLayer(answer, { sockets: fakeSockets(AnsweringSocket).layer });
    const services = yield* Layer.build(
      lastShownLayer.pipe(
        Layer.provideMerge(autopilotsLayer),
        Layer.provideMerge(choiceLayer),
        Layer.provideMerge(liveEventsLayer),
        Layer.provideMerge(imagesLayer),
        Layer.provideMerge(sessionLayer),
        Layer.provideMerge(Environments.layer),
        Layer.provideMerge(Layer.merge(client, signals.layer)),
      ),
    );
    const environments = Context.get(services, Environments.Environments);
    const signIn = (account: typeof alice) =>
      signInHere(services, `mul_${account.name}`, 'token', account);
    yield* environments.stage(testServerUrl);
    yield* environments.commit;
    yield* signIn(alice);
    yield* settle;
    return {
      environments,
      signIn,
      autopilots: Context.get(services, AutopilotList),
      lastShown: Context.get(services, LastShown),
      choice: Context.get(services, WorkspaceChoice),
      session: Context.get(services, Session),
    };
  });
type App = Effect.Success<ReturnType<typeof opened>>;

/** Every key and value of Alice's workspace `a` in the phone's app storage. */
const onPhone = Effect.gen(function* () {
  const store = yield* KeyValueStore.KeyValueStore;
  const keys = (yield* store.keys).filter((key) => key.includes('/account-alice/workspace/a/'));
  return yield* Effect.forEach(keys, (key) =>
    Effect.map(store.get(key), (value) => [key.replace(/^.*\/a\//, ''), value] as const),
  );
});

describe('the stored copy of the autopilots and the time they were last shown', () => {
  // A reload and a record of the time are still on their way at the end, and must bring neither back.
  it.live.each([
    ['the person signs out', (app: App) => app.session.signOut],
    [
      'another account signs in',
      (app: App) => Effect.andThen(app.session.signOut, app.signIn(bob)),
    ],
    ['the workspace is no longer listed', (app: App) => app.choice.refresh],
    [
      'the server is forgotten',
      (app: App) =>
        Effect.flatMap(app.environments.active, (active) =>
          app.environments.forget(Option.getOrThrow(active).key),
        ),
    ],
  ] as const)('leave the phone for good once %s', ([, end]) =>
    Effect.gen(function* () {
      //* Given
      const late = yield* Deferred.make<void>();
      let holds = false;
      let listed = ['a', 'b'];
      const app = yield* opened(
        () => {
          const autopilot = { id: 'one', title: 'marker', status: 'active' };
          const reply = json(200, { autopilots: [autopilot] });
          return holds ? Effect.as(Deferred.await(late), reply) : reply;
        },
        () => listed,
      );
      const place = Option.getOrThrow(
        yield* Stream.runHead(
          Stream.filter(app.autopilots.view, (view) => view.status === 'ready'),
        ),
      );
      if (place.status !== 'ready') throw new Error('no workspace is shown');
      yield* app.lastShown.record(place, 1);
      yield* settle;
      const store = yield* KeyValueStore.KeyValueStore;
      const key = (yield* store.keys).find((stored) => stored.endsWith('/a/autopilots'));
      if (key === undefined) throw new Error('no autopilots are stored');
      for (const name of ['autopilots', 'autopilots-last-shown'])
        yield* store.set(key.replace(/autopilots$/, `unreadable/${name}`), 'an older marker');
      const before = yield* onPhone;
      holds = true;
      yield* Effect.forkScoped(app.autopilots.refresh);
      yield* settle;

      //* When
      listed = ['b'];
      yield* end(app);
      yield* settle;
      const after = yield* onPhone;
      yield* app.lastShown.record(place, 2);
      yield* Deferred.succeed(late, undefined);
      yield* settle;

      //* Then
      expect(before.map(([name]) => name).sort()).toEqual([
        'autopilots',
        'autopilots-last-shown',
        'unreadable/autopilots',
        'unreadable/autopilots-last-shown',
      ]);
      expect(after).toEqual([]);
      expect(yield* onPhone).toEqual([]);
    }).pipe(
      Effect.scoped,
      Effect.provide(Layer.mergeAll(KeyValueStore.layerMemory, secretsInMemory, imagesInMemory)),
    ),
  );
});
