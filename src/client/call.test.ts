/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { Duration, Effect, Exit, Fiber, Ref, Schema } from 'effect';
import { HttpClientRequest, type HttpClientRequest as Request } from 'effect/http';
import { TestClock } from 'effect/testing';
import { read, send, sendIgnoringBody } from './call';
import { parameters } from './parameters';
import { Server } from './server';
import { type Answer, clientLayer, json, onServerHere, transportFailure } from './test-transport';

const Reply = Schema.Struct({ name: Schema.String });
const getThing = read('load workspaces', HttpClientRequest.get('/api/thing'), Reply);
const sendThing = onServerHere((here) =>
  sendIgnoringBody(here, 'withdraw access token', HttpClientRequest.post('/api/thing'), {
    userEntered: false,
  }),
);

// Counts the requests the stub receives, answering each by its number.
const counting = (
  answer: (attempt: number, request: Request.HttpClientRequest) => ReturnType<Answer>,
) =>
  Effect.map(Ref.make<ReadonlyArray<Request.HttpClientRequest>>([]), (sent) => ({
    sent,
    answer: (request: Request.HttpClientRequest) =>
      Effect.flatMap(
        Ref.updateAndGet(sent, (all) => [...all, request]),
        (all) => {
          const answered = answer(all.length, request);
          return Effect.isEffect(answered) ? answered : Effect.succeed(answered);
        },
      ),
  }));

const settle = <A, E>(fiber: Fiber.Fiber<A, E>) =>
  Effect.gen(function* () {
    yield* TestClock.adjust(parameters.waitLimit);
    return yield* Fiber.await(fiber);
  });

describe('the wait limit', () => {
  it.effect(
    'ends a read whose server accepts the request and never answers, repeats included',
    () =>
      Effect.gen(function* () {
        //* Given
        const stub = yield* counting(() => Effect.never);
        const fiber = yield* Effect.forkChild(
          Effect.flip(getThing).pipe(Effect.provide(clientLayer(stub.answer))),
        );

        //* When
        yield* TestClock.adjust(parameters.waitLimit);
        const failure = yield* Fiber.join(fiber);

        //* Then
        expect(failure.failure.kind).toBe('took-too-long');
        expect((yield* Ref.get(stub.sent)).length).toBe(parameters.repeats.times + 1);
      }),
  );

  it.effect('ends a read whose reply body never finishes at the wait limit and not before', () =>
    Effect.gen(function* () {
      //* Given
      const endless = () => new Response(new ReadableStream({ start: () => {} }), { status: 200 });
      const fiber = yield* Effect.forkChild(
        Effect.flip(getThing).pipe(Effect.provide(clientLayer(endless))),
      );

      //* When
      yield* TestClock.adjust(Duration.subtract(parameters.waitLimit, Duration.millis(1)));
      const before = fiber.pollUnsafe();
      yield* TestClock.adjust(Duration.millis(1));
      const failure = yield* Fiber.join(fiber);

      //* Then
      expect(before).toBeUndefined();
      expect(failure.failure.kind).toBe('took-too-long');
    }),
  );
});

describe('the repeats of a read', () => {
  it.effect.each([408, 500, 502, 503, 504])('repeat it twice after a %i', (status) =>
    Effect.gen(function* () {
      //* Given
      const stub = yield* counting(() => json(status, {}));

      //* When
      yield* settle(
        yield* Effect.forkChild(getThing.pipe(Effect.provide(clientLayer(stub.answer)))),
      );

      //* Then
      expect((yield* Ref.get(stub.sent)).length).toBe(3);
    }),
  );

  it.effect('repeat it twice after a transport failure', () =>
    Effect.gen(function* () {
      //* Given
      const stub = yield* counting((_, request) => transportFailure(request));

      //* When
      yield* settle(
        yield* Effect.forkChild(getThing.pipe(Effect.provide(clientLayer(stub.answer)))),
      );

      //* Then
      expect((yield* Ref.get(stub.sent)).length).toBe(3);
    }),
  );

  it.effect.each([429, 400, 401, 403, 404, 409, 422, 501])('never repeat it after a %i', (status) =>
    Effect.gen(function* () {
      //* Given
      const stub = yield* counting(() => json(status, {}, { 'Retry-After': '1' }));

      //* When
      yield* settle(
        yield* Effect.forkChild(getThing.pipe(Effect.provide(clientLayer(stub.answer)))),
      );

      //* Then
      expect((yield* Ref.get(stub.sent)).length).toBe(1);
    }),
  );

  it.effect('wait the first delay of PAR-003, with jitter, before the first repeat', () =>
    Effect.gen(function* () {
      //* Given
      const stub = yield* counting(() => json(503, {}));
      yield* Effect.forkChild(getThing.pipe(Effect.provide(clientLayer(stub.answer))));

      //* When
      yield* TestClock.adjust(Duration.millis(399));
      const beforeEarliest = (yield* Ref.get(stub.sent)).length;
      yield* TestClock.adjust(Duration.millis(202));
      const afterLatest = (yield* Ref.get(stub.sent)).length;

      //* Then
      expect([beforeEarliest, afterLatest]).toEqual([1, 2]);
    }),
  );

  it.effect('return the reply of a repeat that succeeds', () =>
    Effect.gen(function* () {
      //* Given
      const stub = yield* counting((attempt) =>
        attempt === 1 ? json(502, {}) : json(200, { name: 'Ada' }),
      );
      const fiber = yield* Effect.forkChild(
        getThing.pipe(Effect.provide(clientLayer(stub.answer))),
      );

      //* When
      const exit = yield* settle(fiber);

      //* Then
      expect(exit).toStrictEqual(Exit.succeed({ name: 'Ada' }));
    }),
  );
});

