/** @module-tag integration */
import { describe, expect, it } from '@effect/vitest';
import { DateTime, Duration, Effect, Exit, Fiber, Layer, Option, Schema } from 'effect';
import { HttpClientRequest } from 'effect/http';
import { TestClock } from 'effect/testing';
import { renewSession } from './account';
import { activityLimit, type Entry } from './activity';
import { read } from './call';
import { parameters } from './parameters';
import * as PhoneEvents from './phone-events';
import { Server } from './server';
import { verifyCode } from './sign-in';
import { fakeSignals } from './test-signals';
import {
  type Answer,
  clientLayer,
  credentialHere,
  fixedCredential,
  json,
  onServerHere,
  testServerUrl,
  transportFailure,
} from './test-transport';
import { deleteToken, TokenId } from './tokens';
import { readWorkspaces } from './workspaces';

const Thing = Schema.Struct({ name: Schema.String });
const getThing = read('load workspaces', HttpClientRequest.get('/api/thing'), Thing);

const activity = Effect.flatMap(Server, ({ current }) =>
  Effect.map(current, (session) => session.activity),
);
const entries = Effect.flatMap(activity, (record) => record.entries);
const lastSuccess = Effect.flatMap(activity, (record) => record.lastSuccess);

// Lets every fiber that is ready run, with no time passing.
const settle = Effect.gen(function* () {
  for (let i = 0; i < 50; i++) yield* Effect.yieldNow;
});

// Runs a call to its end, moving the test clock past the wait limit so repeats and limits play out.
const finish = <A, E, R>(call: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(call);
    yield* TestClock.adjust(parameters.waitLimit);
    return yield* Fiber.await(fiber);
  });

/** The one entry a call leaves over the given answer, with the request IDs it sent. */
const entryOf = (answer: Answer) =>
  Effect.gen(function* () {
    const sent: Array<string | undefined> = [];
    const kept = yield* Effect.andThen(finish(getThing), entries).pipe(
      Effect.provide(
        clientLayer((request) => {
          sent.push(request.headers['x-request-id']);
          return answer(request);
        }),
      ),
    );
    expect(kept).toHaveLength(1);
    return { entry: kept[0], sent };
  });

const moved = (seconds: number): Entry => ({
  _tag: 'AppMoved',
  at: DateTime.makeUnsafe(seconds * 1000),
  to: 'background',
});

describe('the record of a request', () => {
  it.effect('holds its name, start, duration and one try when it succeeds', () =>
    Effect.gen(function* () {
      //* Given
      const slow = () => Effect.as(Effect.sleep('2 seconds'), json(200, { name: 'Ada' }));

      //* When
      const { entry, sent } = yield* entryOf(slow);

      //* Then
      const run = {
        at: DateTime.makeUnsafe(0),
        duration: Duration.seconds(2),
        end: 'succeeded',
      };
      expect(entry).toEqual({
        _tag: 'Request',
        name: 'load workspaces',
        ...run,
        tries: [{ ...run, status: Option.some(200), requestId: sent[0] }],
        phone: { network: Option.none(), app: 'foreground' },
      });
    }),
  );

  it.effect('holds each try in order, with its own end, status and request ID', () =>
    Effect.gen(function* () {
      //* Given
      let attempt = 0;

      //* When
      const { entry, sent } = yield* entryOf((request) => {
        attempt += 1;
        if (attempt === 1) return Effect.as(Effect.sleep('1 second'), json(503, {}));
        return attempt === 2 ? transportFailure(request) : json(200, { name: 'Ada' });
      });

      //* Then
      expect(entry).toMatchObject({
        end: 'succeeded',
        tries: [
          {
            at: DateTime.makeUnsafe(0),
            duration: Duration.seconds(1),
            end: 'server-problem',
            status: Option.some(503),
            requestId: sent[0],
          },
          {
            duration: Duration.zero,
            end: 'unreachable',
            status: Option.none(),
            requestId: sent[1],
          },
          { end: 'succeeded', status: Option.some(200), requestId: sent[2] },
        ],
      });
      expect(new Set(sent).size).toBe(3);
      // Sent after the wait for the first repeat, with its jitter: 400 to 600 ms after the first try ended.
      const again = entry?._tag === 'Request' ? entry.tries[1]?.at.epochMilliseconds : undefined;
      expect(again).toBeGreaterThanOrEqual(1400);
      expect(again).toBeLessThanOrEqual(1600);
    }),
  );

  it.effect('holds the status of a reply the app could not read', () =>
    Effect.gen(function* () {
      //* When
      const { entry } = yield* entryOf(() => json(200, { title: 1 }));

      //* Then
      expect(entry).toMatchObject({
        end: 'unreadable',
        tries: [{ end: 'unreadable', status: Option.some(200) }],
      });
    }),
  );

  it.effect('says each try took too long, with no status, when the server never answers', () =>
    Effect.gen(function* () {
      //* When
      const { entry } = yield* entryOf(() => Effect.never);

      //* Then
      const unanswered = { end: 'took-too-long', status: Option.none() };
      expect(entry).toMatchObject({
        end: 'took-too-long',
        tries: [
          { ...unanswered, duration: parameters.attemptLimit },
          { ...unanswered, duration: parameters.attemptLimit },
          unanswered,
        ],
      });
    }),
  );

  it.effect('ends its last try as took too long when the reply’s body never finishes', () =>
    Effect.gen(function* () {
      //* Given
      const endless = () => new Response(new ReadableStream({ start: () => {} }), { status: 200 });

      //* When
      const { entry } = yield* entryOf(endless);

      //* Then
      expect(entry).toMatchObject({
        end: 'took-too-long',
        duration: parameters.waitLimit,
        tries: [{ end: 'took-too-long', duration: parameters.waitLimit, status: Option.some(200) }],
      });
    }),
  );

  it.effect('says it was stopped when its caller leaves', () =>
    Effect.gen(function* () {
      //* When
      const kept = yield* Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(getThing);
        yield* TestClock.adjust('1 second');
        yield* Fiber.interrupt(fiber);
        return yield* entries;
      }).pipe(Effect.provide(clientLayer(() => Effect.never)));

      //* Then
      expect(kept).toMatchObject([
        {
          duration: Duration.seconds(1),
          end: 'stopped',
          tries: [{ end: 'stopped', status: Option.none() }],
        },
      ]);
    }),
  );

  it.effect('includes a session renewal that failed', () =>
    Effect.gen(function* () {
      //* When
      const kept = yield* Effect.andThen(
        Effect.flatMap(credentialHere('session'), renewSession),
        entries,
      ).pipe(Effect.provide(clientLayer(() => json(401, {}))));

      //* Then
      expect(kept).toMatchObject([
        {
          name: 'renew session',
          end: 'signed-out',
          tries: [{ end: 'signed-out', status: Option.some(401) }],
        },
      ]);
    }),
  );
});

