/** @module-tag integration */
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
import { KeyValueStore } from 'effect/persistence';
import { TestClock } from 'effect/testing';
import { AccountId } from '../client/account';
import { fakeSignals } from '../client/test-signals';
import { AnsweringSocket, fakeSockets } from '../client/test-socket';
import { type Answer, appClientLayer, json, testServerUrl } from '../client/test-transport';
import { WorkspaceId } from '../client/workspaces';
import { AgentList, layer as agentsLayer } from './agents';
import { agentsOn, ComputerList, type ComputersView, layer as computersLayer } from './computers';
import * as Environments from './environment/environments';
import { type ImageFiles, layerMemory as imagesInMemory } from './environment/image-files';
import { type SecretStore, layerMemory as secretsInMemory } from './environment/secrets';
import { layer as imagesLayer } from './images';
import { layer as liveEventsLayer } from './live-events';
import { layer as liveWorkspaceLayer } from './live-workspace';
import { loadPolicy } from './load-policy';
import { Session, layer as sessionLayer } from './session';
import { SkillList, layer as skillsLayer } from './skills';
import { signInHere } from './test-sign-in';
import { layer as choiceLayer, WorkspaceChoice } from './workspace';

// The computers beside the agents and the skills, as the app runs them: all three lists follow the same workspace and live connection.

const alice = { id: AccountId.make('account-alice'), name: 'Alice', email: 'alice@example.test' };
const bob = { id: AccountId.make('account-bob'), name: 'Bob', email: 'bob@example.test' };

/** One tool of the computer called `host`. */
const runtime = (host: string, status = 'online') => ({
  id: `runtime-${host}`,
  daemon_id: `daemon-${host}`,
  name: `Claude (${host})`,
  runtime_mode: 'local',
  provider: 'claude',
  status,
  owner_id: alice.id,
});
const agent = { id: 'agent', name: 'agent', status: 'idle', runtime_bound: true };

type Lists = (workspace: string) => ReturnType<Answer>;

