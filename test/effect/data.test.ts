/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { faker } from '@faker-js/faker/locale/en';
import { Clock, Context, Effect, Layer, Schema } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';
import { testRecording } from '../../src/client/test-transport';

const Issue = Schema.Struct({
  id: Schema.NonEmptyString,
  number: Schema.BigIntFromString,
  title: Schema.String,
  status: Schema.Literals(['todo', 'in_progress', 'done']),
  updatedAt: Schema.DateFromString,
});
type Issue = typeof Issue.Type;

// One valid issue; a test overrides the fields it asserts on or branches on.
const anIssue = (over: Partial<Issue> = {}): Issue => ({
  id: faker.string.uuid(),
  number: faker.number.bigInt({ min: 1n, max: 9999n }),
  title: faker.lorem.sentence(),
  status: faker.helpers.arrayElement(Issue.fields.status.literals),
  updatedAt: faker.date.recent(),
  ...over,
});

const getIssue = (id: string) =>
  Effect.gen(function* () {
    const client = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk);
    const response = yield* client.get(`https://multica.test/api/issues/${id}`);
    return yield* HttpClientResponse.schemaBodyJson(Issue)(response);
  });

const respondWith = (response: () => Response) =>
  Layer.merge(
    Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((request) => Effect.succeed(HttpClientResponse.fromWeb(request, response()))),
    ),
    testRecording(),
  );

class Inbox extends Context.Service<
  Inbox,
  { readonly issues: Effect.Effect<ReadonlyArray<Issue>> }
>()('Inbox') {}

const openCount = Effect.gen(function* () {
  const issues = yield* (yield* Inbox).issues;
  return issues.filter((issue) => issue.status !== 'done').length;
});

const DAY = 24 * 60 * 60 * 1000;

const isStale = (issue: Issue) =>
  Effect.map(Clock.currentTimeMillis, (now) => now - issue.updatedAt.getTime() > 7 * DAY);

describe('generated example data', () => {
  it.effect('decodes the issue the server sends', () =>
    Effect.gen(function* () {
      //* Given
      const issue = anIssue();
      const wire = Schema.encodeSync(Issue)(issue);

      //* When
      const decoded = yield* getIssue(issue.id).pipe(
        Effect.provide(respondWith(() => Response.json(wire))),
      );

      //* Then
      expect(decoded).toEqual(issue);
    }),
  );

  it.effect('counts the issues that are not done', () =>
    Effect.gen(function* () {
      //* Given
      const issues = [
        ...faker.helpers.multiple(() => anIssue({ status: 'todo' }), { count: 2 }),
        anIssue({ status: 'in_progress' }),
        anIssue({ status: 'done' }),
      ];
      const inbox = Layer.succeed(Inbox, { issues: Effect.succeed(issues) });

      //* When
      const count = yield* openCount.pipe(Effect.provide(inbox));

      //* Then
      expect(count).toBe(3);
    }),
  );

  it.effect('marks an issue stale when it has not changed for over a week', () =>
    Effect.gen(function* () {
      //* Given
      const now = yield* Clock.currentTimeMillis;
      const issue = anIssue({ updatedAt: faker.date.past({ refDate: now - 8 * DAY }) });

      //* When
      const stale = yield* isStale(issue);

      //* Then
      expect(stale).toBe(true);
    }),
  );

  it.effect('keeps an issue fresh when it changed this week', () =>
    Effect.gen(function* () {
      //* Given
      const now = yield* Clock.currentTimeMillis;
      const issue = anIssue({ updatedAt: faker.date.recent({ days: 6, refDate: now }) });

      //* When
      const stale = yield* isStale(issue);

      //* Then
      expect(stale).toBe(false);
    }),
  );
});
