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
  Stream,
  SubscriptionRef,
} from 'effect';
import { TestClock } from 'effect/testing';
import { AccountId } from '../client/account';
import type { RequestEnd, RequestName } from '../client/activity';
import { Server, layer as serverLayer } from '../client/server';
import type { NetworkType } from '../client/signals';
import { fakeSignals } from '../client/test-signals';
import { WorkspaceId } from '../client/workspaces';
import { AgentList, type AgentsView } from './agents';
import type { CheckEnd } from './connection-check';
import {
  type ConnectionState,
  ConnectionStatus,
  layer,
  offlineDelay,
  returnLimit,
  type Status,
  type Verdict,
} from './connection-status';
import type { EnvironmentKey } from './environment/record';
import { Session, type SessionView } from './session';
import { WorkspaceChoice, type WorkspaceView } from './workspace';

const account = { id: AccountId.make('alice'), name: 'Alice', email: 'alice@example.test' };
const server = { environment: 'e0' as EnvironmentKey, url: 'https://server.example.test' };
const signedIn: SessionView = {
  status: 'signed-in',
  ...server,
  account,
  kind: Option.some('token'),
  unreadable: false,
};
const refused: SessionView = {
  status: 'signed-out',
  ...server,
  account: Option.some(account),
  connected: true,
};
const signedOut: SessionView = { ...refused, account: Option.none() };

const bob = { ...account, id: AccountId.make('bob') };

/** An account's lists as the phone holds them, loaded at these times; one without a time was never loaded. */
const listsOf = (
  owner: AccountId,
  loadedAt: { readonly workspaces?: number | undefined; readonly agents?: number | undefined },
) => {
  const shared = {
    status: 'ready',
    owner: { environment: server.environment, account: owner, generation: 1, signedIn: true },
    refreshing: false,
    failure: Option.none(),
    behind: true,
    restored: false,
  } as const;
  const workspaces: WorkspaceView = {
    ...shared,
    snapshot: Option.map(Option.fromUndefinedOr(loadedAt.workspaces), (at) => ({
      copy: { workspaces: [], unreadable: 0, loadedAt: at },
      chosen: Option.none(),
    })),
    lost: Option.none(),
  };
  const agents: AgentsView = {
    ...shared,
    workspace: WorkspaceId.make('w0'),
    generation: 1,
    copy: Option.map(Option.fromUndefinedOr(loadedAt.agents), (at) => ({
      agents: [],
      unreadable: 0,
      loadedAt: at,
    })),
  };
  return { workspaces, agents };
};

// Lets every fiber that is ready run, with no time passing.
const settle = Effect.gen(function* () {
  for (let i = 0; i < 50; i++) yield* Effect.yieldNow;
});

/** The status over a phone's network, a server's record and a session that the test moves by hand. */
const start = (session: SessionView = signedIn) =>
  Effect.gen(function* () {
    const signals = yield* fakeSignals;
    const view = yield* SubscriptionRef.make(session);
    const workspaces = yield* SubscriptionRef.make<WorkspaceView>({ status: 'none' });
    const agents = yield* SubscriptionRef.make<AgentsView>({ status: 'none' });
    const services = yield* Layer.build(
      layer.pipe(
        Layer.provideMerge(
          Layer.mergeAll(
            serverLayer(server.url),
            signals.layer,
            // The status reads the view of each of these and nothing else of them.
            Layer.succeed(Session, {
              view: SubscriptionRef.changes(view),
            } as unknown as Session['Service']),
            Layer.succeed(WorkspaceChoice, {
              view: SubscriptionRef.changes(workspaces),
            } as unknown as WorkspaceChoice['Service']),
            Layer.succeed(AgentList, {
              view: SubscriptionRef.changes(agents),
            } as unknown as AgentList['Service']),
          ),
        ),
      ),
    );
    const connection = Context.get(services, ConnectionStatus);
    const servers = Context.get(services, Server);
    const told: Array<Verdict> = [];
    const statuses: Array<Status> = [];
    yield* Effect.forkScoped(
      Stream.runForEach(connection.status, (now) =>
        Effect.sync(() => {
          statuses.push(now);
          if (told.at(-1) !== now.verdict) told.push(now.verdict);
        }),
      ),
    );
    yield* settle;
    const then = <A>(effect: Effect.Effect<A>) => Effect.andThen(effect, settle);
    return {
      connection,
      /** Each different word told since the start, in order. */
      told,
      /** Every status since the start, in order. */
      statuses,
      status: () => statuses.at(-1),
      current: servers.current,
      network: (type: NetworkType) => then(signals.network({ type, online: Option.none() })),
      session: (next: SessionView) => then(SubscriptionRef.set(view, next)),
      holds: (lists: ReturnType<typeof listsOf>) =>
        then(
          Effect.andThen(
            SubscriptionRef.set(workspaces, lists.workspaces),
            SubscriptionRef.set(agents, lists.agents),
          ),
        ),
      changeServer: then(servers.change('https://other.example.test')),
      ends: (end: RequestEnd, name: RequestName = 'load agents') =>
        then(
          Effect.gen(function* () {
            const { activity } = yield* servers.current;
            yield* activity.add({
              _tag: 'Request',
              name,
              at: yield* DateTime.now,
              duration: Duration.zero,
              end,
              tries: [],
            });
          }),
        ),
      pass: (duration: Duration.Duration) => then(TestClock.adjust(duration)),
    };
  });

