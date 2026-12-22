import { describe, expect, it } from '@effect/vitest';
import {
  Context,
  Deferred,
  Duration,
  Effect,
  Layer,
  Option,
  Redacted,
  type Scope,
  Stream,
} from 'effect';
import { KeyValueStore } from 'effect/persistence';
import { TestClock } from 'effect/testing';
import type { DeviceSignals } from '../client/signals';
import { fakeSignals } from '../client/test-signals';
import { type Answer, appClientLayer, json, testServerUrl } from '../client/test-transport';
import * as Environments from '../environment/environments';
import { type SecretStore, layerMemory as secretsInMemory } from '../environment/secrets';
import { Session, layer as sessionLayer } from '../sign-in/session';
import { awayLimit, layer as choiceLayer, WorkspaceChoice, type WorkspaceView } from './choice';

const alice = { id: 'account-alice', name: 'Alice', email: 'alice@example.test' };
const bob = { id: 'account-bob', name: 'Bob', email: 'bob@example.test' };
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
      session: Context.get(services, Session),
      choice: Context.get(services, WorkspaceChoice),
    };
  });

/** The view once `ready` holds. */
const until = (choice: WorkspaceChoice['Service'], ready: (view: WorkspaceView) => boolean) =>
  Effect.map(Stream.runHead(Stream.filter(choice.view, ready)), Option.getOrThrow);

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
            ? Effect.as(Deferred.await(late), json(200, [workspace('alice-only')]))
            : json(200, [workspace('bob-1'), workspace('bob-2')]);
        };
        const app = yield* start(answer);
        yield* app.session.complete(Redacted.make('mul_alice'), 'token', alice);
        yield* until(app.choice, (view) => view.status === 'ready' && view.refreshing);

        //* When
        yield* app.session.complete(Redacted.make('mul_bob'), 'token', bob);
        const bobs = yield* until(
          app.choice,
          (view) => view.status === 'ready' && Option.isSome(view.copy),
        );
        yield* Deferred.succeed(late, undefined);
        // The reply's body is read by the platform's own promises, which settle in real time.
        yield* Effect.sleep(Duration.millis(50));

        //* Then
        const shown = yield* until(app.choice, () => true);
        expect(shown).toEqual(bobs);
        expect(shown).toMatchObject({ status: 'ready', chosen: Option.none() });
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
        yield* until(app.choice, (view) => view.status === 'ready' && Option.isSome(view.chosen));

        //* When
        yield* app.session.complete(Redacted.make('mul_bob'), 'token', bob);
        yield* settle;

        //* Then
        expect(yield* until(app.choice, () => true)).toMatchObject({
          status: 'ready',
          copy: Option.none(),
          chosen: Option.none(),
        });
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
        yield* until(app.choice, (view) => view.status === 'ready' && Option.isSome(view.copy));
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
          shown.status === 'ready' && Option.map(shown.copy, ({ workspaces }) => workspaces[0]?.id),
        ).toEqual(Option.some('list-2'));
      }),
    ),
  );
});
