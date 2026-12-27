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
  SubscriptionRef,
} from 'effect';
import { UrlParams } from 'effect/http';
import { KeyValueStore } from 'effect/persistence';
import { TestClock } from 'effect/testing';
import { AccountId } from '../client/account';
import { SquadId } from '../client/squads';
import { imageReply } from '../client/test-images';
import { fakeSignals } from '../client/test-signals';
import { AnsweringSocket, fakeSockets } from '../client/test-socket';
import {
  type Answer,
  appClientLayer,
  json,
  testServerUrl,
  transportFailure,
} from '../client/test-transport';
import { WorkspaceId } from '../client/workspaces';
import * as Environments from './environment/environments';
import { ImageFiles, layerMemory as imagesInMemory } from './environment/image-files';
import { type SecretStore, layerMemory as secretsInMemory } from './environment/secrets';
import { layer as imagesLayer } from './images';
import { layer as liveEventsLayer } from './live-events';
import { layer as liveWorkspaceLayer } from './live-workspace';
import { loadPolicy } from './load-policy';
import { SquadPictures } from './pictures';
import { Session, layer as sessionLayer } from './session';
import { openSquadWork, type SquadWork } from './squad-work';
import { SquadList, type SquadsView, layer as squadsLayer, wholeRoster } from './squads';
import { signInHere } from './test-sign-in';
import { layer as choiceLayer, WorkspaceChoice } from './workspace';
import { placeKey } from './workspace-list';

// The squads as the app runs them, over a server whose replies each test gives by path and workspace.

const alice = { id: AccountId.make('account-alice'), name: 'Alice', email: 'alice@example.test' };
const bob = { id: AccountId.make('account-bob'), name: 'Bob', email: 'bob@example.test' };

const squad = (id: string, fields: Record<string, unknown> = {}) => ({
  id,
  name: `squad ${id}`,
  description: `about ${id}`,
  instructions: `how ${id} works`,
  handoff_mode: 'leader',
  avatar_url: null,
  leader_id: 'lead',
  member_count: 2,
  ...fields,
});
const lead = { member_type: 'agent', member_id: 'lead', role: 'leader' };
const dana = { member_type: 'member', member_id: 'account-dana', role: ' reviewer ' };

type Reply = (
  path: string,
  workspace: string,
  request: Parameters<Answer>[0],
) => ReturnType<Answer>;
const rosterOf = (path: string) => /^\/api\/squads\/([^/]+)\/members$/.exec(path)?.[1];
/** Two squads, each led by the same agent and with one person. */
const two = (path: string) =>
  json(200, rosterOf(path) === undefined ? [squad('one'), squad('two')] : [lead, dana]);

const pictureHost = 'cdn.test';
const pictureAt = (name: string) => `https://${pictureHost}/${name}.png`;

/** Lets a reply's body, read by the platform's own promises, settle in real time. */
const settle = Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

