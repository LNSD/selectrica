import { describe, expect, it } from '@effect/vitest';
import {
  Context,
  Deferred,
  Duration,
  Effect,
  Layer,
  Option,
  Redacted,
  Schema,
  type Scope,
  Stream,
} from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { TestClock } from 'effect/testing';
import { AccountId } from '../client/account';
import type { DeviceSignals } from '../client/signals';
import { fakeSignals } from '../client/test-signals';
import { type Answer, appClientLayer, json, testServerUrl } from '../client/test-transport';
import { WorkspaceId } from '../client/workspaces';
import * as Environments from './environment/environments';
import { type SecretStore, layerMemory as secretsInMemory } from './environment/secrets';
import { Session, layer as sessionLayer } from './session';
import { awayLimit, layer as choiceLayer, WorkspaceChoice, type WorkspaceView } from './workspace';

const alice = { id: AccountId.make('account-alice'), name: 'Alice', email: 'alice@example.test' };
const bob = { id: AccountId.make('account-bob'), name: 'Bob', email: 'bob@example.test' };
const workspace = (id: string) => ({ id, name: id, slug: id });

/** Starts the app's session and workspace choice over the phone's stores, with the test server active. */
const start = (answer: Answer, signals?: Layer.Layer<DeviceSignals>) =>
  Effect.gen(function* () {
    const client = appClientLayer(answer);
    const services = yield* Layer.build(
      choiceLayer.pipe(
        Layer.provideMerge(sessionLayer),
        Layer.provideMerge(Environments.layer),
        Layer.provideMerge(signals === undefined ? client : Layer.merge(client, signals)),
      ),
    );
    const environments = Context.get(services, Environments.Environments);
    yield* environments.stage(testServerUrl);
    yield* environments.commit;
    return {
      environments,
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
  effect: Effect.Effect<A, E, KeyValueStore.KeyValueStore | SecretStore | Scope.Scope>,
) =>
  effect.pipe(
    Effect.scoped,
    Effect.provide(Layer.merge(KeyValueStore.layerMemory, secretsInMemory)),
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
        yield* app.session.complete(Redacted.make('mul_alice'), 'token', alice);
        yield* until(app.choice, (view) => view.status === 'ready' && view.refreshing);

        //* When
        yield* app.session.complete(Redacted.make('mul_bob'), 'token', bob);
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
        expect(chosenIn(shown)).toEqual(Option.none());
        const keys = yield* (yield* KeyValueStore.KeyValueStore).keys;
        expect(keys.filter((key) => key.includes(alice.id))).toEqual([]);
      }),
    ),
  );

  it.live('removes only the copy of a workspace no longer listed (adr-014 decision 10)', () =>
    run(
      Effect.gen(function* () {
        //* Given
        let listed = [workspace('lost'), workspace('kept'), workspace('other')];
        const app = yield* start(() => json(200, listed));
        yield* app.session.complete(Redacted.make('mul_alice'), 'token', alice);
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
            { environment: key, account: { id: alice.id, workspace: WorkspaceId.make(id) } },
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
        yield* app.session.complete(Redacted.make('mul_alice'), 'token', alice);
        yield* until(
          app.choice,
          (view) => view.status === 'ready' && Option.isSome(chosenIn(view)),
        );

        //* When
        yield* app.session.complete(Redacted.make('mul_bob'), 'token', bob);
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
        yield* app.session.complete(Redacted.make('mul_alice'), 'token', alice);
        yield* until(app.choice, (view) => view.status === 'ready' && Option.isSome(view.snapshot));
        yield* app.session.complete(Redacted.make('mul_bob'), 'token', bob);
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
        yield* app.session.complete(Redacted.make('mul_alice'), 'token', alice);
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
        yield* app.session.complete(Redacted.make('mul_alice'), 'token', alice);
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
        yield* away(Duration.subtract(awayLimit, Duration.seconds(1)));
        const before = calls;
        yield* away(awayLimit);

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
});
