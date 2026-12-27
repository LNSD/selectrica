/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import {
  Context,
  DateTime,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Layer,
  Option,
  Schema,
  type Scope,
  Stream,
  SubscriptionRef,
} from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { TestClock } from 'effect/testing';
import { AccountId } from '../client/account';
import type { DeviceSignals } from '../client/signals';
import { fakeSignals } from '../client/test-signals';
import { AnsweringSocket, fakeSockets } from '../client/test-socket';
import { type Answer, appClientLayer, json, testServerUrl } from '../client/test-transport';
import { WorkspaceId } from '../client/workspaces';
import * as Environments from './environment/environments';
import { type ImageFiles, layerMemory as imagesInMemory } from './environment/image-files';
import { type SecretStore, layerMemory as secretsInMemory } from './environment/secrets';
import { layer as imagesLayer } from './images';
import { layer as liveEventsLayer } from './live-events';
import { layer as liveWorkspaceLayer } from './live-workspace';
import { loadPolicy } from './load-policy';
import { Session, type SessionView, layer as sessionLayer } from './session';
import { signInHere } from './test-sign-in';
import { layer as choiceLayer, WorkspaceChoice, type WorkspaceView } from './workspace';

const alice = { id: AccountId.make('account-alice'), name: 'Alice', email: 'alice@example.test' };
const bob = { id: AccountId.make('account-bob'), name: 'Bob', email: 'bob@example.test' };
const workspace = (id: string) => ({ id, name: id, slug: id });

/**
 * Starts the app's session and workspace choice over the phone's stores, with the test server active. `session`, when
 * given, stands in for the app's session layer. With `sockets` the live connection follows the chosen workspace over them.
 */
const start = (
  answer: Answer,
  signals?: Layer.Layer<DeviceSignals>,
  session: typeof sessionLayer = sessionLayer,
  sockets?: ReturnType<typeof fakeSockets>,
) =>
  Effect.gen(function* () {
    const client = appClientLayer(answer, { sockets: sockets?.layer });
    const services = yield* Layer.build(
      (sockets === undefined ? Layer.empty : liveWorkspaceLayer).pipe(
        Layer.provideMerge(choiceLayer),
        Layer.provideMerge(liveEventsLayer),
        Layer.provideMerge(imagesLayer),
        Layer.provideMerge(session),
        Layer.provideMerge(Environments.layer),
        Layer.provideMerge(signals === undefined ? client : Layer.merge(client, signals)),
      ),
    );
    const environments = Context.get(services, Environments.Environments);
    yield* environments.stage(testServerUrl);
    yield* environments.commit;
    return {
      environments,
      services,
      session: Context.get(services, Session),
      choice: Context.get(services, WorkspaceChoice),
    };
  });

/** The view once `ready` holds. */
const until = (choice: WorkspaceChoice['Service'], ready: (view: WorkspaceView) => boolean) =>
  Effect.map(Stream.runHead(Stream.filter(choice.view, ready)), Option.getOrThrow);

const chosenIn = (view: WorkspaceView) =>
  view.status === 'ready' ? Option.flatMap(view.snapshot, ({ chosen }) => chosen) : Option.none();

/** Lets a reply's body, read by the platform's own promises, settle in real time. */
const settle = Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

const run = <A, E>(
  effect: Effect.Effect<A, E, KeyValueStore.KeyValueStore | SecretStore | ImageFiles | Scope.Scope>,
) =>
  effect.pipe(
    Effect.scoped,
    Effect.provide(Layer.mergeAll(KeyValueStore.layerMemory, secretsInMemory, imagesInMemory)),
  );