describe('a send that decodes its reply', () => {
  it.effect('is sent once when the server fails', () =>
    Effect.gen(function* () {
      //* Given
      const stub = yield* counting(() => json(503, {}));
      const sendDecoded = onServerHere((here) =>
        send(here, 'check sign-in code', HttpClientRequest.post('/api/thing'), Reply, {
          userEntered: false,
        }),
      );

      //* When
      const exit = yield* settle(
        yield* Effect.forkChild(sendDecoded.pipe(Effect.provide(clientLayer(stub.answer)))),
      );

      //* Then
      expect(Exit.isFailure(exit)).toBe(true);
      expect((yield* Ref.get(stub.sent)).length).toBe(1);
    }),
  );
});

describe('a send that ignores the reply body', () => {
  it.effect('succeeds with nothing when the reply body never finishes', () =>
    Effect.gen(function* () {
      //* Given
      const endless = () => new Response(new ReadableStream({ start: () => {} }), { status: 200 });

      //* When
      const exit = yield* settle(
        yield* Effect.forkChild(sendThing.pipe(Effect.provide(clientLayer(endless)))),
      );

      //* Then
      expect(exit).toStrictEqual(Exit.void);
    }),
  );

  it.effect('is sent once when the server fails', () =>
    Effect.gen(function* () {
      //* Given
      const stub = yield* counting(() => json(503, {}));

      //* When
      const exit = yield* settle(
        yield* Effect.forkChild(sendThing.pipe(Effect.provide(clientLayer(stub.answer)))),
      );

      //* Then
      expect(Exit.isFailure(exit)).toBe(true);
      expect((yield* Ref.get(stub.sent)).length).toBe(1);
    }),
  );
});

describe('every request', () => {
  it.effect('carries the client identity and no trace header, even inside a span', () =>
    Effect.gen(function* () {
      //* Given
      const stub = yield* counting(() => json(200, { name: 'Ada' }));

      //* When
      yield* getThing.pipe(Effect.withSpan('screen'), Effect.provide(clientLayer(stub.answer)));

      //* Then
      const [request] = yield* Ref.get(stub.sent);
      expect(request?.url).toBe('https://multica.test/api/thing');
      expect({ ...request?.headers }).toStrictEqual({
        'x-client-platform': 'mobile',
        'x-client-version': '1.2.3',
        'x-client-os': 'android',
        'cache-control': 'no-store',
        'x-request-id': expect.stringMatching(/^[0-9a-f]{32}$/),
      });
    }),
  );
});

describe('a repeated request', () => {
  it.effect('carries another request ID on each attempt', () =>
    Effect.gen(function* () {
      //* Given
      const stub = yield* counting(() => json(503, {}));

      //* When
      yield* settle(
        yield* Effect.forkChild(getThing.pipe(Effect.provide(clientLayer(stub.answer)))),
      );

      //* Then
      const ids = (yield* Ref.get(stub.sent)).map(({ headers }) => headers['x-request-id']);
      expect(ids).toHaveLength(3);
      expect(new Set(ids).size).toBe(3);
    }),
  );
});

describe('a change of server', () => {
  it.effect('leaves a read issued under the old server with no result', () =>
    Effect.gen(function* () {
      //* Given
      const fiber = yield* Effect.forkChild(getThing);
      yield* TestClock.adjust(Duration.seconds(1));

      //* When
      yield* (yield* Server).change('https://other.test');
      const exit = yield* Fiber.await(fiber);

      //* Then
      expect(Exit.hasInterrupts(exit)).toBe(true);
    }).pipe(Effect.provide(clientLayer(() => Effect.never))),
  );

  it.effect('sends the next read to the new server', () =>
    Effect.gen(function* () {
      //* Given
      const stub = yield* counting(() => json(200, { name: 'Ada' }));

      //* When
      yield* Effect.gen(function* () {
        yield* (yield* Server).change('https://other.test');
        yield* getThing;
      }).pipe(Effect.provide(clientLayer(stub.answer)));

      //* Then
      const [request] = yield* Ref.get(stub.sent);
      expect(request?.url).toBe('https://other.test/api/thing');
    }),
  );
});
