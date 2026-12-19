import { describe, expect, it } from '@effect/vitest';
import { DateTime, Effect, Fiber, Option, Schema } from 'effect';
import { HttpClientRequest } from 'effect/http';
import { TestClock } from 'effect/testing';
import { read } from './call';
import { type Failure, FeatureOffCodes } from './failure';
import { LastFailure } from './last-failure';
import { parameters } from './parameters';
import { type Answer, clientLayer, json, testServerUrl, transportFailure } from './test-transport';

const Reply = Schema.Struct({ name: Schema.String });

// Runs one read to its end, moving the test clock past the wait limit so repeats and limits play out.
const readWith = (answer: Answer) =>
  Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(
      Effect.gen(function* () {
        const result = yield* Effect.flip(read(HttpClientRequest.get('/api/thing'), Reply));
        const record = yield* (yield* LastFailure).get;
        return { failure: result.failure, record };
      }),
    );
    yield* TestClock.adjust(parameters.waitLimit);
    return yield* Fiber.join(fiber);
  }).pipe(Effect.provide(clientLayer(answer)));

const page = (status: number) => new Response('<html><body>Bad gateway</body></html>', { status });

// Decision 11's table, one row per case: the reply and the failure the user is told.
const rows: ReadonlyArray<readonly [string, Answer, Failure]> = [
  ['no reply reaches the server', transportFailure, { kind: 'unreachable', nextStep: 'try-again' }],
  [
    'the server answers 408',
    () => json(408, { error: 'timeout' }),
    { kind: 'took-too-long', nextStep: 'try-again' },
  ],
  [
    'the credential is missing',
    () => json(401, { error: 'missing authorization' }),
    { kind: 'signed-out', nextStep: 'sign-in-again' },
  ],
  [
    'the token is invalid',
    () => json(401, { error: 'invalid token' }),
    { kind: 'signed-out', nextStep: 'sign-in-again' },
  ],
  [
    'the account was deleted',
    () => json(401, { error: 'account deleted', code: 'account_deleted' }),
    { kind: 'not-allowed', reason: 'account-deleted', nextStep: 'none' },
  ],
  [
    'a 401 has a body that cannot be read',
    () => page(401),
    { kind: 'signed-out', nextStep: 'sign-in-again' },
  ],
  [
    'the account is not allowed on this server',
    () => json(403, { error: 'access not allowed', code: 'access_not_allowed' }),
    { kind: 'not-allowed', reason: 'not-allowed-on-server', nextStep: 'none' },
  ],
  [
    'the account was deleted, on a 403',
    () => json(403, { error: 'account deleted', code: 'account_deleted' }),
    { kind: 'not-allowed', reason: 'role', nextStep: 'none' },
  ],
  [
    'the account is disabled, by code',
    () => json(403, { error: 'account disabled', code: 'account_disabled' }),
    { kind: 'not-allowed', reason: 'role', nextStep: 'none' },
  ],
  [
    'the account is disabled, with no code',
    () => json(403, { error: 'account disabled' }),
    { kind: 'not-allowed', reason: 'role', nextStep: 'none' },
  ],
  [
    'a 403 carries a code neither access_not_allowed nor on the app feature-off list',
    () => json(403, { error: 'feature disabled', code: 'feature_disabled' }),
    { kind: 'not-allowed', reason: 'role', nextStep: 'none' },
  ],
  [
    'a 403 carries an unknown code',
    () => json(403, { error: 'member limit reached', code: 'member_limit_reached' }),
    { kind: 'not-allowed', reason: 'role', nextStep: 'none' },
  ],
  [
    'a 403 refuses the role',
    () => json(403, { error: 'insufficient role', code: 'insufficient_role' }),
    { kind: 'not-allowed', reason: 'role', nextStep: 'none' },
  ],
  [
    'a 403 carries no code',
    () => json(403, { error: 'forbidden' }),
    { kind: 'not-allowed', reason: 'role', nextStep: 'none' },
  ],
  [
    'the item is not found',
    () => json(404, { error: 'not found' }),
    { kind: 'not-found', nextStep: 'none' },
  ],
  [
    'the request is invalid',
    () => json(400, { error: 'bad request' }),
    { kind: 'not-accepted', nextStep: 'none' },
  ],
  [
    'the request conflicts',
    () => json(409, { error: 'conflict' }),
    { kind: 'not-accepted', nextStep: 'none' },
  ],
  [
    'the request is unprocessable',
    () => json(422, { error: 'invalid' }),
    { kind: 'not-accepted', nextStep: 'none' },
  ],
  ['the status is an unnamed 4xx', () => json(418, {}), { kind: 'not-accepted', nextStep: 'none' }],
  [
    'too many requests carry a Retry-After that is not in seconds',
    () => json(429, { error: 'slow down' }, { 'Retry-After': 'Wed, 21 Oct 2026 07:28:00 GMT' }),
    { kind: 'too-many-requests', nextStep: 'wait', retryAt: Option.none() },
  ],
  [
    'too many requests carry no Retry-After',
    () => json(429, { error: 'too many requests' }),
    { kind: 'too-many-requests', nextStep: 'wait', retryAt: Option.none() },
  ],
  [
    'the credential could not be checked',
    () => json(503, { error: 'pat lookup unavailable' }),
    { kind: 'server-problem', nextStep: 'try-again' },
  ],
  [
    'the account access could not be verified',
    () => json(503, { error: 'failed to verify account access' }),
    { kind: 'server-problem', nextStep: 'try-again' },
  ],
  [
    'the server faults',
    () => json(500, { error: 'internal' }),
    { kind: 'server-problem', nextStep: 'try-again' },
  ],
  [
    'a proxy answers with a 502 page',
    () => page(502),
    { kind: 'server-problem', nextStep: 'try-again' },
  ],
  [
    'a JSON body is labelled text/plain on a 5xx',
    () => new Response('{"error":"x"}', { status: 501, headers: { 'content-type': 'text/plain' } }),
    { kind: 'server-problem', nextStep: 'try-again' },
  ],
  [
    'a success reply does not decode',
    () => json(200, { title: 1 }),
    { kind: 'unreadable', nextStep: 'try-again' },
  ],
  ['a success reply is not JSON', () => page(200), { kind: 'unreadable', nextStep: 'try-again' }],
  [
    'the status is a redirect',
    () => new Response(null, { status: 304 }),
    { kind: 'unreadable', nextStep: 'try-again' },
  ],
];