describe('the workspace choice', () => {
  it.live('drops a list that arrives after another account signed in (adr-014 decision 14)', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const late = yield* Deferred.make<void>();
        let calls = 0;
        const answer: Answer = () => {
          calls += 1;
          return calls === 1
            ? Effect.as(
                Deferred.await(late),
                json(200, [{ ...workspace('shared'), name: 'As Alice' }]),
              )
            : json(200, [workspace('shared'), workspace('bob-2')]);
        };
        const app = yield* start(answer);
        yield* signInHere(app.services, 'mul_alice', 'token', alice);
        yield* until(app.choice, (view) => view.status === 'ready' && view.refreshing);

        //* When
        yield* signInHere(app.services, 'mul_bob', 'token', bob);
        const bobs = yield* until(
          app.choice,
          (view) => view.status === 'ready' && Option.isSome(view.snapshot),
        );
        yield* Deferred.succeed(late, undefined);
        // The reply's body is read by the platform's own promises, which settle in real time.
        yield* Effect.sleep(Duration.millis(50));

        //* Then
        const shown = yield* until(app.choice, () => true);
        expect(shown).toEqual(bobs);
        expect(chosenIn(shown)).toEqual(Option.some(workspace('shared')));
        const keys = yield* (yield* KeyValueStore.KeyValueStore).keys;
        expect(keys.filter((key) => key.includes(alice.id))).toEqual([]);
      }),
    ),
  );

  it.live('never pairs an account with a server chosen after its session was shown', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const held = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();
        // The session, whose view of Alice signed in reaches the workspaces only once released.
        const holding = Layer.effect(
          Session,
          Effect.map(Session, (session) => ({
            ...session,
            view: Stream.tap(session.view, (view) =>
              view.status === 'signed-in' && view.account.id === alice.id
                ? Effect.andThen(Deferred.succeed(held, undefined), Deferred.await(release))
                : Effect.void,
            ),
          })),
        ).pipe(Layer.provideMerge(sessionLayer));
        const app = yield* start(() => Effect.never, undefined, holding);
        const first = Option.getOrThrow(yield* app.environments.active).key;
        // Every owner shown, until Bob's workspaces are.
        const owners = yield* app.choice.view.pipe(
          Stream.filter((view) => view.status === 'ready'),
          Stream.map(({ owner }) => owner),
          Stream.takeUntil(({ account }) => account === bob.id),
          Stream.runCollect,
          Effect.forkChild({ startImmediately: true }),
        );
        yield* signInHere(app.services, 'mul_alice', 'token', alice);
        yield* Deferred.await(held);
        const { key: second } = yield* app.environments.stage('https://other.test');
        yield* app.environments.commit;
        yield* signInHere(app.services, 'mul_bob', 'token', bob);

        //* When
        yield* Deferred.succeed(release, undefined);
        const shown = yield* Fiber.join(owners);

        //* Then
        const pairs = new Set(shown.map(({ environment, account }) => `${environment}/${account}`));
        expect([...pairs]).toEqual([`${first}/${alice.id}`, `${second}/${bob.id}`]);
      }),
    ),
  );

  it.live('removes only the copy of a workspace no longer listed (adr-014 decision 10)', () =>
    run(
      Effect.gen(function* () {
        //* Given
        let listed = [workspace('lost'), workspace('kept'), workspace('other')];
        const app = yield* start(() => json(200, listed));
        yield* signInHere(app.services, 'mul_alice', 'token', alice);
        const showing = (count: number) =>
          until(
            app.choice,
            (view) =>
              view.status === 'ready' &&
              Option.exists(view.snapshot, ({ copy }) => copy.workspaces.length === count),
          );
        yield* showing(3);
        // The first load ends just after its list shows; until then a refresh would start no other.
        yield* settle;
        const { key } = Option.getOrThrow(yield* app.environments.active);
        const agentsOf = (id: string) =>
          app.environments.records(
            {
              environment: key,
              account: { id: alice.id, workspace: WorkspaceId.make(id), generation: 0 },
            },
            Schema.String,
          );
        yield* agentsOf('lost').set('agents', 'agents of lost');
        yield* agentsOf('kept').set('agents', 'agents of kept');

        //* When
        listed = [workspace('kept'), workspace('other')];
        yield* app.choice.refresh;
        yield* showing(2);

        //* Then
        expect(yield* agentsOf('lost').get('agents')).toEqual(Option.none());
        expect(yield* agentsOf('kept').get('agents')).toEqual(Option.some('agents of kept'));
      }),
    ),
  );

  it.live('removes the copy of a lost workspace on the next refresh when removing it failed', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const store = yield* KeyValueStore.KeyValueStore;
        let failing = false;
        const busy = new KeyValueStore.KeyValueStoreError({
          method: 'clearPrefix',
          message: 'busy',
        });
        const unreliable = KeyValueStore.KeyValueStore.of({
          ...store,
          clearPrefix: (prefix) =>
            Effect.suspend(() => (failing ? Effect.fail(busy) : store.clearPrefix(prefix))),
        });
        let listed = [workspace('lost'), workspace('kept'), workspace('other')];
        const app = yield* start(() => json(200, listed)).pipe(
          Effect.provideService(KeyValueStore.KeyValueStore, unreliable),
        );
        yield* signInHere(app.services, 'mul_alice', 'token', alice);
        yield* until(app.choice, (view) => view.status === 'ready' && Option.isSome(view.snapshot));
        yield* app.choice.refresh;
        const { key } = Option.getOrThrow(yield* app.environments.active);
        const agentsOfLost = `environment/${key}/account/${alice.id}/workspace/lost/agents`;
        yield* store.set(agentsOfLost, 'agents of lost');
        listed = [workspace('kept'), workspace('other')];
        failing = true;
        yield* app.choice.refresh;
        failing = false;
        const afterFailure = yield* store.has(agentsOfLost);

        //* When
        yield* app.choice.refresh;

        //* Then
        expect(afterFailure).toBe(true);
        expect(yield* store.has(agentsOfLost)).toBe(false);
      }),
    ),
  );

  it.live("shows another account none of the previous one's workspaces (adr-014 decision 13)", () =>
    run(
      Effect.gen(function* () {
        //* Given
        let calls = 0;
        const answer: Answer = () => {
          calls += 1;
          return calls === 1 ? json(200, [workspace('alice-1')]) : Effect.never;
        };
        const app = yield* start(answer);
        yield* signInHere(app.services, 'mul_alice', 'token', alice);
        yield* until(
          app.choice,
          (view) => view.status === 'ready' && Option.isSome(chosenIn(view)),
        );

        //* When
        yield* signInHere(app.services, 'mul_bob', 'token', bob);
        yield* settle;

        //* Then
        expect(yield* until(app.choice, () => true)).toMatchObject({
          status: 'ready',
          snapshot: Option.none(),
        });
      }),
    ),
  );

  it.live("ignores a choice from the previous account's list while the next one's is read", () =>
    run(
      Effect.gen(function* () {
        //* Given
        const store = yield* KeyValueStore.KeyValueStore;
        const read = yield* Deferred.make<void>();
        const slow = KeyValueStore.KeyValueStore.of({
          ...store,
          get: (key) =>
            key.endsWith(`${bob.id}/workspaces`)
              ? Effect.andThen(Deferred.await(read), store.get(key))
              : store.get(key),
        });
        let calls = 0;
        const answer: Answer = () => {
          calls += 1;
          return calls === 1 ? json(200, [workspace('a-1'), workspace('a-2')]) : Effect.never;
        };
        const app = yield* start(answer).pipe(
          Effect.provideService(KeyValueStore.KeyValueStore, slow),
        );
        yield* signInHere(app.services, 'mul_alice', 'token', alice);
        yield* until(app.choice, (view) => view.status === 'ready' && Option.isSome(view.snapshot));
        yield* signInHere(app.services, 'mul_bob', 'token', bob);
        yield* settle;

        //* When
        yield* app.choice.choose(WorkspaceId.make('a-2'));

        //* Then
        const keys = yield* store.keys;
        expect(keys.filter((key) => key.endsWith('workspace/chosen'))).toEqual([]);
        yield* Deferred.succeed(read, undefined);
        const bobs = yield* until(
          app.choice,
          (view) => view.status === 'ready' && view.owner.account === bob.id,
        );
        expect(bobs).toMatchObject({ snapshot: Option.none() });
      }),
    ),
  );

  it.live('shows a list and choice stored before, and stores a new choice in the same form', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const store = yield* KeyValueStore.KeyValueStore;
        const app = yield* start(() => Effect.never);
        const { key } = Option.getOrThrow(yield* app.environments.active);
        const prefix = `environment/${key}/account/account-alice/`;
        const list =
          '{"version":1,"value":{"workspaces":[{"id":"w-1","name":"One","slug":"one"},{"id":"w-2","name":"Two","slug":"two"}],"unreadable":0,"loadedAt":1000}}';
        yield* store.set(`${prefix}workspaces`, list);
        yield* store.set(`${prefix}workspace/chosen`, '{"version":1,"value":{"id":"w-2"}}');

        //* When
        yield* signInHere(app.services, 'mul_alice', 'token', alice);
        const shown = yield* until(app.choice, (view) => view.status === 'ready');
        yield* app.choice.choose(WorkspaceId.make('w-1'));

        //* Then
        expect(chosenIn(shown)).toEqual(Option.some({ id: 'w-2', name: 'Two', slug: 'two' }));
        expect(yield* store.get(`${prefix}workspace/chosen`)).toBe(
          '{"version":1,"value":{"id":"w-1"}}',
        );
        expect(yield* store.get(`${prefix}workspaces`)).toBe(list);
      }),
    ),
  );

  it.live('opens a list stored with no choice on its first workspace', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const store = yield* KeyValueStore.KeyValueStore;
        const app = yield* start(() => Effect.never);
        const { key } = Option.getOrThrow(yield* app.environments.active);
        yield* store.set(
          `environment/${key}/account/account-alice/workspaces`,
          '{"version":1,"value":{"workspaces":[{"id":"w-1","name":"One","slug":"one"},{"id":"w-2","name":"Two","slug":"two"}],"unreadable":0,"loadedAt":1000}}',
        );

        //* When
        yield* signInHere(app.services, 'mul_alice', 'token', alice);
        const shown = yield* until(app.choice, (view) => view.status === 'ready');

        //* Then
        expect(chosenIn(shown)).toEqual(Option.some({ id: 'w-1', name: 'One', slug: 'one' }));
      }),
    ),
  );

  it.effect('loads the list again on a return after the away limit, and not before', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const signals = yield* fakeSignals;
        let calls = 0;
        const answer: Answer = () => {
          calls += 1;
          return json(200, [workspace(`list-${calls}`), workspace('other')]);
        };
        const app = yield* start(answer, signals.layer);
        yield* signInHere(app.services, 'mul_alice', 'token', alice);
        yield* until(app.choice, (view) => view.status === 'ready' && Option.isSome(view.snapshot));
        const away = (duration: Duration.Duration) =>
          Effect.gen(function* () {
            yield* signals.app('background');
            yield* settle;
            yield* TestClock.adjust(duration);
            yield* signals.app('active');
            yield* settle;
          });

        //* When
        yield* away(Duration.subtract(loadPolicy.awayLimit, Duration.seconds(1)));
        const before = calls;
        yield* away(loadPolicy.awayLimit);

        //* Then
        expect(before).toBe(1);
        expect(calls).toBe(2);
        const shown = yield* until(app.choice, () => true);
        expect(
          shown.status === 'ready' &&
            Option.map(shown.snapshot, ({ copy }) => copy.workspaces[0]?.id),
        ).toEqual(Option.some('list-2'));
      }),
    ),
  );

  it.live('drops a list asked for before a sign-out when the same account signs in again', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const late = yield* Deferred.make<void>();
        let calls = 0;
        const answer: Answer = (request) => {
          if (!request.url.endsWith('/api/workspaces'))
            return json(401, { error: 'invalid token' });
          calls += 1;
          return calls === 1
            ? Effect.as(Deferred.await(late), json(200, [workspace('before')]))
            : json(200, [workspace('after'), workspace('other')]);
        };
        const app = yield* start(answer);
        yield* signInHere(app.services, 'mul_alice', 'token', alice);
        yield* until(app.choice, (view) => view.status === 'ready' && view.refreshing);

        //* When
        yield* app.session.signOut;
        yield* until(app.choice, (view) => view.status === 'none');
        yield* app.environments.stage(testServerUrl);
        yield* app.environments.commit;
        yield* signInHere(app.services, 'mul_alice_2', 'token', alice);
        const again = yield* until(
          app.choice,
          (view) => view.status === 'ready' && Option.isSome(view.snapshot),
        );
        yield* Deferred.succeed(late, undefined);
        yield* settle;

        //* Then
        expect(again).toMatchObject({
          snapshot: Option.some({ copy: { workspaces: [{ id: 'after' }, { id: 'other' }] } }),
        });
        expect(yield* until(app.choice, () => true)).toEqual(again);
      }),
    ),
  );

  it.live('keeps a load running for a second caller when the first one leaves', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const asked = yield* Deferred.make<void>();
        const reply = yield* Deferred.make<void>();
        let calls = 0;
        const answer: Answer = () => {
          calls += 1;
          return calls === 1
            ? json(200, [workspace('a'), workspace('b')])
            : Deferred.succeed(asked, undefined).pipe(
                Effect.andThen(Deferred.await(reply)),
                Effect.as(json(200, [workspace('c'), workspace('d')])),
              );
        };
        const app = yield* start(answer);
        yield* signInHere(app.services, 'mul_alice', 'token', alice);
        yield* until(app.choice, (view) => view.status === 'ready' && Option.isSome(view.snapshot));
        yield* settle;
        const first = yield* Effect.forkChild(app.choice.refresh);
        yield* Deferred.await(asked);

        //* When
        const second = yield* Effect.forkChild(app.choice.refresh, { startImmediately: true });
        yield* Fiber.interrupt(first);
        yield* Deferred.succeed(reply, undefined);
        yield* Fiber.join(second);

        //* Then
        expect(calls).toBe(2);
        expect(yield* until(app.choice, () => true)).toMatchObject({
          snapshot: Option.some({ copy: { workspaces: [{ id: 'c' }, { id: 'd' }] } }),
        });
      }),
    ),
  );

  it.live('keeps a workspace chosen while a refresh waits for its reply', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const store = yield* KeyValueStore.KeyValueStore;
        const asked = yield* Deferred.make<void>();
        const reply = yield* Deferred.make<void>();
        let calls = 0;
        const answer: Answer = () => {
          calls += 1;
          return calls === 1
            ? json(200, [workspace('a'), workspace('b')])
            : Deferred.succeed(asked, undefined).pipe(
                Effect.andThen(Deferred.await(reply)),
                Effect.as(json(200, [workspace('a'), workspace('b'), workspace('new')])),
              );
        };
        const app = yield* start(answer);
        yield* signInHere(app.services, 'mul_alice', 'token', alice);
        yield* until(app.choice, (view) => view.status === 'ready' && Option.isSome(view.snapshot));
        yield* settle;
        yield* app.choice.choose(WorkspaceId.make('a'));
        const refresh = yield* Effect.forkChild(app.choice.refresh);
        yield* Deferred.await(asked);

        //* When
        yield* app.choice.choose(WorkspaceId.make('b'));
        yield* Deferred.succeed(reply, undefined);
        yield* Fiber.join(refresh);

        //* Then
        expect(yield* until(app.choice, () => true)).toMatchObject({
          snapshot: Option.some({
            copy: { workspaces: [{ id: 'a' }, { id: 'b' }, { id: 'new' }] },
            chosen: Option.some({ id: 'b' }),
          }),
        });
        const { key } = Option.getOrThrow(yield* app.environments.active);
        expect(yield* store.get(`environment/${key}/account/${alice.id}/workspace/chosen`)).toBe(
          '{"version":1,"value":{"id":"b"}}',
        );
      }),
    ),
  );

  it.live('stores the workspace chosen while a refresh is still being saved', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const store = yield* KeyValueStore.KeyValueStore;
        const removing = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();
        const slow = KeyValueStore.KeyValueStore.of({
          ...store,
          clearPrefix: (prefix) =>
            prefix.endsWith('/workspace/lost/')
              ? Deferred.succeed(removing, undefined).pipe(
                  Effect.andThen(Deferred.await(release)),
                  Effect.andThen(store.clearPrefix(prefix)),
                )
              : store.clearPrefix(prefix),
        });
        let listed = [workspace('lost'), workspace('b'), workspace('c')];
        const app = yield* start(() => json(200, listed)).pipe(
          Effect.provideService(KeyValueStore.KeyValueStore, slow),
        );
        yield* signInHere(app.services, 'mul_alice', 'token', alice);
        yield* until(app.choice, (view) => view.status === 'ready' && Option.isSome(view.snapshot));
        yield* settle;
        yield* app.choice.choose(WorkspaceId.make('lost'));
        listed = [workspace('b'), workspace('c')];
        const refresh = yield* Effect.forkChild(app.choice.refresh);
        yield* Deferred.await(removing);

        //* When
        const choose = yield* Effect.forkChild(app.choice.choose(WorkspaceId.make('c')));
        yield* settle;
        yield* Deferred.succeed(release, undefined);
        yield* Fiber.join(refresh);
        yield* Fiber.join(choose);

        //* Then
        const { key } = Option.getOrThrow(yield* app.environments.active);
        expect(yield* store.get(`environment/${key}/account/${alice.id}/workspace/chosen`)).toBe(
          '{"version":1,"value":{"id":"c"}}',
        );
      }),
    ),
  );

  it.live('shows a loaded list that the phone cannot store', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const store = yield* KeyValueStore.KeyValueStore;
        const full = new KeyValueStore.KeyValueStoreError({ method: 'set', message: 'full' });
        const app = yield* start(() => json(200, [workspace('a'), workspace('b')])).pipe(
          Effect.provideService(
            KeyValueStore.KeyValueStore,
            KeyValueStore.KeyValueStore.of({
              ...store,
              set: (key, value) =>
                key.includes('/account/') ? Effect.fail(full) : store.set(key, value),
            }),
          ),
        );
        yield* signInHere(app.services, 'mul_alice', 'token', alice);
        yield* until(app.choice, (view) => view.status === 'ready');

        //* When
        yield* app.choice.refresh;

        //* Then
        expect(yield* until(app.choice, () => true)).toMatchObject({
          snapshot: Option.some({ copy: { workspaces: [{ id: 'a' }, { id: 'b' }] } }),
        });
      }),
    ),
  );
});

