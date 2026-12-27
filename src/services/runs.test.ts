/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import {
  Deferred,
  type Duration,
  Effect,
  Layer,
  Option,
  PubSub,
  Schema,
  Scope,
  Stream,
  SubscriptionRef,
} from 'effect';
import { UrlParams } from 'effect/http';
import { TestClock } from 'effect/testing';
import { AccountId } from '../client/account';
import { AgentId } from '../client/agents';
import { type Acceptance, LiveConnection, type LiveState } from '../client/live';
import { Run } from '../client/runs';
import { fakeSignals } from '../client/test-signals';
import { type Answer, clientLayer, fixedCredential, json } from '../client/test-transport';
import { WorkspaceId } from '../client/workspaces';
import { AgentList, type AgentsView } from './agents';
import type { EnvironmentKey } from './environment/record';
import { type LiveEvent, LiveEvents } from './live-events';
import { endedRuns, openRuns, type RecentRuns } from './runs';
import { type Place, placeKey } from './workspace-list';

const place: Place = {
  owner: {
    environment: 'server' as EnvironmentKey,
    account: AccountId.make('me'),
    generation: 0,
    signedIn: true,
  },
  workspace: WorkspaceId.make('a'),
  generation: 0,
};
const shownAt = (of: Place): AgentsView => ({
  status: 'ready',
  ...of,
  copy: Option.none(),
  refreshing: false,
  failure: Option.none(),
  behind: false,
  restored: false,
});

/** The run created `number` minutes after ten, as the server sends it, ended a minute later. */
const run = (number: number, fields: Record<string, unknown> = {}) => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 25, 10, minute)).toISOString();
  return {
    id: `run-${number}`,
    status: 'completed',
    created_at: at(number),
    started_at: at(number),
    completed_at: at(number + 1),
    ...fields,
  };
};
const runs = (from: number, to: number) =>
  Array.from({ length: from - to + 1 }, (_, index) => run(from - index));

const reply = (entries: ReadonlyArray<unknown>, next?: string) => {
  const answered = json(200, entries);
  if (next !== undefined) answered.headers.set('X-Agent-Tasks-Next-Cursor', next);
  return answered;
};

const cursorOf = ({ urlParams }: Parameters<Answer>[0]) =>
  new URLSearchParams(UrlParams.toString(urlParams)).get('before');

/** Lets what has started go as far as it can. Many short turns and not one long wait, which a busy machine can use up. */
const settle = Effect.promise(async () => {
  for (let turn = 0; turn < 40; turn += 1) await new Promise((resolve) => setTimeout(resolve, 1));
});

/** An agent's recent work over a server that answers as `answer` says, with the place, the events and the clock moved by hand. */
const start = (answer: Answer, live = Option.none<LiveState>()) =>
  Effect.gen(function* () {
    const asked: Array<string> = [];
    const agents = yield* SubscriptionRef.make<AgentsView>(shownAt(place));
    const events = yield* SubscriptionRef.make<Option.Option<LiveEvent>>(Option.none());
    const acceptances = yield* PubSub.unbounded<Acceptance>();
    const signals = yield* fakeSignals;
    const services = yield* Layer.build(
      Layer.mergeAll(
        clientLayer(
          (request) => {
            const { pathname } = new URL(request.url);
            asked.push(`${pathname}?${UrlParams.toString(request.urlParams)}`);
            return answer(request);
          },
          { credential: fixedCredential('mul_me') },
        ),
        signals.layer,
        // These members of each are all that the runs use.
        Layer.succeed(AgentList, {
          view: SubscriptionRef.changes(agents),
        } as unknown as AgentList['Service']),
        Layer.succeed(LiveConnection, {
          reconnectNow: Effect.void,
          changes: Stream.make(live),
        } as unknown as LiveConnection['Service']),
        Layer.succeed(LiveEvents, {
          events: () =>
            Stream.flatMap(SubscriptionRef.changes(events), (event) =>
              Option.match(event, {
                onNone: () => Stream.empty,
                onSome: (sent) => Stream.make(sent),
              }),
            ),
          accepted: Stream.fromPubSub(acceptances),
          resumed: Stream.never,
        }),
      ),
    );
    const open = (agent: string) =>
      Effect.gen(function* () {
        const scope = yield* Scope.make();
        const view = yield* SubscriptionRef.make<RecentRuns | undefined>(undefined);
        const shown = yield* openRuns({
          place: placeKey(place),
          workspace: place.workspace,
          agent: AgentId.make(agent),
        }).pipe(Effect.provide(services), Scope.provide(scope));
        yield* Effect.forkIn(
          Stream.runForEach(shown, (now) => SubscriptionRef.set(view, now)),
          scope,
        );
        yield* settle;
        return {
          close: Scope.close(scope, { _tag: 'Success', value: undefined } as never),
          now: Effect.map(SubscriptionRef.get(view), (now) => {
            if (now === undefined) throw new Error('nothing is shown yet');
            return now;
          }),
        };
      });
    return {
      asked,
      open,
      show: (of: Place) => Effect.andThen(SubscriptionRef.set(agents, shownAt(of)), settle),
      event: (type: string, agent?: string) =>
        SubscriptionRef.set(
          events,
          Option.some({ type, frame: agent === undefined ? {} : { payload: { agent_id: agent } } }),
        ).pipe(Effect.andThen(settle)),
      /** The server accepts the live connection. */
      accept: Effect.andThen(PubSub.publish(acceptances, { afterGap: false }), settle),
      advance: (duration: Duration.Input) => Effect.andThen(TestClock.adjust(duration), settle),
    };
  });