describe('the connection status', () => {
  it.effect(
    'starts unchecked, and tells no recovery of a connection that works from the start',
    () =>
      Effect.gen(function* () {
        const app = yield* start();
        yield* app.ends('succeeded');
        expect(app.told).toEqual(['not-checked', 'reached']);
      }),
  );

  it.effect.each<{ readonly end: RequestEnd; readonly verdict: Verdict }>([
    { end: 'unreachable', verdict: 'server-unreachable' },
    { end: 'took-too-long', verdict: 'server-problem' },
    { end: 'server-problem', verdict: 'server-problem' },
    { end: 'unreadable', verdict: 'server-problem' },
    { end: 'not-found', verdict: 'reached' },
    { end: 'too-many-requests', verdict: 'reached' },
    { end: 'stopped', verdict: 'not-checked' },
  ])('tells a request that ended as $end as $verdict', ({ end, verdict }) =>
    Effect.gen(function* () {
      const app = yield* start();
      yield* app.ends(end);
      expect(app.status()?.verdict).toBe(verdict);
    }),
  );

  it.effect(
    'clears a problem by any success, tells "connected" once and keeps the last failure',
    () =>
      Effect.gen(function* () {
        const app = yield* start();
        yield* app.ends('unreachable', 'load agents');
        yield* TestClock.adjust('1 minute');
        yield* app.ends('succeeded', 'load workspaces');
        yield* app.connection.toldConnected;
        yield* app.ends('succeeded');

        expect(app.told).toEqual(['not-checked', 'server-unreachable', 'connected', 'reached']);
        expect(app.status()?.lastReached).toEqual(Option.some(yield* DateTime.now));
        expect(Option.map(app.status()?.lastFailure ?? Option.none(), ({ end }) => end)).toEqual(
          Option.some('unreachable'),
        );
      }),
  );

  it.effect('leaves out a check of an address the person is trying', () =>
    Effect.gen(function* () {
      const app = yield* start();
      yield* app.ends('unreachable', 'check server address');
      expect(app.told).toEqual(['not-checked']);
    }),
  );
});

describe('the connection status without a network', () => {
  it.effect('tells the phone offline after the delay, over any problem of the server', () =>
    Effect.gen(function* () {
      const app = yield* start();
      yield* app.ends('server-problem');
      yield* app.network('none');
      yield* app.pass(offlineDelay);
      yield* app.ends('unreachable');
      expect(app.told).toEqual(['not-checked', 'server-problem', 'phone-offline']);
    }),
  );

  it.effect('tells nothing of a change of network shorter than the delay', () =>
    Effect.gen(function* () {
      const app = yield* start();
      yield* app.ends('succeeded');
      yield* app.network('none');
      yield* app.pass(Duration.millis(900));
      yield* app.network('cellular');
      yield* app.pass(returnLimit);
      expect(app.told).toEqual(['not-checked', 'reached']);
    }),
  );

  it.effect('turns to the server once a request fails over the returned network', () =>
    Effect.gen(function* () {
      const app = yield* start();
      yield* app.network('none');
      yield* app.pass(offlineDelay);
      yield* app.network('wifi');
      expect(app.status()?.verdict).toBe('phone-offline');
      yield* app.ends('unreachable');
      expect(app.told).toEqual(['not-checked', 'phone-offline', 'server-unreachable']);
    }),
  );

  it.effect('ends without telling of a connection when no request ends after the return', () =>
    Effect.gen(function* () {
      const app = yield* start();
      yield* app.network('none');
      yield* app.pass(offlineDelay);
      yield* app.network('wifi');
      yield* app.pass(returnLimit);
      expect(app.told).toEqual(['not-checked', 'phone-offline', 'not-checked']);
    }),
  );

  it.effect('never tells of a connection when the network goes again before a request ends', () =>
    Effect.gen(function* () {
      const app = yield* start();
      yield* app.ends('succeeded');
      for (let drop = 0; drop < 10; drop++) {
        yield* app.network('none');
        yield* app.pass(Duration.seconds(3));
        yield* app.network('wifi');
        yield* app.pass(Duration.seconds(3));
      }
      expect(app.told).toEqual(['not-checked', 'reached', 'phone-offline']);
    }),
  );
});

