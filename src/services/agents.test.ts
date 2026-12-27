/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import {
  Context,
  DateTime,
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
import { imageReply } from '../client/test-images';
import { fakeSignals } from '../client/test-signals';
import { AnsweringSocket, fakeSockets } from '../client/test-socket';
import { type Answer, appClientLayer, json, testServerUrl } from '../client/test-transport';
import { WorkspaceId } from '../client/workspaces';
import { AgentList, type AgentsView, layer as agentsLayer, storedCopyLimit } from './agents';
import * as Environments from './environment/environments';
import { type ImageFiles, layerMemory as imagesInMemory } from './environment/image-files';
import { type SecretStore, layerMemory as secretsInMemory } from './environment/secrets';
import { layer as imagesLayer } from './images';
import { layer as liveEventsLayer } from './live-events';
import { layer as liveWorkspaceLayer } from './live-workspace';
import { loadPolicy } from './load-policy';
import { AgentPictures } from './pictures';
import { Session, layer as sessionLayer } from './session';
import { signInHere } from './test-sign-in';
import { layer as choiceLayer, WorkspaceChoice } from './workspace';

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
const start = (answer: Answer, signals?: Layer.Layer<DeviceSignals>, sockets = fakeSockets()) =>
  Effect.gen(function* () {
    const client = appClientLayer(answer, { sockets: sockets.layer });
    const services = yield* Layer.build(
      Layer.merge(agentsLayer, liveWorkspaceLayer).pipe(
        Layer.provideMerge(choiceLayer),
        Layer.provideMerge(liveEventsLayer),
        Layer.provideMerge(imagesLayer),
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
      environments,
      choice: Context.get(services, WorkspaceChoice),
      agents: Context.get(services, AgentList),
      session: Context.get(services, Session),
    };
  });

type App = Effect.Success<ReturnType<typeof start>>;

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
  effect: Effect.Effect<A, E, KeyValueStore.KeyValueStore | SecretStore | ImageFiles | Scope.Scope>,
) =>
  effect.pipe(
    Effect.scoped,
    Effect.provide(Layer.mergeAll(KeyValueStore.layerMemory, secretsInMemory, imagesInMemory)),
  );

/** The phone's store, where reads of keys that end with `suffix` wait from `hold` until `release`, as a slow phone's. */
const heldReads = (suffix: string) =>
  Effect.gen(function* () {
    const store = yield* KeyValueStore.KeyValueStore;
    const reached = yield* Deferred.make<void>();
    const released = yield* Deferred.make<void>();
    let holding = false;
    return {
      store: KeyValueStore.KeyValueStore.of({
        ...store,
        get: (key) =>
          holding && key.endsWith(suffix)
            ? Deferred.succeed(reached, undefined).pipe(
                Effect.andThen(Deferred.await(released)),
                Effect.andThen(store.get(key)),
              )
            : store.get(key),
      }),
      hold: () => {
        holding = true;
      },
      reached: Deferred.await(reached),
      release: Deferred.succeed(released, undefined),
    };
  });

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

  it.live("hides the previous workspace's agents while the next one's copy is read", () =>
    run(
      Effect.gen(function* () {
        //* Given
        const reads = yield* heldReads('/b/agents');
        let answers = true;
        const app = yield* start(
          server([workspace('a'), workspace('b')], (id) =>
            answers ? json(200, [agent(`${id}-1`)]) : Effect.never,
          ),
        ).pipe(Effect.provideService(KeyValueStore.KeyValueStore, reads.store));
        yield* Stream.runHead(
          Stream.filter(
            app.choice.view,
            (view) => view.status === 'ready' && Option.isSome(view.snapshot),
          ),
        );
        const on = (id: string) =>
          until(
            app.agents,
            (view) => view.status === 'ready' && view.workspace === id && loaded(view),
          );
        yield* app.choice.choose(WorkspaceId.make('b'));
        yield* on('b');
        yield* settle;
        yield* app.choice.choose(WorkspaceId.make('a'));
        yield* on('a');
        yield* settle;
        // Nothing more is answered, so what shows of `b` below is its stored copy.
        answers = false;
        reads.hold();

        //* When
        yield* app.choice.choose(WorkspaceId.make('b'));
        yield* reads.reached;
        const during = yield* until(app.agents, () => true);
        yield* reads.release;
        const after = yield* until(app.agents, (view) => view.status === 'ready');

        //* Then
        expect(during).toEqual({ status: 'none' });
        expect(after).toMatchObject({ workspace: 'b' });
        expect(names(after)).toEqual(Option.some(['b-1']));
      }),
    ),
  );

  it.live("ends on the last workspace chosen when an earlier one's copy is still being read", () =>
    run(
      Effect.gen(function* () {
        //* Given
        const reads = yield* heldReads('/b/agents');
        let answers = true;
        const app = yield* start(
          server([workspace('a'), workspace('b'), workspace('c')], (id) =>
            answers ? json(200, [agent(`${id}-1`)]) : Effect.never,
          ),
        ).pipe(Effect.provideService(KeyValueStore.KeyValueStore, reads.store));
        yield* Stream.runHead(
          Stream.filter(
            app.choice.view,
            (view) => view.status === 'ready' && Option.isSome(view.snapshot),
          ),
        );
        for (const id of ['b', 'c', 'a']) {
          yield* app.choice.choose(WorkspaceId.make(id));
          yield* until(
            app.agents,
            (view) => view.status === 'ready' && view.workspace === id && loaded(view),
          );
          yield* settle;
        }
        // Nothing more is answered, so what shows below is a stored copy.
        answers = false;
        reads.hold();

        //* When
        yield* app.choice.choose(WorkspaceId.make('b'));
        yield* reads.reached;
        yield* app.choice.choose(WorkspaceId.make('c'));
        yield* settle;
        yield* reads.release;
        yield* settle;

        //* Then
        const shown = yield* until(app.agents, () => true);
        expect(shown).toMatchObject({ status: 'ready', workspace: 'c' });
        expect(names(shown)).toEqual(Option.some(['c-1']));
      }),
    ),
  );

  it.live(
    'shows nothing and asks for nothing when the account signs out while a copy is read',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          const reads = yield* heldReads('/a/agents');
          reads.hold();
          const asked = yield* Ref.make(0);
          const lists = server([workspace('a')], () =>
            Effect.as(
              Ref.update(asked, (n) => n + 1),
              json(200, [agent('a-1')]),
            ),
          );
          const app = yield* start((request) =>
            request.url.includes('/api/tokens') ? json(401, {}) : lists(request),
          ).pipe(Effect.provideService(KeyValueStore.KeyValueStore, reads.store));
          yield* reads.reached;
          const shown = yield* Ref.make<ReadonlyArray<AgentsView['status']>>([]);
          yield* app.agents.view.pipe(
            Stream.runForEach(({ status }) => Ref.update(shown, (all) => [...all, status])),
            Effect.forkScoped,
          );

          //* When
          yield* app.session.signOut;
          yield* reads.release;
          yield* settle;

          //* Then
          expect(yield* Ref.get(shown)).toEqual(['none']);
          expect(yield* Ref.get(asked)).toBe(0);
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

  it.live(
    'stops saying it loads, and asks nothing, when the sign-in is lost as a switch settles',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          let refused = false;
          const asked: Array<string> = [];
          const listed = server([workspace('a'), workspace('b')], (id) => {
            asked.push(id);
            return json(200, [agent(`${id}-1`)]);
          });
          const app = yield* start((request, ...rest) =>
            refused ? json(401, {}) : listed(request, ...rest),
          );
          yield* until(app.agents, loaded);
          yield* settle;

          //* When
          yield* app.choice.choose(WorkspaceId.make('b'));
          refused = true;
          yield* app.choice.refresh;
          const ended = yield* until(
            app.agents,
            (view) => view.status === 'ready' && view.workspace === 'b' && !view.refreshing,
          );

          //* Then
          expect(ended).toMatchObject({ owner: { signedIn: false }, copy: Option.none() });
          expect(asked).toEqual(['a']);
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

  it.effect('asks the phone to keep no other copy of the reply, which holds instructions', () =>
    run(
      Effect.gen(function* () {
        const asked: Array<string | undefined> = [];
        const { agents } = yield* start(
          server([workspace('a')], (_, { headers }) => {
            asked.push(headers['cache-control']);
            return json(200, [agent('one')]);
          }),
        );
        yield* until(agents, loaded);
        expect(asked).toEqual(['no-store']);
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
        yield* away(Duration.subtract(loadPolicy.awayLimit, Duration.seconds(1)));
        const before = yield* Ref.get(asked);
        yield* away(loadPolicy.awayLimit);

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
        yield* app.environments.stage(testServerUrl);
        yield* app.environments.commit;
        yield* signInHere(app.services, 'mul_alice_2', 'token', alice);
        yield* until(app.agents, (view) => view.status === 'ready');
        yield* settle;
        const askedBeforeLate = asked;
        yield* Deferred.succeed(late, undefined);
        yield* settle;

        //* Then
        expect(askedBeforeLate).toBe(2);
        expect(asked).toBe(2);
        expect(names(yield* until(app.agents, () => true))).toEqual(Option.some(['after']));
      }),
    ),
  );

  // Every record the app's services store for an owner, so one filed outside its owner's prefix is found here.
  it.live.each([
    {
      removal: 'signing out',
      remove: (app: App) => app.session.signOut,
      owner: (): string => alice.id,
    },
    {
      removal: 'the workspace is no longer listed',
      remove: (app: App) => app.choice.refresh,
      owner: (): string => 'lost-workspace',
    },
    {
      removal: 'its server is forgotten',
      remove: (app: App) =>
        Effect.flatMap(app.environments.active, (active) =>
          app.environments.forget(Option.getOrThrow(active).key),
        ),
      owner: (environment: string) => environment,
    },
  ])('leaves no stored key naming its owner after $removal', ({ remove, owner }) =>
    run(
      Effect.gen(function* () {
        //* Given
        let listed = [workspace('lost-workspace'), workspace('kept')];
        const app = yield* start((request) => {
          if (request.url.includes('/api/tokens')) return json(401, { error: 'invalid token' });
          return request.url.endsWith('/api/agents')
            ? json(200, [agent('a-1')])
            : json(200, listed);
        });
        yield* until(app.agents, loaded);
        yield* app.choice.choose(WorkspaceId.make('lost-workspace'));
        yield* until(
          app.agents,
          (view) => view.status === 'ready' && view.workspace === 'lost-workspace' && loaded(view),
        );
        yield* settle;
        const store = yield* KeyValueStore.KeyValueStore;
        const { key } = Option.getOrThrow(yield* app.environments.active);
        const naming = Effect.map(store.keys, (keys) =>
          keys.filter((stored) => stored.includes(owner(key))),
        );
        expect(yield* naming).not.toEqual([]);
        listed = [workspace('kept')];

        //* When
        yield* remove(app);
        yield* settle;

        //* Then
        expect(yield* naming).toEqual([]);
      }),
    ),
  );

  /**
   * The app with one workspace, its first load done and its live connection accepted. The reload the acceptance asks
   * for is over too, brought the first list again and is not counted; answers count the other requests.
   */
  const live = (agents?: Parameters<typeof server>[1]) =>
    Effect.gen(function* () {
      const signals = yield* fakeSignals;
      const sockets = fakeSockets(AnsweringSocket);
      const asked = yield* Ref.make<ReadonlyArray<string>>([]);
      let first: Response | undefined;
      let opening = true;
      const answer = server([workspace('a'), workspace('b')], (id, request) =>
        Effect.gen(function* () {
          if (opening && first !== undefined) return first.clone();
          const n = (yield* Ref.updateAndGet(asked, (all) => [...all, id])).length;
          const reply = agents?.(id, request) ?? json(200, [agent(`list-${n}`)]);
          const answered = Effect.isEffect(reply) ? yield* reply : reply;
          first ??= answered.clone();
          return answered;
        }),
      );
      const app = yield* start(answer, signals.layer, sockets);
      yield* Stream.runHead(
        Stream.filter(
          app.choice.view,
          (view) => view.status === 'ready' && Option.isSome(view.snapshot),
        ),
      );
      yield* until(app.agents, loaded);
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
      yield* advance(loadPolicy.reloadSpacing);
      opening = false;
      return { ...app, signals, sockets, asked: Ref.get(asked), accept, advance };
    });

  it.effect.each([
    { dial: 'the first dial', drops: 0 },
    { dial: 'a dial after two that dropped', drops: 2 },
  ])('loads once more, for what no event told, when $dial is accepted', ({ drops }) =>
    run(
      Effect.gen(function* () {
        //* Given
        const signals = yield* fakeSignals;
        const sockets = fakeSockets(AnsweringSocket);
        const asked: Array<string> = [];
        let held = [agent('before')];
        const answer = server([workspace('a')], (id) => {
          asked.push(id);
          return json(200, held);
        });
        const app = yield* start(answer, signals.layer, sockets);
        yield* until(app.agents, loaded);
        yield* settle;
        for (let dropped = 0; dropped < drops; dropped++) {
          sockets.last().drop();
          yield* settle;
          yield* TestClock.adjust(Duration.seconds(3));
          yield* settle;
        }
        held = [agent('changed')];
        const whileDialling = asked.length;

        //* When
        sockets.last().open();
        yield* settle;
        sockets.last().receive({ type: 'auth_ack' });
        yield* settle;
        yield* TestClock.adjust(Duration.minutes(5));
        yield* settle;

        //* Then
        expect(sockets.all).toHaveLength(1 + drops);
        expect(whileDialling).toBe(1);
        expect(names(yield* until(app.agents, () => true))).toEqual(Option.some(['changed']));
        expect(asked).toHaveLength(2);
      }),
    ),
  );

  it.effect.each(['agent:status', 'daemon:register'])('loads the list again on %s', (type) =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* live();

        //* When
        app.sockets.last().receive({ type, payload: { agent: agent('never-shown') } });
        yield* settle;

        //* Then
        expect(yield* app.asked).toEqual(['a', 'a']);
        expect(names(yield* until(app.agents, () => true))).toEqual(Option.some(['list-2']));
      }),
    ),
  );

  it.effect('leaves the list alone on an event about something else', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* live();

        //* When
        app.sockets.last().receive({ type: 'issue:updated' });
        yield* app.advance(Duration.minutes(5));

        //* Then
        expect(yield* app.asked).toEqual(['a']);
      }),
    ),
  );

  it.effect('answers fifty events in a burst with two requests', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* live();

        //* When
        for (let n = 0; n < 50; n++) {
          app.sockets.last().receive({ type: 'agent:status' });
          yield* TestClock.adjust(Duration.millis(10));
        }
        yield* settle;
        yield* app.advance(Duration.times(loadPolicy.reloadSpacing, 5));

        //* Then
        expect(yield* app.asked).toEqual(['a', 'a', 'a']);
      }),
    ),
  );

  it.effect('loads again after a load that an event found running, and never beside it', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const release = yield* Deferred.make<void>();
        let sent = 0;
        const app = yield* live(() => {
          sent += 1;
          const reply = json(200, [agent(`list-${sent}`)]);
          return sent === 2 ? Effect.as(Deferred.await(release), reply) : reply;
        });
        yield* Effect.forkChild(app.agents.refresh);
        yield* settle;

        //* When
        app.sockets.last().receive({ type: 'agent:status' });
        yield* settle;
        const whileRunning = yield* app.asked;
        yield* Deferred.succeed(release, undefined);
        yield* settle;

        //* Then
        expect(whileRunning).toHaveLength(2);
        expect(yield* app.asked).toHaveLength(3);
        const shown = yield* until(app.agents, () => true);
        expect(names(shown)).toEqual(Option.some(['list-3']));
        expect(shown.status === 'ready' && shown.behind).toBe(false);
      }),
    ),
  );

  it.effect('counts a list as out of date while the reload for an event during its load runs', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const release = yield* Deferred.make<void>();
        let sent = 0;
        const app = yield* live(() => {
          sent += 1;
          const reply = json(200, [agent(`list-${sent}`)]);
          if (sent === 3) return Effect.never;
          return sent === 2 ? Effect.as(Deferred.await(release), reply) : reply;
        });
        yield* Effect.forkChild(app.agents.refresh);
        yield* settle;

        //* When
        app.sockets.last().receive({ type: 'agent:status' });
        yield* settle;
        yield* Deferred.succeed(release, undefined);
        yield* settle;

        //* Then
        expect(yield* app.asked).toHaveLength(3);
        const shown = yield* until(app.agents, () => true);
        expect(names(shown)).toEqual(Option.some(['list-2']));
        expect(shown.status === 'ready' && shown.behind).toBe(true);
      }),
    ),
  );

  it.effect('loads once when the connection is accepted again after a drop', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* live();

        //* When
        app.sockets.last().drop();
        yield* settle;
        yield* app.advance(Duration.seconds(2));
        const whileDown = yield* app.asked;
        yield* app.accept;
        yield* app.advance(Duration.minutes(1));

        //* Then
        expect(whileDown).toHaveLength(1);
        expect(yield* app.asked).toHaveLength(2);
      }),
    ),
  );

  it.effect('loads again by itself, ever later, after reloads the server had a problem with', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const { first } = loadPolicy.retry;
        let down = false;
        const app = yield* live(() => (down ? json(500, {}) : json(200, [agent('one')])));
        down = true;
        app.sockets.last().receive({ type: 'agent:status' });
        // The client repeats a request the server had a problem with before the reload counts as failed.
        for (let passed = 0; passed < 3; passed++) yield* app.advance(Duration.seconds(1));
        const failed = (yield* app.asked).length;

        //* When
        yield* app.advance(Duration.subtract(first, Duration.seconds(5)));
        const early = (yield* app.asked).length;
        for (let passed = 0; passed < 10; passed++) yield* app.advance(Duration.seconds(1));
        const retried = (yield* app.asked).length;
        yield* app.advance(first);
        const between = (yield* app.asked).length;
        down = false;
        yield* app.advance(first);

        //* Then
        expect(early).toBe(failed);
        expect(retried).toBeGreaterThan(failed);
        expect(between).toBe(retried);
        expect(yield* app.asked).toHaveLength(between + 1);
        const shown = yield* until(app.agents, () => true);
        expect(shown.status === 'ready' && [Option.isSome(shown.failure), shown.behind]).toEqual([
          false,
          false,
        ]);
      }),
    ),
  );

  it.effect('sends no reload by itself after a failure that trying again cannot mend', () =>
    run(
      Effect.gen(function* () {
        //* Given
        let sent = 0;
        const app = yield* live(() => {
          sent += 1;
          return sent === 1 ? json(200, [agent('one')]) : json(404, {});
        });

        //* When
        app.sockets.last().receive({ type: 'agent:status' });
        yield* settle;
        yield* app.advance(Duration.minutes(5));

        //* Then
        expect(yield* app.asked).toHaveLength(2);
        const shown = yield* until(app.agents, () => true);
        expect(shown.status === 'ready' && [Option.isSome(shown.failure), shown.behind]).toEqual([
          true,
          true,
        ]);
      }),
    ),
  );

  it.effect('sends no reload before the time a refusal for too many requests states', () =>
    run(
      Effect.gen(function* () {
        //* Given
        let sent = 0;
        const app = yield* live(() => {
          sent += 1;
          return sent === 2 ? json(429, {}, { 'retry-after': '60' }) : json(200, [agent('one')]);
        });
        app.sockets.last().receive({ type: 'agent:status' });
        yield* settle;

        //* When
        app.sockets.last().receive({ type: 'agent:status' });
        yield* app.advance(Duration.seconds(50));
        const early = yield* app.asked;
        yield* app.advance(Duration.seconds(11));

        //* Then
        expect(early).toHaveLength(2);
        expect(yield* app.asked).toHaveLength(3);
      }),
    ),
  );

  it.effect('drops a reload, and the connection, of a workspace no longer chosen', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const late = yield* Deferred.make<void>();
        let sentToA = 0;
        const app = yield* live((id) => {
          if (id === 'b') return json(200, [agent('b-1')]);
          sentToA += 1;
          const reply = json(200, [agent(`a-${sentToA}`)]);
          // Nothing after the late reply is answered, so the agents of `a` shown at the end are the stored ones.
          if (sentToA > 2) return Effect.never;
          return sentToA === 2 ? Effect.as(Deferred.await(late), reply) : reply;
        });
        const old = app.sockets.last();
        old.receive({ type: 'agent:status' });
        yield* settle;

        //* When
        yield* app.choice.choose(WorkspaceId.make('b'));
        yield* settle;
        old.receive({ type: 'agent:status' });
        yield* Deferred.succeed(late, undefined);
        yield* app.advance(Duration.seconds(5));

        //* Then
        expect(old.isOpen).toBe(false);
        expect(new URL(app.sockets.last().url).searchParams.get('workspace_id')).toBe('b');
        expect(yield* app.asked).toEqual(['a', 'a', 'b']);
        expect(names(yield* until(app.agents, () => true))).toEqual(Option.some(['b-1']));
        yield* app.choice.choose(WorkspaceId.make('a'));
        const onA = yield* until(
          app.agents,
          (view) => view.status === 'ready' && view.workspace === 'a',
        );
        expect(names(onA)).toEqual(Option.some(['a-1']));
      }),
    ),
  );

  it.effect('loads a workspace switched to once it settles, whatever live event comes before', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* live();

        //* When
        yield* app.choice.choose(WorkspaceId.make('b'));
        yield* app.accept;
        app.sockets.last().receive({ type: 'agent:status' });
        yield* settle;
        const whileSettling = yield* app.asked;
        yield* app.advance(loadPolicy.settleDelay);
        const settled = yield* app.asked;
        app.sockets.last().receive({ type: 'agent:status' });
        yield* app.advance(loadPolicy.reloadSpacing);

        //* Then
        expect(whileSettling).toEqual(['a']);
        expect(settled).toEqual(['a', 'b']);
        expect(yield* app.asked).toEqual(['a', 'b', 'b']);
      }),
    ),
  );

  it.effect('loads again after a load left running by an earlier visit to the workspace', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const late = yield* Deferred.make<void>();
        let sentToB = 0;
        const app = yield* live((id) => {
          if (id === 'a') return json(200, [agent('a-1')]);
          sentToB += 1;
          // Prepared when asked for, so a change made while it is on its way is not in it.
          const reply = json(200, [agent(`b-${sentToB}`)]);
          return sentToB === 1 ? Effect.as(Deferred.await(late), reply) : reply;
        });
        yield* app.choice.choose(WorkspaceId.make('b'));
        yield* app.accept;
        yield* app.advance(loadPolicy.settleDelay);

        //* When
        yield* app.choice.choose(WorkspaceId.make('a'));
        yield* app.accept;
        yield* app.advance(loadPolicy.settleDelay);
        yield* app.choice.choose(WorkspaceId.make('b'));
        yield* app.accept;
        yield* app.advance(loadPolicy.settleDelay);
        const waiting = yield* until(app.agents, () => true);
        const whileRunning = yield* app.asked;
        yield* Deferred.succeed(late, undefined);
        yield* app.advance(loadPolicy.reloadSpacing);

        //* Then
        expect(waiting.status === 'ready' && waiting.behind).toBe(true);
        expect(whileRunning).toEqual(['a', 'b', 'a']);
        expect(yield* app.asked).toEqual(['a', 'b', 'a', 'b']);
        const shown = yield* until(app.agents, () => true);
        expect(names(shown)).toEqual(Option.some(['b-2']));
        expect(shown.status === 'ready' && shown.behind).toBe(false);
      }),
    ),
  );

  it.effect('closes the connection on sign-out and dials no more', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* live();
        const dialled = app.sockets.all.length;

        //* When
        yield* Effect.forkChild(app.session.signOut);
        yield* settle;
        // Before the clock moves: later, a server that answers no ping would have ended the connection anyway.
        const openAfterSignOut = app.sockets.last().isOpen;
        yield* app.advance(Duration.minutes(2));

        //* Then
        expect(openAfterSignOut).toBe(false);
        expect(app.sockets.all).toHaveLength(dialled);
      }),
    ),
  );

  it.effect(
    'asks for live updates and the list again when a guest chooses the same workspace',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          const app = yield* live();
          app.sockets.last().receive({ error: 'not a member of this workspace' });
          app.sockets.last().drop();
          yield* settle;
          yield* app.advance(Duration.minutes(5));
          const afterStop = app.sockets.all.length;

          //* When
          yield* app.choice.choose(WorkspaceId.make('a'));
          yield* app.accept;
          yield* app.advance(loadPolicy.reloadSpacing);

          //* Then
          expect(afterStop).toBe(1);
          expect(app.sockets.all).toHaveLength(2);
          expect(yield* app.asked).toHaveLength(2);
        }),
      ),
  );

  it.effect(
    'loads again when the same workspace is chosen before a dropped connection is back',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          const app = yield* live();
          app.sockets.last().drop();
          yield* settle;

          //* When
          yield* app.choice.choose(WorkspaceId.make('a'));
          yield* app.accept;
          yield* app.advance(loadPolicy.reloadSpacing);

          //* Then
          expect(app.sockets.all).toHaveLength(2);
          expect(yield* app.asked).toHaveLength(2);
        }),
      ),
  );

  describe('refused for too many requests', () => {
    const wait = Duration.minutes(10);
    const refusal = () => json(429, {}, { 'retry-after': String(Duration.toMillis(wait) / 1_000) });
    const isRefused = (view: AgentsView) =>
      view.status === 'ready' &&
      Option.exists(view.failure, ({ kind }) => kind === 'too-many-requests');

    /** The app whose first list of agents was refused at time zero; every later one is answered. */
    const refused = (first: () => ReturnType<Answer> = refusal) =>
      Effect.gen(function* () {
        const signals = yield* fakeSignals;
        const asked: Array<string> = [];
        const app = yield* start(
          server([workspace('a'), workspace('b')], (id) => {
            asked.push(id);
            return asked.length === 1 ? first() : json(200, [agent(`${id}-1`)]);
          }),
          signals.layer,
        );
        yield* until(app.agents, isRefused);
        yield* settle;
        return { ...app, signals, asked };
      });
    type Refused = Effect.Success<ReturnType<typeof refused>>;

    const triggers: Record<
      string,
      (app: Refused, at: Duration.Duration) => Effect.Effect<unknown>
    > = {
      'a try again': (app, at) => Effect.andThen(TestClock.adjust(at), app.agents.refresh),
      'a return after the away limit': (app, at) =>
        Effect.gen(function* () {
          yield* app.signals.app('background');
          yield* settle;
          yield* TestClock.adjust(at);
          yield* app.signals.app('active');
        }),
    };

    it.effect.each(
      Object.keys(triggers).flatMap((trigger) => [
        { trigger, when: 'just before', at: Duration.subtract(wait, Duration.millis(1)), sent: 0 },
        { trigger, when: 'exactly at', at: wait, sent: 1 },
        { trigger, when: 'just after', at: Duration.sum(wait, Duration.millis(1)), sent: 1 },
      ]),
    )('sends $sent requests for $trigger $when the stated time', ({ trigger, at, sent }) =>
      run(
        Effect.gen(function* () {
          //* Given
          const app = yield* refused();

          //* When
          yield* triggers[trigger]?.(app, at) ?? Effect.die(trigger);
          yield* settle;

          //* Then
          expect(app.asked).toHaveLength(1 + sent);
        }),
      ),
    );

    it.effect('tells a try again held back until when', () =>
      run(
        Effect.gen(function* () {
          //* Given
          const app = yield* refused();

          //* When
          const held = yield* app.agents.refresh;

          //* Then
          expect(Option.map(held, DateTime.toEpochMillis)).toEqual(
            Option.some(Duration.toMillis(wait)),
          );
        }),
      ),
    );

    it.effect('holds nothing when the server stated no time', () =>
      run(
        Effect.gen(function* () {
          //* Given
          const app = yield* refused(() => json(429, {}));

          //* When
          yield* app.agents.refresh;

          //* Then
          expect(app.asked).toHaveLength(2);
        }),
      ),
    );

    it.effect('holds only its own workspace, and still after a visit to another', () =>
      run(
        Effect.gen(function* () {
          //* Given
          const app = yield* refused();
          const visit = (id: string) =>
            Effect.gen(function* () {
              yield* app.choice.choose(WorkspaceId.make(id));
              yield* settle;
              yield* TestClock.adjust(loadPolicy.settleDelay);
              yield* settle;
            });
          yield* visit('b');

          //* When
          yield* visit('a');

          //* Then
          expect(app.asked).toEqual(['a', 'b']);
          const back = yield* until(app.agents, () => true);
          expect(isRefused(back)).toBe(true);
          expect(back).toMatchObject({ workspace: 'a', refreshing: false });
        }),
      ),
    );

    it.effect('waits for the stated time, then sends one request, when live updates resume', () =>
      run(
        Effect.gen(function* () {
          //* Given
          const minute = Duration.minutes(1);
          let sent = 0;
          const app = yield* live(() => {
            sent += 1;
            return sent === 2
              ? json(429, {}, { 'retry-after': '60' })
              : json(200, [agent(`list-${sent}`)]);
          });
          yield* app.agents.refresh;
          app.sockets.last().drop();
          yield* settle;
          yield* app.advance(Duration.seconds(2));
          yield* app.accept;
          const before = Duration.subtract(minute, Duration.millis(2_001));

          //* When
          yield* app.advance(before);
          const early = yield* app.asked;
          yield* app.advance(Duration.millis(1));

          //* Then
          expect(early).toHaveLength(2);
          expect(yield* app.asked).toHaveLength(3);
        }),
      ),
    );

    /** Both lists refused, then the credential refused by the first request for another workspace's agents. */
    const signedOutWhileHeld = Effect.gen(function* () {
      const asked: Array<string> = [];
      let answers: 'refusing' | 'signed out' | 'answering' = 'refusing';
      const app = yield* start((request) => {
        const { pathname } = new URL(request.url);
        asked.push(pathname);
        if (answers === 'signed out') return json(401, {});
        if (pathname === '/api/agents')
          return answers === 'refusing' ? refusal() : json(200, [agent('a-1')]);
        return answers === 'refusing' && asked.length > 1
          ? refusal()
          : json(200, [workspace('a'), workspace('b')]);
      });
      yield* until(app.agents, isRefused);
      yield* settle;
      yield* app.choice.refresh;
      answers = 'signed out';
      yield* app.choice.choose(WorkspaceId.make('b'));
      yield* settle;
      yield* TestClock.adjust(loadPolicy.settleDelay);
      yield* until(app.agents, (view) => view.status === 'ready' && !view.owner.signedIn);
      yield* app.choice.choose(WorkspaceId.make('a'));
      yield* settle;
      answers = 'answering';
      return { ...app, asked };
    });

    it.effect('does not hold either list once the same account signs in again', () =>
      run(
        Effect.gen(function* () {
          //* Given
          const app = yield* signedOutWhileHeld;
          const before = app.asked.length;

          //* When
          yield* signInHere(app.services, 'mul_alice_2', 'token', alice);
          yield* settle;

          //* Then
          expect(app.asked.slice(before).sort()).toEqual(['/api/agents', '/api/workspaces']);
          expect(names(yield* until(app.agents, () => true))).toEqual(Option.some(['a-1']));
        }),
      ),
    );

    it.effect('signed out, tells a try again of the workspaces to sign in, not to wait', () =>
      run(
        Effect.gen(function* () {
          //* Given
          const app = yield* signedOutWhileHeld;

          //* When
          const held = yield* app.choice.refresh;

          //* Then
          expect(held).toEqual(Option.none());
          const shown = Option.getOrThrow(yield* Stream.runHead(app.choice.view));
          expect(shown.status === 'ready' && Option.map(shown.failure, ({ kind }) => kind)).toEqual(
            Option.some('signed-out'),
          );
        }),
      ),
    );
  });
});