const idsOf = (shown: RecentRuns) =>
  Option.getOrElse(shown.runs, () => []).map(({ id }) => id.replace('run-', ''));

describe('the recent work of an agent', () => {
  it.effect('shows the last three that ended, then ten more, and asks only for what it lacks', () =>
    Effect.gen(function* () {
      //* Given
      const app = yield* start((request) => {
        const before = cursorOf(request);
        if (before === null) return reply([run(90, { status: 'running' }), ...runs(59, 55)], 'one');
        return before === 'one' ? reply(runs(54, 50), 'two') : reply(runs(49, 47));
      });
      const page = yield* app.open('builder');
      const first = yield* page.now;

      //* When
      first.showMore();
      yield* settle;
      const waiting = yield* page.now;
      yield* app.advance('2 seconds');
      const more = yield* page.now;

      //* Then
      expect(idsOf(first)).toEqual(['59', '58', '57']);
      expect(first.hasMore).toBe(true);
      expect([waiting.loading, waiting.wantsMore, idsOf(waiting).length]).toEqual([true, true, 5]);
      expect(idsOf(more)).toEqual(runs(59, 47).map(({ id }) => id.replace('run-', '')));
      expect(more.hasMore).toBe(false);
      const path = '/api/agents/builder/tasks';
      expect(app.asked).toEqual([
        `${path}?limit=20`,
        `${path}?limit=20`,
        `${path}?limit=100&before=one`,
        `${path}?limit=100&before=two`,
      ]);
    }).pipe(Effect.scoped),
  );

  it.effect(
    'reads on past runs that wait until it has some that ended, and stops at a cursor given twice',
    () =>
      Effect.gen(function* () {
        const app = yield* start((request) =>
          cursorOf(request) !== null
            ? reply([run(1)], 'same')
            : reply([run(9, { status: 'queued' }), run(8, { status: 'running' })], 'same'),
        );
        const page = yield* app.open('builder');
        expect(idsOf(yield* page.now)).toEqual(['1']);
        expect((yield* page.now).hasMore).toBe(false);
        expect(app.asked).toHaveLength(2);
      }).pipe(Effect.scoped),
  );

  it.effect('of a page that closed is no longer read, and a late reply reaches no other page', () =>
    Effect.gen(function* () {
      //* Given
      const late = yield* Deferred.make<void>();
      let stopped = 0;
      const app = yield* start(({ url }) =>
        url.includes('/builder/')
          ? Effect.as(Deferred.await(late), reply([run(1)])).pipe(
              Effect.onInterrupt(() =>
                Effect.sync(() => {
                  stopped += 1;
                }),
              ),
            )
          : reply([run(2)]),
      );
      const builder = yield* app.open('builder');

      //* When
      yield* builder.close;
      const critic = yield* app.open('critic');
      yield* Deferred.succeed(late, undefined);
      yield* settle;

      //* Then
      expect(stopped).toBe(1);
      expect(idsOf(yield* critic.now)).toEqual(['2']);
      expect((yield* builder.now).runs).toEqual(Option.none());
    }).pipe(Effect.scoped),
  );

  it.effect.each([
    ['task:completed', 'builder', 2],
    ['task:failed', 'builder', 2],
    ['task:cancelled', 'builder', 2],
    ['task:completed', undefined, 2],
    ['task:completed', 'critic', 1],
    ['task:running', 'builder', 1],
  ] as const)('after %s of %s has been asked for %d times', ([type, agent, times]) =>
    Effect.gen(function* () {
      const app = yield* start(() => reply([run(1)]));
      yield* app.open('builder');
      yield* app.event(type, agent);
      yield* app.advance('5 seconds');
      expect(app.asked).toHaveLength(times);
    }).pipe(Effect.scoped),
  );

  it.effect('has a run that ended before the live connection was accepted, with no event', () =>
    Effect.gen(function* () {
      //* Given
      let ended = runs(1, 1);
      const app = yield* start(() => reply(ended));
      const page = yield* app.open('builder');
      const before = idsOf(yield* page.now);
      ended = runs(2, 1);

      //* When
      yield* app.accept;
      yield* app.advance('1 minute');

      //* Then
      expect(before).toEqual(['1']);
      expect(idsOf(yield* page.now)).toEqual(['2', '1']);
      expect(app.asked).toHaveLength(2);
    }).pipe(Effect.scoped),
  );

  it.effect('keeps what it shows when a reload fails, and loads again when asked', () =>
    Effect.gen(function* () {
      //* Given
      let status = 200;
      const app = yield* start(() => (status === 200 ? reply([run(1)]) : json(status, {})));
      const page = yield* app.open('builder');
      status = 400;
      yield* app.advance('2 seconds');
      yield* app.event('task:completed', 'builder');
      yield* app.advance('2 seconds');
      const failed = yield* page.now;

      //* When
      status = 200;
      failed.tryAgain();
      yield* app.advance('2 seconds');

      //* Then
      expect(Option.isSome(failed.failure)).toBe(true);
      expect(idsOf(failed)).toEqual(['1']);
      expect((yield* page.now).failure).toEqual(Option.none());
    }).pipe(Effect.scoped),
  );

  it.effect('loads by itself after a failure while live updates run', () =>
    Effect.gen(function* () {
      let status = 500;
      const app = yield* start(
        () => (status === 200 ? reply([run(1)]) : json(status, {})),
        Option.some({ state: 'running' } as LiveState),
      );
      const page = yield* app.open('builder');
      yield* app.advance('5 seconds');
      const failed = yield* page.now;
      status = 200;
      yield* app.advance('2 minutes');
      expect(Option.isSome(failed.failure)).toBe(true);
      expect(idsOf(yield* page.now)).toEqual(['1']);
    }).pipe(Effect.scoped),
  );

  it.effect('sends nothing before the time a refusal states, and says so after a tap', () =>
    Effect.gen(function* () {
      //* Given
      let held = true;
      const app = yield* start(() => {
        if (!held) return reply([run(1)]);
        const refused = json(429, {});
        refused.headers.set('retry-after', '60');
        return refused;
      });
      const page = yield* app.open('builder');

      //* When
      held = false;
      (yield* page.now).tryAgain();
      yield* app.advance('5 seconds');
      const waiting = yield* page.now;
      const sent = app.asked.length;
      yield* app.event('task:completed', 'builder');
      yield* app.advance('2 minutes');

      //* Then
      expect(sent).toBe(1);
      expect(Option.isSome(waiting.heldUntil)).toBe(true);
      expect(idsOf(yield* page.now)).toEqual(['1']);
      expect((yield* page.now).heldUntil).toEqual(Option.none());
    }).pipe(Effect.scoped),
  );

  it.effect('sends nothing for a place no longer shown, or one signed out, until it can', () =>
    Effect.gen(function* () {
      const app = yield* start(() => reply([run(1)]));
      yield* app.show({ ...place, owner: { ...place.owner, signedIn: false } });
      const page = yield* app.open('builder');
      expect((yield* page.now).loading).toBe(false);

      yield* app.show({ ...place, workspace: WorkspaceId.make('b') });
      yield* app.event('task:completed', 'builder');
      yield* app.advance('5 seconds');
      expect(app.asked).toEqual([]);

      yield* app.show(place);
      yield* app.advance('2 seconds');
      expect(idsOf(yield* page.now)).toEqual(['1']);
    }).pipe(Effect.scoped),
  );
});

describe('the runs that ended', () => {
  const decode = Schema.decodeUnknownSync(Run);

  it('are each there once, the last to end first, with nothing of the server’s own error', () => {
    const entries = [
      run(3, { status: 'queued', completed_at: null }),
      run(2),
      run(1, {
        status: 'failed',
        completed_at: '2026-12-25T11:00:00Z',
        failure_reason: 'timeout',
        error: 'raw marker',
        result: { output: 'raw marker' },
      }),
      run(2),
      run(4, { status: 'paused' }),
      run(0, { status: 'cancelled', started_at: null }),
    ].map((entry) => decode(entry));
    const ended = endedRuns([...entries, { _tag: 'UnreadableItem' }]);
    expect(ended.map(({ id, outcome, took }) => [id, outcome, took])).toEqual([
      ['run-1', 'failed', 59 * 60_000],
      ['run-2', 'completed', 60_000],
      ['run-0', 'cancelled', undefined],
    ]);
    expect(JSON.stringify(entries)).not.toContain('marker');
  });
});
