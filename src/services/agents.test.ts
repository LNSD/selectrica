import { describe, expect, it } from '@effect/vitest';
import {
  Context,
  Deferred,
  Duration,
  Effect,
  Layer,
  Option,
  Ref,
  type Scope,
  Stream,
} from 'effect';
import type { HttpClientRequest } from 'effect/http';
import { KeyValueStore } from 'effect/persistence';
import { TestClock } from 'effect/testing';
import { AccountId } from '../client/account';
import { parameters } from '../client/parameters';
import type { DeviceSignals } from '../client/signals';
import { fakeSignals } from '../client/test-signals';
import { type Answer, appClientLayer, json, testServerUrl } from '../client/test-transport';
import { WorkspaceId } from '../client/workspaces';
import { AgentList, type AgentsView, layer as agentsLayer } from './agents';
import * as Environments from './environment/environments';
import { type SecretStore, layerMemory as secretsInMemory } from './environment/secrets';
import { Session, layer as sessionLayer } from './session';
import { signInHere } from './test-sign-in';
import { awayLimit, layer as choiceLayer, WorkspaceChoice } from './workspace';

const alice = { id: AccountId.make('account-alice'), name: 'Alice', email: 'alice@example.test' };
const workspace = (id: string) => ({ id, name: id, slug: id });
const agent = (id: string, status = 'idle') => ({
  id,
  workspace_id: 'w',
  name: id,
  status,
  runtime_bound: true,
});

/** Answers the workspace list with `workspaces`, and every agent list with `agents`, by the workspace it names. */
const server = (
  workspaces: ReadonlyArray<unknown>,
  agents: (workspace: string, request: HttpClientRequest.HttpClientRequest) => ReturnType<Answer>,
): Answer => {
  return (request) =>
    request.url.endsWith('/api/agents')
      ? agents(request.headers['x-workspace-id'] ?? '', request)
      : json(200, workspaces);
};

/** Starts the session, the workspace choice and the agent list over the phone's stores, signed in as Alice. */
const start = (answer: Answer, signals?: Layer.Layer<DeviceSignals>) =>
  Effect.gen(function* () {
    const client = appClientLayer(answer);
    const services = yield* Layer.build(
      agentsLayer.pipe(
        Layer.provideMerge(choiceLayer),
        Layer.provideMerge(sessionLayer),
        Layer.provideMerge(Environments.layer),
        Layer.provideMerge(signals === undefined ? client : Layer.merge(client, signals)),
      ),
    );
    const environments = Context.get(services, Environments.Environments);
    yield* environments.stage(testServerUrl);
    yield* environments.commit;
    yield* signInHere(services, 'mul_alice', 'token', alice);
    return {
      services,
      choice: Context.get(services, WorkspaceChoice),
      agents: Context.get(services, AgentList),
      session: Context.get(services, Session),
    };
  });

const until = (list: AgentList['Service'], ready: (view: AgentsView) => boolean) =>
  Effect.map(Stream.runHead(Stream.filter(list.view, ready)), Option.getOrThrow);

const loaded = (view: AgentsView) =>
  view.status === 'ready' && Option.isSome(view.copy) && !view.refreshing;

const names = (view: AgentsView) =>
  view.status === 'ready'
    ? Option.map(view.copy, ({ agents }) => agents.map(({ id }) => id))
    : Option.none();

/** Lets a reply's body, read by the platform's own promises, settle in real time. */
const settle = Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

const run = <A, E>(
  effect: Effect.Effect<A, E, KeyValueStore.KeyValueStore | SecretStore | Scope.Scope>,
) =>
  effect.pipe(
    Effect.scoped,
    Effect.provide(Layer.merge(KeyValueStore.layerMemory, secretsInMemory)),
  );