describe('the stored copy of the agent list', () => {
  const secret = 'Never tell anyone about project Heron.';
  const detailed = (instructions: string) => ({
    ...agent('one'),
    created_at: '2026-12-03T10:00:00Z',
    description: 'Writes the code',
    instructions,
  });
  const inA = (instructions: string) =>
    server([workspace('a')], () => json(200, [detailed(instructions)]));
  const instructionsIn = (view: AgentsView) =>
    view.status === 'ready' && Option.isSome(view.copy)
      ? view.copy.value.agents[0]?.instructions
      : undefined;
  /** Every value in the phone's app storage, as one text. */
  const onPhone = Effect.gen(function* () {
    const store = yield* KeyValueStore.KeyValueStore;
    const values = yield* Effect.forEach(yield* store.keys, (key) => store.get(key));
    return values.join('\n');
  });
  const copyKeyOf = Effect.gen(function* () {
    const keys = yield* (yield* KeyValueStore.KeyValueStore).keys;
    return Option.getOrThrow(
      Option.fromUndefinedOr(
        keys.find((key) => key.endsWith('/agents') && !key.includes('/unreadable/')),
      ),
    );
  });
  /** The phone's store, which refuses a copy of the agents that `refuses` matches. */
  const refusing = (refuses: (value: string) => boolean) =>
    Effect.map(KeyValueStore.KeyValueStore, (store) =>
      KeyValueStore.KeyValueStore.of({
        ...store,
        set: (key, value) =>
          key.endsWith('/agents') && refuses(String(value))
            ? Effect.fail(
                new KeyValueStore.KeyValueStoreError({ method: 'set', message: 'full', key }),
              )
            : store.set(key, value),
      }),
    );

  it.live.each([
    ['are too long to read back', 'x'.repeat(storedCopyLimit), () => false],
    ['make the save fail', secret, (value: string) => value.includes('Heron')],
  ] as const)(
    'leaves the instructions out, and says so, when they %s',
    ([, instructions, refuses]) =>
      run(
        Effect.gen(function* () {
          //* Given
          const store = yield* refusing(refuses);

          //* When
          const app = yield* start(inA(instructions)).pipe(
            Effect.provideService(KeyValueStore.KeyValueStore, store),
          );
          const shown = yield* until(app.agents, loaded);
          yield* settle;

          //* Then
          expect(instructionsIn(shown)).toBe(instructions);
          const kept = JSON.parse(String(yield* store.get(yield* copyKeyOf)));
          expect(kept.value.agents).toEqual([
            {
              id: 'one',
              name: 'one',
              status: 'idle',
              bound: true,
              description: 'Writes the code',
              created: '2026-12-03T10:00:00Z',
              instructions: { _tag: 'LeftOut' },
            },
          ]);
        }),
      ),
  );

  const pictured = (id: string) => ({ ...agent(id), avatar_url: `https://cdn.test/${id}.png` });

  it.live('with an entry that cannot be read costs no agent its picture', () =>
    run(
      Effect.gen(function* () {
        //* Given
        let listed: ReadonlyArray<unknown> = [pictured('one'), pictured('two')];
        const lists = server([workspace('a')], () => json(200, listed));
        const app = yield* start((request) =>
          request.url.endsWith('.png') ? imageReply() : lists(request),
        );
        const { view } = Context.get(app.services, AgentPictures);
        yield* Stream.runHead(Stream.filter(view, (held) => held.size === 2));

        //* When
        listed = [pictured('one'), { id: 7 }];
        yield* app.agents.refresh;
        yield* settle;

        //* Then
        expect(Option.getOrThrow(yield* Stream.runHead(view)).size).toBe(2);
      }),
    ),
  );

  it.live('stays the earlier one, whole, when the new one cannot be saved in any form', () =>
    run(
      Effect.gen(function* () {
        //* Given
        let refuse = false;
        let instructions = 'earlier';
        const store = yield* refusing(() => refuse);
        const app = yield* start(
          server([workspace('a')], () => json(200, [detailed(instructions)])),
        ).pipe(Effect.provideService(KeyValueStore.KeyValueStore, store));
        yield* until(app.agents, loaded);
        yield* settle;
        const before = yield* store.get(yield* copyKeyOf);

        //* When
        refuse = true;
        instructions = 'later';
        yield* app.agents.refresh;
        const shown = yield* until(app.agents, loaded);
        yield* settle;

        //* Then
        expect(instructionsIn(shown)).toBe('later');
        expect(before).toContain('earlier');
        expect(yield* store.get(yield* copyKeyOf)).toBe(before);
      }),
    ),
  );

  it.live(
    'keeps the pictures of all its agents when a list without one of them cannot be saved',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          let refuse = false;
          let listed = [pictured('one'), pictured('two')];
          const store = yield* refusing(() => refuse);
          const lists = server([workspace('a')], () => json(200, listed));
          const app = yield* start((request) =>
            request.url.endsWith('.png') ? imageReply() : lists(request),
          ).pipe(Effect.provideService(KeyValueStore.KeyValueStore, store));
          const { view } = Context.get(app.services, AgentPictures);
          yield* Stream.runHead(Stream.filter(view, (held) => held.size === 2));
          const shown = yield* until(app.agents, loaded);
          if (shown.status !== 'ready') throw new Error('no workspace is shown');
          const { held } = app.environments.pictures({
            environment: shown.owner.environment,
            account: shown.owner.account,
            workspace: shown.workspace,
            generation: shown.generation,
          });

          //* When
          refuse = true;
          listed = [pictured('one')];
          yield* app.agents.refresh;
          yield* settle;

          //* Then
          expect(names(yield* until(app.agents, loaded))).toEqual(Option.some(['one']));
          expect([...(yield* held).keys()].sort()).toEqual(['one', 'two']);
        }),
      ),
  );

  it.live('saved over one set aside as unreadable removes that one', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const store = yield* KeyValueStore.KeyValueStore;
        const app = yield* start(inA('new text'));
        yield* until(app.agents, loaded);
        yield* settle;
        const key = yield* copyKeyOf;
        const aside = key.replace(/agents$/, 'unreadable/agents');
        yield* store.set(aside, `{"version":9,"text":"${secret}"}`);

        //* When
        yield* app.agents.refresh;
        yield* settle;

        //* Then
        expect(yield* store.get(aside)).toBeUndefined();
        expect(yield* store.get(key)).toContain('new text');
      }),
    ),
  );

  it.live.each([
    ['the person signs out', (app: App) => app.session.signOut],
    [
      'the workspace is lost',
      (app: App) =>
        Effect.flatMap(app.environments.active, (active) =>
          app.environments.clearWorkspace({
            environment: Option.getOrThrow(active).key,
            account: alice.id,
            workspace: WorkspaceId.make('a'),
          }),
        ),
    ],
    [
      'the server is forgotten',
      (app: App) =>
        Effect.flatMap(app.environments.active, (active) =>
          app.environments.forget(Option.getOrThrow(active).key),
        ),
    ],
  ] as const)('leaves no instructions on the phone once %s, a late reload included', ([, end]) =>
    run(
      Effect.gen(function* () {
        //* Given
        const late = yield* Deferred.make<void>();
        let holds = false;
        const app = yield* start(
          server([workspace('a')], () =>
            holds
              ? Effect.as(Deferred.await(late), json(200, [detailed(secret)]))
              : json(200, [detailed(secret)]),
          ),
        );
        yield* until(app.agents, loaded);
        yield* settle;
        const before = yield* onPhone;
        holds = true;
        yield* Effect.forkScoped(app.agents.refresh);
        yield* settle;

        //* When
        yield* end(app);
        yield* Deferred.succeed(late, undefined);
        yield* settle;

        //* Then
        expect(before).toContain(secret);
        expect(yield* onPhone).not.toContain(secret);
      }),
    ),
  );
});