const start = (reply: Reply, workspaces: () => ReadonlyArray<string> = () => ['a', 'b']) =>
  Effect.gen(function* () {
    const asked = yield* Ref.make<ReadonlyArray<string>>([]);
    const pictureRequests: Array<string> = [];
    const signals = yield* fakeSignals;
    const sockets = fakeSockets(AnsweringSocket);
    const answer: Answer = (request) => {
      const { pathname, host } = new URL(request.url);
      if (host === pictureHost) {
        pictureRequests.push(`${pathname} ${request.headers.authorization}`);
        return imageReply();
      }
      if (pathname === '/api/workspaces')
        return json(
          200,
          workspaces().map((id) => ({ id, name: id, slug: id })),
        );
      if (pathname.startsWith('/api/tokens')) return json(401, { error: 'invalid token' });
      return Effect.gen(function* () {
        const cache = request.headers['cache-control'];
        yield* Ref.update(asked, (all) => [...all, `${pathname} ${cache}`]);
        const given = reply(pathname, request.headers['x-workspace-id'] ?? '', request);
        return Effect.isEffect(given) ? yield* given : given;
      });
    };
    const services = yield* Layer.build(
      Layer.mergeAll(squadsLayer, liveWorkspaceLayer).pipe(
        Layer.provideMerge(choiceLayer),
        Layer.provideMerge(liveEventsLayer),
        Layer.provideMerge(imagesLayer),
        Layer.provideMerge(sessionLayer),
        Layer.provideMerge(Environments.layer),
        Layer.provideMerge(
          Layer.merge(appClientLayer(answer, { sockets: sockets.layer }), signals.layer),
        ),
      ),
    );
    const environments = Context.get(services, Environments.Environments);
    return {
      environments,
      pictures: Context.get(services, SquadPictures),
      pictureRequests,
      /** The address of each squad's picture that the phone holds for a workspace of Alice's, by squad. */
      held: (workspace: string) =>
        Effect.gen(function* () {
          const { environment } = Option.getOrThrow(yield* environments.activeSession);
          const held = yield* environments.squadPictures({
            environment,
            account: alice.id,
            workspace: WorkspaceId.make(workspace),
            generation: 0,
          }).held;
          return Object.fromEntries([...held].map(([id, { address }]) => [id, address]));
        }),
      session: Context.get(services, Session),
      choice: Context.get(services, WorkspaceChoice),
      squads: Context.get(services, SquadList),
      signIn: (account: typeof alice) =>
        signInHere(services, `mul_${account.name}`, 'token', account),
      accept: Effect.gen(function* () {
        yield* settle;
        sockets.last().open();
        yield* settle;
        sockets.last().receive({ type: 'auth_ack' });
        yield* settle;
      }),
      event: (type: string, payload?: object) =>
        Effect.andThen(
          Effect.sync(() => sockets.last().receive({ type, payload })),
          settle,
        ),
      /** Opens the recent work of a squad's page, which closes with the scope, and gives how its read goes. */
      openWork: (id: string) =>
        Effect.gen(function* () {
          const place = yield* until(Context.get(services, SquadList), loaded);
          if (place.status !== 'ready') return yield* Effect.die('no place is shown');
          const now = yield* SubscriptionRef.make<SquadWork | undefined>(undefined);
          const work = yield* openSquadWork({
            place: placeKey(place),
            workspace: place.workspace,
            squad: SquadId.make(id),
          });
          yield* Effect.forkScoped(
            Stream.runForEach(work, (view) => SubscriptionRef.set(now, view)),
          );
          yield* settle;
          return SubscriptionRef.get(now);
        }).pipe(Effect.provide(services)),
      drop: Effect.andThen(
        Effect.sync(() => sockets.last().drop()),
        settle,
      ),
      advance: (duration: Duration.Duration) => Effect.andThen(TestClock.adjust(duration), settle),
      /** Every squad request since the last call. */
      asked: Ref.getAndSet(asked, []),
    };
  });

const until = (list: SquadList['Service'], ready: (view: SquadsView) => boolean) =>
  Effect.map(Stream.runHead(Stream.filter(list.view, ready)), Option.getOrThrow);
const loaded = (view: SquadsView) =>
  view.status === 'ready' && !view.refreshing && Option.isSome(view.copy);
const loadedIn = (workspace: string) => (view: SquadsView) =>
  loaded(view) && view.status === 'ready' && view.workspace === workspace;
const copyOf = (view: SquadsView) =>
  Option.getOrThrow(view.status === 'ready' ? view.copy : Option.none());
const failureOf = (view: SquadsView) =>
  view.status === 'ready' ? Option.getOrUndefined(view.failure)?.kind : undefined;

/** The app as `start` gives it, on the server and signed in, its squads shown and its live connection open. */
const opened = (...args: Parameters<typeof start>) =>
  Effect.gen(function* () {
    const app = yield* start(...args);
    yield* app.environments.stage(testServerUrl);
    yield* app.environments.commit;
    yield* app.signIn(alice);
    yield* until(app.squads, loaded);
    yield* app.accept;
    // The acceptance asks for a reload, which `reloadSpacing` holds back.
    yield* app.advance(Duration.times(loadPolicy.reloadSpacing, 2));
    yield* app.asked;
    return app;
  });