describe('the workspace list, refused for too many requests', () => {
  const wait = Duration.minutes(10);
  const isRefused = (view: WorkspaceView) =>
    view.status === 'ready' &&
    Option.exists(view.failure, ({ kind }) => kind === 'too-many-requests');

  /** The app whose first list was refused at time zero; every later one is answered. */
  const refused = (
    headers: Record<string, string> = { 'retry-after': '600' },
    session: typeof sessionLayer = sessionLayer,
  ) =>
    Effect.gen(function* () {
      const signals = yield* fakeSignals;
      let calls = 0;
      const app = yield* start(
        () => {
          calls += 1;
          return calls === 1 ? json(429, {}, headers) : json(200, [workspace('a')]);
        },
        signals.layer,
        session,
      );
      yield* signInHere(app.services, 'mul_alice', 'token', alice);
      yield* until(app.choice, isRefused);
      yield* settle;
      return { ...app, signals, calls: () => calls };
    });

  const moments = [
    { when: 'just before', at: Duration.subtract(wait, Duration.millis(1)), sent: 0 },
    { when: 'exactly at', at: wait, sent: 1 },
    { when: 'just after', at: Duration.sum(wait, Duration.millis(1)), sent: 1 },
  ];

  it.effect.each(moments)('sends $sent requests for a try again $when the stated time', (moment) =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* refused();
        yield* TestClock.adjust(moment.at);

        //* When
        const held = yield* app.choice.refresh;

        //* Then
        expect(app.calls()).toBe(1 + moment.sent);
        expect(Option.map(held, DateTime.toEpochMillis)).toEqual(
          moment.sent === 0 ? Option.some(Duration.toMillis(wait)) : Option.none(),
        );
      }),
    ),
  );

  it.effect.each(moments)('sends $sent requests for a return $when the stated time', (moment) =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* refused();
        yield* app.signals.app('background');
        yield* settle;
        yield* TestClock.adjust(moment.at);

        //* When
        yield* app.signals.app('active');
        yield* settle;

        //* Then
        expect(app.calls()).toBe(1 + moment.sent);
      }),
    ),
  );

  it.effect('holds nothing when the server stated no time', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* refused({});

        //* When
        yield* app.choice.refresh;

        //* Then
        expect(app.calls()).toBe(2);
      }),
    ),
  );

  it.effect('says why nothing loads when the account shows again before the stated time', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const hidden = yield* SubscriptionRef.make(false);
        // The session, which shows no account while `hidden`, as during a sign-out that then fails.
        const hiding = Layer.effect(
          Session,
          Effect.map(Session, (session) => ({
            ...session,
            view: Stream.zipLatestWith(
              session.view,
              SubscriptionRef.changes(hidden),
              (view, hides): SessionView =>
                hides ? { status: 'none', tokenMayWork: Option.none() } : view,
            ),
          })),
        ).pipe(Layer.provideMerge(sessionLayer));
        const app = yield* refused(undefined, hiding);
        yield* SubscriptionRef.set(hidden, true);
        yield* until(app.choice, (view) => view.status === 'none');

        //* When
        yield* SubscriptionRef.set(hidden, false);
        const shown = yield* until(app.choice, (view) => view.status === 'ready');
        yield* settle;

        //* Then
        expect(isRefused(shown)).toBe(true);
        expect(shown).toMatchObject({ refreshing: false });
        expect(app.calls()).toBe(1);
      }),
    ),
  );

  it.effect('does not hold another account', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* refused();

        //* When
        yield* signInHere(app.services, 'mul_bob', 'token', bob);
        yield* until(app.choice, (view) => view.status === 'ready' && Option.isSome(view.snapshot));

        //* Then
        expect(app.calls()).toBe(2);
      }),
    ),
  );
});