/** The app signed in as Alice, its live connection accepted once `accept` runs. */
const start = (
  runtimes: Lists,
  workspaces: () => ReadonlyArray<string> = () => ['a', 'b'],
  skills: Lists = () => json(200, []),
) =>
  Effect.gen(function* () {
    const asked = yield* Ref.make<ReadonlyArray<string>>([]);
    const signals = yield* fakeSignals;
    const sockets = fakeSockets(AnsweringSocket);
    const answer: Answer = (request) => {
      const { pathname } = new URL(request.url);
      const workspace = request.headers['x-workspace-id'] ?? '';
      if (pathname === '/api/workspaces')
        return json(
          200,
          workspaces().map((id) => ({ id, name: id, slug: id })),
        );
      if (pathname.startsWith('/api/tokens')) return json(401, { error: 'invalid token' });
      return Effect.gen(function* () {
        yield* Ref.update(asked, (all) => [...all, `${pathname} ${workspace}`]);
        if (pathname === '/api/agents') return json(200, [agent]);
        const reply = (pathname === '/api/skills' ? skills : runtimes)(workspace);
        return Effect.isEffect(reply) ? yield* reply : reply;
      });
    };
    const client = appClientLayer(answer, { sockets: sockets.layer });
    const services = yield* Layer.build(
      Layer.mergeAll(computersLayer, skillsLayer, agentsLayer, liveWorkspaceLayer).pipe(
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
    const accept = Effect.gen(function* () {
      yield* settle;
      sockets.last().open();
      yield* settle;
      sockets.last().receive({ type: 'auth_ack' });
      yield* settle;
    });
    return {
      environments,
      signIn,
      accept,
      event: (type: string) =>
        Effect.andThen(
          Effect.sync(() => sockets.last().receive({ type })),
          settle,
        ),
      drop: Effect.andThen(
        Effect.sync(() => sockets.last().drop()),
        settle,
      ),
      advance: (duration: Duration.Duration) => Effect.andThen(TestClock.adjust(duration), settle),
      countAsOpened: Ref.update(asked, (all) => [...new Set(all)]),
      /** How often each list was asked for, of any workspace. */
      requests: Effect.map(Ref.get(asked), (all) => ({
        runtimes: all.filter((line) => line.startsWith('/api/runtimes')).length,
        agents: all.filter((line) => line.startsWith('/api/agents')).length,
      })),
      choice: Context.get(services, WorkspaceChoice),
      computers: Context.get(services, ComputerList),
      agents: Context.get(services, AgentList),
      skills: Context.get(services, SkillList),
      session: Context.get(services, Session),
    };
  });

/** The app as `start` gives it, on the server and signed in, its first lists shown and its live connection open. `requests` counts each
 * list once so far, without the reload that the acceptance asked for. */
const opened = (...args: Parameters<typeof start>) =>
  Effect.gen(function* () {
    const app = yield* start(...args);
    yield* app.environments.stage(testServerUrl);
    yield* app.environments.commit;
    yield* app.signIn(alice);
    yield* until(app.computers, loaded);
    yield* app.accept;
    yield* app.countAsOpened;
    return app;
  });
type App = Effect.Success<ReturnType<typeof opened>>;

const until = (list: ComputerList['Service'], ready: (view: ComputersView) => boolean) =>
  Effect.map(Stream.runHead(Stream.filter(list.view, ready)), Option.getOrThrow);
const now = (list: ComputerList['Service']) => until(list, () => true);
const loaded = (view: ComputersView) =>
  view.status === 'ready' && Option.isSome(view.copy) && !view.refreshing;
const loadedIn = (workspace: string) => (view: ComputersView) =>
  view.status === 'ready' && view.workspace === workspace && loaded(view);

/** Each computer shown and whether it is online, undefined with no copy. */
const shown = (view: ComputersView) =>
  view.status === 'ready' && Option.isSome(view.copy)
    ? view.copy.value.computers.map(({ name, online }) => [name, online])
    : undefined;

/** Lets a reply's body, read by the platform's own promises, settle in real time. */
const settle = Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

const run = <A, E>(
  effect: Effect.Effect<A, E, KeyValueStore.KeyValueStore | SecretStore | ImageFiles | Scope.Scope>,
) =>
  effect.pipe(
    Effect.scoped,
    Effect.provide(Layer.mergeAll(KeyValueStore.layerMemory, secretsInMemory, imagesInMemory)),
  );

/** Every key and value in the phone's app storage, as one text. */
const onPhone = Effect.gen(function* () {
  const store = yield* KeyValueStore.KeyValueStore;
  const values = yield* Effect.forEach(yield* store.keys, (key) =>
    Effect.map(store.get(key), (value) => `${key} ${value}`),
  );
  return values.join('\n');
});

describe('the computers of a workspace, live', () => {
  it.effect(
    'reload once for a daemon event, as the agents do, and not for one about an agent',
    () =>
      run(
        Effect.gen(function* () {
          //* Given
          let status = 'online';
          const app = yield* opened(() => json(200, [runtime('studio', status)]));
          yield* app.advance(loadPolicy.reloadSpacing);
          expect(yield* app.requests).toEqual({ runtimes: 1, agents: 1 });

          //* When
          status = 'offline';
          yield* app.event('daemon:register');
          const after = yield* now(app.computers);
          yield* app.advance(Duration.minutes(1));
          const byDaemon = yield* app.requests;
          yield* app.event('agent:status');
          yield* app.advance(Duration.minutes(1));

          //* Then
          expect(shown(after)).toEqual([['studio', false]]);
          expect(byDaemon).toEqual({ runtimes: 2, agents: 2 });
          expect(yield* app.requests).toEqual({ runtimes: 2, agents: 3 });
        }),
      ),
  );

  it.effect('answer a burst of events with two requests', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* opened(() => json(200, [runtime('studio')]));
        yield* app.advance(loadPolicy.reloadSpacing);

        //* When
        for (let n = 0; n < 50; n++) {
          yield* app.event('daemon:register');
          yield* TestClock.adjust(Duration.millis(10));
        }
        yield* app.advance(Duration.times(loadPolicy.reloadSpacing, 5));

        //* Then
        // The first load, then one for the first event and one for the rest.
        expect((yield* app.requests).runtimes).toBe(3);
      }),
    ),
  );

  it.effect('reload by themselves when the connection is accepted again after a drop', () =>
    run(
      Effect.gen(function* () {
        //* Given
        let status = 'online';
        const app = yield* opened(() => json(200, [runtime('studio', status)]));

        //* When
        yield* app.drop;
        status = 'offline';
        yield* app.advance(Duration.seconds(5));
        const during = yield* now(app.computers);
        yield* app.accept;

        //* Then
        expect(shown(during)).toEqual([['studio', true]]);
        expect(shown(yield* now(app.computers))).toEqual([['studio', false]]);
        expect((yield* app.requests).runtimes).toBe(2);
      }),
    ),
  );

  it.effect('say they are behind from an event until a reload succeeds', () =>
    run(
      Effect.gen(function* () {
        //* Given
        let fails = false;
        const app = yield* opened(() =>
          fails ? json(403, { error: 'no' }) : json(200, [runtime('studio')]),
        );
        yield* app.advance(loadPolicy.reloadSpacing);
        const current = yield* now(app.computers);

        //* When
        fails = true;
        yield* app.event('daemon:register');
        const failed = yield* now(app.computers);
        fails = false;
        yield* app.advance(loadPolicy.reloadSpacing);
        yield* app.event('daemon:register');

        //* Then
        const nothingWrong = { behind: false, failure: Option.none() };
        expect(current).toMatchObject(nothingWrong);
        expect(failed).toMatchObject({ behind: true, failure: Option.some({}) });
        expect(shown(failed)).toEqual([['studio', true]]);
        expect(yield* now(app.computers)).toMatchObject(nothingWrong);
      }),
    ),
  );

  it.live('never show those of the previous workspace after a switch', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* opened((id) => json(200, [runtime(`host-${id}`)]));
        const seen = yield* Ref.make<ReadonlyArray<ComputersView>>([]);
        yield* Effect.forkScoped(
          Stream.runForEach(app.computers.view, (view) =>
            Ref.update(seen, (all) => [...all, view]),
          ),
        );

        //* When
        for (const id of ['b', 'a', 'b', 'a']) {
          yield* app.choice.choose(WorkspaceId.make(id));
          yield* until(app.computers, loadedIn(id));
        }

        //* Then
        const pairs = (yield* Ref.get(seen)).flatMap((view) =>
          view.status === 'ready' && Option.isSome(view.copy)
            ? view.copy.value.computers.map(({ name }) => `${view.workspace} ${name}`)
            : [],
        );
        expect(new Set(pairs)).toEqual(new Set(['a host-a', 'b host-b']));
      }),
    ),
  );
});