type App = Effect.Success<ReturnType<typeof opened>>;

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
  const lines = yield* Effect.forEach(yield* store.keys, (key) =>
    Effect.map(store.get(key), (value) => `${key} ${value}`),
  );
  return lines.join('\n');
});

const wholeRead = [
  '/api/squads no-store',
  '/api/squads/one/members no-store',
  '/api/squads/two/members no-store',
];

describe('the squads of a workspace', () => {
  it.effect('are kept in the server’s order with who is in each, and nothing else', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* opened((path) =>
          rosterOf(path) === undefined
            ? json(200, [
                squad('one', { member_preview: [{ name: 'marker' }], creator_id: 'marker' }),
                { id: 7 },
                squad('two', { avatar_url: 'emoji:🦊', handoff_mode: 'direct', description: null }),
                squad('one', { name: 'twice' }),
              ])
            : json(200, [lead, { ...dana, created_at: 'marker' }]),
        );

        //* When
        const copy = copyOf(yield* until(app.squads, loaded));

        //* Then
        const members = [
          { kind: 'agent', id: 'lead', role: 'leader' },
          { kind: 'person', id: 'account-dana', role: 'reviewer' },
        ];
        const roster = { members, unreadable: 0, loadedAt: copy.loadedAt };
        expect(copy.unreadable).toBe(1);
        expect(copy.squads).toEqual([
          {
            id: 'one',
            name: 'squad one',
            leader: 'lead',
            size: 2,
            description: 'about one',
            instructions: 'how one works',
            handoff: 'leader',
            roster,
          },
          {
            id: 'two',
            name: 'squad two',
            leader: 'lead',
            size: 2,
            instructions: 'how two works',
            handoff: 'direct',
            emoji: '🦊',
            roster,
          },
        ]);
        expect(yield* onPhone).not.toMatch(/marker/);
      }),
    ),
  );

  it.effect.each(['squad:created', 'squad:updated', 'squad:deleted'])(
    'are read again with every roster after %s',
    (type) =>
      run(
        Effect.gen(function* () {
          const app = yield* opened(two);

          yield* app.event(type);
          yield* app.advance(Duration.minutes(1));

          expect((yield* app.asked).toSorted()).toEqual(wholeRead);
        }),
      ),
  );

  it.effect('are not read again for what an agent, a task or a person does', () =>
    run(
      Effect.gen(function* () {
        const app = yield* opened(two);

        for (const type of ['agent:status', 'agent:updated', 'task:running', 'member:updated'])
          yield* app.event(type);
        yield* app.advance(Duration.minutes(1));

        expect(yield* app.asked).toEqual([]);
      }),
    ),
  );

  it.effect.each([
    ['a screen of them opens', (app: App) => Effect.asVoid(app.squads.opened)],
    ['the person asks', (app: App) => Effect.asVoid(app.squads.refresh)],
    [
      'the live connection is back',
      (app: App) =>
        app.drop.pipe(Effect.andThen(app.advance(Duration.seconds(5))), Effect.andThen(app.accept)),
    ],
  ] as const)('are read again once when %s', ([, act]) =>
    run(
      Effect.gen(function* () {
        const app = yield* opened(two);

        yield* act(app);
        yield* app.advance(Duration.minutes(1));

        expect((yield* app.asked).toSorted()).toEqual(wholeRead);
      }),
    ),
  );

  it.live('never show those of the previous workspace after a switch', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* start((path, workspace) =>
          json(
            200,
            rosterOf(path) === undefined ? [squad(workspace)] : [{ ...lead, role: workspace }],
          ),
        );
        yield* app.environments.stage(testServerUrl);
        yield* app.environments.commit;
        yield* app.signIn(alice);
        yield* until(app.squads, loadedIn('a'));
        const seen = yield* Ref.make<ReadonlyArray<SquadsView>>([]);
        yield* Effect.forkScoped(
          Stream.runForEach(app.squads.view, (view) => Ref.update(seen, (all) => [...all, view])),
        );

        //* When
        for (const id of ['b', 'a', 'b']) {
          yield* app.choice.choose(WorkspaceId.make(id));
          yield* until(app.squads, loadedIn(id));
        }

        //* Then
        const shown = (yield* Ref.get(seen)).flatMap((view) =>
          view.status === 'ready' && Option.isSome(view.copy)
            ? view.copy.value.squads.map(
                ({ id, roster }) => `${view.workspace} ${id} ${roster?.members[0]?.role}`,
              )
            : [],
        );
        expect(new Set(shown)).toEqual(new Set(['a a a', 'b b b']));
      }),
    ),
  );
});