describe('the failure of a read', () => {
  it.effect.each(rows)('is told in the user terms when %s', ([, answer, expected]) =>
    Effect.gen(function* () {
      //* When
      const { failure } = yield* readWith(answer);

      //* Then
      expect(failure).toStrictEqual(expected);
    }),
  );

  it.effect(
    'is a feature turned off when a 403 carries a code on the supplied feature-off list',
    () =>
      Effect.gen(function* () {
        //* When
        const { failure } = yield* readWith(() =>
          json(403, { error: 'feature off', code: 'test_feature_off' }),
        ).pipe(Effect.provideService(FeatureOffCodes, new Set(['test_feature_off'])));

        //* Then
        expect(failure).toStrictEqual({ kind: 'feature-turned-off', nextStep: 'none' });
      }),
  );

  it.effect('carries the time the user may try again when a 429 has Retry-After', () =>
    Effect.gen(function* () {
      //* Given
      const start = yield* DateTime.now;

      //* When
      const { failure } = yield* readWith(() =>
        json(429, { error: 'slow down' }, { 'Retry-After': '120' }),
      );

      //* Then
      expect(failure).toStrictEqual({
        kind: 'too-many-requests',
        nextStep: 'wait',
        retryAt: Option.some(DateTime.add(start, { seconds: 120 })),
      });
    }),
  );

  it.effect('is recorded with the status the server answered', () =>
    Effect.gen(function* () {
      //* When
      const { record } = yield* readWith(() => json(404, { error: 'workspace not found' }));

      //* Then
      expect(
        Option.map(record, ({ kind, server, status }) => ({ kind, server, status })),
      ).toStrictEqual(
        Option.some({ kind: 'not-found', server: testServerUrl, status: Option.some(404) }),
      );
    }),
  );

  it.effect('is recorded with no status when no reply came', () =>
    Effect.gen(function* () {
      //* When
      const { record } = yield* readWith(transportFailure);

      //* Then
      expect(Option.map(record, ({ kind, status }) => ({ kind, status }))).toStrictEqual(
        Option.some({ kind: 'unreachable', status: Option.none() }),
      );
    }),
  );
  it.effect('is recorded as took too long when the wait limit ends', () =>
    Effect.gen(function* () {
      //* Given
      const endless = () => new Response(new ReadableStream({ start: () => {} }), { status: 200 });

      //* When
      const { record } = yield* readWith(endless);

      //* Then
      expect(Option.map(record, ({ kind, status }) => ({ kind, status }))).toStrictEqual(
        Option.some({ kind: 'took-too-long', status: Option.none() }),
      );
    }),
  );
});
