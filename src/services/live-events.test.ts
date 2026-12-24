/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Context, Duration, Effect, Layer, Stream } from 'effect';
import { TestClock } from 'effect/testing';
import { LiveConnection } from '../client/live';
import { parameters } from '../client/parameters';
import { noSignals } from '../client/test-signals';
import { fakeSockets } from '../client/test-socket';
import { clientLayer, json } from '../client/test-transport';
import { ClientIdentity } from '../client/transport';
import { WorkspaceId } from '../client/workspaces';
import { LiveEvents, layer } from './live-events';

const settle = Effect.gen(function* () {
  for (let i = 0; i < 50; i++) yield* Effect.yieldNow;
});

describe('live events', () => {
  it.effect('reach a subscriber for another kind, with the reconnect signal, and no other', () =>
    Effect.gen(function* () {
      //* Given
      const sockets = fakeSockets();
      const services = yield* Layer.build(
        layer.pipe(
          Layer.provide(clientLayer(() => json(200, []))),
          Layer.provide(sockets.layer),
          Layer.provide(noSignals),
          Layer.provide(Layer.succeed(ClientIdentity, { version: '1.2.3', os: 'android' })),
        ),
      );
      const live = Context.get(services, LiveEvents);
      const seen = { agents: [] as Array<unknown>, notes: [] as Array<unknown>, resumed: 0 };
      yield* Effect.forkScoped(
        Stream.runForEach(live.events('agent'), ({ type }) =>
          Effect.sync(() => seen.agents.push(type)),
        ),
      );
      // Made up: no feature of the app and no event of the server has this kind.
      yield* Effect.forkScoped(
        Stream.runForEach(live.events('note'), ({ frame }) =>
          Effect.sync(() => seen.notes.push(frame)),
        ),
      );
      yield* Effect.forkScoped(
        Stream.runForEach(live.resumed, () =>
          Effect.sync(() => {
            seen.resumed += 1;
          }),
        ),
      );
      const accept = Effect.gen(function* () {
        sockets.last().open();
        yield* settle;
        sockets.last().receive({ type: 'auth_ack' });
        yield* settle;
      });

      //* When
      yield* Context.get(services, LiveConnection).open(WorkspaceId.make('ws-1'));
      yield* settle;
      yield* accept;
      const note = { type: 'note:pinned', payload: { id: 7 } };
      for (const frame of [note, { type: 'agent:status' }, { type: 'notebook:opened' }, { id: 1 }])
        sockets.last().receive(frame);
      yield* settle;
      const beforeDrop = seen.resumed;
      sockets.last().drop();
      yield* settle;
      yield* TestClock.adjust(Duration.times(parameters.backoff.first, 2));
      yield* settle;
      yield* accept;

      //* Then
      expect(seen.notes).toEqual([note]);
      expect(seen.agents).toEqual(['agent:status']);
      expect([beforeDrop, seen.resumed]).toEqual([0, 1]);
    }).pipe(Effect.scoped),
  );
});
