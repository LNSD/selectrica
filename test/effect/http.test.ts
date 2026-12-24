/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { faker } from '@faker-js/faker/locale/en';
import { Effect, Layer, Schema } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';
import { testRecording } from '../../src/client/test-transport';

const Issue = Schema.Struct({ key: Schema.String, title: Schema.String });
type Issue = typeof Issue.Type;

// One valid issue; a test overrides the fields it asserts on or branches on.
const anIssue = (over: Partial<Issue> = {}): Issue => ({
  key: `SEL-${faker.number.int({ min: 1, max: 9999 })}`,
  title: faker.lorem.sentence(),
  ...over,
});

const getIssue = (key: string) =>
  Effect.gen(function* () {
    const client = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk);
    const response = yield* client.get(`https://multica.test/api/issues/${key}`);
    return yield* HttpClientResponse.schemaBodyJson(Issue)(response);
  });

// Answers every request with the given response, as Effect's own HttpApiClient tests do.
const respondWith = (response: () => Response) =>
  Layer.merge(
    Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((request) => Effect.succeed(HttpClientResponse.fromWeb(request, response()))),
    ),
    testRecording(),
  );

describe('an HTTP call', () => {
  it.effect('decodes a successful response', () =>
    Effect.gen(function* () {
      const issue = anIssue();
      const decoded = yield* getIssue(issue.key).pipe(
        Effect.provide(respondWith(() => Response.json(Schema.encodeSync(Issue)(issue)))),
      );
      expect(decoded).toEqual(issue);
    }),
  );

  it.effect('fails with the status on an error response', () =>
    Effect.gen(function* () {
      const error = yield* getIssue(anIssue().key).pipe(
        Effect.provide(respondWith(() => new Response(null, { status: 404 }))),
        Effect.flip,
      );
      expect(error._tag).toBe('HttpClientError');
      expect(error).toMatchObject({
        reason: { _tag: 'StatusCodeError', response: { status: 404 } },
      });
    }),
  );

  it.effect('fails to decode a body of the wrong shape', () =>
    Effect.gen(function* () {
      const { title: _missing, ...withoutTitle } = Schema.encodeSync(Issue)(anIssue());
      const error = yield* getIssue(withoutTitle.key).pipe(
        Effect.provide(respondWith(() => Response.json(withoutTitle))),
        Effect.flip,
      );
      expect(error._tag).toBe('SchemaError');
    }),
  );
});