describe('the connection status after a refused sign-in', () => {
  it.effect('tells signed out until the person signs in, then "connected"', () =>
    Effect.gen(function* () {
      const app = yield* start();
      yield* app.ends('signed-out');
      yield* app.session(refused);
      yield* app.ends('succeeded', 'check account');
      yield* app.session(signedIn);
      expect(app.told).toEqual(['not-checked', 'signed-out', 'connected']);
    }),
  );

  it.effect('ends with the account when the person signs out instead', () =>
    Effect.gen(function* () {
      const app = yield* start(refused);
      yield* app.session(signedOut);
      expect(app.status()?.verdict).toBe('not-checked');
    }),
  );

  it.effect('tells no recovery at a first sign-in that failed once', () =>
    Effect.gen(function* () {
      const app = yield* start(signedOut);
      yield* app.ends('unreachable', 'send sign-in code');
      yield* app.ends('succeeded', 'check sign-in code');
      yield* app.session(signedIn);
      expect(app.told).not.toContain('connected');
    }),
  );
});

describe('trying again', () => {
  it.effect('keeps the problem while one request answers and the next fails', () =>
    Effect.gen(function* () {
      const app = yield* start();
      yield* app.ends('server-problem');
      yield* app.connection.tryAgain(
        Effect.gen(function* () {
          yield* app.ends('succeeded');
          expect(app.status()?.retrying).toBe(true);
          yield* app.ends('server-problem');
        }),
      );
      yield* settle;
      expect(app.told).toEqual(['not-checked', 'server-problem']);
      expect(app.status()?.retrying).toBe(false);
    }),
  );

  it.effect.each<{
    readonly ends: ReadonlyArray<RequestEnd>;
    readonly verdict: Verdict;
  }>([
    { ends: ['succeeded'], verdict: 'connected' },
    { ends: ['server-problem', 'succeeded'], verdict: 'connected' },
    { ends: ['succeeded', 'server-problem'], verdict: 'server-problem' },
  ])('tells only $verdict after requests that end together as $ends', ({ ends, verdict }) =>
    Effect.gen(function* () {
      //* Given
      const app = yield* start();
      yield* app.ends('unreachable');
      const { activity } = yield* app.current;

      //* When
      yield* app.connection.tryAgain(
        // The try ends right after its requests, before anything that follows the record has run.
        Effect.flatMap(DateTime.now, (at) =>
          Effect.forEach(ends, (end) =>
            activity.add({
              _tag: 'Request',
              name: 'load agents',
              at,
              duration: Duration.zero,
              end,
              tries: [],
            }),
          ),
        ),
      );
      yield* settle;

      //* Then
      const idle = app.statuses.filter(({ retrying }) => !retrying).map(({ verdict }) => verdict);
      expect(idle).toEqual(['not-checked', 'server-unreachable', verdict]);
    }),
  );

  it.effect('runs once when asked twice, and ends busy when it is interrupted', () =>
    Effect.gen(function* () {
      const app = yield* start();
      let runs = 0;
      const work = Effect.andThen(
        Effect.sync(() => {
          runs += 1;
        }),
        Effect.never,
      );
      const first = yield* Effect.forkChild(app.connection.tryAgain(work));
      yield* settle;
      yield* app.connection.tryAgain(work);
      yield* Fiber.interrupt(first);
      yield* settle;
      expect(runs).toBe(1);
      expect(app.status()?.retrying).toBe(false);
    }),
  );
});

