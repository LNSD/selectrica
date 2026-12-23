import { describe, expect, it } from '@effect/vitest';
import { Duration, Effect, Fiber, Option, Result, Stream } from 'effect';
import { TestClock } from 'effect/testing';
import { capabilityNames } from '../../client/capabilities';
import { Server } from '../../client/server';
import { type Answer, clientLayer, json, transportFailure } from '../../client/test-transport';
import { parseAddress } from './address';
import { check, setupLimit } from './check';

const root = Result.getOrThrow(parseAddress('https://multica.test'));

// Everything a check of a ready server emits, when `GET /api/config` answers with `config`.
const checking = (config: Record<string, unknown>) =>
  Stream.runCollect(check(root)).pipe(
    Effect.provide(
      clientLayer((request) =>
        json(200, request.url.endsWith('/readyz') ? { status: 'ok' } : config),
      ),
    ),
  );

/** Runs a check for as long as given, stops it if it still runs, and gives the record it left. */
const recordOf = (answer: Answer, stopAfter: Duration.Duration = setupLimit) =>
  Effect.gen(function* () {
    const running = yield* Effect.forkChild(Stream.runDrain(check(root)));
    yield* TestClock.adjust(stopAfter);
    yield* Fiber.interrupt(running);
    const { activity } = yield* (yield* Server).current;
    return { entries: yield* activity.entries, lastSuccess: yield* activity.lastSuccess };
  }).pipe(Effect.provide(clientLayer(answer)));

const config = () => json(200, { issue_blockers_supported: true });

describe('the setup check', () => {
  it.effect('reaches the server, then secures the connection, then identifies it', () =>
    Effect.gen(function* () {
      //* When
      const progress = yield* checking({ issue_blockers_supported: true });

      //* Then
      expect(progress).toEqual([
        { _tag: 'At', step: 'reach' },
        { _tag: 'At', step: 'secure' },
        { _tag: 'At', step: 'identify' },
        { _tag: 'Passed', checked: { root, version: Option.none() } },
      ]);
    }),
  );

  it.effect.each(
    capabilityNames.flatMap((name) => [[name, true] as const, [name, false] as const]),
  )('identifies a server that declares only %s as %s', ([name, declared]) =>
    Effect.gen(function* () {
      //* When
      const progress = yield* checking({ [name]: declared });

      //* Then
      expect(progress.at(-1)).toMatchObject({ _tag: 'Passed' });
    }),
  );

  it.effect('refuses a server that reports a version but declares no flag', () =>
    Effect.gen(function* () {
      //* When
      const progress = yield* checking({ server_version: '0.17.0' });

      //* Then
      expect(progress.at(-1)).toEqual({
        _tag: 'Failed',
        problem: { step: 'identify', reason: 'not-multica' },
      });
    }),
  );
});

describe('the record of a server check', () => {
  it.effect(
    'holds the check and its requests, without the address or a success of the current server',
    () =>
      Effect.gen(function* () {
        //* When
        const { entries, lastSuccess } = yield* recordOf((request) =>
          request.url.endsWith('/readyz') ? json(200, { status: 'ok' }) : config(),
        );

        //* Then
        expect(entries).toMatchObject([
          { _tag: 'ServerCheck', step: 'identify', end: 'passed' },
          { name: 'check server readiness', end: 'succeeded' },
          { name: 'check server address', end: 'succeeded' },
        ]);
        expect(JSON.stringify(entries)).not.toContain(root.host);
        expect(lastSuccess).toEqual(Option.none());
      }),
  );

  it.effect('holds the step, the reason and the refused request when the server is not ready', () =>
    Effect.gen(function* () {
      //* Given
      const ids: Array<string | undefined> = [];

      //* When
      const { entries } = yield* recordOf((request) => {
        ids.push(request.headers['x-request-id']);
        return request.url.endsWith('/readyz') ? json(503, { status: 'starting' }) : config();
      });

      //* Then
      expect(entries.slice(0, 2)).toMatchObject([
        { _tag: 'ServerCheck', step: 'identify', end: 'not-ready' },
        {
          name: 'check server readiness',
          tries: [{ end: 'server-problem', status: Option.some(503), requestId: ids[1] }],
        },
      ]);
    }),
  );

  it.effect.each([401, 403])('ends at once when a %i has a body that never finishes', (status) =>
    Effect.gen(function* () {
      //* Given
      const stalled = () => new Response(new ReadableStream({ start: () => {} }), { status });

      //* When
      const { entries } = yield* recordOf(stalled);

      //* Then
      expect(entries).toMatchObject([
        { _tag: 'ServerCheck', step: 'identify', end: 'not-multica', duration: Duration.zero },
        { name: 'check server address', tries: [{ status: Option.some(status) }] },
      ]);
    }),
  );

  it.effect('says the server was unreachable, with no status, when nothing answers', () =>
    Effect.gen(function* () {
      //* When
      const { entries } = yield* recordOf(transportFailure);

      //* Then
      expect(entries).toMatchObject([
        { _tag: 'ServerCheck', step: 'reach', end: 'unreachable' },
        {
          name: 'check server address',
          end: 'unreachable',
          tries: [{ end: 'unreachable', status: Option.none() }],
        },
      ]);
    }),
  );

  it.effect('says it timed out, with its duration, when the server never answers', () =>
    Effect.gen(function* () {
      //* When
      const { entries } = yield* recordOf(() => Effect.never);

      //* Then
      expect(entries[0]).toMatchObject({
        _tag: 'ServerCheck',
        step: 'reach',
        end: 'timed-out',
        duration: setupLimit,
      });
    }),
  );

  it.effect('says it was cancelled when the person stops it', () =>
    Effect.gen(function* () {
      //* When
      const { entries } = yield* recordOf(() => Effect.never, Duration.seconds(2));

      //* Then
      expect(entries[0]).toMatchObject({
        _tag: 'ServerCheck',
        step: 'reach',
        end: 'cancelled',
        duration: Duration.seconds(2),
      });
    }),
  );
});