describe('the agent list', () => {
  it.live('drops a reply for a workspace that is no longer shown, and keeps no copy of it', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const late = yield* Deferred.make<void>();
        let asked = 0;
        const answer = server([workspace('a'), workspace('b')], (id) => {
          if (id === 'b') return json(200, [agent('b-1')]);
          asked += 1;
          // Only the first request is answered, so agents of `a` shown later could only be its late reply's.
          return asked === 1
            ? Effect.as(Deferred.await(late), json(200, [agent('late-a')]))
            : Effect.never;
        });
        const app = yield* start(answer);
        yield* Stream.runHead(
          Stream.filter(
            app.choice.view,
            (view) => view.status === 'ready' && Option.isSome(view.snapshot),
          ),
        );
        yield* app.choice.choose(WorkspaceId.make('a'));
        yield* until(app.agents, (view) => view.status === 'ready' && view.workspace === 'a');
        yield* settle;

        //* When
        yield* app.choice.choose(WorkspaceId.make('b'));
        const onB = yield* until(
          app.agents,
          (view) => view.status === 'ready' && view.workspace === 'b' && loaded(view),
        );
        yield* Deferred.succeed(late, undefined);
        yield* settle;
        yield* app.choice.choose(WorkspaceId.make('a'));

        //* Then
        expect(names(onB)).toEqual(Option.some(['b-1']));
        const backOnA = yield* until(
          app.agents,
          (view) => view.status === 'ready' && view.workspace === 'a',
        );
        expect(names(backOnA)).toEqual(Option.none());
      }),
    ),
  );

  it.live('keeps a late failure for a workspace that is no longer shown off the one that is', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const late = yield* Deferred.make<void>();
        const lastAttempt = yield* Deferred.make<void>();
        const askedA = yield* Ref.make(0);
        const answer = server([workspace('a'), workspace('b')], (id) =>
          id === 'a'
            ? Effect.gen(function* () {
                const attempt = yield* Ref.updateAndGet(askedA, (n) => n + 1);
                yield* Deferred.await(late);
                if (attempt > parameters.repeats.times) {
                  yield* Deferred.succeed(lastAttempt, undefined);
                }
                return json(500, {});
              })
            : json(200, [agent('b-1')]),
        );
        const app = yield* start(answer);
        yield* Stream.runHead(
          Stream.filter(
            app.choice.view,
            (view) => view.status === 'ready' && Option.isSome(view.snapshot),
          ),
        );
        yield* app.choice.choose(WorkspaceId.make('a'));
        yield* until(app.agents, (view) => view.status === 'ready' && view.workspace === 'a');
        yield* settle;

        //* When
        yield* app.choice.choose(WorkspaceId.make('b'));
        yield* until(
          app.agents,
          (view) => view.status === 'ready' && view.workspace === 'b' && loaded(view),
        );
        yield* Deferred.succeed(late, undefined);
        yield* Deferred.await(lastAttempt);
        yield* settle;

        //* Then
        const onB = yield* until(app.agents, () => true);
        expect(names(onB)).toEqual(Option.some(['b-1']));
        expect(onB.status === 'ready' && onB.failure).toEqual(Option.none());
      }),
    ),
  );

  it.live('loads the list again once the same account signs in again', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const asked = yield* Ref.make(0);
        const answer = server([workspace('a')], () =>
          Effect.map(
            Ref.updateAndGet(asked, (n) => n + 1),
            (n) => (n === 2 ? json(401, {}) : json(200, [agent(`list-${n}`)])),
          ),
        );
        const app = yield* start(answer);
        yield* until(app.agents, loaded);
        // The first load ends only once its copy is stored; a refresh before that starts none.
        yield* settle;
        yield* app.agents.refresh;
        yield* settle;
        const refused = yield* until(app.agents, () => true);

        //* When
        yield* signInHere(app.services, 'mul_alice_2', 'token', alice);
        yield* settle;

        //* Then
        expect(refused.status === 'ready' && Option.isSome(refused.failure)).toBe(true);
        expect(names(refused)).toEqual(Option.some(['list-1']));
        expect(yield* Ref.get(asked)).toBe(3);
        expect(names(yield* until(app.agents, () => true))).toEqual(Option.some(['list-3']));
      }),
    ),
  );

  it.live('sends one request for a workspace chosen again while its first load still runs', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const release = yield* Deferred.make<void>();
        const askedA = yield* Ref.make(0);
        const answer = server([workspace('a'), workspace('b')], (id) =>
          id === 'a'
            ? Effect.andThen(
                Ref.update(askedA, (n) => n + 1),
                () => Effect.as(Deferred.await(release), json(200, [agent('a-1')])),
              )
            : json(200, [agent('b-1')]),
        );
        const app = yield* start(answer);
        yield* Stream.runHead(
          Stream.filter(
            app.choice.view,
            (view) => view.status === 'ready' && Option.isSome(view.snapshot),
          ),
        );
        yield* app.choice.choose(WorkspaceId.make('a'));
        yield* until(app.agents, (view) => view.status === 'ready' && view.workspace === 'a');
        yield* settle;

        //* When
        yield* app.choice.choose(WorkspaceId.make('b'));
        yield* until(app.agents, (view) => view.status === 'ready' && view.workspace === 'b');
        yield* app.choice.choose(WorkspaceId.make('a'));
        yield* settle;
        yield* Deferred.succeed(release, undefined);
        yield* settle;

        //* Then
        expect(yield* Ref.get(askedA)).toBe(1);
      }),
    ),
  );

  it.live('sends one request however often a refresh is asked for while one runs', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const release = yield* Deferred.make<void>();
        const asked = yield* Ref.make(0);
        const answer = server([workspace('a')], () =>
          Effect.andThen(
            Ref.update(asked, (n) => n + 1),
            () => Effect.as(Deferred.await(release), json(200, [agent('one')])),
          ),
        );
        const app = yield* start(answer);
        yield* until(app.agents, (view) => view.status === 'ready' && view.refreshing);

        //* When
        yield* Effect.all([app.agents.refresh, app.agents.refresh, app.agents.refresh], {
          concurrency: 'unbounded',
          discard: true,
        }).pipe(Effect.forkChild);
        yield* settle;
        yield* Deferred.succeed(release, undefined);
        const shown = yield* until(app.agents, loaded);

        //* Then
        expect(yield* Ref.get(asked)).toBe(1);
        expect(names(shown)).toEqual(Option.some(['one']));
      }),
    ),
  );

  it.live('shows each agent once and keeps the readable ones beside an unreadable entry', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const answer = server([workspace('a')], () =>
          json(200, [agent('one'), { id: 7 }, agent('one'), agent('two', 'working')]),
        );

        //* When
        const app = yield* start(answer);
        const shown = yield* until(app.agents, loaded);

        //* Then
        expect(names(shown)).toEqual(Option.some(['one', 'two']));
        expect(shown.status === 'ready' && Option.map(shown.copy, (c) => c.unreadable)).toEqual(
          Option.some(1),
        );
      }),
    ),
  );

  it.effect('loads the list again on a return after the away limit, and not before', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const signals = yield* fakeSignals;
        const asked = yield* Ref.make(0);
        const answer = server([workspace('a')], () =>
          Effect.map(
            Ref.updateAndGet(asked, (n) => n + 1),
            (n) => json(200, [agent(`list-${n}`)]),
          ),
        );
        const app = yield* start(answer, signals.layer);
        yield* until(app.agents, loaded);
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
        const before = yield* Ref.get(asked);
        yield* away(awayLimit);

        //* Then
        expect(before).toBe(1);
        expect(yield* Ref.get(asked)).toBe(2);
        expect(names(yield* until(app.agents, () => true))).toEqual(Option.some(['list-2']));
      }),
    ),
  );

  it.live('asks again for the agents when the same account signs in again after a sign-out', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const late = yield* Deferred.make<void>();
        let asked = 0;
        const lists = server([workspace('a')], () => {
          asked += 1;
          return asked === 1
            ? Effect.as(Deferred.await(late), json(200, [agent('before')]))
            : json(200, [agent('after')]);
        });
        const app = yield* start((request) =>
          request.url.includes('/api/tokens')
            ? json(401, { error: 'invalid token' })
            : lists(request),
        );
        yield* until(app.agents, (view) => view.status === 'ready' && view.refreshing);
        yield* settle;

        //* When
        yield* app.session.signOut;
        yield* until(app.agents, (view) => view.status === 'none');
        yield* signInHere(app.services, 'mul_alice_2', 'token', alice);
        yield* until(app.agents, (view) => view.status === 'ready');
        yield* settle;
        yield* Deferred.succeed(late, undefined);
        yield* settle;

        //* Then
        expect(asked).toBe(2);
        expect(names(yield* until(app.agents, () => true))).toEqual(Option.some(['after']));
      }),
    ),
  );
});
