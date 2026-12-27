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
import { layer as agentsLayer } from './agents';
import * as Environments from './environment/environments';
import { type ImageFiles, layerMemory as imagesInMemory } from './environment/image-files';
import { type SecretStore, layerMemory as secretsInMemory } from './environment/secrets';
import { layer as imagesLayer } from './images';
import { layer as liveEventsLayer } from './live-events';
import { layer as liveWorkspaceLayer } from './live-workspace';
import { loadPolicy } from './load-policy';
import { MemberList, layer as membersLayer } from './members';
import { Session, layer as sessionLayer } from './session';
import { TaskList, type TasksView, layer as tasksLayer } from './tasks';
import { signInHere } from './test-sign-in';
import { WeekList, layer as weekLayer } from './week';
import { layer as choiceLayer, WorkspaceChoice } from './workspace';

// The tasks beside the agents, as the app runs them: both lists follow the same workspace and live connection.

const alice = { id: AccountId.make('account-alice'), name: 'Alice', email: 'alice@example.test' };
const bob = { id: AccountId.make('account-bob'), name: 'Bob', email: 'bob@example.test' };

/** One task as the server sends it, with the texts the app must not keep. */
const task = (name: string, fields: Record<string, unknown> = {}) => ({
  id: `task-${name}`,
  agent_id: 'agent',
  status: 'running',
  issue_id: `issue-${name}`,
  issue_identifier: `APP-${name}`,
  issue_title: `title ${name}`,
  created_at: '2026-12-25T10:00:00Z',
  started_at: '2026-12-25T10:01:00Z',
  kind: 'comment',
  ...fields,
});
const agent = { id: 'agent', name: 'agent', status: 'idle', runtime_bound: true };

const day = {
  agent_id: 'agent-marker',
  bucket_at: `${new Date().toISOString().slice(0, 10)}T00:00:00Z`,
  task_count: 1,
  completed_count: 1,
  failed_count: 0,
  duration_ms: 1,
  duration_count: 1,
};
const member = {
  user_id: 'account-dana',
  name: 'Dana marker',
  email: 'dana@example.test',
  role: 'admin',
};

type Lists = (workspace: string, request: Parameters<Answer>[0]) => ReturnType<Answer>;

/** How the server answers for the week and the members, given what each would hold. */
type Beside = (
  request: Parameters<Answer>[0],
  entries: ReadonlyArray<unknown>,
) => Effect.Effect<Response>;

/** The app signed in as Alice, its live connection accepted once `accept` runs. */
const start = (
  tasks: Lists,
  workspaces: () => ReadonlyArray<string> = () => ['a', 'b'],
  beside: Beside = () => Effect.succeed(json(200, [])),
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
        if (pathname === '/api/agent-activity-30d') return yield* beside(request, [day]);
        if (pathname.endsWith('/members')) return yield* beside(request, [member]);
        const reply = tasks(workspace, request);
        return Effect.isEffect(reply) ? yield* reply : reply;
      });
    };
    const client = appClientLayer(answer, { sockets: sockets.layer });
    const services = yield* Layer.build(
      Layer.mergeAll(tasksLayer, weekLayer, membersLayer, agentsLayer, liveWorkspaceLayer).pipe(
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
        tasks: all.filter((line) => line.startsWith('/api/agent-task-snapshot')).length,
        agents: all.filter((line) => line.startsWith('/api/agents')).length,
      })),
      choice: Context.get(services, WorkspaceChoice),
      tasks: Context.get(services, TaskList),
      week: Context.get(services, WeekList),
      members: Context.get(services, MemberList),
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
    yield* until(app.tasks, loaded);
    yield* app.accept;
    yield* app.countAsOpened;
    return app;
  });
type App = Effect.Success<ReturnType<typeof opened>>;

const until = (list: TaskList['Service'], ready: (view: TasksView) => boolean) =>
  Effect.map(Stream.runHead(Stream.filter(list.view, ready)), Option.getOrThrow);