/** Lets a request that keeps failing be sent as often as the client repeats it. */
const throughRepeats = (app: App) => Effect.repeat(app.advance(Duration.seconds(1)), { times: 4 });

describe('a read of the squads that fails', () => {
  it.effect('in one roster keeps that squad’s last one with its date, and renews the rest', () =>
    run(
      Effect.gen(function* () {
        //* Given
        let fails = false;
        let role = 'before';
        const app = yield* opened((path) => {
          if (rosterOf(path) === undefined) return json(200, [squad('one'), squad('two')]);
          return fails && rosterOf(path) === 'one'
            ? json(404, { error: 'squad not found' })
            : json(200, [{ ...lead, role }]);
        });
        const before = copyOf(yield* until(app.squads, loaded));

        //* When
        fails = true;
        role = 'after';
        yield* app.advance(Duration.minutes(1));
        yield* app.squads.refresh;
        const view = yield* until(app.squads, loaded);

        //* Then
        const copy = copyOf(view);
        const [one, other] = copy.squads;
        expect(failureOf(view)).toBeUndefined();
        expect(one?.roster).toEqual(before.squads[0]?.roster);
        expect(other?.roster).toMatchObject({
          loadedAt: copy.loadedAt,
          members: [{ role: 'after' }],
        });
        expect(copy.loadedAt).toBeGreaterThan(before.loadedAt);
        // Only a roster read with the list says something of all its members.
        expect(copy.squads.map((each) => wholeRoster(each, copy) !== undefined)).toEqual([
          false,
          true,
        ]);
      }),
    ),
  );

  it.effect('in a roster never read leaves the squad without one', () =>
    run(
      Effect.gen(function* () {
        const app = yield* opened((path) =>
          rosterOf(path) === undefined ? json(200, [squad('one')]) : json(404, { error: 'gone' }),
        );

        const [one] = copyOf(yield* until(app.squads, loaded)).squads;

        expect(one).toMatchObject({ name: 'squad one', size: 2 });
        expect(one).not.toHaveProperty('roster');
      }),
    ),
  );

  it.effect('to make out a member counts it and claims nothing of the whole squad', () =>
    run(
      Effect.gen(function* () {
        const app = yield* opened((path) =>
          json(
            200,
            rosterOf(path) === undefined
              ? [squad('one')]
              : [lead, { member_type: 'team', member_id: 'x' }],
          ),
        );

        const copy = copyOf(yield* until(app.squads, loaded));

        expect(copy.squads[0]?.roster).toMatchObject({ unreadable: 1, members: [{ id: 'lead' }] });
        expect(copy.squads.map((each) => wholeRoster(each, copy))).toEqual([undefined]);
      }),
    ),
  );

  it.effect.each([
    ['the list', () => true, 403, 'not-allowed'],
    [
      'a roster with a refused sign-in',
      (path: string) => rosterOf(path) === 'two',
      401,
      'signed-out',
    ],
    ['a roster with a wait', (path: string) => rosterOf(path) === 'two', 429, 'too-many-requests'],
    [
      'a roster with a lost connection',
      (path: string) => rosterOf(path) === 'two',
      0,
      'unreachable',
    ],
  ] as const)('for %s keeps the whole copy as it was, and says why', ([, refuses, status, kind]) =>
    run(
      Effect.gen(function* () {
        //* Given
        let fails = false;
        const app = yield* opened((path, _, request) =>
          !(fails && refuses(path))
            ? two(path)
            : status === 0
              ? transportFailure(request)
              : json(status, { error: 'no' }),
        );
        const before = copyOf(yield* until(app.squads, loaded));
        const stored = yield* onPhone;

        //* When
        fails = true;
        yield* Effect.forkScoped(app.squads.refresh);
        yield* throughRepeats(app);
        const view = yield* until(app.squads, (shown) => failureOf(shown) !== undefined);

        //* Then
        expect(failureOf(view)).toBe(kind);
        expect(copyOf(view)).toEqual(before);
        const squadLines = (text: string) =>
          text.split('\n').filter((line) => /\/squads /.test(line));
        expect(squadLines(yield* onPhone)).toEqual(squadLines(stored));
      }),
    ),
  );

  it.effect('for a server problem in one roster is tried again by itself', () =>
    run(
      Effect.gen(function* () {
        //* Given
        let fails = false;
        const app = yield* opened((path) =>
          fails && rosterOf(path) === 'two' ? json(503, { error: 'busy' }) : two(path),
        );
        const before = copyOf(yield* until(app.squads, loaded));
        fails = true;
        yield* Effect.forkScoped(app.squads.refresh);
        yield* throughRepeats(app);
        yield* until(app.squads, (shown) => failureOf(shown) === 'server-problem');
        yield* app.asked;

        //* When
        fails = false;
        yield* app.advance(loadPolicy.retry.first);

        //* Then
        const view = yield* until(app.squads, loaded);
        expect(yield* app.asked).toEqual(wholeRead);
        expect(failureOf(view)).toBeUndefined();
        expect(copyOf(view).loadedAt).toBeGreaterThan(before.loadedAt);
      }),
    ),
  );
});