describe('the record', () => {
  it.effect('keeps the last entries, newest first', () =>
    Effect.gen(function* () {
      //* When
      const kept = yield* Effect.gen(function* () {
        const record = yield* activity;
        for (let i = 0; i <= activityLimit; i++) yield* record.add(moved(i));
        return yield* record.entries;
      }).pipe(Effect.provide(clientLayer(() => json(200, {}))));

      //* Then
      expect(kept).toEqual(Array.from({ length: 50 }, (_, i) => moved(50 - i)));
    }),
  );

  it.effect(
    'gives the time of the last success after a later failure and once its entry has left the list',
    () =>
      Effect.gen(function* () {
        //* When
        const at = yield* Effect.gen(function* () {
          yield* TestClock.adjust('5 seconds');
          yield* getThing;
          yield* TestClock.adjust('5 seconds');
          yield* Effect.exit(readWorkspaces);
          const record = yield* activity;
          for (let i = 0; i < activityLimit; i++) yield* record.add(moved(i));
          return yield* lastSuccess;
        }).pipe(
          Effect.provide(
            clientLayer((request) =>
              request.url.endsWith('/api/thing') ? json(200, { name: 'Ada' }) : json(404, {}),
            ),
          ),
        );

        //* Then
        expect(at).toEqual(Option.some(DateTime.makeUnsafe(5000)));
      }),
  );

  it.effect('is empty after a change of server, without the request the change stopped', () =>
    Effect.gen(function* () {
      //* When
      const { exit, kept, success } = yield* Effect.gen(function* () {
        yield* getThing;
        const running = yield* Effect.forkChild(readWorkspaces);
        yield* settle;
        yield* (yield* Server).change('https://other.test');
        const exit = yield* Fiber.await(running);
        return { exit, kept: yield* entries, success: yield* lastSuccess };
      }).pipe(
        Effect.provide(
          clientLayer((request) =>
            request.url.endsWith('/api/thing') ? json(200, { name: 'Ada' }) : Effect.never,
          ),
        ),
      );

      //* Then
      expect(Exit.hasInterrupts(exit)).toBe(true);
      expect(kept).toEqual([]);
      expect(success).toEqual(Option.none());
    }),
  );

  it.effect('holds no credential, code, account, identifier or word of the server', () =>
    Effect.gen(function* () {
      //* Given
      const secrets = {
        token: 'mul_secret_4f1c',
        session: 'session_secret_9a2e',
        code: '731904',
        email: 'person@example.test',
        tokenId: 'token_id_77aa',
        reply: 'reply_marker_5d3b',
      };
      const answers = [
        () => json(422, { error: secrets.reply, code: secrets.reply }),
        () => json(200, { token: secrets.session, user: { id: secrets.reply } }),
      ];

      for (const answer of answers) {
        //* When
        const { sent, kept } = yield* Effect.gen(function* () {
          const sent: Array<string> = [];
          const kept = yield* Effect.gen(function* () {
            yield* Effect.exit(readWorkspaces);
            yield* Effect.exit(
              onServerHere((here) => verifyCode(here, secrets.email, secrets.code)),
            );
            yield* Effect.exit(
              deleteToken(yield* credentialHere(secrets.token), TokenId.make(secrets.tokenId)),
            );
            yield* renewSession(yield* credentialHere(secrets.session));
            return yield* entries;
          }).pipe(
            Effect.provide(
              clientLayer(
                (request) => {
                  sent.push(JSON.stringify([request.url, { ...request.headers }]));
                  return answer();
                },
                { credential: fixedCredential(secrets.token) },
              ),
            ),
          );
          return { sent: sent.join('\n'), kept };
        });

        //* Then
        // The requests did carry the token and the identifier, so their absence below is the record's doing.
        expect(sent).toContain(secrets.token);
        expect(sent).toContain(secrets.tokenId);
        expect(kept).toHaveLength(4);
        for (const secret of [...Object.values(secrets), testServerUrl])
          expect(JSON.stringify(kept)).not.toContain(secret);
      }
    }),
  );
});