const now = (list: TaskList['Service']) => until(list, () => true);
const loaded = (view: TasksView) =>
  view.status === 'ready' && Option.isSome(view.copy) && !view.refreshing;
const loadedIn = (workspace: string) => (view: TasksView) =>
  view.status === 'ready' && view.workspace === workspace && loaded(view);

/** The tasks a view holds, none with no copy. */
const held = (view: TasksView) =>
  view.status === 'ready' && Option.isSome(view.copy) ? view.copy.value.tasks : [];
const shown = (view: TasksView) => held(view).map(({ id, state }) => `${id} ${state}`);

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

describe('the tasks of a workspace', () => {
  it.live('keep what the screens show of those that wait or run, and nothing else', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const secret = 'marker';
        const app = yield* opened(() =>
          json(200, [
            task('1', {
              trigger_summary: secret,
              result: { output: secret },
              error: secret,
              work_dir: secret,
            }),
            { id: 7 },
            task('2', { status: 'paused', started_at: null }),
            task('3', { restricted: true, issue_title: '' }),
            task('4', { issue_id: '', issue_identifier: '', issue_title: '', kind: 'chat' }),
            task('5', { status: 'completed' }),
            task('6', { status: 'failed' }),
            task('1', { status: 'queued' }),
          ]),
        );
        yield* settle;

        //* When
        const view = yield* now(app.tasks);

        //* Then
        const times = { created: '2026-12-25T10:00:00Z', started: '2026-12-25T10:01:00Z' };
        const of = (name: string) => ({ id: `task-${name}`, agent: 'agent', state: 'running' });
        const issue = (name: string) => ({
          issue: { id: `issue-${name}`, identifier: `APP-${name}`, title: `title ${name}` },
        });
        expect(held(view)).toEqual([
          { ...of('1'), ...times, ...issue('1') },
          { ...of('2'), state: 'paused', created: times.created, ...issue('2') },
          { ...of('3'), ...times, kind: 'comment', restricted: true },
          { ...of('4'), ...times, kind: 'chat' },
        ]);
        expect(view.status === 'ready' && Option.getOrThrow(view.copy).unreadable).toBe(1);
        const stored = yield* onPhone;
        expect(stored).toContain('title 1');
        expect(stored).not.toMatch(/marker/);
      }),
    ),
  );

  it.effect.each(['task:queued', 'task:running', 'task:completed', 'a-task:none', 'agent:status'])(
    'load again once for %s when it is about them',
    (type) =>
      run(
        Effect.gen(function* () {
          //* Given
          const app = yield* opened(() => json(200, [task('1')]));

          //* When
          yield* app.event(type);
          yield* app.advance(Duration.minutes(1));

          //* Then
          expect((yield* app.requests).tasks).toBe(type === 'a-task:none' ? 1 : 2);
        }),
      ),
  );

  it.effect('ask the phone to keep no other copy of the reply, which holds titles', () =>
    run(
      Effect.gen(function* () {
        const asked: Array<string | undefined> = [];
        yield* opened((_, { headers }) => {
          asked.push(headers['cache-control']);
          return json(200, [task('1')]);
        });
        expect(new Set(asked)).toEqual(new Set(['no-store']));
      }),
    ),
  );

  it.effect('send nothing for what a running task says, and two requests for a burst', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* opened(() => json(200, [task('1')]));

        //* When
        for (const type of ['task:message', 'task:progress', 'task:usage']) yield* app.event(type);
        yield* app.advance(Duration.minutes(1));
        const quiet = (yield* app.requests).tasks;
        for (let n = 0; n < 50; n++) {
          yield* app.event('task:queued');
          yield* TestClock.adjust(Duration.millis(10));
        }
        yield* app.advance(Duration.times(loadPolicy.reloadSpacing, 5));

        //* Then
        expect(quiet).toBe(1);
        expect((yield* app.requests).tasks).toBe(3);
      }),
    ),
  );

  it.effect('load again when the connection is accepted after a drop', () =>
    run(
      Effect.gen(function* () {
        //* Given
        let status = 'queued';
        const app = yield* opened(() => json(200, [task('1', { status })]));

        //* When
        yield* app.drop;
        status = 'running';
        yield* app.advance(Duration.seconds(5));
        const during = yield* now(app.tasks);
        yield* app.accept;

        //* Then
        expect(shown(during)).toEqual(['task-1 queued']);
        expect(shown(yield* now(app.tasks))).toEqual(['task-1 running']);
      }),
    ),
  );

  it.live('never show those of the previous workspace after a switch', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* opened((id) => json(200, [task(id)]));
        const seen = yield* Ref.make<ReadonlyArray<TasksView>>([]);
        yield* Effect.forkScoped(
          Stream.runForEach(app.tasks.view, (view) => Ref.update(seen, (all) => [...all, view])),
        );

        //* When
        for (const id of ['b', 'a', 'b', 'a']) {
          yield* app.choice.choose(WorkspaceId.make(id));
          yield* until(app.tasks, loadedIn(id));
        }

        //* Then
        const pairs = (yield* Ref.get(seen)).flatMap((view) =>
          view.status === 'ready' && Option.isSome(view.copy)
            ? view.copy.value.tasks.map(({ id }) => `${view.workspace} ${id}`)
            : [],
        );
        expect(new Set(pairs)).toEqual(new Set(['a task-a', 'b task-b']));
      }),
    ),
  );
});