describe('the pictures of the squads', () => {
  it.effect('are held for each squad that has one, without the sign-in, and leave with it', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const pictured = squad('one', { avatar_url: pictureAt('one') });
        let list: ReadonlyArray<unknown> = [
          pictured,
          squad('two', { avatar_url: 'emoji:🦊' }),
          squad('three', { avatar_url: pictureAt('three') }),
        ];
        const app = yield* opened((path) =>
          json(200, rosterOf(path) === undefined ? list : [lead]),
        );
        const load = (next: ReadonlyArray<unknown>) =>
          Effect.gen(function* () {
            list = next;
            yield* app.squads.refresh;
            yield* app.advance(Duration.seconds(2));
            return yield* app.held('a');
          });
        const first = yield* app.held('a');

        //* When
        const incomplete = yield* load([pictured, { id: 7 }]);
        const complete = yield* load([pictured]);

        //* Then
        const both = { one: pictureAt('one'), three: pictureAt('three') };
        expect(first).toEqual(both);
        expect(app.pictureRequests.toSorted()).toEqual([
          '/one.png undefined',
          '/three.png undefined',
        ]);
        // A list with an entry that cannot be read does not tell that a squad is gone.
        expect(incomplete).toEqual(both);
        expect(complete).toEqual({ one: pictureAt('one') });
      }),
    ),
  );

  it.effect('are shown in their own workspace alone, and are gone after signing out', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const app = yield* opened((path, workspace) =>
          json(
            200,
            rosterOf(path) === undefined
              ? [squad('one', { avatar_url: pictureAt(workspace) })]
              : [lead],
          ),
        );
        const shown = Effect.map(Stream.runHead(app.pictures.view), (view) => [
          ...Option.getOrThrow(view).keys(),
        ]);

        //* When
        yield* app.choice.choose(WorkspaceId.make('b'));
        yield* settle;
        const passing = yield* shown;
        yield* app.advance(Duration.seconds(2));
        const [inA, inB, arrived] = yield* Effect.all([app.held('a'), app.held('b'), shown]);
        const files = yield* ImageFiles;
        yield* app.session.signOut;
        yield* settle;

        //* Then
        expect(passing).toEqual([]);
        expect(arrived).toEqual(['one']);
        expect([inA, inB]).toEqual([{ one: pictureAt('a') }, { one: pictureAt('b') }]);
        expect(yield* files.folders('')).toEqual([]);
      }),
    ),
  );
});

