/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Duration, Effect, Fiber, Option, Stream } from 'effect';
import { TestClock } from 'effect/testing';
import { type ApiRoot, rootText } from './api-root';
import { capabilityNames } from './capabilities';
import { Server } from './server';
import { check, setupLimit } from './server-check';
import { type Answer, clientLayer, json, transportFailure } from './test-transport';

const root: ApiRoot = { scheme: 'https', host: 'multica.test' };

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
        { _tag: 'At', step: 'identify', root },
        {
          _tag: 'Passed',
          checked: {
            root,
            version: Option.none(),
            supports: Object.fromEntries(
              capabilityNames.map((name) => [name, name === 'issue_blockers_supported']),
            ),
          },
        },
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
        problem: { step: 'identify', root, reason: 'not-multica' },
      });
    }),
  );
});

/** Checks `start` until the setup limit, and gives how the check ended and what was sent. */
const endOf = (start: ApiRoot, answer: Answer) =>
  Effect.gen(function* () {
    const sent: Array<string> = [];
    const running = yield* Stream.runCollect(check(start)).pipe(
      Effect.provide(
        clientLayer((request) => {
          sent.push(request.url);
          return answer(request);
        }),
      ),
      Effect.forkChild,
    );
    yield* TestClock.adjust(setupLimit);
    const progress = yield* Fiber.join(running);
    return { end: progress.at(-1), sent };
  });

describe('a server identified as Multica', () => {
  it.effect.each([
    ['a 404', () => json(404, { status: 'missing' })],
    ['a 503 that says ok', () => json(503, { status: 'ok' })],
    ['a 503 that is not JSON', () => new Response('<html>', { status: 503 })],
    ['a lost connection', transportFailure],
  ] satisfies ReadonlyArray<readonly [string, Answer]>)(
    'passes when its readiness is %s, which is no explicit answer',
    ([, readyz]) =>
      Effect.gen(function* () {
        //* When
        const { end } = yield* endOf(root, (request) =>
          request.url.endsWith('/readyz') ? readyz(request) : config(),
        );

        //* Then
        expect(end).toMatchObject({ _tag: 'Passed' });
      }),
  );

  it.effect.each([0, 4])(
    'passes at the limit when its readiness never answers, identified after %i s',
    (seconds) =>
      Effect.gen(function* () {
        //* When
        const { end } = yield* endOf(root, (request) =>
          request.url.endsWith('/readyz')
            ? Effect.never
            : Effect.as(Effect.sleep(Duration.seconds(seconds)), config()),
        );

        //* Then
        expect(end).toMatchObject({ _tag: 'Passed' });
      }),
  );
});

describe('a redirect during a check', () => {
  const from: ApiRoot = { scheme: 'https', host: 'multica.example.com' };
  const to = (location: string, status = 302) =>
    new Response(null, { status, headers: { location } });

  /** Checks `start`, whose first answer is a redirect, and gives how the check ended and what was sent. */
  const redirected = (start: ApiRoot, location: string, status = 302) => {
    let answered = false;
    return endOf(start, (request) => {
      if (!answered) {
        answered = true;
        return to(location, status);
      }
      return request.url.endsWith('/readyz') ? json(200, { status: 'ok' }) : config();
    });
  };

  it.effect.each([
    ['https://api.example.com/api/config', 'https://api.example.com'],
    ['/api/config', 'https://multica.example.com'],
    ['//other.example.com:8443/api/config?x=1', 'https://other.example.com:8443'],
  ])('to %s leads to %s', ([location, expected]) =>
    Effect.gen(function* () {
      //* When
      const { end, sent } = yield* redirected(from, location);

      //* Then
      expect(end).toMatchObject({ _tag: 'Passed' });
      expect(sent.slice(1)).toEqual([`${expected}/api/config`, `${expected}/readyz`]);
    }),
  );

  it.effect.each([
    [from, 'http://10.0.0.2/api/config', 'downgrade'],
    [from, 'https://api.example.com/multica/api/config', 'moved'],
    [from, 'ftp://example.com/api/config', 'moved'],
    [{ scheme: 'http', host: '10.0.0.2' }, 'http://example.com/api/config', 'forbidden-http'],
  ] satisfies ReadonlyArray<readonly [ApiRoot, string, string]>)(
    'from %o to %s is refused as %s, with nothing sent there',
    ([start, location, reason]) =>
      Effect.gen(function* () {
        //* When
        const { end, sent } = yield* redirected(start, location);

        //* Then
        expect(end).toEqual({ _tag: 'Failed', problem: { step: 'secure', reason } });
        expect(sent).toEqual([`${rootText(start)}/api/config`]);
      }),
  );

  it.effect.each([301, 302, 303, 307, 308])('is followed when it is a %i', (status) =>
    Effect.gen(function* () {
      //* When
      const { end } = yield* redirected(from, 'https://api.example.com/api/config', status);

      //* Then
      expect(end).toMatchObject({
        _tag: 'Passed',
        checked: { root: { scheme: 'https', host: 'api.example.com' } },
      });
    }),
  );

  it.effect('is judged from the address that sent it, not from the typed one', () =>
    Effect.gen(function* () {
      //* When
      const { end, sent } = yield* endOf({ scheme: 'http', host: '10.0.0.2' }, (request) => {
        if (request.url.startsWith('http://10.0.0.2/'))
          return to('https://api.example.com/api/config');
        return request.url.startsWith('https://') ? to('http://10.0.0.3/api/config') : config();
      });

      //* Then
      expect(end).toEqual({ _tag: 'Failed', problem: { step: 'secure', reason: 'downgrade' } });
      expect(sent).toEqual(['http://10.0.0.2/api/config', 'https://api.example.com/api/config']);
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

  it.effect('says it timed out identifying the server when the reply never finishes', () =>
    Effect.gen(function* () {
      //* When
      const { entries } = yield* recordOf(
        () => new Response(new ReadableStream({ start: () => {} }), { status: 200 }),
      );

      //* Then
      expect(entries[0]).toMatchObject({
        _tag: 'ServerCheck',
        step: 'identify',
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

  it.effect('says the app failed, not that the person stopped it, when a defect ends it', () =>
    Effect.gen(function* () {
      //* Given
      const ready = config();

      //* When
      const { entries } = yield* recordOf((request) =>
        request.url.endsWith('/readyz') ? Effect.die(new TypeError('broken')) : ready,
      );

      //* Then
      expect(entries[0]).toMatchObject({
        _tag: 'ServerCheck',
        step: 'identify',
        end: 'app-error',
      });
    }),
  );
});