describe('the stored copy of the computers', () => {
  it.live('shows on the next start before anything is answered, with its date', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const first = yield* Effect.scoped(
          Effect.gen(function* () {
            const app = yield* opened(() => json(200, [runtime('studio')]));
            return yield* now(app.computers);
          }),
        );

        //* When
        const app = yield* start(() => Effect.never);
        const next = yield* until(app.computers, ({ status }) => status === 'ready');

        //* Then
        expect(shown(next)).toEqual([['studio', true]]);
        expect(next.status === 'ready' && next.copy).toEqual(
          first.status === 'ready' && first.copy,
        );
      }),
    ),
  );

  // One reload of each list is still on its way at the end, and must not bring an entry back.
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
  ] as const)('and of the skills leaves nothing on the phone once %s', ([, end]) =>
    run(
      Effect.gen(function* () {
        //* Given
        const late = yield* Deferred.make<void>();
        let holds = false;
        let listed = ['a', 'b'];
        const answer = (entry: object) => () => {
          const reply = json(200, holds ? [entry] : [entry, { id: 7 }]);
          return holds ? Effect.as(Deferred.await(late), reply) : reply;
        };
        const app = yield* opened(
          answer(runtime('marker')),
          () => listed,
          answer({ id: 'skill-marker', name: 'marker' }),
        );
        yield* settle;
        const store = yield* KeyValueStore.KeyValueStore;
        for (const list of ['runtimes', 'skills']) {
          const key = (yield* store.keys).find((stored) => stored.endsWith(`/a/${list}`));
          if (key === undefined) throw new Error(`no ${list} are stored`);
          yield* store.set(
            key.replace(new RegExp(`${list}$`), `unreadable/${list}`),
            'an older marker',
          );
        }
        const before = yield* onPhone;
        holds = true;
        yield* Effect.forkScoped(app.computers.refresh);
        yield* Effect.forkScoped(app.skills.refresh);
        yield* settle;

        //* When
        listed = ['b'];
        yield* end(app);
        yield* settle;
        const after = yield* onPhone;
        yield* Deferred.succeed(late, undefined);
        yield* settle;

        //* Then
        expect(before).toContain('runtime-marker');
        expect(before).toContain('skill-marker');
        expect(after).not.toMatch(/marker/);
        const lateOwner = (yield* onPhone).split('\n').filter((line) => line.includes('/a/'));
        expect(lateOwner.join('\n')).not.toMatch(/marker/);
      }),
    ),
  );

  it.live('of the agents from an earlier build opens, with its agents on no computer yet', () =>
    run(
      Effect.gen(function* () {
        //* Given
        yield* Effect.scoped(Effect.asVoid(opened(() => json(200, [{ ...runtime('studio') }]))));
        const stored = yield* onPhone;

        //* When
        const app = yield* start(() => Effect.never);
        const agents = yield* Stream.runHead(
          Stream.filter(app.agents.view, ({ status }) => status === 'ready'),
        );
        const computers = yield* until(app.computers, ({ status }) => status === 'ready');

        //* Then
        expect(stored).not.toContain('"runtime":');
        const view = Option.getOrThrow(agents);
        const kept = view.status === 'ready' ? Option.getOrThrow(view.copy).agents : [];
        const [computer] =
          computers.status === 'ready' ? Option.getOrThrow(computers.copy).computers : [];
        expect(kept.map(({ id }) => id)).toEqual(['agent']);
        expect(computer && agentsOn(computer, kept)).toEqual([]);
      }),
    ),
  );
});