describe('the stored copy of the squads', () => {
  it.effect('shows every squad and roster on the next start before anything is answered', () =>
    run(
      Effect.gen(function* () {
        //* Given
        const before = yield* Effect.scoped(
          Effect.gen(function* () {
            const app = yield* opened(two);
            return copyOf(yield* until(app.squads, loaded));
          }),
        );

        //* When
        const app = yield* start(() => Effect.never);
        const view = yield* until(app.squads, ({ status }) => status === 'ready');

        //* Then
        expect(copyOf(view)).toEqual(before);
        expect(before.squads.map(({ roster }) => roster?.members.length)).toEqual([2, 2]);
      }),
    ),
  );

  it.effect('leaves the instructions out, and only them, when it would be too large', () =>
    run(
      Effect.gen(function* () {
        const long = 'x'.repeat(2_000_000);
        yield* Effect.scoped(
          opened((path) =>
            json(
              200,
              rosterOf(path) === undefined ? [squad('one', { instructions: long })] : [lead],
            ),
          ),
        );

        const app = yield* start(() => Effect.never);
        const [one] = copyOf(yield* until(app.squads, ({ status }) => status === 'ready')).squads;

        expect(one).toMatchObject({ name: 'squad one', description: 'about one' });
        expect(one?.roster?.members).toHaveLength(1);
        expect(typeof one?.instructions).toBe('object');
      }),
    ),
  );

  // One reload is still on its way at the end, and must not bring anything back.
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
  ] as const)('is gone from the phone once %s, a late roster included', ([, end]) =>
    run(
      Effect.gen(function* () {
        //* Given
        const late = yield* Deferred.make<void>();
        let holds = false;
        let listed = ['a', 'b'];
        const app = yield* start(
          (path) => {
            const isRoster = rosterOf(path) !== undefined;
            const reply = json(
              200,
              isRoster ? [{ ...lead, role: 'marker-role' }] : [squad('marker-squad')],
            );
            return holds && isRoster ? Effect.as(Deferred.await(late), reply) : reply;
          },
          () => listed,
        );
        yield* app.environments.stage(testServerUrl);
        yield* app.environments.commit;
        yield* app.signIn(alice);
        yield* until(app.squads, loaded);
        yield* settle;
        const before = yield* onPhone;
        holds = true;
        yield* Effect.forkScoped(app.squads.refresh);
        yield* settle;

        //* When
        listed = ['b'];
        yield* end(app as App);
        yield* settle;
        const after = (yield* onPhone).split('\n').filter((line) => line.includes('/a/'));
        yield* Deferred.succeed(late, undefined);
        yield* settle;

        //* Then
        expect(before).toMatch(/marker-squad[\s\S]*marker-role/);
        expect(after.join('\n')).not.toMatch(/marker/);
        const left = (yield* onPhone).split('\n').filter((line) => line.includes('/a/'));
        expect(left.join('\n')).not.toMatch(/marker/);
      }),
    ),
  );
});

const issue = (key: string, fields: Record<string, unknown> = {}) => ({
  id: `id-of-${key}`,
  identifier: key,
  title: `title of ${key}`,
  description: 'marker-description',
  status: 'in_progress',
  status_name: '',
  priority: 'marker-priority',
  assignee_type: 'squad',
  assignee_id: 'one',
  creator_id: 'marker-creator',
  updated_at: '2026-12-26T09:41:00Z',
  ...fields,
});
const isWork = (path: string) => path === '/api/issues';
const page = (...issues: ReadonlyArray<unknown>) => json(200, { issues, total: issues.length });
/** Two squads, and what `work` answers for the issues of one. */
const withWork =
  (work: Reply): Reply =>
  (path, ...rest) =>
    isWork(path) ? work(path, ...rest) : two(path);