describe('the stored copy of the tasks', () => {
  it.live('shows on the next start before anything is answered, with its date', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const first = yield* Effect.scoped(
          Effect.gen(function* () {
            const app = yield* opened(() => json(200, [task('studio')]));
            return yield* now(app.tasks);
          }),
        );

        //* When
        const app = yield* start(() => Effect.never);
        const next = yield* until(app.tasks, ({ status }) => status === 'ready');

        //* Then
        expect(shown(next)).toEqual(['task-studio running']);
        expect(next.status === 'ready' && next.copy).toEqual(
          first.status === 'ready' && first.copy,
        );
      }),
    ),
  );

  // One reload is still on its way at the end, and must not bring a title back.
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
  ] as const)('leaves no title, count or member’s name on the phone once %s', ([, end]) =>
    run(
      Effect.gen(function* () {
        //* Given
        const late = yield* Deferred.make<void>();
        let holds = false;
        let listed = ['a', 'b'];
        const app = yield* opened(
          () => {
            const reply = json(200, holds ? [task('marker')] : [task('marker'), { id: 7 }]);
            return holds ? Effect.as(Deferred.await(late), reply) : reply;
          },
          () => listed,
          (_, entries) => {
            const reply = json(200, entries);
            return holds ? Effect.as(Deferred.await(late), reply) : Effect.succeed(reply);
          },
        );
        yield* settle;
        const store = yield* KeyValueStore.KeyValueStore;
        const key = (yield* store.keys).find((stored) => stored.endsWith('/a/tasks'));
        if (key === undefined) throw new Error('no tasks are stored');
        yield* store.set(key.replace(/tasks$/, 'unreadable/tasks'), 'an older marker');
        const before = yield* onPhone;
        holds = true;
        for (const { refresh } of [app.tasks, app.week, app.members])
          yield* Effect.forkScoped(refresh);
        yield* settle;

        //* When
        listed = ['b'];
        yield* end(app);
        yield* settle;
        const after = yield* onPhone;
        yield* Deferred.succeed(late, undefined);
        yield* settle;

        //* Then
        for (const kept of ['title marker', 'agent-marker', 'Dana marker'])
          expect(before).toContain(kept);
        expect(before).not.toMatch(/dana@|admin/);
        expect(after).not.toMatch(/marker/);
        const lateOwner = (yield* onPhone).split('\n').filter((line) => line.includes('/a/'));
        expect(lateOwner.join('\n')).not.toMatch(/marker/);
      }),
    ),
  );
});