describe('when the server was last reached', () => {
  const nine = 9 * 3_600_000;
  const ten = nine + 3_600_000;

  it.effect.each<{
    readonly held: string;
    readonly lists: { readonly workspaces?: number; readonly agents?: number };
    readonly at: number | undefined;
  }>([
    { held: 'the workspaces alone', lists: { workspaces: nine }, at: nine },
    { held: 'the agents alone', lists: { agents: nine }, at: nine },
    { held: 'both, the workspaces newer', lists: { workspaces: ten, agents: nine }, at: ten },
    { held: 'both, the agents newer', lists: { workspaces: nine, agents: ten }, at: ten },
    { held: 'neither', lists: {}, at: undefined },
  ])('is taken from the lists the phone holds with $held, until a request succeeds', (given) =>
    Effect.gen(function* () {
      //* Given
      const app = yield* start();
      yield* app.pass(Duration.millis(ten + 60_000));

      //* When
      yield* app.holds(listsOf(account.id, given.lists));
      yield* app.ends('unreachable');

      //* Then
      expect(app.status()?.lastReached).toEqual(
        Option.map(Option.fromUndefinedOr(given.at), DateTime.makeUnsafe),
      );
      yield* app.ends('succeeded');
      expect(app.status()?.lastReached).toEqual(Option.some(yield* DateTime.now));
    }),
  );

  it.effect('is the last request that succeeded, even with a list dated later', () =>
    Effect.gen(function* () {
      const app = yield* start();
      yield* app.ends('succeeded');
      const reached = yield* DateTime.now;
      yield* app.holds(listsOf(account.id, { workspaces: ten }));
      yield* app.ends('unreachable');
      expect(app.status()?.lastReached).toEqual(Option.some(reached));
    }),
  );

  it.effect('is told to nobody once the person signs out', () =>
    Effect.gen(function* () {
      //* Given
      const app = yield* start();
      yield* app.holds(listsOf(account.id, { workspaces: nine, agents: nine }));
      yield* app.ends('succeeded');

      //* When
      yield* app.session(signedOut);

      //* Then
      expect(app.status()?.lastReached).toEqual(Option.none());
    }),
  );

  it.effect('takes nothing from a list of another account', () =>
    Effect.gen(function* () {
      const app = yield* start({ ...signedIn, account: bob } as SessionView);
      yield* app.holds(listsOf(account.id, { workspaces: nine, agents: nine }));
      expect(app.status()?.lastReached).toEqual(Option.none());
      yield* app.holds(listsOf(bob.id, { workspaces: ten }));
      expect(app.status()?.lastReached).toEqual(Option.some(DateTime.makeUnsafe(ten)));
    }),
  );
});

describe('the state to tell', () => {
  it.effect('never says connected of a sign-in the phone cannot read, until it can', () =>
    Effect.gen(function* () {
      const app = yield* start({ ...signedIn, unreadable: true });
      yield* app.ends('unreachable');
      yield* app.ends('succeeded');
      expect(app.status()).toMatchObject({ verdict: 'reached', state: 'sign-in-not-checked' });

      yield* app.session(signedIn);
      expect(app.status()?.state).toBe('connected');
    }),
  );

  it.effect.each<{ readonly end: RequestEnd; readonly state: ConnectionState }>([
    { end: 'server-problem', state: 'checking' },
    { end: 'succeeded', state: 'connected' },
  ])('is $state while a check runs after a request that ended as $end', ({ end, state }) =>
    Effect.gen(function* () {
      const app = yield* start();
      yield* app.ends(end);
      const before = app.status()?.settled;
      yield* Effect.forkScoped(app.connection.check(() => Effect.never));
      yield* settle;
      expect(app.status()).toMatchObject({ state, settled: before });
    }),
  );
});

describe('another server', () => {
  it.effect('starts unchecked, with nothing of the one before it', () =>
    Effect.gen(function* () {
      const app = yield* start();
      yield* app.ends('succeeded');
      yield* app.ends('unreachable');
      yield* app.changeServer;
      expect(app.status()).toEqual({
        verdict: 'not-checked',
        state: 'not-checked',
        settled: 'not-checked',
        cause: Option.none(),
        lastReached: Option.none(),
        lastFailure: Option.none(),
        retrying: false,
        checking: Option.none(),
        lastCheck: Option.none(),
        reported: Option.none(),
      });

      yield* app.ends('unreachable');
      expect(app.status()?.verdict).toBe('server-unreachable');
    }),
  );
});