const workOf = (copy: ReturnType<typeof copyOf>, id = 'one') =>
  copy.squads.find((squad) => squad.id === id)?.work;
const workRequests = (app: App) =>
  Effect.map(app.asked, (asked) => asked.filter((line) => line.startsWith('/api/issues ')).length);

describe('the recent work of a squad', () => {
  it.effect('is kept with its squad, only what a row shows, and is there on the next start', () =>
    run(
      Effect.gen(function* () {
        //* Given
        let query = '';
        yield* Effect.scoped(
          Effect.gen(function* () {
            const app = yield* opened(
              withWork((_path, _workspace, { urlParams }) => {
                query = UrlParams.toString(urlParams);
                return page(
                  issue('ACM-9'),
                  issue('ACM-7', { status: 'custom_2', status_name: 'Waiting for design' }),
                  { id: 'marker-unreadable' },
                );
              }),
            );
            yield* app.openWork('one');
            // The reply holds every description, which the platform's HTTP cache would keep past sign-out.
            expect(yield* app.asked).toContain('/api/issues no-store');
            // A list loads after it, and tells nothing of it.
            yield* app.squads.refresh;
            yield* settle;
          }),
        );

        //* When
        const stored = yield* onPhone;
        const app = yield* start(() => Effect.never);
        const copy = copyOf(yield* until(app.squads, ({ status }) => status === 'ready'));

        //* Then
        expect(Object.fromEntries(new URLSearchParams(query))).toEqual({
          assignee_filters: 'squad:one',
          sort: 'updated_at',
          direction: 'desc',
          limit: '5',
        });
        const changedAt = Date.UTC(2026, 11, 26, 9, 41);
        expect(workOf(copy)).toEqual({
          issues: [
            {
              key: 'ACM-9',
              title: 'title of ACM-9',
              status: { builtIn: 'in_progress' },
              changedAt,
            },
            {
              key: 'ACM-7',
              title: 'title of ACM-7',
              status: { name: 'Waiting for design' },
              changedAt,
            },
          ],
          unreadable: 1,
        });
        expect(workOf(copy, 'two')).toBeUndefined();
        expect(stored).toMatch(/title of ACM-9/);
        expect(stored).not.toMatch(/marker|id-of/);
      }),
    ),
  );

  it.live('stays when a list that was already on its way arrives after it', () =>
    run(
      Effect.gen(function* () {
        const late = yield* Deferred.make<void>();
        let holds = false;
        const app = yield* start((path) => {
          if (isWork(path)) return page(issue('ACM-9'));
          const reply = two(path);
          return holds ? Effect.as(Deferred.await(late), reply) : reply;
        });
        yield* app.environments.stage(testServerUrl);
        yield* app.environments.commit;
        yield* app.signIn(alice);
        const before = copyOf(yield* until(app.squads, loaded));
        yield* Effect.scoped(
          Effect.gen(function* () {
            yield* app.openWork('one');
            holds = true;
            yield* Effect.forkScoped(app.squads.refresh);
            yield* settle;
            yield* Deferred.succeed(late, undefined);
            yield* settle;
          }),
        );

        const after = copyOf(yield* until(app.squads, loaded));

        expect(after.loadedAt).toBeGreaterThan(before.loadedAt);
        expect(workOf(after)?.issues).toHaveLength(1);
        expect(yield* onPhone).toMatch(/title of ACM-9/);
      }),
    ),
  );

  it.effect('leaves the phone with a squad that leaves the workspace', () =>
    run(
      Effect.gen(function* () {
        let squads = [squad('one'), squad('two')];
        const app = yield* opened((path) => {
          if (isWork(path)) return page(issue('ACM-9'));
          return json(200, rosterOf(path) === undefined ? squads : [lead]);
        });
        yield* app.openWork('one');
        expect(yield* onPhone).toMatch(/title of ACM-9/);

        squads = [squad('two')];
        yield* app.squads.refresh;
        yield* settle;

        expect(yield* onPhone).not.toMatch(/ACM-9/);
      }),
    ),
  );

  it.live.each([
    ['the person signs out', (app: App) => app.session.signOut],
    ['the workspace is no longer listed', (app: App) => app.choice.refresh],
  ] as const)('is gone from the phone once %s, a late reply included', ([, end]) =>
    run(
      Effect.gen(function* () {
        //* Given
        const late = yield* Deferred.make<void>();
        let holds = false;
        let listed = ['a', 'b'];
        const app = yield* start(
          withWork(() => {
            const reply = page(issue('ACM-9'));
            return holds ? Effect.as(Deferred.await(late), reply) : reply;
          }),
          () => listed,
        );
        yield* app.environments.stage(testServerUrl);
        yield* app.environments.commit;
        yield* app.signIn(alice);
        yield* until(app.squads, loaded);
        const now = yield* app.openWork('one');
        const before = yield* onPhone;
        holds = true;
        yield* Effect.map(now, (work) => work?.tryAgain());
        yield* settle;

        //* When
        listed = ['b'];
        yield* end(app as App);
        yield* settle;
        yield* Deferred.succeed(late, undefined);
        yield* settle;

        //* Then
        expect(before).toMatch(/title of ACM-9/);
        expect(yield* onPhone).not.toMatch(/ACM-9/);
      }),
    ),
  );

  it.effect.each([
    [
      'answers with the issues of anyone',
      () => page(issue('ACM-9'), issue('ACM-8', { assignee_type: 'agent', assignee_id: 'lead' })),
    ],
    ['refuses the request', () => json(400, { error: 'invalid sort value' })],
  ] as const)('is said to be unsupported, and none is kept, when the server %s', ([, answer]) =>
    run(
      Effect.gen(function* () {
        const app = yield* opened(withWork(answer));

        const now = yield* app.openWork('one');

        expect((yield* now)?.isUnsupported).toBe(true);
        expect(yield* onPhone).not.toMatch(/ACM-/);
        expect(copyOf(yield* until(app.squads, loaded)).squads).toHaveLength(2);
      }),
    ),
  );

  it.effect('stays as it was when a read of it fails, and says why', () =>
    run(
      Effect.gen(function* () {
        //* Given
        let answer = () => page(issue('ACM-9'));
        const app = yield* opened(withWork(() => answer()));
        const now = yield* app.openWork('one');
        answer = () => json(403, { error: 'no' });

        //* When
        yield* app.squads.refresh;
        yield* app.advance(Duration.seconds(2));

        //* Then
        const failed = yield* now;
        expect(Option.getOrUndefined(failed?.failure ?? Option.none())?.kind).toBe('not-allowed');
        expect(workOf(copyOf(yield* until(app.squads, loaded)))?.issues).toHaveLength(1);
      }),
    ),
  );

  it.effect.each([
    ['is given one', { issue: { assignee_id: 'one' } }, 1],
    ['loses one', { issue: { assignee_id: 'lead' }, prev_assignee_id: 'one' }, 1],
    ['may have lost one', { issue_id: 'some-issue' }, 1],
    ['has no part in it', { issue: { assignee_id: 'two' }, prev_assignee_id: null }, 0],
  ] as const)(
    'is read again after a change of an issue only if the squad %s',
    ([, payload, reads]) =>
      run(
        Effect.gen(function* () {
          const app = yield* opened(withWork(() => page(issue('ACM-9'))));
          yield* app.openWork('one');
          yield* app.advance(Duration.seconds(2));
          yield* app.asked;

          yield* app.event('issue:updated', payload);
          yield* app.advance(Duration.seconds(2));

          expect(yield* workRequests(app)).toBe(reads);
        }),
      ),
  );
});