describe('the workspace list, while live updates run', () => {
  /** The app with its first list loaded and live updates running; `reply` answers the later requests, counted from 2. */
  const live = (
    reply: (request: number) => ReturnType<Answer>,
    first: ReadonlyArray<ReturnType<typeof workspace>> = [workspace('a')],
  ) =>
    Effect.gen(function* () {
      const sockets = fakeSockets(AnsweringSocket);
      let calls = 0;
      const app = yield* start(
        () => {
          calls += 1;
          return calls === 1 ? json(200, first) : reply(calls);
        },
        undefined,
        sessionLayer,
        sockets,
      );
      yield* signInHere(app.services, 'mul_alice', 'token', alice);
      yield* until(app.choice, (view) => view.status === 'ready' && Option.isSome(view.snapshot));
      const accept = Effect.gen(function* () {
        yield* settle;
        sockets.last().open();
        yield* settle;
        sockets.last().receive({ type: 'auth_ack' });
        yield* settle;
      });
      yield* accept;
      const advance = (duration: Duration.Duration) =>
        Effect.andThen(TestClock.adjust(duration), settle);
      /** Drops the connection, waits until it shows as paused and the app dials again. */
      const drop = Effect.gen(function* () {
        sockets.last().drop();
        yield* settle;
        yield* advance(Duration.seconds(2));
      });
      const shown = Effect.map(
        until(app.choice, () => true),
        (view) => ({
          behind: view.status === 'ready' && view.behind,
          ids:
            view.status === 'ready' && Option.isSome(view.snapshot)
              ? view.snapshot.value.copy.workspaces.map(({ id }) => id)
              : [],
        }),
      );
      return { ...app, accept, advance, drop, shown, calls: () => calls };
    });

  it.effect('is out of date from a drop until the one load that follows the resume', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* live(() => json(200, [workspace('a'), workspace('added')]));
        const before = yield* app.shown;
        yield* app.drop;
        const down = { ...(yield* app.shown), calls: app.calls() };

        //* When
        yield* app.accept;
        yield* app.advance(Duration.seconds(10));

        //* Then
        expect(before).toEqual({ behind: false, ids: ['a'] });
        expect(down).toEqual({ behind: true, ids: ['a'], calls: 1 });
        expect(yield* app.shown).toEqual({ behind: false, ids: ['a', 'added'] });
        expect(app.calls()).toBe(2);
      }),
    ),
  );

  it.effect('loads again after a load that the resume found running', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const release = yield* Deferred.make<void>();
        const app = yield* live((request) =>
          request === 2
            ? Effect.as(Deferred.await(release), json(200, [workspace('a')]))
            : json(200, [workspace('a'), workspace('added')]),
        );
        yield* app.drop;
        yield* Effect.forkChild(app.choice.refresh);
        yield* app.accept;
        const whileRunning = app.calls();

        //* When
        yield* Deferred.succeed(release, undefined);
        yield* settle;

        //* Then
        expect(whileRunning).toBe(2);
        expect(app.calls()).toBe(3);
        expect(yield* app.shown).toEqual({ behind: false, ids: ['a', 'added'] });
      }),
    ),
  );

  it.effect('loads by itself after a switch during an outage, which no resume follows', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* live(
          () => json(200, [workspace('a'), workspace('b'), workspace('added')]),
          [workspace('a'), workspace('b')],
        );
        yield* app.drop;
        yield* app.choice.choose(WorkspaceId.make('b'));
        yield* app.accept;
        const connected = { ...(yield* app.shown), calls: app.calls() };

        //* When
        yield* app.advance(loadPolicy.retry.first);

        //* Then
        expect(connected).toEqual({ behind: true, ids: ['a', 'b'], calls: 1 });
        expect(yield* app.shown).toEqual({ behind: false, ids: ['a', 'b', 'added'] });
      }),
    ),
  );

  it.effect('is still out of date after a load that a drop overtook', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const release = yield* Deferred.make<void>();
        const app = yield* live(() =>
          Effect.as(Deferred.await(release), json(200, [workspace('a'), workspace('added')])),
        );
        yield* Effect.forkChild(app.choice.refresh);
        yield* settle;
        yield* app.drop;

        //* When
        yield* Deferred.succeed(release, undefined);
        yield* settle;

        //* Then
        expect(yield* app.shown).toEqual({ behind: true, ids: ['a', 'added'] });
      }),
    ),
  );

  it.effect('sends nothing on a resume before the time a refusal stated, then loads', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* live((request) =>
          request === 2
            ? json(429, {}, { 'retry-after': '60' })
            : json(200, [workspace('a'), workspace('added')]),
        );
        yield* app.choice.refresh;
        yield* app.drop;

        //* When
        yield* app.accept;
        yield* app.advance(Duration.seconds(50));
        const held = app.calls();
        yield* app.advance(loadPolicy.retry.cap);

        //* Then
        expect(held).toBe(2);
        expect(yield* app.shown).toEqual({ behind: false, ids: ['a', 'added'] });
      }),
    ),
  );

  it.effect('loads again, ever later, after reloads that failed, until one succeeds', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { first } = loadPolicy.retry;
        const app = yield* live((request) =>
          request < 8 ? json(500, {}) : json(200, [workspace('a'), workspace('added')]),
        );
        yield* Effect.forkChild(app.choice.refresh);
        // The client repeats a request the server had a problem with, twice, before the load counts as failed.
        yield* settle;
        yield* app.advance(Duration.seconds(1));
        yield* app.advance(Duration.seconds(2));
        const failed = app.calls();

        //* When
        yield* app.advance(Duration.subtract(first, Duration.seconds(5)));
        const early = app.calls();
        for (let passed = 0; passed < 10; passed++) yield* app.advance(Duration.seconds(1));
        const retried = app.calls();
        yield* app.advance(first);
        const between = app.calls();
        yield* app.advance(first);

        //* Then
        expect([failed, early, retried, between, app.calls()]).toEqual([4, 4, 7, 7, 8]);
        expect(yield* app.shown).toEqual({ behind: false, ids: ['a', 'added'] });
      }),
    ),
  );

  it.effect('waits no longer than the cap between reloads through a long server trouble', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* live(() => json(500, {}));
        yield* Effect.forkChild(app.choice.refresh);
        yield* settle;

        //* When
        // The whole minutes with no request, between one reload and the next and after the last.
        const quiet = [0];
        for (let passed = 0; passed < 40; passed++) {
          const before = app.calls();
          yield* app.advance(Duration.minutes(1));
          if (app.calls() === before) quiet[quiet.length - 1] += 1;
          else quiet.push(0);
        }

        //* Then
        expect(Math.max(...quiet)).toBeLessThanOrEqual(Duration.toMinutes(loadPolicy.retry.cap));
      }),
    ),
  );

  it.effect('is not asked for again after a failure that trying again cannot mend', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* live(() => json(404, {}));

        //* When
        yield* app.choice.refresh;
        yield* app.advance(Duration.minutes(30));

        //* Then
        expect(app.calls()).toBe(2);
      }),
    ),
  );
});