describe('a check', () => {
  const identify = {
    step: 'identify',
    root: { scheme: 'https', host: 'multica.test' },
  } as const;
  const failed: CheckEnd = {
    _tag: 'Failed',
    problem: { ...identify, reason: 'not-ready' },
  };

  it.effect('is told while it runs, and its result and the word that follows are one change', () =>
    Effect.gen(function* () {
      //* Given
      const app = yield* start();
      yield* app.ends('succeeded');
      const gate = yield* Deferred.make<void>();

      //* When
      const check = yield* Effect.forkChild(
        app.connection.check(({ activity }, tell) =>
          Effect.gen(function* () {
            yield* tell({ _tag: 'At', ...identify });
            yield* Deferred.await(gate);
            yield* activity.countFinding('server-problem');
            return failed;
          }),
        ),
      );
      yield* settle;

      //* Then
      expect(app.status()).toMatchObject({
        verdict: 'reached',
        retrying: true,
        checking: Option.some({ _tag: 'At', ...identify }),
      });
      const before = app.statuses.length;
      yield* Deferred.succeed(gate, undefined);
      expect(yield* Fiber.join(check)).toEqual(Option.some(failed));
      yield* settle;
      expect(app.statuses.slice(before)).toHaveLength(1);
      expect(app.status()).toMatchObject({
        verdict: 'server-problem',
        retrying: false,
        checking: Option.none(),
      });
      expect(Option.map(app.status()?.lastCheck ?? Option.none(), ({ end }) => end)).toEqual(
        Option.some(failed),
      );
    }),
  );

  it.effect('is refused while a try runs and with no account', () =>
    Effect.gen(function* () {
      //* Given
      const app = yield* start();
      let runs = 0;
      const run = () =>
        Effect.sync(() => {
          runs += 1;
          return failed;
        });
      yield* Effect.forkScoped(app.connection.tryAgain(Effect.never));
      yield* settle;

      //* When
      const busy = yield* app.connection.check(run);
      const other = yield* start(signedOut);
      const noAccount = yield* other.connection.check(run);

      //* Then
      expect([busy, noAccount, runs]).toEqual([Option.none(), Option.none(), 0]);
    }),
  );

  it.effect.each<{
    readonly after: string;
    readonly ends: ReadonlyArray<RequestEnd>;
    readonly kept: boolean;
  }>([
    { after: 'nothing newer', ends: [], kept: true },
    { after: 'a request that failed the same way', ends: ['server-problem'], kept: true },
    { after: 'a request that failed another way', ends: ['took-too-long'], kept: false },
    {
      after: 'the server answered in between',
      ends: ['succeeded', 'server-problem'],
      kept: false,
    },
  ])('that failed is the cause of the problem: $kept after $after', ({ ends, kept }) =>
    Effect.gen(function* () {
      const app = yield* start();
      yield* app.connection.check(({ activity }) =>
        Effect.as(activity.countFinding('server-problem'), failed),
      );
      for (const end of ends) yield* app.ends(end);
      expect(app.status()?.cause).toEqual(
        Option.some({
          end: ends.at(-1) ?? 'server-problem',
          check: kept ? Option.some(failed) : Option.none(),
        }),
      );
    }),
  );

  it.effect('that failed for want of a network is no cause of the earlier problem', () =>
    Effect.gen(function* () {
      const app = yield* start();
      yield* app.ends('server-problem');
      yield* app.network('none');
      yield* app.pass(offlineDelay);
      yield* app.connection.check(({ activity }) =>
        Effect.as(activity.countFinding('unreachable'), failed),
      );
      yield* app.network('wifi');
      expect(app.status()).toMatchObject({
        verdict: 'server-problem',
        cause: Option.some({ end: 'server-problem', check: Option.none() }),
      });
    }),
  );

  const changes: ReadonlyArray<
    readonly [string, (app: Effect.Success<ReturnType<typeof start>>) => Effect.Effect<void>]
  > = [
    ['the server changes', (app) => app.changeServer],
    ['the person signs out', (app) => app.session(signedOut)],
    [
      'another account signs in',
      (app) =>
        app.session({
          ...signedIn,
          account: { ...account, id: AccountId.make('bob') },
        } as SessionView),
    ],
  ];
  it.effect.each(changes)('says nothing of itself once %s, before or after it ends', ([, change]) =>
    Effect.gen(function* () {
      //* Given
      const app = yield* start();
      yield* app.connection.check(() => Effect.succeed(failed));
      yield* settle;
      expect(app.status()?.lastCheck).not.toEqual(Option.none());
      const gate = yield* Deferred.make<void>();
      const late = yield* Effect.forkChild(
        app.connection.check(() => Effect.as(Deferred.await(gate), failed)),
      );
      yield* settle;

      //* When
      yield* change(app);

      //* Then
      const nothing = {
        checking: Option.none(),
        lastCheck: Option.none(),
        reported: Option.none(),
      };
      expect(app.status()).toMatchObject(nothing);
      yield* Deferred.succeed(gate, undefined);
      yield* Fiber.join(late);
      yield* settle;
      expect(app.status()).toMatchObject({ ...nothing, retrying: false });
    }),
  );
});