describe('the phone’s events', () => {
  it.effect('are recorded as network changes and moves of the app', () =>
    Effect.gen(function* () {
      //* Given
      const signals = yield* fakeSignals;

      //* When
      const kept = yield* Effect.gen(function* () {
        yield* settle;
        yield* signals.network({ type: 'cellular', online: Option.some(false) });
        yield* signals.network({ type: 'cellular', online: Option.some(true) });
        yield* settle;
        yield* signals.app('background');
        yield* signals.app('active');
        yield* settle;
        return yield* entries;
      }).pipe(
        Effect.provide(
          PhoneEvents.layer.pipe(
            Layer.provideMerge(
              Layer.merge(
                clientLayer(() => json(200, {})),
                signals.layer,
              ),
            ),
          ),
        ),
      );

      //* Then
      expect(kept).toMatchObject([
        { _tag: 'AppMoved', to: 'foreground' },
        { _tag: 'AppMoved', to: 'background' },
        { _tag: 'NetworkChanged', type: 'cellular', online: Option.some(true) },
        { _tag: 'NetworkChanged', type: 'cellular', online: Option.some(false) },
      ]);
    }),
  );

  it.effect('go to the record of the server changed to', () =>
    Effect.gen(function* () {
      //* Given
      const signals = yield* fakeSignals;

      //* When
      const kept = yield* Effect.gen(function* () {
        yield* settle;
        yield* (yield* Server).change('https://other.test');
        yield* signals.network({ type: 'cellular', online: Option.some(true) });
        yield* settle;
        yield* signals.app('background');
        yield* settle;
        return yield* entries;
      }).pipe(
        Effect.provide(
          PhoneEvents.layer.pipe(
            Layer.provideMerge(
              Layer.merge(
                clientLayer(() => json(200, {})),
                signals.layer,
              ),
            ),
          ),
        ),
      );

      //* Then
      expect(kept).toMatchObject([{ _tag: 'AppMoved' }, { _tag: 'NetworkChanged' }]);
    }),
  );

  it.effect(
    'mark each request with the phone as it was when the request ended, on a new server too',
    () =>
      Effect.gen(function* () {
        //* Given
        const signals = yield* fakeSignals;
        const wifi = { type: 'wifi', online: Option.some(true) } as const;

        //* When
        const { first, since, second } = yield* Effect.gen(function* () {
          yield* settle;
          const running = yield* Effect.forkChild(getThing);
          yield* settle;
          yield* signals.network(wifi);
          yield* signals.app('background');
          yield* settle;
          yield* TestClock.adjust('1 second');
          yield* Fiber.join(running);
          const first = yield* entries;
          yield* (yield* Server).change('https://other.test');
          yield* settle;
          const again = yield* Effect.forkChild(getThing);
          yield* TestClock.adjust('1 second');
          yield* Fiber.join(again);
          return { first, since: (yield* activity).since, second: yield* entries };
        }).pipe(
          Effect.provide(
            PhoneEvents.layer.pipe(
              Layer.provideMerge(
                Layer.merge(
                  clientLayer(() =>
                    Effect.as(Effect.sleep('1 second'), json(200, { name: 'Ada' })),
                  ),
                  signals.layer,
                ),
              ),
            ),
          ),
        );

        //* Then
        const phone = { network: Option.some(wifi), app: 'background' };
        expect(first[0]).toMatchObject({ _tag: 'Request', phone });
        // What the phone said before the change is no event of the new record.
        expect(second).toMatchObject([{ _tag: 'Request', phone }]);
        expect(since).toEqual(DateTime.makeUnsafe(1000));
      }),
  );
});
