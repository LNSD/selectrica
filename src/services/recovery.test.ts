/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Context, Deferred, Effect, Fiber, Layer, Option, Stream, SubscriptionRef } from 'effect';
import { AccountId } from '../client/account';
import { LiveConnection } from '../client/live';
import { layer as serverLayer } from '../client/server';
import { fakeSignals } from '../client/test-signals';
import { AgentList } from './agents';
import { AutopilotAllowance, AutopilotList } from './autopilots';
import { ChatList } from './chats';
import { ComputerList } from './computers';
import { layer as statusLayer } from './connection-status';
import type { EnvironmentKey } from './environment/record';
import { MemberList } from './members';
import { layer, Recovery } from './recovery';
import { Session, type SessionView } from './session';
import { SkillList } from './skills';
import { SquadList } from './squads';
import { TaskList } from './tasks';
import { WeekList } from './week';
import { WorkspaceChoice } from './workspace';

const signedIn: Extract<SessionView, { status: 'signed-in' }> = {
  status: 'signed-in',
  environment: 'e0' as EnvironmentKey,
  url: 'https://server.example.test',
  account: { id: AccountId.make('alice'), name: 'Alice', email: 'alice@example.test' },
  kind: Option.some('token'),
  unreadable: false,
};

/** Recovery over lists and live updates that only note what they are asked; the agents load until `loaded`. */
const start = Effect.gen(function* () {
  const signals = yield* fakeSignals;
  const session = yield* SubscriptionRef.make<SessionView>(signedIn);
  const loaded = yield* Deferred.make<void>();
  const asked: Array<string> = [];
  const note = (what: string) => Effect.sync(() => void asked.push(what));
  const services = yield* Layer.build(
    layer.pipe(
      Layer.provide(statusLayer),
      Layer.provide(
        Layer.mergeAll(
          serverLayer(signedIn.url),
          signals.layer,
          // Recovery and the status use these members of each, and nothing else of them.
          Layer.succeed(Session, {
            view: SubscriptionRef.changes(session),
          } as unknown as Session['Service']),
          Layer.succeed(LiveConnection, {
            reconnectNow: note('live updates'),
            changes: Stream.never,
          } as unknown as LiveConnection['Service']),
          Layer.succeed(WorkspaceChoice, {
            view: Stream.never,
            refresh: Effect.as(note('workspaces'), Option.none()),
          } as unknown as WorkspaceChoice['Service']),
          Layer.succeed(AgentList, {
            view: Stream.never,
            refresh: note('agents').pipe(
              Effect.andThen(Deferred.await(loaded)),
              Effect.as(Option.none()),
            ),
          } as unknown as AgentList['Service']),
          Layer.succeed(ComputerList, {
            view: Stream.never,
            refresh: Effect.as(note('computers'), Option.none()),
          }),
          Layer.succeed(SkillList, {
            view: Stream.never,
            refresh: Effect.as(note('skills'), Option.none()),
          }),
          Layer.succeed(TaskList, {
            view: Stream.never,
            refresh: Effect.as(note('tasks'), Option.none()),
          }),
          Layer.succeed(WeekList, {
            view: Stream.never,
            refresh: Effect.as(note('week'), Option.none()),
          }),
          Layer.succeed(MemberList, {
            view: Stream.never,
            refresh: Effect.as(note('members'), Option.none()),
          }),
          Layer.succeed(AutopilotList, {
            view: Stream.never,
            refresh: Effect.as(note('autopilots'), Option.none()),
          }),
          Layer.succeed(AutopilotAllowance, {
            view: Stream.never,
            refresh: Effect.as(note('allowance'), Option.none()),
          }),
          Layer.succeed(ChatList, {
            view: Stream.never,
            refresh: Effect.as(note('chats'), Option.none()),
            add: () => Effect.void,
            markRead: () => Effect.succeed(true),
            change: () => Effect.void,
            drop: () => Effect.void,
          }),
          Layer.succeed(SquadList, {
            view: Stream.never,
            refresh: Effect.as(note('squads'), Option.none()),
            opened: Effect.succeedNone,
            amend: () => Effect.void,
          }),
        ),
      ),
    ),
  );
  return { recover: Context.get(services, Recovery).recover, loaded, asked };
});

const everything = [
  'agents',
  'allowance',
  'autopilots',
  'chats',
  'computers',
  'live updates',
  'members',
  'skills',
  'squads',
  'tasks',
  'week',
  'workspaces',
];

describe('a recovery', () => {
  it.effect('reconnects and loads every list once, however often it is asked while it runs', () =>
    Effect.gen(function* () {
      //* Given
      const { recover, loaded, asked } = yield* start;
      const first = yield* Effect.forkChild(recover);
      for (let i = 0; i < 50; i++) yield* Effect.yieldNow;

      //* When
      yield* recover;
      yield* recover;

      //* Then
      expect(asked.toSorted()).toEqual(everything);
      yield* Deferred.succeed(loaded, undefined);
      yield* Fiber.join(first);
      yield* recover;
      expect(asked.toSorted()).toEqual([...everything, ...everything].toSorted());
    }),
  );
});
